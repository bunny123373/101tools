import { z } from "zod";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { verifyRequestUser } from "@/lib/billing/auth";
import { PaymentError, isPaymentGatewaysPaused } from "@/lib/billing/provider";
import { createSubscriptionCheckout, isStripeAuthOrKeyError } from "@/lib/billing/stripe-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const checkoutSchema = z.object({
  plan: z.enum(["pro", "business"]),
  interval: z.enum(["monthly", "yearly"]),
  currency: z.enum(["USD", "INR"]),
  successPath: z.string().trim().max(240).optional(),
  cancelPath: z.string().trim().max(240).optional(),
});

export const POST = withErrorHandling(async (request: Request) => {
  const limited = rateLimit(request, { bucket: "billing:checkout", ...LIMITS.form });
  const headers = { ...rateLimitHeaders(limited), "cache-control": "no-store" };
  if (!limited.allowed) {
    return apiError("rate_limited", "Too many checkout attempts. Please wait a minute and try again.", {
      headers,
    });
  }

  if (isPaymentGatewaysPaused()) {
    return apiError(
      "not_configured",
      "Payment gateways are currently paused while the site runs in free ad-supported mode.",
      { headers },
    );
  }

  const user = await verifyRequestUser(request);
  if (!user) {
    return apiError("unauthorized", "Please sign in with Google before starting a subscription.", {
      headers,
    });
  }

  const parsed = await parseJson(request, checkoutSchema, { maxBytes: 4 * 1024 });
  if (!parsed.ok) return parsed.response;

  try {
    const session = await createSubscriptionCheckout({
      user,
      plan: parsed.data.plan,
      interval: parsed.data.interval,
      currency: parsed.data.currency,
      successPath: parsed.data.successPath,
      cancelPath: parsed.data.cancelPath,
    });
    return apiOk({ url: session.url, sessionId: session.id }, { headers });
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
