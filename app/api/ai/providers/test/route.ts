import { ZodError } from "zod";
import { testProviderConnection } from "@/lib/ai-platform/adapters";
import {
  providerCredentialsInputSchema,
  redactSecrets,
} from "@/lib/ai-platform/providers";
import { checkPlatformRateLimit } from "@/lib/ai-platform/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;
const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  const limited = checkPlatformRateLimit(request, "providers-test");
  if (limited) return limited;

  let rawKey = "";
  try {
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, status: "connection_error", message: "Request body is too large." },
        { status: 413, headers: NO_STORE },
      );
    }

    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, status: "connection_error", message: "Request body is too large." },
        { status: 413, headers: NO_STORE },
      );
    }

    const parsed = providerCredentialsInputSchema.parse(JSON.parse(text) as unknown);
    rawKey = parsed.apiKey;

    if (parsed.providerId === "cloudflare" && !parsed.accountId) {
      return Response.json(
        {
          ok: false,
          providerId: "cloudflare",
          status: "connection_error",
          latencyMs: 0,
          models: [],
          message: "Cloudflare Account ID is required to test Workers AI.",
          testedAt: new Date().toISOString(),
        },
        { status: 400, headers: NO_STORE },
      );
    }

    const result = await testProviderConnection({
      providerId: parsed.providerId,
      apiKey: parsed.apiKey,
      accountId: parsed.accountId,
      model: parsed.model,
    });

    return Response.json(result, {
      status: result.ok ? 200 : 200,
      headers: NO_STORE,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return Response.json(
        {
          ok: false,
          status: "invalid_key",
          latencyMs: 0,
          models: [],
          message: issue ? `${issue.path.join(".") || "input"}: ${issue.message}` : "Invalid connection details.",
          testedAt: new Date().toISOString(),
        },
        { status: 400, headers: NO_STORE },
      );
    }
    if (error instanceof SyntaxError) {
      return Response.json(
        {
          ok: false,
          status: "connection_error",
          latencyMs: 0,
          models: [],
          message: "Request body must be valid JSON.",
          testedAt: new Date().toISOString(),
        },
        { status: 400, headers: NO_STORE },
      );
    }
    const safeMsg = redactSecrets(
      error instanceof Error ? error.message : "Could not test provider connection.",
      rawKey ? [rawKey] : [],
    );
    return Response.json(
      {
        ok: false,
        status: "connection_error",
        latencyMs: 0,
        models: [],
        message: safeMsg,
        testedAt: new Date().toISOString(),
      },
      { status: 500, headers: NO_STORE },
    );
  }
}
