import "server-only";

import type Stripe from "stripe";
import { getStripe, getStripeSecretKeyStatus } from "./donations";
import { isPlanId, type PlanId } from "./plans";
import {
  CREDIT_PACK_MAP,
  PLAN_PRICING,
  isBillingCurrency,
  isBillingInterval,
  type BillingCurrency,
  type BillingInterval,
  type BillingSnapshot,
  type CreditPackId,
  type PaidPlanId,
} from "./catalog";
import { isWalletAdminConfigured } from "./firebase-admin-auth";
import { PaymentError, isBillingRuntimePaused, safeReturnUrl } from "./provider";
import {
  getPersistedCreditsSpent,
  getPersistedUsageSnapshot,
  recordPersistedCreditsSpent,
} from "./firestore-usage";
import type { VerifiedFirebaseUser } from "./auth";
import { isRazorpayConfigured } from "./razorpay-provider";
import { getPersistedUpiOverlay } from "./upi-server";
import { consumeAdRewardCredits, getPersistedAdRewardCredits } from "./ad-rewards-server";
import { consumeReferralCredits, getPersistedReferralCredits } from "./referrals-server";
import {
  getCreditWalletEngine,
  safeGetDurableEntitlement,
  safeGetPaidWalletBalance,
} from "./wallet-firestore";
import { WalletLedgerError } from "./wallet-ledger";

interface CachedCustomerBilling {
  customerId: string | null;
  plan: PlanId;
  status: BillingSnapshot["status"];
  interval: BillingInterval | null;
  currency: BillingCurrency | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  expiresAt: number;
}

const billingCache = new Map<string, CachedCustomerBilling>();
const BILLING_CACHE_TTL_MS = 30_000;

export function isStripeBillingConfigured(): boolean {
  const provider = process.env.PAYMENT_PROVIDER?.trim().toLowerCase();
  if (provider !== "stripe") return false;
  return getStripeSecretKeyStatus() === "valid";
}

function getStripeMisconfigMessage(): string {
  const status = getStripeSecretKeyStatus();
  if (status === "publishable_key") {
    return "STRIPE_SECRET_KEY is set to a publishable key (pk_...). Replace it with your Stripe secret key (sk_test_... or sk_live_...) in Secrets and restart.";
  }
  if (status === "invalid_format") {
    return "STRIPE_SECRET_KEY is invalid. Use your Stripe secret key (sk_test_... or sk_live_...) in Secrets and restart.";
  }
  return "Stripe billing is not configured yet. Add STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, and PAYMENT_PROVIDER=stripe to enable checkout.";
}

export function isStripeAuthOrKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const type = "type" in error && typeof error.type === "string" ? error.type : "";
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return (
    type === "StripeAuthenticationError" ||
    type === "StripePermissionError" ||
    /publishable api key|invalid api key|expired api key/i.test(message)
  );
}

function requireStripe(): Stripe {
  if (!isWalletAdminConfigured()) {
    throw new PaymentError(
      "not_configured",
      "Payment processing is paused until Firebase service account environment variables are configured for the durable credit wallet.",
    );
  }
  if (!isStripeBillingConfigured()) {
    throw new PaymentError("not_configured", getStripeMisconfigMessage());
  }
  const stripe = getStripe();
  if (!stripe) {
    throw new PaymentError("not_configured", getStripeMisconfigMessage());
  }
  return stripe;
}

export function invalidateBillingCache(uid: string): void {
  billingCache.delete(uid);
}

function escapeSearchValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function findStripeCustomerByUid(stripe: Stripe, uid: string): Promise<Stripe.Customer | null> {
  try {
    const found = await stripe.customers.search({
      query: `metadata['firebase_uid']:'${escapeSearchValue(uid)}'`,
      limit: 1,
    });
    const customer = found.data[0];
    if (customer && !customer.deleted) return customer;
  } catch {
    // Search API can briefly lag for freshly created customers; fall through cleanly.
  }
  return null;
}

export async function findOrCreateStripeCustomer(
  stripe: Stripe,
  user: VerifiedFirebaseUser,
): Promise<Stripe.Customer> {
  const existing = await findStripeCustomerByUid(stripe, user.uid);
  if (existing) return existing;

  return stripe.customers.create({
    email: user.email ?? undefined,
    name: user.displayName ?? undefined,
    metadata: {
      firebase_uid: user.uid,
    },
  });
}

