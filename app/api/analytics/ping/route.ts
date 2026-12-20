import { z } from "zod";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { recordAnonymousToolOpen } from "@/lib/api/usage-counters";

export const runtime = "nodejs";

const pingSchema = z.object({
  toolId: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
});

/**
 * POST /api/analytics/ping — records an anonymous tool-open count when the
 * visitor explicitly opts into anonymous usage counters in Settings.
 * Accepts only a known registry `toolId`; never collects PII, prompts, or files.
 */
export const POST = withErrorHandling(async (request: Request) => {
  const limit = rateLimit(request, { bucket: "analytics", ...LIMITS.analytics });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many requests. Please wait a moment.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const body = await parseJson(request, pingSchema, { maxBytes: 2 * 1024 });
  if (!body.ok) return body.response;

  const accepted = recordAnonymousToolOpen(body.data.toolId);
  if (!accepted) {
    return apiError("not_found", "Unknown tool identifier.", {
      headers: rateLimitHeaders(limit),
    });
  }

  return apiOk(
    { recorded: true },
    {
      headers: {
        ...rateLimitHeaders(limit),
        "cache-control": "no-store",
      },
    },
  );
});
