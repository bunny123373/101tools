import { z } from "zod";
import { NextResponse } from "next/server";
import { getAdminMode, isAdminRequest, isSameOriginRequest } from "@/lib/admin/auth";
import { parseJson } from "@/lib/api/respond";
import { rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import {
  alertConfigSchema,
  evaluateCreditThresholds,
  getLastCronAlertAt,
  isCooldownActive,
  isCronSecretConfigured,
  tierSnapshotSchema,
} from "@/lib/admin/credit-alerts";
import {
  creditAlertMessage,
  getDefaultMailRecipient,
  isMailConfigured,
  sendMail,
} from "@/lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

const postBodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test"),
    config: alertConfigSchema,
  }),
  z.object({
    action: z.literal("evaluate"),
    config: alertConfigSchema,
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    totalTokens: z.number().int().min(0).max(10_000_000_000),
    totalAiRuns: z.number().int().min(0).max(100_000_000),
    tiers: z.array(tierSnapshotSchema).max(6),
  }),
]);

function unauthorizedResponse(): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code: "unauthorized", message: "Sign in to continue." } },
    { status: 401, headers: NO_STORE },
  );
}

function disabledResponse(): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "not_configured",
        message:
          "Admin access is not configured. Set ADMIN_PASSWORD (or ADMIN_SECRET / AUTH_SECRET) and restart.",
      },
    },
    { status: 503, headers: NO_STORE },
  );
}

/** GET /api/admin/alerts — returns email delivery readiness and default recipient. */
export async function GET(request: Request) {
  if (getAdminMode() === "disabled") return disabledResponse();
  if (!(await isAdminRequest(request))) return unauthorizedResponse();

  return NextResponse.json(
    {
      ok: true,
      mailConfigured: isMailConfigured(),
      cronConfigured: isCronSecretConfigured(),
      lastCronAlertAt: getLastCronAlertAt(),
      defaultRecipient: getDefaultMailRecipient(),
    },
    { headers: NO_STORE },
  );
}

/**
 * POST /api/admin/alerts — sends a test notification or evaluates current usage
 * totals against the admin's configured thresholds and emails when breached.
 */
export async function POST(request: Request) {
  if (getAdminMode() === "disabled") return disabledResponse();

  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Cross-origin requests are not allowed." } },
      { status: 403, headers: NO_STORE },
    );
  }

  if (!(await isAdminRequest(request))) return unauthorizedResponse();

  const limit = rateLimit(request, { bucket: "admin-alerts", limit: 10, windowMs: 60_000 });
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: { code: "rate_limited", message: "Too many alert requests. Try again shortly." } },
      { status: 429, headers: { ...NO_STORE, ...rateLimitHeaders(limit) } },
    );
  }

  const parsed = await parseJson(request, postBodySchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const mailConfigured = isMailConfigured();
  const { config } = parsed.data;

  if (parsed.data.action === "test") {
    const monthKey = new Date().toISOString().slice(0, 7);
    const message = creditAlertMessage({
      kind: "test",
      monthKey,
      reasons: [
        `Test alert requested from /admin/settings (${config.enabled ? "alerts enabled" : "alerts currently paused"}).`,
      ],
      totalTokens: 0,
      monthlyTokenThreshold: config.monthlyTokenThreshold,
      totalAiRuns: 0,
      monthlyAiRunThreshold: config.monthlyAiRunThreshold,
      quotaUtilizationPct: config.quotaUtilizationPct,
    });

    const outcome = await sendMail({ ...message, to: config.recipientEmail });
    return NextResponse.json(
      { ok: true, mailConfigured, triggered: false, outcome, reasons: [] },
      { headers: NO_STORE },
    );
  }

  const { monthKey, totalTokens, totalAiRuns, tiers } = parsed.data;
  const { reasons } = evaluateCreditThresholds({
    config,
    totalTokens,
    totalAiRuns,
    tiers,
  });

  if (!config.enabled) {
    return NextResponse.json(
      { ok: true, mailConfigured, triggered: false, skipped: "disabled", outcome: "not-sent", reasons },
      { headers: NO_STORE },
    );
  }

  if (reasons.length === 0) {
    return NextResponse.json(
      { ok: true, mailConfigured, triggered: false, skipped: "below-threshold", outcome: "not-sent", reasons: [] },
      { headers: NO_STORE },
    );
  }

  if (isCooldownActive(config.lastTriggeredAt, config.cooldownHours)) {
    return NextResponse.json(
      { ok: true, mailConfigured, triggered: true, skipped: "cooldown", outcome: "not-sent", reasons },
      { headers: NO_STORE },
    );
  }

  const message = creditAlertMessage({
    kind: "threshold",
    monthKey,
    reasons,
    totalTokens,
    monthlyTokenThreshold: config.monthlyTokenThreshold,
    totalAiRuns,
    monthlyAiRunThreshold: config.monthlyAiRunThreshold,
    quotaUtilizationPct: config.quotaUtilizationPct,
    tiers,
  });

  const outcome = await sendMail({ ...message, to: config.recipientEmail });
  return NextResponse.json(
    { ok: true, mailConfigured, triggered: true, outcome, reasons },
    { headers: NO_STORE },
  );
}
