/**
 * Shared plumbing for every `app/api/ai/**` route handler.
 *
 * All of it lives in one place so the five routes cannot drift apart: one body
 * size guard, one Zod error formatter, one `AiError` → JSON mapper, one rate
 * limit guard. Nothing here ever echoes the API key, the upstream body, the
 * visitor's input, or a stack trace.
 *
 * NOTE: this is a plain module inside `app/`, not a `route.ts`, so Next.js does
 * not turn it into an endpoint.
 */

import { randomUUID } from "node:crypto";
import { type z, ZodError, type ZodType } from "zod";
import {
  AI_ERROR_MESSAGES,
  AI_ERROR_STATUS,
  AI_MAX_BODY_BYTES,
  type AiErrorCode,
  type AiErrorResponse,
} from "@/lib/ai/schemas";
import { AiError } from "@/lib/ai/provider";
import { consumeAiRequest, type AiRateBucket } from "@/lib/ai/rate-limit";
import { extractBearerToken, verifyRequestUser } from "@/lib/billing/auth";
import type { PlanId } from "@/lib/billing/plans";
import { recordPersistedAiUsage } from "@/lib/billing/firestore-usage";
import { consumeAiCredits, getUserBillingSnapshot } from "@/lib/billing/stripe-provider";
import { evaluateAiQuotaFromUsage } from "@/lib/billing/usage";

/**
 * A failure we raised ourselves, with wording we have already reviewed.
 * Distinct from `AiError`, whose messages describe provider failures.
 */
export class HttpError extends Error {
  readonly code: AiErrorCode;
  readonly status: number;

  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.status = AI_ERROR_STATUS[code];
  }
}