function extractSubscriptionDetails(sub: Stripe.Subscription): {
  plan: PlanId;
  status: BillingSnapshot["status"];
  interval: BillingInterval | null;
  currency: BillingCurrency | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
} {
  const rawPlan = sub.metadata?.plan ?? "";
  const plan: PlanId = isPlanId(rawPlan) ? rawPlan : "free";
  const rawInterval = sub.metadata?.interval;
  const firstItem = sub.items.data[0];
  const recurringInterval = firstItem?.price?.recurring?.interval;
  const interval: BillingInterval | null = isBillingInterval(rawInterval)
    ? rawInterval
    : recurringInterval === "year"
      ? "yearly"
      : recurringInterval === "month"
        ? "monthly"
        : null;

  const rawCurrency = (sub.currency ?? firstItem?.price?.currency ?? "").toUpperCase();
  const currency: BillingCurrency | null = isBillingCurrency(rawCurrency) ? rawCurrency : null;

  const statusMap: Record<Stripe.Subscription.Status, BillingSnapshot["status"]> = {
    active: "active",
    trialing: "trialing",
    past_due: "past_due",
    canceled: "canceled",
    incomplete: "incomplete",
    incomplete_expired: "canceled",
    unpaid: "past_due",
    paused: "canceled",
  };
  const status = statusMap[sub.status] ?? "none";

  const itemPeriodEnd = firstItem?.current_period_end;
  const currentPeriodEnd =
    typeof itemPeriodEnd === "number" && Number.isFinite(itemPeriodEnd)
      ? new Date(itemPeriodEnd * 1000).toISOString()
      : null;

  return {
    plan: status === "active" || status === "trialing" ? plan : "free",
    status,
    interval,
    currency,
    currentPeriodEnd,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
  };
}

