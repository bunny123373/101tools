import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  CREDIT_PACK_MAP,
  PLAN_PRICING,
  isBillingCurrency,
  isBillingInterval,
  isCreditPackId,
  isPaidPlanId,
  type BillingCurrency,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "./catalog";
import { PaymentError } from "./provider";
import type { VerifiedFirebaseUser } from "./auth";
import type { PlanId } from "./plans";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

export interface RazorpayEntitlementRecord {
  plan: PlanId;
  status: "none" | "active";
  interval: BillingInterval | null;
  currency: BillingCurrency | null;
  currentPeriodEnd: string | null;
  creditBalance: number;
  lastPaymentId: string | null;
}

const globalForRazorpay = globalThis as typeof globalThis & {
  __baluRazorpayEntitlements?: Map<string, RazorpayEntitlementRecord>;
  __baluRazorpayProcessedPayments?: Set<string>;
};

function entitlementStore(): Map<string, RazorpayEntitlementRecord> {
  if (!globalForRazorpay.__baluRazorpayEntitlements) {
    globalForRazorpay.__baluRazorpayEntitlements = new Map();
  }
  return globalForRazorpay.__baluRazorpayEntitlements;
}

function processedPayments(): Set<string> {
  if (!globalForRazorpay.__baluRazorpayProcessedPayments) {
    globalForRazorpay.__baluRazorpayProcessedPayments = new Set();
  }
  return globalForRazorpay.__baluRazorpayProcessedPayments;
}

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

function requireRazorpayAuthHeader(): { keyId: string; authHeader: string } {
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

export function getRazorpayEntitlement(uid: string): RazorpayEntitlementRecord | null {
  const record = entitlementStore().get(uid);
  if (!record) return null;
  if (
    record.status === "active" &&
    record.currentPeriodEnd &&
    Date.parse(record.currentPeriodEnd) <= Date.now()
  ) {
    return {
      ...record,
      plan: "free",
      status: "none",
      interval: null,
      currentPeriodEnd: null,
    };
  }
  return record;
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

function applyVerifiedOrderNotes(params: {
  uid: string;
  paymentId: string;
  notes: Record<string, string>;
  method?: string;
}): RecordedRazorpayOutcome {
  const seen = processedPayments();
  const kind: "plan" | "credits" = params.notes.kind === "credits" ? "credits" : "plan";

  if (seen.has(params.paymentId)) {
    return {
      alreadyProcessed: true,
      kind,
      plan: kind === "plan" && isPaidPlanId(params.notes.plan) ? params.notes.plan : undefined,
      method: params.method,
    };
  }

  const store = entitlementStore();
  const existing: RazorpayEntitlementRecord = store.get(params.uid) ?? {
    plan: "free",
    status: "none",
    interval: null,
    currency: null,
    currentPeriodEnd: null,
    creditBalance: 0,
    lastPaymentId: null,
  };

  const currency: BillingCurrency = isBillingCurrency(params.notes.currency)
    ? params.notes.currency
    : "INR";

  if (kind === "credits") {
    const packId = isCreditPackId(params.notes.pack_id) ? params.notes.pack_id : null;
    const creditsAdded = packId ? CREDIT_PACK_MAP[packId].credits : 0;
    if (creditsAdded <= 0) {
      throw new PaymentError("upstream_error", "Could not resolve credit pack for this payment.");
    }
    store.set(params.uid, {
      ...existing,
      creditBalance: existing.creditBalance + creditsAdded,
      currency,
      lastPaymentId: params.paymentId,
    });
    seen.add(params.paymentId);
    return { alreadyProcessed: false, kind: "credits", creditsAdded, method: params.method };
  }

  const plan = isPaidPlanId(params.notes.plan) ? params.notes.plan : null;
  const interval: BillingInterval = isBillingInterval(params.notes.interval)
    ? params.notes.interval
    : "monthly";
  if (!plan) {
    throw new PaymentError("upstream_error", "Could not resolve subscription plan for this payment.");
  }

  const durationDays = interval === "yearly" ? 365 : 30;
  const baseMs =
    existing.status === "active" &&
    existing.currentPeriodEnd &&
    Date.parse(existing.currentPeriodEnd) > Date.now()
      ? Date.parse(existing.currentPeriodEnd)
      : Date.now();
  const currentPeriodEnd = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();

  store.set(params.uid, {
    ...existing,
    plan,
    status: "active",
    interval,
    currency,
    currentPeriodEnd,
    lastPaymentId: params.paymentId,
  });
  seen.add(params.paymentId);
  return { alreadyProcessed: false, kind: "plan", plan, method: params.method };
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

/**
 * Verifies the client checkout signature, fetches both the Order and Payment
 * directly from Razorpay's API to confirm ownership, amount, and status, and
 * records the verified entitlement idempotently.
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

  return applyVerifiedOrderNotes({
    uid: params.user.uid,
    paymentId: params.paymentId,
    notes,
    method: payment.method,
  });
}

/** Handles verified Razorpay webhook payloads (`payment.captured`, `order.paid`). */
export function applyRazorpayWebhookEvent(payload: unknown): {
  handled: boolean;
  paymentId?: string;
} {
  if (!payload || typeof payload !== "object") return { handled: false };
  const body = payload as {
    event?: string;
    payload?: {
      payment?: { entity?: RazorpayPaymentResponse & { notes?: Record<string, string> } };
      order?: { entity?: RazorpayOrderResponse };
    };
  };

  if (body.event !== "payment.captured" && body.event !== "order.paid") {
    return { handled: false };
  }

  const payment = body.payload?.payment?.entity;
  const order = body.payload?.order?.entity;
  const paymentId = payment?.id;
  const notes = order?.notes ?? payment?.notes ?? {};
  const uid = notes.firebase_uid;

  if (!paymentId || !uid || typeof uid !== "string") {
    return { handled: false };
  }

  applyVerifiedOrderNotes({
    uid,
    paymentId,
    notes,
    method: payment?.method,
  });
  return { handled: true, paymentId };
}
