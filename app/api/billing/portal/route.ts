import { z } from "zod";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { verifyRequestUser } from "@/lib/billing/auth";
import { PaymentError } from "@/lib/billing/provider";
import { createCustomerPortalSession, isStripeAuthOrKeyError } from "@/lib/billing/stripe-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const portalSchema = z.object({
  returnPath: z.string().trim().max(240).optional(),
});

export const POST = withErrorHandling(async (request: Request) => {
  const limited = rateLimit(request, { bucket: "billing:portal", ...LIMITS.form });
  const headers = { ...rateLimitHeaders(limited), "cache-control": "no-store" };
  if (!limited.allowed) {
    return apiError("rate_limited", "Too many billing portal requests. Please wait a minute and try again.", {
      headers,
    });
  }

  const user = await verifyRequestUser(request);
  if (!user) {
    return apiError("unauthorized", "Please sign in with Google to manage your billing.", {
      headers,
    });
  }

  const parsed = await parseJson(request, portalSchema, { maxBytes: 2 * 1024 });
  if (!parsed.ok) return parsed.response;

  try {
    const session = await createCustomerPortalSession({
      user,
      returnPath: parsed.data.returnPath,
    });
    return apiOk({ url: session.url }, { headers });
  } catch (error) {
    if (error instanceof PaymentError) {
      return apiError(error.code === "not_configured" ? "not_configured" : "upstream_error", error.message, {
        headers,
      });
    }
    if (isStripeAuthOrKeyError(error)) {
      return apiError(
        "not_configured",
        "Stripe secret key is misconfigured. Use a secret key (sk_test_... or sk_live_...), not a publishable key (pk_...).",
        { headers },
      );
    }
    throw error;
  }
});