export async function getUserBillingSnapshot(
  user: VerifiedFirebaseUser | null,
  usageKey: string,
  idToken?: string | null,
): Promise<BillingSnapshot> {
  const stripeConfigured = isStripeBillingConfigured();
  const razorpayConfigured = isRazorpayConfigured();
  const walletConfigured = isWalletAdminConfigured();
  const paymentsPaused = isBillingRuntimePaused();

  const [upi, adCredits, referralCredits, upiCreditsSpent, paidCredits, durableEnt] =
    await Promise.all([
      getPersistedUpiOverlay(user, idToken),
      getPersistedAdRewardCredits(user, idToken),
      getPersistedReferralCredits(user, idToken),
      getPersistedCreditsSpent(user, idToken),
      user ? safeGetPaidWalletBalance(user.uid) : Promise.resolve(0),
      user ? safeGetDurableEntitlement(user.uid) : Promise.resolve(null),
    ]);
  const directUpiConfigured = upi.directUpiConfigured;
  const configured =
    (!paymentsPaused && (stripeConfigured || razorpayConfigured)) || directUpiConfigured;

  if (!user) {
    return {
      configured,
      stripeConfigured,
      razorpayConfigured,
      directUpiConfigured,
      walletConfigured,
      paymentsPaused,
      authenticated: false,
      plan: "free",
      status: "none",
      interval: null,
      currency: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      creditBalance: 0,
      paidCredits: 0,
      rewardCredits: 0,
      referralCredits: 0,
      upiCredits: 0,
      totalAvailableCredits: 0,
      hasPortalAccess: false,
      usage: await getPersistedUsageSnapshot(null, usageKey, "free", null),
    };
  }

  const durablePlanActive =
    (durableEnt?.status === "active" || durableEnt?.status === "trialing") &&
    durableEnt.plan !== "free";
  const upiPlanActive = upi.status === "active" && upi.plan !== "free";
  const remainingUpiCredits = Math.max(0, upi.approvedCredits - upiCreditsSpent);
  const totalAvailableCredits = paidCredits + remainingUpiCredits + adCredits + referralCredits;

  const creditBreakdown = {
    creditBalance: totalAvailableCredits,
    paidCredits,
    rewardCredits: adCredits,
    referralCredits,
    upiCredits: remainingUpiCredits,
    totalAvailableCredits,
  };

  if (!stripeConfigured || !walletConfigured) {
    const useUpiPlan = upiPlanActive;
    const plan: PlanId = useUpiPlan
      ? upi.plan
      : durablePlanActive && durableEnt
        ? durableEnt.plan
        : "free";
    return {
      configured,
      stripeConfigured,
      razorpayConfigured,
      directUpiConfigured,
      walletConfigured,
      paymentsPaused,
      authenticated: true,
      plan,
      status: useUpiPlan ? upi.status : durablePlanActive && durableEnt ? durableEnt.status : "none",
      interval: useUpiPlan
        ? upi.interval
        : durablePlanActive && durableEnt
          ? durableEnt.interval ?? null
          : null,
      currency: useUpiPlan
        ? upi.currency
        : durablePlanActive && durableEnt
          ? durableEnt.currency ?? null
          : null,
      currentPeriodEnd: useUpiPlan
        ? upi.currentPeriodEnd
        : durablePlanActive && durableEnt
          ? durableEnt.currentPeriodEnd ?? null
          : null,
      cancelAtPeriodEnd:
        useUpiPlan ? false : Boolean(durablePlanActive && durableEnt?.cancelAtPeriodEnd),
      ...creditBreakdown,
      hasPortalAccess: false,
      usage: await getPersistedUsageSnapshot(user, `uid:${user.uid}`, plan, idToken),
    };
  }

  const now = Date.now();
  const cached = billingCache.get(user.uid);
  if (cached && cached.expiresAt > now) {
    const useUpiPlan = upiPlanActive && cached.plan === "free";
    const useDurablePlan = !useUpiPlan && durablePlanActive && cached.plan === "free" && durableEnt;
    const mergedPlan: PlanId = useUpiPlan
      ? upi.plan
      : useDurablePlan
        ? durableEnt.plan
        : cached.plan;
    return {
      configured,
      stripeConfigured,
      razorpayConfigured,
      directUpiConfigured,
      walletConfigured,
      paymentsPaused,
      authenticated: true,
      plan: mergedPlan,
      status: useUpiPlan ? upi.status : useDurablePlan ? durableEnt.status : cached.status,
      interval: useUpiPlan
        ? upi.interval
        : useDurablePlan
          ? durableEnt.interval ?? null
          : cached.interval,
      currency: useUpiPlan
        ? upi.currency
        : useDurablePlan
          ? durableEnt.currency ?? null
          : cached.currency,
      currentPeriodEnd: useUpiPlan
        ? upi.currentPeriodEnd
        : useDurablePlan
          ? durableEnt.currentPeriodEnd ?? null
          : cached.currentPeriodEnd,
      cancelAtPeriodEnd:
        useUpiPlan
          ? false
          : useDurablePlan
            ? Boolean(durableEnt.cancelAtPeriodEnd)
            : cached.cancelAtPeriodEnd,
      ...creditBreakdown,
      hasPortalAccess: Boolean(cached.customerId),
      usage: await getPersistedUsageSnapshot(user, `uid:${user.uid}`, mergedPlan, idToken),
    };
  }

  let resolved: CachedCustomerBilling = {
    customerId: null,
    plan: "free",
    status: "none",
    interval: null,
    currency: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    expiresAt: now + BILLING_CACHE_TTL_MS,
  };

  try {
    const stripe = getStripe();
    if (stripe) {
      const customer = await findStripeCustomerByUid(stripe, user.uid);
      resolved.customerId = customer?.id ?? null;

      if (customer) {
        const subs = await stripe.subscriptions.list({
          customer: customer.id,
          status: "all",
          limit: 10,
        });
        const priorityOrder: Stripe.Subscription.Status[] = [
          "active",
          "trialing",
          "past_due",
          "incomplete",
          "unpaid",
          "paused",
          "canceled",
        ];
        const bestSub = [...subs.data].sort(
          (a, b) => priorityOrder.indexOf(a.status) - priorityOrder.indexOf(b.status),
        )[0];

        if (bestSub) {
          const details = extractSubscriptionDetails(bestSub);
          resolved = { ...resolved, ...details };
        }
      }
    }
  } catch (error) {
    console.warn(
      "[billing] could not load Stripe billing snapshot; falling back to durable entitlement:",
      error instanceof Error ? error.message : String(error),
    );
    const useUpiPlan = upiPlanActive;
    const fallbackPlan: PlanId = useUpiPlan
      ? upi.plan
      : durablePlanActive && durableEnt
        ? durableEnt.plan
        : "free";
    const stripeOk = !isStripeAuthOrKeyError(error);
    return {
      configured:
        (!paymentsPaused && (stripeOk || razorpayConfigured)) || directUpiConfigured,
      stripeConfigured: stripeOk,
      razorpayConfigured,
      directUpiConfigured,
      walletConfigured,
      paymentsPaused,
      authenticated: true,
      plan: fallbackPlan,
      status: useUpiPlan ? upi.status : durablePlanActive && durableEnt ? durableEnt.status : "none",
      interval: useUpiPlan
        ? upi.interval
        : durablePlanActive && durableEnt
          ? durableEnt.interval ?? null
          : null,
      currency: useUpiPlan
        ? upi.currency
        : durablePlanActive && durableEnt
          ? durableEnt.currency ?? null
          : null,
      currentPeriodEnd: useUpiPlan
        ? upi.currentPeriodEnd
        : durablePlanActive && durableEnt
          ? durableEnt.currentPeriodEnd ?? null
          : null,
      cancelAtPeriodEnd: false,
      ...creditBreakdown,
      hasPortalAccess: false,
      usage: await getPersistedUsageSnapshot(user, `uid:${user.uid}`, fallbackPlan, idToken),
    };
  }

  billingCache.set(user.uid, resolved);

  const useUpiPlan = upiPlanActive && resolved.plan === "free";
  const useDurablePlan = !useUpiPlan && durablePlanActive && resolved.plan === "free" && durableEnt;
  const mergedPlan: PlanId = useUpiPlan
    ? upi.plan
    : useDurablePlan
      ? durableEnt.plan
      : resolved.plan;
  return {
    configured,
    stripeConfigured,
    razorpayConfigured,
    directUpiConfigured,
    walletConfigured,
    paymentsPaused,
    authenticated: true,
    plan: mergedPlan,
    status: useUpiPlan ? upi.status : useDurablePlan ? durableEnt.status : resolved.status,
    interval: useUpiPlan
      ? upi.interval
      : useDurablePlan
        ? durableEnt.interval ?? null
        : resolved.interval,
    currency: useUpiPlan
      ? upi.currency
      : useDurablePlan
        ? durableEnt.currency ?? null
        : resolved.currency,
    currentPeriodEnd: useUpiPlan
      ? upi.currentPeriodEnd
      : useDurablePlan
        ? durableEnt.currentPeriodEnd ?? null
        : resolved.currentPeriodEnd,
    cancelAtPeriodEnd:
      useUpiPlan
        ? false
        : useDurablePlan
          ? Boolean(durableEnt.cancelAtPeriodEnd)
          : resolved.cancelAtPeriodEnd,
    ...creditBreakdown,
    hasPortalAccess: Boolean(resolved.customerId),
    usage: await getPersistedUsageSnapshot(user, `uid:${user.uid}`, mergedPlan, idToken),
  };
}

