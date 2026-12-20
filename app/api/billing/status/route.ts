import { apiError, apiOk, clientIp, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { verifyRequestUser } from "@/lib/billing/auth";
import { getUserBillingSnapshot } from "@/lib/billing/stripe-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

export const GET = withErrorHandling(async (request: Request) => {
  const limited = rateLimit(request, { bucket: "billing:status", ...LIMITS.read });
  const headers = { ...rateLimitHeaders(limited), ...NO_STORE };
  if (!limited.allowed) {
    return apiError("rate_limited", "Too many billing status requests. Please try again shortly.", {
      headers,
    });
  }

  const user = await verifyRequestUser(request);
  const usageKey = user ? `uid:${user.uid}` : `ip:${clientIp(request)}`;
  const snapshot = await getUserBillingSnapshot(user, usageKey);

  return apiOk(snapshot, { headers });
});
