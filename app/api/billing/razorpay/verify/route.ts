import { z } from "zod";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { verifyRequestUser } from "@/lib/billing/auth";
import { PaymentError } from "@/lib/billing/provider";
import { verifyAndRecordRazorpayPayment } from "@/lib/billing/razorpay-provider";
import { invalidateBillingCache } from "@/lib/billing/stripe-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const verifySchema = z.object({
  razorpay_order_id: z.string().trim().min(5).max(80).regex(/^order_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().trim().min(5).max(80).regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().trim().min(32).max(128).regex(/^[a-fA-F0-9]+$/),
});

export const POST = withErrorHandling(async (request: Request) => {
  const limited = rateLimit(request, { bucket: "billing:razorpay:verify", ...LIMITS.form });
  const headers = { ...rateLimitHeaders(limited), "cache-control": "no-store" };
  if (!limited.allowed) {
    return apiError("rate_limited", "Too many verification attempts. Try again shortly.", {
      headers,
    });
  }

  const user = await verifyRequestUser(request);
  if (!user) {
    return apiError("unauthorized", "Please sign in with Google to verify your payment.", {
      headers,
    });
  }

  const parsed = await parseJson(request, verifySchema, { maxBytes: 4 * 1024 });
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await verifyAndRecordRazorpayPayment({
      user,
      orderId: parsed.data.razorpay_order_id,
      paymentId: parsed.data.razorpay_payment_id,
      signature: parsed.data.razorpay_signature,
    });
    invalidateBillingCache(user.uid);
    return apiOk(
      {
        verified: true,
        paymentId: parsed.data.razorpay_payment_id,
        ...outcome,
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof PaymentError) {
      return apiError(
        error.code === "unauthorized"
          ? "unauthorized"
          : error.code === "not_configured"
            ? "not_configured"
            : "upstream_error",
        error.message,
        { headers },
      );
    }
    throw error;
  }
});