function appendQueryFlag(absoluteUrl: string, key: string, value: string): string {
  try {
    const url = new URL(absoluteUrl);
    url.searchParams.set(key, value);
    return url.toString();
  } catch {
    return absoluteUrl;
  }
}

export async function createSubscriptionCheckout(params: {
  user: VerifiedFirebaseUser;
  plan: PaidPlanId;
  interval: BillingInterval;
  currency: BillingCurrency;
  successPath?: string | null;
  cancelPath?: string | null;
}): Promise<{ url: string; id: string }> {
  const stripe = requireStripe();
  const price = PLAN_PRICING[params.plan][params.currency];
  const unitAmount = params.interval === "yearly" ? price.yearlyMinor : price.monthlyMinor;
  const planTitle = params.plan === "business" ? "Balu Tools Business" : "Balu Tools Pro";
  const intervalLabel = params.interval === "yearly" ? "year" : "month";

  const customer = await findOrCreateStripeCustomer(stripe, params.user);
  const successUrl = appendQueryFlag(
    safeReturnUrl(params.successPath ?? null, "/pricing?checkout=success"),
    "plan",
    params.plan,
  );
  const cancelUrl = safeReturnUrl(params.cancelPath ?? null, "/pricing?checkout=cancelled");

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customer.id,
    client_reference_id: params.user.uid,
    allow_promotion_codes: true,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: params.currency.toLowerCase(),
          unit_amount: unitAmount,
          recurring: { interval: intervalLabel },
          product_data: {
            name: `${planTitle} (${params.interval === "yearly" ? "Annual" : "Monthly"})`,
            description:
              params.plan === "business"
                ? "High-volume AI & batch limits, cloud history sync, and ad-free workspace."
                : "Higher file, batch & AI allowances, cloud history sync, and ad-free workspace.",
          },
        },
      },
    ],
    metadata: {
      kind: "subscription",
      firebase_uid: params.user.uid,
      plan: params.plan,
      interval: params.interval,
      currency: params.currency,
    },
    subscription_data: {
      metadata: {
        firebase_uid: params.user.uid,
        plan: params.plan,
        interval: params.interval,
        currency: params.currency,
      },
    },
    success_url: successUrl,
    cancel_url: cancelUrl,
  });

  if (!session.url) {
    throw new PaymentError("upstream_error", "Stripe did not return a checkout URL.");
  }

  await getCreditWalletEngine().createOrder({
    orderId: session.id,
    ownerId: params.user.uid,
    provider: "stripe",
    currency: params.currency,
    kind: "plan",
    plan: params.plan,
    interval: params.interval,
    description: `${planTitle} (${params.interval === "yearly" ? "Annual" : "Monthly"})`,
  });

  return { url: session.url, id: session.id };
}

