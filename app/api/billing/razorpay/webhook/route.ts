import { NextResponse } from "next/server";
import { isWalletAdminConfigured } from "@/lib/billing/firebase-admin-auth";
import {
  applyRazorpayWebhookEvent,
  isRazorpayWebhookConfigured,
  verifyRazorpayWebhookSignature,
} from "@/lib/billing/razorpay-provider";
import { WalletLedgerError } from "@/lib/billing/wallet-ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;
const MAX_WEBHOOK_BYTES = 256 * 1024;

/**
 * POST /api/billing/razorpay/webhook — confirms Razorpay `payment.captured` and
 * `order.paid` events using constant-time HMAC-SHA256 verification on the raw body.
 */
export async function POST(request: Request) {
  if (!isRazorpayWebhookConfigured()) {
    return NextResponse.json(
      { ok: false, error: { code: "not_configured", message: "Razorpay webhook secret is not configured." } },
      { status: 503, headers: NO_STORE },
    );
  }

  if (!isWalletAdminConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "not_configured",
          message: "Durable credit wallet is paused until Firebase service account environment variables are configured.",
        },
      },
      { status: 503, headers: NO_STORE },
    );
  }

  const signature = request.headers.get("x-razorpay-signature")?.trim() ?? "";
  if (!signature) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthorized", message: "Missing Razorpay signature header." } },
      { status: 401, headers: NO_STORE },
    );
  }

  const rawBody = await request.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    return NextResponse.json(
      { ok: false, error: { code: "payload_too_large", message: "Webhook payload too large." } },
      { status: 413, headers: NO_STORE },
    );
  }

  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthorized", message: "Invalid Razorpay webhook signature." } },
      { status: 401, headers: NO_STORE },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "Invalid JSON webhook payload." } },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const result = await applyRazorpayWebhookEvent(parsed);
    return NextResponse.json({ ok: true, ...result }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof WalletLedgerError) {
      const status =
        error.code === "wallet_not_configured"
          ? 503
          : error.code === "conflict" || error.code === "payment_replay_mismatch"
            ? 409
            : 400;
      return NextResponse.json(
        { ok: false, error: { code: error.code, message: error.message } },
        { status, headers: NO_STORE },
      );
    }
    throw error;
  }
}
