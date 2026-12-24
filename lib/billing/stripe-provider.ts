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
import { PaymentError, safeReturnUrl } from "./provider";
import { getPersistedUsageSnapshot } from "./firestore-usage";
import type { VerifiedFirebaseUser } from "./auth";
import { getRazorpayEntitlement, isRazorpayConfigured } from "./razorpay-provider";
import { getPersistedUpiOverlay } from "./upi-server";
import { consumeOneAdRewardCredit, getPersistedAdRewardCredits } from "./ad-rewards-server";
import { consumeOneReferralCredit, getPersistedReferralCredits } from "./referrals-server";

interface CachedCustomerBilling {
  customerId: string | null;
  plan: PlanId;
  status: BillingSnapshot["status"];
  interval: BillingInterval | null;
  currency: BillingCurrency | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  creditBalance: number;
  expiresAt: number;
}

const billingCache = new Map<string, CachedCustomerBilling>();
const BILLING_CACHE_TTL_MS = 30_000;
const MAX_PROCESSED_SESSIONS = 20;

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

function sanitizeMetadataInt(raw: string | undefined): number {
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function parseProcessedSessions(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 128);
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
      credit_balance: "0",
      processed_credit_sessions: "",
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
  const [upi, adCredits, referralCredits] = await Promise.all([
    getPersistedUpiOverlay(user, idToken),
    getPersistedAdRewardCredits(user, idToken),
    getPersistedReferralCredits(user, idToken),
  ]);
  const directUpiConfigured = upi.directUpiConfigured;
  const configured = stripeConfigured || razorpayConfigured || directUpiConfigured;

  if (!user) {
    return {
      configured,
      stripeConfigured,
      razorpayConfigured,
      directUpiConfigured,
      authenticated: false,
      plan: "free",
      status: "none",
      interval: null,
      currency: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      creditBalance: 0,
      hasPortalAccess: false,
      usage: await getPersistedUsageSnapshot(null, usageKey, "free", null),
    };
  }

  const rzp = getRazorpayEntitlement(user.uid);
  const rzpPlanActive = rzp?.status === "active" && rzp.plan !== "free";
  const rzpCredits = rzp?.creditBalance ?? 0;
  const upiPlanActive = upi.status === "active" && upi.plan !== "free";
  const extraCredits = rzpCredits + upi.approvedCredits + adCredits + referralCredits;

  if (!stripeConfigured) {
    const useUpiPlan = upiPlanActive;
    const plan: PlanId = useUpiPlan ? upi.plan : rzpPlanActive && rzp ? rzp.plan : "free";
    return {
      configured,
      stripeConfigured,
      razorpayConfigured,
      directUpiConfigured,
      authenticated: true,
      plan,
      status: useUpiPlan ? upi.status : rzpPlanActive ? "active" : "none",
      interval: useUpiPlan ? upi.interval : rzpPlanActive && rzp ? rzp.interval : null,
      currency: useUpiPlan ? upi.currency : rzpPlanActive && rzp ? rzp.currency : rzp?.currency ?? null,
      currentPeriodEnd: useUpiPlan
        ? upi.currentPeriodEnd
        : rzpPlanActive && rzp
          ? rzp.currentPeriodEnd
          : null,
      cancelAtPeriodEnd: false,
      creditBalance: extraCredits,
      hasPortalAccess: false,
      usage: await getPersistedUsageSnapshot(user, `uid:${user.uid}`, plan, idToken),
    };
  }

  const now = Date.now();
  const cached = billingCache.get(user.uid);
  if (cached && cached.expiresAt > now) {
    const useUpiPlan = upiPlanActive && cached.plan === "free";
    const useRzpPlan = !useUpiPlan && rzpPlanActive && cached.plan === "free" && rzp;
    const mergedPlan: PlanId = useUpiPlan ? upi.plan : useRzpPlan ? rzp.plan : cached.plan;
    return {
      configured,
      stripeConfigured,
      razorpayConfigured,
      directUpiConfigured,
      authenticated: true,
      plan: mergedPlan,
      status: useUpiPlan ? upi.status : useRzpPlan ? "active" : cached.status,
      interval: useUpiPlan ? upi.interval : useRzpPlan ? rzp.interval : cached.interval,
      currency: useUpiPlan ? upi.currency : useRzpPlan ? rzp.currency : cached.currency,
      currentPeriodEnd: useUpiPlan
        ? upi.currentPeriodEnd
        : useRzpPlan
          ? rzp.currentPeriodEnd
          : cached.currentPeriodEnd,
      cancelAtPeriodEnd: useUpiPlan || useRzpPlan ? false : cached.cancelAtPeriodEnd,
      creditBalance: cached.creditBalance + extraCredits,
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
    creditBalance: 0,
    expiresAt: now + BILLING_CACHE_TTL_MS,
  };

  try {
    const stripe = requireStripe();
    const customer = await findStripeCustomerByUid(stripe, user.uid);
    resolved.customerId = customer?.id ?? null;
    resolved.creditBalance = sanitizeMetadataInt(customer?.metadata?.credit_balance);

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
  } catch (error) {
    console.warn(
      "[billing] could not load Stripe billing snapshot; falling back to free tier:",
      error instanceof Error ? error.message : String(error),
    );
    const useUpiPlan = upiPlanActive;
    const fallbackPlan: PlanId = useUpiPlan ? upi.plan : rzpPlanActive && rzp ? rzp.plan : "free";
    const stripeOk = !isStripeAuthOrKeyError(error);
    return {
      configured: stripeOk || razorpayConfigured || directUpiConfigured,
      stripeConfigured: stripeOk,
      razorpayConfigured,
      directUpiConfigured,
      authenticated: true,
      plan: fallbackPlan,
      status: useUpiPlan ? upi.status : rzpPlanActive ? "active" : "none",
      interval: useUpiPlan ? upi.interval : rzpPlanActive && rzp ? rzp.interval : null,
      currency: useUpiPlan ? upi.currency : rzpPlanActive && rzp ? rzp.currency : rzp?.currency ?? null,
      currentPeriodEnd: useUpiPlan
        ? upi.currentPeriodEnd
        : rzpPlanActive && rzp
          ? rzp.currentPeriodEnd
          : null,
      cancelAtPeriodEnd: false,
      creditBalance: extraCredits,
      hasPortalAccess: false,
      usage: await getPersistedUsageSnapshot(user, `uid:${user.uid}`, fallbackPlan, idToken),
    };
  }

  billingCache.set(user.uid, resolved);

  const useUpiPlan = upiPlanActive && resolved.plan === "free";
  const useRzpPlan = !useUpiPlan && rzpPlanActive && resolved.plan === "free" && rzp;
  const mergedPlan: PlanId = useUpiPlan ? upi.plan : useRzpPlan ? rzp.plan : resolved.plan;
  return {
    configured,
    stripeConfigured,
    razorpayConfigured,
    directUpiConfigured,
    authenticated: true,
    plan: mergedPlan,
    status: useUpiPlan ? upi.status : useRzpPlan ? "active" : resolved.status,
    interval: useUpiPlan ? upi.interval : useRzpPlan ? rzp.interval : resolved.interval,
    currency: useUpiPlan ? upi.currency : useRzpPlan ? rzp.currency : resolved.currency,
    currentPeriodEnd: useUpiPlan
      ? upi.currentPeriodEnd
      : useRzpPlan
        ? rzp.currentPeriodEnd
        : resolved.currentPeriodEnd,
    cancelAtPeriodEnd: useUpiPlan || useRzpPlan ? false : resolved.cancelAtPeriodEnd,
    creditBalance: resolved.creditBalance + extraCredits,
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

export async function consumeOneAiCredit(
  user: VerifiedFirebaseUser,
  idToken?: string | null,
): Promise<boolean> {
  // Spend earned rewarded-ad credits first, then referral credits (both persisted in Firestore).
  const spentAdCredit = await consumeOneAdRewardCredit(user, idToken);
  if (spentAdCredit) {
    invalidateBillingCache(user.uid);
    return true;
  }

  const spentReferralCredit = await consumeOneReferralCredit(user, idToken);
  if (spentReferralCredit) {
    invalidateBillingCache(user.uid);
    return true;
  }

  if (!isStripeBillingConfigured()) return false;
  const stripe = getStripe();
  if (!stripe) return false;

  const customer = await findStripeCustomerByUid(stripe, user.uid);
  if (!customer) return false;

  const current = sanitizeMetadataInt(customer.metadata?.credit_balance);
  if (current <= 0) return false;

  await stripe.customers.update(customer.id, {
    metadata: {
      ...customer.metadata,
      credit_balance: String(current - 1),
    },
  });
  invalidateBillingCache(user.uid);
  return true;
}

export interface WebhookFulfillmentResult {
  verified: boolean;
  type?: string;
  action?: "donation" | "credits_granted" | "credits_duplicate" | "subscription_synced" | "ignored";
  detail?: string;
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

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    const kind = session.metadata?.kind;
    const uid = session.metadata?.firebase_uid || session.client_reference_id || "";

    if (kind === "credits" && session.id && session.customer && typeof session.customer === "string") {
      const creditsToAdd = sanitizeMetadataInt(session.metadata?.credits);
      if (creditsToAdd > 0 && creditsToAdd <= 100_000) {
        const customer = await stripe.customers.retrieve(session.customer);
        if (!customer.deleted) {
          const processed = parseProcessedSessions(customer.metadata?.processed_credit_sessions);
          if (processed.includes(session.id)) {
            return { verified: true, type: event.type, action: "credits_duplicate" };
          }
          const currentBalance = sanitizeMetadataInt(customer.metadata?.credit_balance);
          const nextProcessed = [...processed, session.id].slice(-MAX_PROCESSED_SESSIONS);
          await stripe.customers.update(customer.id, {
            metadata: {
              ...customer.metadata,
              credit_balance: String(currentBalance + creditsToAdd),
              processed_credit_sessions: nextProcessed.join(","),
            },
          });
          if (uid) invalidateBillingCache(uid);
          console.warn(
            `[billing] credits granted: +${creditsToAdd} uid=${uid || "unknown"} session=${session.id}`,
          );
          return {
            verified: true,
            type: event.type,
            action: "credits_granted",
            detail: `+${creditsToAdd} credits`,
          };
        }
      }
    }

    if (kind === "subscription" || session.mode === "subscription") {
      if (uid) invalidateBillingCache(uid);
      console.warn(`[billing] subscription checkout synced: ${event.type} session=${session.id}`);
      return { verified: true, type: event.type, action: "subscription_synced" };
    }

    if (session.amount_total !== null && session.id) {
      const amount = (session.amount_total / 100).toFixed(2);
      console.warn(
        `[billing] donation received: ${event.type} session=${session.id} ` +
          `${amount} ${(session.currency ?? "usd").toUpperCase()}`,
      );
      return { verified: true, type: event.type, action: "donation" };
    }
  }

  if (
    event.type === "customer.subscription.created" ||
    event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted"
  ) {
    const subscription = event.data.object as Stripe.Subscription;
    const uid = subscription.metadata?.firebase_uid;
    if (uid) {
      invalidateBillingCache(uid);
    } else if (typeof subscription.customer === "string") {
      const customer = await stripe.customers.retrieve(subscription.customer);
      if (!customer.deleted && customer.metadata?.firebase_uid) {
        invalidateBillingCache(customer.metadata.firebase_uid);
      }
    }
    return { verified: true, type: event.type, action: "subscription_synced" };
  }

  if (event.type === "invoice.payment_succeeded" || event.type === "invoice.payment_failed") {
    const invoice = event.data.object as Stripe.Invoice;
    if (typeof invoice.customer === "string") {
      const customer = await stripe.customers.retrieve(invoice.customer);
      if (!customer.deleted && customer.metadata?.firebase_uid) {
        invalidateBillingCache(customer.metadata.firebase_uid);
      }
    }
    return { verified: true, type: event.type, action: "subscription_synced" };
  }

  return { verified: true, type: event.type, action: "ignored" };
}