export async function createCreditPackCheckout(params: {
  user: VerifiedFirebaseUser;
  packId: CreditPackId;
  currency: BillingCurrency;
  successPath?: string | null;
  cancelPath?: string | null;
}): Promise<{ url: string; id: string }> {
  const stripe = requireStripe();
  const pack = CREDIT_PACK_MAP[params.packId];
  const unitAmount = pack.priceMinor[params.currency];

  const customer = await findOrCreateStripeCustomer(stripe, params.user);
  const successUrl = appendQueryFlag(
    safeReturnUrl(params.successPath ?? null, "/pricing?credits=success"),
    "pack",
    params.packId,
  );
  const cancelUrl = safeReturnUrl(params.cancelPath ?? null, "/pricing?credits=cancelled");

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: customer.id,
    client_reference_id: params.user.uid,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: params.currency.toLowerCase(),
          unit_amount: unitAmount,
          product_data: {
            name: `Balu Tools — ${pack.name} (${pack.credits} AI credits)`,
            description: "Non-expiring AI credits for extra website, music, and image generations.",
          },
        },
      },
    ],
    metadata: {
      kind: "credits",
      firebase_uid: params.user.uid,
      pack_id: pack.id,
      credits: String(pack.credits),
      currency: params.currency,
    },
    payment_intent_data: {
      description: `Balu Tools ${pack.name} (${pack.credits} credits)`,
      statement_descriptor_suffix: "BALU CREDITS",
    },
    success_url: successUrl,
    cancel_url: cancelUrl,
  });

  if (!session.url) {
    throw new PaymentError("upstream_error", "Stripe did not return a checkout URL.");
  }

  await getCreditWalletEngine().createOrder({
    orderId: session.id,
    ownerId: params.user.uid,
    provider: "stripe",
    currency: params.currency,
    kind: "credits",
    packId: pack.id,
    description: `${pack.name} (${pack.credits} AI credits)`,
  });

  return { url: session.url, id: session.id };
}

export async function createCustomerPortalSession(params: {
  user: VerifiedFirebaseUser;
  returnPath?: string | null;
}): Promise<{ url: string }> {
  const stripe = requireStripe();
  const customer = await findStripeCustomerByUid(stripe, params.user.uid);
  if (!customer) {
    throw new PaymentError(
      "upstream_error",
      "No billing profile found yet. Start a subscription or credit pack purchase first.",
    );
  }

  const returnUrl = safeReturnUrl(params.returnPath ?? null, "/dashboard");
  const session = await stripe.billingPortal.sessions.create({
    customer: customer.id,
    return_url: returnUrl,
  });

  return { url: session.url };
}

/**
 * Deducts `amount` AI credits across pools in priority order:
 *   1. Rewarded-ad credits (Firestore)
 *   2. Referral credits (Firestore)
 *   3. Durable Firestore paid wallet (Stripe & Razorpay credit packs, atomic ledger)
 *   4. Approved Direct UPI credits (tracked via monotonic `usage.creditsSpent`)
 */
