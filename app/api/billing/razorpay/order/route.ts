import { z } from "zod";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { verifyRequestUser } from "@/lib/billing/auth";
import { PaymentError, isPaymentGatewaysPaused } from "@/lib/billing/provider";
import { createRazorpayOrder } from "@/lib/billing/razorpay-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const orderSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("plan"),
    plan: z.enum(["pro", "business"]),
    interval: z.enum(["monthly", "yearly"]),
    currency: z.enum(["INR", "USD"]),
  }),
  z.object({
    kind: z.literal("credits"),
    packId: z.enum(["starter", "creator", "studio"]),
    currency: z.enum(["INR", "USD"]),
  }),
]);

export const POST = withErrorHandling(async (request: Request) => {
  const limited = rateLimit(request, { bucket: "billing:razorpay:order", ...LIMITS.form });
  const headers = { ...rateLimitHeaders(limited), "cache-control": "no-store" };
  if (!limited.allowed) {
    return apiError("rate_limited", "Too many order attempts. Please wait a minute and try again.", {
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
    return apiError("unauthorized", "Please sign in with Google before paying with Razorpay UPI.", {
      headers,
    });
  }

  const parsed = await parseJson(request, orderSchema, { maxBytes: 4 * 1024 });
  if (!parsed.ok) return parsed.response;

  try {
    const order = await createRazorpayOrder(user, parsed.data);
    return apiOk(
      {
        ...order,
        prefill: {
          email: user.email ?? undefined,
        },
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof PaymentError) {
      return apiError(
        error.code === "not_configured" ? "not_configured" : "upstream_error",
        error.message,
        { headers },
      );
    }
    throw error;
  }
});
