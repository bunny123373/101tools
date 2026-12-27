import { apiOk, withErrorHandling } from "@/lib/api/respond";
import { fulfillStripeWebhook } from "@/lib/billing/stripe-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withErrorHandling(async (request: Request) => {
  const raw = Buffer.from(await request.arrayBuffer());
  const signature = request.headers.get("stripe-signature");

  const result = await fulfillStripeWebhook(raw, signature);

  if (!result.verified) {
    return apiOk({ received: false, reason: "signature verification failed" }, { status: 400 });
  }

  if (result.retryable) {
    return apiOk(
      { received: false, retryable: true, reason: result.detail ?? "temporary_unavailable" },
      { status: 503 },
    );
  }

  return apiOk({
    received: true,
    type: result.type,
    action: result.action,
  });
});