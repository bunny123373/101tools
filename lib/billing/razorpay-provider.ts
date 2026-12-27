import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  CREDIT_PACK_MAP,
  PLAN_PRICING,
  isBillingCurrency,
  type BillingCurrency,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "./catalog";
import { isWalletAdminConfigured } from "./firebase-admin-auth";
import { PaymentError } from "./provider";
import type { VerifiedFirebaseUser } from "./auth";
import type { PlanId } from "./plans";
import { getCreditWalletEngine } from "./wallet-firestore";
import { WalletLedgerError } from "./wallet-ledger";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

function readEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function safeEqualHex(expectedHex: string, candidateHex: string): boolean {
  if (!expectedHex || !candidateHex) return false;
  const bufA = Buffer.from(expectedHex.toLowerCase(), "utf8");
  const bufB = Buffer.from(candidateHex.toLowerCase(), "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function isRazorpayConfigured(): boolean {
  const keyId = readEnv("RAZORPAY_KEY_ID");
  const keySecret = readEnv("RAZORPAY_KEY_SECRET");
  return (keyId.startsWith("rzp_test_") || keyId.startsWith("rzp_live_")) && keySecret.length >= 8;
}

export function isRazorpayWebhookConfigured(): boolean {
  return readEnv("RAZORPAY_WEBHOOK_SECRET").length >= 8;
}

export function getRazorpayPublicKeyId(): string | null {
  if (!isRazorpayConfigured()) return null;
  return readEnv("RAZORPAY_KEY_ID");
}

function requireWalletReady(): void {
  if (!isWalletAdminConfigured()) {
    throw new PaymentError(
      "not_configured",
      "Payment processing is paused until Firebase service account environment variables are configured for the durable credit wallet.",
    );
  }
}

function requireRazorpayAuthHeader(): { keyId: string; authHeader: string } {
  requireWalletReady();
  if (!isRazorpayConfigured()) {
    throw new PaymentError(
      "not_configured",
      "Razorpay is not configured yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Secrets and restart.",
    );
  }
  const keyId = readEnv("RAZORPAY_KEY_ID");
  const keySecret = readEnv("RAZORPAY_KEY_SECRET");
  const encoded = Buffer.from(`${keyId}:${keySecret}`, "utf8").toString("base64");
  return { keyId, authHeader: `Basic ${encoded}` };
}

export type RazorpayOrderRequest =
  | {
      kind: "plan";
      plan: PaidPlanId;
      interval: BillingInterval;
      currency: BillingCurrency;
    }
  | {
      kind: "credits";
      packId: CreditPackId;
      currency: BillingCurrency;
    };

export interface RazorpayOrderResult {
  orderId: string;
  amount: number;
  currency: BillingCurrency;
  keyId: string;
  name: string;
  description: string;
}

interface RazorpayOrderResponse {
  id?: string;
  amount?: number;
  currency?: string;
  notes?: Record<string, string>;
}

interface RazorpayPaymentResponse {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  method?: string;
  error_description?: string;
  error_code?: string;
}

interface RazorpayRefundResponse {
  id?: string;
  payment_id?: string;
  amount?: number;
  currency?: string;
  notes?: Record<string, string>;
}

export async function createRazorpayOrder(
  user: VerifiedFirebaseUser,
  request: RazorpayOrderRequest,
): Promise<RazorpayOrderResult> {
  const { keyId, authHeader } = requireRazorpayAuthHeader();

  let amount = 0;
  let description = "";
  const notes: Record<string, string> = {
    firebase_uid: user.uid,
    currency: request.currency,
  };

  if (request.kind === "plan") {
    const price = PLAN_PRICING[request.plan][request.currency];
    amount = request.interval === "yearly" ? price.yearlyMinor : price.monthlyMinor;
    const planLabel = request.plan === "business" ? "Business" : "Pro";
    const intervalLabel = request.interval === "yearly" ? "Yearly" : "Monthly";
    description = `Balu Tools ${planLabel} (${intervalLabel})`;
    notes.kind = "plan";
    notes.plan = request.plan;
    notes.interval = request.interval;
  } else {
    const pack = CREDIT_PACK_MAP[request.packId];
    amount = pack.priceMinor[request.currency];
    description = `${pack.name} (${pack.credits} AI credits)`;
    notes.kind = "credits";
    notes.pack_id = pack.id;
    notes.credits = String(pack.credits);
  }

  // Receipt max length in Razorpay is 40 chars.
  const receipt = `bt_${Date.now().toString(36)}_${user.uid.slice(0, 12)}`.slice(0, 40);

  const response = await fetch(`${RAZORPAY_API_BASE}/orders`, {
    method: "POST",
    headers: {
      authorization: authHeader,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      amount,
      currency: request.currency,
      receipt,
      notes,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    console.error(`[razorpay] create order failed with HTTP ${response.status}`);
    if (response.status === 401) {
      throw new PaymentError(
        "not_configured",
        "Razorpay rejected your API credentials. Verify RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
      );
    }
    throw new PaymentError("upstream_error", "Could not create a Razorpay order right now.");
  }

  const data = (await response.json()) as RazorpayOrderResponse;
  if (!data.id || typeof data.amount !== "number") {
    throw new PaymentError("upstream_error", "Razorpay returned an incomplete order response.");
  }

  // Persist authoritative server-priced order before handing the orderId to the client.
  const engine = getCreditWalletEngine();
  await engine.createOrder({
    orderId: data.id,
    ownerId: user.uid,
    provider: "razorpay",
    currency: request.currency,
    kind: request.kind,
    ...(request.kind === "credits"
      ? { packId: request.packId }
      : { plan: request.plan, interval: request.interval }),
    description,
  });

  return {
    orderId: data.id,
    amount: data.amount,
    currency: request.currency,
    keyId,
    name: "Balu Tools",
    description,
  };
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  const secret = readEnv("RAZORPAY_KEY_SECRET");
  if (!secret || !params.orderId || !params.paymentId || !params.signature) return false;
  const expected = createHmac("sha256", secret)
    .update(`${params.orderId}|${params.paymentId}`, "utf8")
    .digest("hex");
  return safeEqualHex(expected, params.signature);
}

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string): boolean {
  const secret = readEnv("RAZORPAY_WEBHOOK_SECRET");
  if (!secret || !rawBody || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return safeEqualHex(expected, signature);
}

export interface RecordedRazorpayOutcome {
  alreadyProcessed: boolean;
  kind: "plan" | "credits";
  plan?: PlanId;
  creditsAdded?: number;
  method?: string;
}

async function fetchRazorpayJson<T>(path: string, authHeader: string): Promise<T> {
  const response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
    method: "GET",
    headers: { authorization: authHeader },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error(`[razorpay] GET ${path} failed with HTTP ${response.status}`);
    throw new PaymentError("upstream_error", "Could not verify payment status with Razorpay.");
  }
  return (await response.json()) as T;
}

function mapWalletError(error: unknown): never {
  if (error instanceof WalletLedgerError) {
    if (error.code === "wallet_not_configured") {
      throw new PaymentError("not_configured", error.message);
    }
    if (error.code === "owner_mismatch" || error.code === "payment_replay_mismatch") {
      throw new PaymentError("unauthorized", error.message);
    }
    throw new PaymentError("upstream_error", error.message);
  }
  throw error;
}

/**
 * Verifies the client checkout signature, fetches both the Order and Payment
 * directly from Razorpay's API to confirm ownership, amount, currency, and
 * status, and commits the verified payment atomically into Firestore.
 */
export async function verifyAndRecordRazorpayPayment(params: {
  user: VerifiedFirebaseUser;
  orderId: string;
  paymentId: string;
  signature: string;
}): Promise<RecordedRazorpayOutcome> {
  const { authHeader } = requireRazorpayAuthHeader();

  if (
    !verifyRazorpayPaymentSignature({
      orderId: params.orderId,
      paymentId: params.paymentId,
      signature: params.signature,
    })
  ) {
    throw new PaymentError("unauthorized", "Payment signature verification failed.");
  }

  const [order, payment] = await Promise.all([
    fetchRazorpayJson<RazorpayOrderResponse>(
      `/orders/${encodeURIComponent(params.orderId)}`,
      authHeader,
    ),
    fetchRazorpayJson<RazorpayPaymentResponse>(
      `/payments/${encodeURIComponent(params.paymentId)}`,
      authHeader,
    ),
  ]);

  const notes = order.notes ?? {};
  if (!notes.firebase_uid || notes.firebase_uid !== params.user.uid) {
    throw new PaymentError("unauthorized", "Payment does not belong to the signed-in account.");
  }
  if (payment.order_id !== params.orderId) {
    throw new PaymentError("unauthorized", "Payment does not match the specified order.");
  }
  if (payment.amount !== order.amount || payment.currency !== order.currency) {
    throw new PaymentError("upstream_error", "Payment amount or currency mismatch.");
  }
  if (payment.status !== "captured" && payment.status !== "authorized") {
    throw new PaymentError(
      "upstream_error",
      `Payment is not complete yet (status: ${payment.status ?? "unknown"}).`,
    );
  }

  const currencyRaw = (payment.currency ?? order.currency ?? "INR").toUpperCase();
  if (!isBillingCurrency(currencyRaw) || typeof payment.amount !== "number") {
    throw new PaymentError("upstream_error", "Unsupported payment currency or missing amount.");
  }

  try {
    const result = await getCreditWalletEngine().postVerifiedPayment({
      orderId: params.orderId,
      provider: "razorpay",
      paymentId: params.paymentId,
      expectedOwnerId: params.user.uid,
      amountMinor: payment.amount,
      currency: currencyRaw,
      method: payment.method,
      metadata: { source: "razorpay_verify" },
    });

    return {
      alreadyProcessed: result.alreadyProcessed,
      kind: result.order.kind,
      plan: result.order.kind === "plan" ? result.order.plan : undefined,
      creditsAdded: result.creditsAdded > 0 ? result.creditsAdded : undefined,
      method: payment.method,
    };
  } catch (error) {
    mapWalletError(error);
  }
}

export interface RazorpayWebhookOutcome {
  handled: boolean;
  action?: "credited" | "plan_activated" | "duplicate" | "failed" | "refunded" | "ignored";
  paymentId?: string;
  orderId?: string;
}

/**
 * Handles verified Razorpay webhook payloads (`payment.captured`, `order.paid`,
 * `payment.failed`, `refund.processed`, `payment.refunded`) atomically inside
 * the durable Firestore wallet and ledger.
 */
export async function applyRazorpayWebhookEvent(payload: unknown): Promise<RazorpayWebhookOutcome> {
  if (!payload || typeof payload !== "object") return { handled: false, action: "ignored" };
  const body = payload as {
    event?: string;
    payload?: {
      payment?: { entity?: RazorpayPaymentResponse & { notes?: Record<string, string> } };
      order?: { entity?: RazorpayOrderResponse };
      refund?: { entity?: RazorpayRefundResponse };
    };
  };

  const event = body.event;
  const payment = body.payload?.payment?.entity;
  const order = body.payload?.order?.entity;
  const refund = body.payload?.refund?.entity;
  const engine = getCreditWalletEngine();

  if (event === "payment.captured" || event === "order.paid") {
    const paymentId = payment?.id;
    const orderId = payment?.order_id ?? order?.id;
    const amountMinor = payment?.amount ?? order?.amount;
    const currencyRaw = (payment?.currency ?? order?.currency ?? "").toUpperCase();

    if (!paymentId || !orderId || typeof amountMinor !== "number" || !isBillingCurrency(currencyRaw)) {
      return { handled: false, action: "ignored" };
    }

    const result = await engine.postVerifiedPayment({
      orderId,
      provider: "razorpay",
      paymentId,
      amountMinor,
      currency: currencyRaw,
      method: payment?.method,
      metadata: { source: "razorpay_webhook", event },
    });

    return {
      handled: true,
      action: result.alreadyProcessed
        ? "duplicate"
        : result.order.kind === "credits"
          ? "credited"
          : "plan_activated",
      paymentId,
      orderId,
    };
  }

  if (event === "payment.failed") {
    const orderId = payment?.order_id ?? order?.id;
    if (!orderId) return { handled: false, action: "ignored" };
    await engine.markOrderFailed({
      orderId,
      provider: "razorpay",
      reason: payment?.error_code ?? payment?.error_description ?? "payment_failed",
    });
    return { handled: true, action: "failed", paymentId: payment?.id, orderId };
  }

  if (event === "refund.processed" || event === "payment.refunded") {
    const paymentId = refund?.payment_id ?? payment?.id;
    const refundId = refund?.id ?? (paymentId ? `auto_${paymentId}` : "");
    const orderId = payment?.order_id ?? order?.id;
    const currencyRaw = (refund?.currency ?? payment?.currency ?? "INR").toUpperCase();
    if (!refundId || (!orderId && !paymentId)) {
      return { handled: false, action: "ignored" };
    }

    const result = await engine.postRefundOrReversal({
      orderId,
      provider: "razorpay",
      paymentId,
      refundId,
      amountMinor: refund?.amount,
      currency: isBillingCurrency(currencyRaw) ? currencyRaw : undefined,
      reason: event,
      metadata: { source: "razorpay_webhook", event },
    });

    return {
      handled: true,
      action: result.alreadyProcessed ? "duplicate" : "refunded",
      paymentId,
      orderId: result.order.orderId,
    };
  }

  return { handled: false, action: "ignored" };
}