/** The one JSON error shape every AI route returns. */
export function aiError(
  code: AiErrorCode,
  message: string = AI_ERROR_MESSAGES[code],
  headers: Record<string, string> = {},
): Response {
  const body: AiErrorResponse = { ok: false, error: { code, message } };
  return Response.json(body, {
    status: AI_ERROR_STATUS[code],
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/**
 * Turns a thrown value into a safe response.
 *
 * `HttpError` and `AiError` both carry a reviewed public message. Anything else
 * is an unexpected bug, and we answer with the generic `upstream` wording so an
 * accidental `throw new Error(JSON.stringify(process.env))` can never reach a
 * browser. `context` is a short static label chosen by the route; it never
 * contains user input.
 */
export function handleAiFailure(error: unknown, context: string): Response {
  if (error instanceof AiError) {
    const headers: Record<string, string> = {};
    if (error.code === "rate_limited" && error.retryAfterSeconds !== null) {
      headers["Retry-After"] = String(error.retryAfterSeconds);
    }
    return aiError(error.code, error.publicMessage, headers);
  }

  if (error instanceof HttpError) {
    return aiError(error.code, error.message);
  }

  if (error instanceof ZodError) {
    return aiError("bad_request", formatZodError(error));
  }

  if (error instanceof SyntaxError) {
    return aiError("bad_request", "The request body was not valid JSON.");
  }

  return aiError("upstream", `${AI_ERROR_MESSAGES.upstream} (${context})`);
}

/**
 * A visitor-facing validation message. Zod's own messages are safe — they
 * describe the constraint, never the value — so only the field path is added.
 */
export function formatZodError(error: ZodError): string {
  const first = error.issues[0];
  if (!first) return "That request was not valid.";
  const field = first.path.length > 0 ? first.path.join(".") : "request";
  return `${field}: ${first.message}`;
}

/**
 * Parses and validates a JSON body, refusing anything over the size ceiling
 * before it is buffered. `Content-Length` is checked first (cheap), then the
 * buffered text, so a chunked request cannot sneak past.
 */
export async function readJsonBody<S extends ZodType>(
  request: Request,
  schema: S,
  maxBytes: number = AI_MAX_BODY_BYTES,
): Promise<z.infer<S>> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(
      "bad_request",
      `That request is too large. The limit is ${Math.round(maxBytes / 1024)} KB.`,
    );
  }

  const text = await request.text();
  if (text.length > maxBytes) {
    throw new HttpError(
      "bad_request",
      `That request is too large. The limit is ${Math.round(maxBytes / 1024)} KB.`,
    );
  }

  return schema.parse(JSON.parse(text) as unknown) as z.infer<S>;
}

/**
 * Applies the per-route budget plus the shared per-IP budget. Returns a `429`
 * with `Retry-After` when the visitor is over either of them.
 */
export function guardRateLimit(request: Request, bucket: AiRateBucket): Response | null {
  const decision = consumeAiRequest(request, bucket);
  if (decision.allowed) return null;

  return aiError("rate_limited", AI_ERROR_MESSAGES.rate_limited, {
    "Retry-After": String(decision.retryAfterSeconds),
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": "0",
  });
}

/** Every AI response is uncacheable — results are per-visitor and per-request. */
export const NO_STORE = { "Cache-Control": "no-store" } as const;

export interface AiQuotaOptions {
  creditCost?: number;
  creditsOnly?: boolean;
  actionLabel?: string;
}

export type AiQuotaGuard =
  | { allowed: false; response: Response }
  | {
      allowed: true;
      plan: PlanId;
      usedCredit: boolean;
      creditCost: number;
      commit: (tokensUsed?: number | null) => Promise<void>;
    };

/**
 * Checks the caller's monthly AI allowance and non-expiring credit balance
 * before invoking an upstream AI provider.
 *
 * When `options.creditsOnly` is true (e.g., paid OpenAI image generation), the
 * caller must hold at least `creditCost` credits — flat monthly plans cannot
 * bypass per-image API costs.
 *
 * Call `await quota.commit()` ONLY after the upstream call succeeds so failed,
 * aborted, or unconfigured requests never consume quota or paid credits.
 */
export async function guardAiQuota(
  request: Request,
  featureLabel = "AI tools",
  options: AiQuotaOptions = {},
): Promise<AiQuotaGuard> {
  const creditCost =
    typeof options.creditCost === "number" && Number.isFinite(options.creditCost) && options.creditCost > 0
      ? Math.max(1, Math.min(20, Math.floor(options.creditCost)))
      : 1;
  const creditsOnly = Boolean(options.creditsOnly);

  const idToken = extractBearerToken(request);
  const user = await verifyRequestUser(request);
  if (!user) {
    return {
      allowed: false,
      response: aiError("unauthorized", `Please sign in with Google to use ${featureLabel}.`),
    };
  }
  const rawIdem = request.headers.get("x-idempotency-key")?.trim() ?? "";
  const idempotencyKey =
    /^[a-zA-Z0-9._\-:]{8,64}$/.test(rawIdem) ? rawIdem : randomUUID();
  const usageKey = `uid:${user.uid}`;
  const billing = await getUserBillingSnapshot(user, usageKey, idToken);

  if (creditsOnly) {
    if (billing.creditBalance < creditCost) {
      const action = options.actionLabel ?? featureLabel;
      return {
        allowed: false,
        response: Response.json(
          {
            ok: false as const,
            error: {
              code: "quota_exceeded" as const,
              message: `${action} requires ${creditCost} AI credits (you have ${billing.creditBalance}). Add a credit pack or earn free credits to continue.`,
              used: billing.usage.aiUsedThisMonth,
              limit: billing.usage.aiLimit,
              creditBalance: billing.creditBalance,
              creditCost,
            },
          },
          { status: 402, headers: NO_STORE },
        ),
      };
    }

    let committed = false;
    const commit = async (): Promise<void> => {
      if (committed) return;
      committed = true;
      await consumeAiCredits(user, creditCost, idToken, {
        idempotencyKey,
        description: options.actionLabel ?? featureLabel,
      }).catch((err) => {
        console.warn("[billing] failed to decrement AI credits:", (err as Error).message);
      });
    };

    return {
      allowed: true,
      plan: billing.plan,
      usedCredit: true,
      creditCost,
      commit,
    };
  }

  const quota = evaluateAiQuotaFromUsage(billing.usage, billing.creditBalance);
  const insufficientCredits =
    quota.allowed && quota.usedCredit && billing.creditBalance < creditCost;

  if (!quota.allowed || insufficientCredits) {
    const planLabel = billing.plan === "free" ? "free " : "";
    return {
      allowed: false,
      response: Response.json(
        {
          ok: false as const,
          error: {
            code: "quota_exceeded" as const,
            message: insufficientCredits
              ? `This request requires ${creditCost} AI credits (you have ${billing.creditBalance}). Add a credit pack or earn free credits to keep generating.`
              : `You have reached this month's ${planLabel}AI limit (${quota.usage.aiUsedThisMonth}/${quota.usage.aiLimit}) for ${featureLabel}. Watch a quick ad to unlock +10 free AI credits or upgrade your plan to keep generating.`,
            used: quota.usage.aiUsedThisMonth,
            limit: quota.usage.aiLimit,
            creditBalance: billing.creditBalance,
            creditCost,
          },
        },
        { status: 402, headers: NO_STORE },
      ),
    };
  }

  let committed = false;
  const commit = async (tokensUsed?: number | null): Promise<void> => {
    if (committed) return;
    committed = true;
    if (quota.usedCredit && user) {
      await consumeAiCredits(user, creditCost, idToken, {
        idempotencyKey,
        description: options.actionLabel ?? featureLabel,
      }).catch((err) => {
        console.warn("[billing] failed to decrement AI credits:", (err as Error).message);
      });
      return;
    }
    await recordPersistedAiUsage(user, usageKey, idToken, tokensUsed ?? 0);
  };

  return {
    allowed: true,
    plan: billing.plan,
    usedCredit: quota.usedCredit,
    creditCost,
    commit,
  };
}