export async function consumeAiCredits(
  user: VerifiedFirebaseUser,
  amount: number,
  idToken?: string | null,
  options?: { idempotencyKey?: string; description?: string },
): Promise<number> {
  let remaining = Math.max(1, Math.min(20, Math.floor(amount)));
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  let totalSpent = 0;

  const spentAd = await consumeAdRewardCredits(user, remaining, idToken);
  totalSpent += spentAd;
  remaining -= spentAd;

  if (remaining > 0) {
    const spentReferral = await consumeReferralCredits(user, remaining, idToken);
    totalSpent += spentReferral;
    remaining -= spentReferral;
  }

  if (remaining > 0 && isWalletAdminConfigured()) {
    try {
      const result = await getCreditWalletEngine().spendPaidCredits({
        uid: user.uid,
        amount: remaining,
        idempotencyKey: options?.idempotencyKey,
        allowPartial: true,
        description: options?.description ?? "AI credit usage",
      });
      totalSpent += result.spent;
      remaining -= result.spent;
    } catch (error) {
      console.warn(
        "[wallet] failed to deduct paid wallet credits:",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (remaining > 0) {
    const [upi, spentSoFar] = await Promise.all([
      getPersistedUpiOverlay(user, idToken),
      getPersistedCreditsSpent(user, idToken),
    ]);
    const availableUpi = Math.max(0, upi.approvedCredits - spentSoFar);
    if (availableUpi > 0) {
      const toSpend = Math.min(availableUpi, remaining);
      const recorded = await recordPersistedCreditsSpent(user, toSpend, idToken);
      totalSpent += recorded;
      remaining -= recorded;
    }
  }

  if (totalSpent > 0) {
    invalidateBillingCache(user.uid);
  }
  return totalSpent;
}

export async function consumeOneAiCredit(
  user: VerifiedFirebaseUser,
  idToken?: string | null,
  options?: { idempotencyKey?: string; description?: string },
): Promise<boolean> {
  return (await consumeAiCredits(user, 1, idToken, options)) === 1;
}

export interface WebhookFulfillmentResult {
  verified: boolean;
  retryable?: boolean;
  type?: string;
  action?:
    | "donation"
    | "credits_granted"
    | "credits_duplicate"
    | "payment_failed"
    | "refunded"
    | "subscription_synced"
    | "ignored";
  detail?: string;
}

async function resolveStripeCustomerUid(
  stripe: Stripe,
  customerRef: string | Stripe.Customer | Stripe.DeletedCustomer | null | undefined,
  metadataUid?: string,
): Promise<string | null> {
  if (metadataUid && metadataUid.trim()) return metadataUid.trim();
  if (typeof customerRef !== "string") return null;
  const customer = await stripe.customers.retrieve(customerRef);
  if (!customer.deleted && customer.metadata?.firebase_uid) {
    return customer.metadata.firebase_uid.trim();
  }
  return null;
}

export async function fulfillStripeWebhook(
  rawBody: string | Buffer,
  signature: string | null,
): Promise<WebhookFulfillmentResult> {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!stripe || !secret || !signature) {
    return { verified: false };
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (error) {
    console.warn("[billing] webhook signature verification failed:", (error as Error).message);
    return { verified: false };
  }

  // Fail closed with HTTP 503 (retryable) until the durable Firestore wallet is configured.
  if (!isWalletAdminConfigured()) {
    return {
      verified: true,
      retryable: true,
      type: event.type,
      action: "ignored",
      detail: "wallet_not_configured",
    };
  }

  const engine = getCreditWalletEngine();

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    const kind = session.metadata?.kind;
    const uid = session.metadata?.firebase_uid || session.client_reference_id || "";
    const paymentId =
      typeof session.payment_intent === "string" ? session.payment_intent : session.id;
    const currencyRaw = (session.currency ?? session.metadata?.currency ?? "USD").toUpperCase();

    if (kind === "credits" && session.id && typeof session.amount_total === "number") {
      if (!isBillingCurrency(currencyRaw)) {
        return { verified: true, type: event.type, action: "ignored", detail: "unsupported_currency" };
      }
      try {
        const result = await engine.postVerifiedPayment({
          orderId: session.id,
          provider: "stripe",
          paymentId,
          expectedOwnerId: uid || undefined,
          amountMinor: session.amount_total,
          currency: currencyRaw,
          metadata: { source: "stripe_webhook", event: event.type },
        });
        if (result.order.ownerId) invalidateBillingCache(result.order.ownerId);
        return {
          verified: true,
          type: event.type,
          action: result.alreadyProcessed ? "credits_duplicate" : "credits_granted",
          detail: result.creditsAdded > 0 ? `+${result.creditsAdded} credits` : undefined,
        };
      } catch (error) {
        if (error instanceof WalletLedgerError && error.code === "conflict") {
          return { verified: true, retryable: true, type: event.type, action: "ignored" };
        }
        throw error;
      }
    }

    if (kind === "subscription" || session.mode === "subscription") {
      if (session.id && typeof session.amount_total === "number" && isBillingCurrency(currencyRaw)) {
        try {
          const result = await engine.postVerifiedPayment({
            orderId: session.id,
            provider: "stripe",
            paymentId,
            expectedOwnerId: uid || undefined,
            amountMinor: session.amount_total,
            currency: currencyRaw,
            metadata: { source: "stripe_webhook", event: event.type },
          });
          invalidateBillingCache(result.order.ownerId);
        } catch (error) {
          if (error instanceof WalletLedgerError && error.code === "conflict") {
            return { verified: true, retryable: true, type: event.type, action: "ignored" };
          }
          if (uid) invalidateBillingCache(uid);
        }
      } else if (uid) {
        invalidateBillingCache(uid);
      }
      return { verified: true, type: event.type, action: "subscription_synced" };
    }

    if (session.amount_total !== null && session.id) {
      return { verified: true, type: event.type, action: "donation" };
    }
  }

  if (event.type === "checkout.session.async_payment_failed") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.id) {
      await engine.markOrderFailed({
        orderId: session.id,
        provider: "stripe",
        reason: "async_payment_failed",
      });
    }
    return { verified: true, type: event.type, action: "payment_failed" };
  }

  if (event.type === "charge.refunded") {
    const charge = event.data.object as Stripe.Charge;
    const paymentId =
      typeof charge.payment_intent === "string" ? charge.payment_intent : charge.id;
    const currencyRaw = (charge.currency ?? "USD").toUpperCase();
    const refundObj = charge.refunds?.data?.[0];
    const refundId = refundObj?.id ?? `chref_${charge.id}_${charge.amount_refunded}`;

    if (paymentId) {
      try {
        const result = await engine.postRefundOrReversal({
          provider: "stripe",
          paymentId,
          refundId,
          amountMinor: charge.amount_refunded > 0 ? charge.amount_refunded : undefined,
          currency: isBillingCurrency(currencyRaw) ? currencyRaw : undefined,
          reason: refundObj?.reason ?? "charge_refunded",
          metadata: { source: "stripe_webhook", event: event.type },
        });
        invalidateBillingCache(result.order.ownerId);
        return { verified: true, type: event.type, action: "refunded" };
      } catch (error) {
        if (error instanceof WalletLedgerError && error.code === "order_not_found") {
          return { verified: true, type: event.type, action: "ignored" };
        }
        if (error instanceof WalletLedgerError && error.code === "conflict") {
          return { verified: true, retryable: true, type: event.type, action: "ignored" };
        }
        throw error;
      }
    }
  }

  if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const subscription = event.data.object as Stripe.Subscription;
    const uid = await resolveStripeCustomerUid(
      stripe,
      subscription.customer,
      subscription.metadata?.firebase_uid,
    );
    if (uid) {
      const details = extractSubscriptionDetails(subscription);
      await engine.syncPlanEntitlement({
        uid,
        plan: details.plan,
        status: details.status,
        interval: details.interval,
        currency: details.currency,
        currentPeriodEnd: details.currentPeriodEnd,
        cancelAtPeriodEnd: details.cancelAtPeriodEnd,
      });
      invalidateBillingCache(uid);
    }
    return { verified: true, type: event.type, action: "subscription_synced" };
  }

  if (event.type === "invoice.payment_succeeded" || event.type === "invoice.payment_failed") {
    const invoice = event.data.object as Stripe.Invoice;
    const uid = await resolveStripeCustomerUid(stripe, invoice.customer);
    if (uid) invalidateBillingCache(uid);
    return { verified: true, type: event.type, action: "subscription_synced" };
  }

  return { verified: true, type: event.type, action: "ignored" };
}
