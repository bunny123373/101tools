import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getAdminMode, isAdminRequest } from "@/lib/admin/auth";
import { getStripe, getStripeSecretKeyStatus } from "@/lib/billing/donations";
import { isStripeAuthOrKeyError, isStripeBillingConfigured } from "@/lib/billing/stripe-provider";
import { isBillingCurrency, type BillingCurrency } from "@/lib/billing/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

export type AdminPaymentKind = "subscription" | "credits" | "donation";

export interface AdminPaymentRow {
  id: string;
  createdAt: string;
  kind: AdminPaymentKind;
  amountMinor: number;
  currency: BillingCurrency;
  status: string;
  customerEmail: string | null;
  detail: string;
}

export interface CurrencyTotals {
  USD: number;
  INR: number;
}

function emptyCurrencyTotals(): CurrencyTotals {
  return { USD: 0, INR: 0 };
}

function classifySession(session: Stripe.Checkout.Session): AdminPaymentKind {
  const kind = session.metadata?.kind;
  if (kind === "credits") return "credits";
  if (kind === "subscription" || session.mode === "subscription") return "subscription";
  return "donation";
}

function describeSession(session: Stripe.Checkout.Session, kind: AdminPaymentKind): string {
  if (kind === "subscription") {
    const plan = session.metadata?.plan ?? "plan";
    const interval = session.metadata?.interval ?? "";
    return interval ? `${plan} (${interval})` : plan;
  }
  if (kind === "credits") {
    const credits = session.metadata?.credits;
    const pack = session.metadata?.pack_id ?? "pack";
    return credits ? `${pack} (+${credits} credits)` : pack;
  }
  return "One-time support";
}

export async function GET(request: Request) {
  const mode = getAdminMode();
  if (mode === "disabled") {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "not_configured",
          message:
            "Admin access is not configured. Set ADMIN_PASSWORD (or ADMIN_SECRET / AUTH_SECRET) and restart.",
        },
      },
      { status: 503, headers: NO_STORE },
    );
  }

  if (!(await isAdminRequest(request))) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthorized", message: "Sign in to continue." } },
      { status: 401, headers: NO_STORE },
    );
  }

  const keyStatus = getStripeSecretKeyStatus();
  if (!isStripeBillingConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        stripeConfigured: false,
        keyStatus,
        subscriptions: null,
        revenue: null,
        recentPayments: [],
      },
      { headers: NO_STORE },
    );
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json(
      {
        ok: true,
        stripeConfigured: false,
        keyStatus,
        subscriptions: null,
        revenue: null,
        recentPayments: [],
      },
      { headers: NO_STORE },
    );
  }

  try {
    const [subsResult, sessionsResult] = await Promise.all([
      stripe.subscriptions.list({
        status: "all",
        limit: 100,
        expand: ["data.items.data.price"],
      }),
      stripe.checkout.sessions.list({ limit: 50 }),
    ]);

    let active = 0;
    let trialing = 0;
    let pastDue = 0;
    let canceled = 0;
    const mrrMinor = emptyCurrencyTotals();

    for (const sub of subsResult.data) {
      if (sub.status === "active") active += 1;
      else if (sub.status === "trialing") trialing += 1;
      else if (sub.status === "past_due" || sub.status === "unpaid") pastDue += 1;
      else if (sub.status === "canceled" || sub.status === "incomplete_expired") canceled += 1;

      if (sub.status === "active" || sub.status === "trialing") {
        const rawCurrency = (sub.currency ?? "").toUpperCase();
        if (!isBillingCurrency(rawCurrency)) continue;
        for (const item of sub.items.data) {
          const unitAmount = item.price?.unit_amount ?? 0;
          const qty = item.quantity ?? 1;
          const interval = item.price?.recurring?.interval;
          const intervalCount = item.price?.recurring?.interval_count ?? 1;
          if (!Number.isFinite(unitAmount) || unitAmount <= 0) continue;
          const total = unitAmount * qty;
          let monthlyEquiv = total;
          if (interval === "year") {
            monthlyEquiv = Math.round(total / (12 * Math.max(1, intervalCount)));
          } else if (interval === "month") {
            monthlyEquiv = Math.round(total / Math.max(1, intervalCount));
          } else if (interval === "week") {
            monthlyEquiv = Math.round((total * 52) / (12 * Math.max(1, intervalCount)));
          }
          mrrMinor[rawCurrency] += monthlyEquiv;
        }
      }
    }

    const creditsRevenueMinor = emptyCurrencyTotals();
    const donationsRevenueMinor = emptyCurrencyTotals();
    const subscriptionCheckoutsMinor = emptyCurrencyTotals();
    const recentPayments: AdminPaymentRow[] = [];

    for (const session of sessionsResult.data) {
      if (session.payment_status !== "paid" && session.status !== "complete") continue;
      const rawCurrency = (session.currency ?? "").toUpperCase();
      if (!isBillingCurrency(rawCurrency)) continue;
      const amountMinor = typeof session.amount_total === "number" ? session.amount_total : 0;
      const kind = classifySession(session);

      if (kind === "credits") creditsRevenueMinor[rawCurrency] += amountMinor;
      else if (kind === "donation") donationsRevenueMinor[rawCurrency] += amountMinor;
      else subscriptionCheckoutsMinor[rawCurrency] += amountMinor;

      recentPayments.push({
        id: session.id,
        createdAt: new Date(session.created * 1000).toISOString(),
        kind,
        amountMinor,
        currency: rawCurrency,
        status: session.payment_status ?? session.status ?? "paid",
        customerEmail: session.customer_details?.email ?? session.customer_email ?? null,
        detail: describeSession(session, kind),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        stripeConfigured: true,
        keyStatus: "valid",
        subscriptions: {
          active,
          trialing,
          pastDue,
          canceled,
          mrrMinor,
          truncated: subsResult.has_more,
        },
        revenue: {
          creditsMinor: creditsRevenueMinor,
          donationsMinor: donationsRevenueMinor,
          subscriptionCheckoutsMinor,
          windowSize: sessionsResult.data.length,
          truncated: sessionsResult.has_more,
        },
        recentPayments,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (isStripeAuthOrKeyError(error)) {
      return NextResponse.json(
        {
          ok: true,
          stripeConfigured: false,
          keyStatus: "invalid_format",
          subscriptions: null,
          revenue: null,
          recentPayments: [],
        },
        { headers: NO_STORE },
      );
    }
    console.warn(
      "[admin/billing] failed to load Stripe metrics:",
      error instanceof Error ? error.message : String(error),
    );
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "upstream_error",
          message: "Could not load revenue metrics from Stripe right now.",
        },
      },
      { status: 502, headers: NO_STORE },
    );
  }
}
