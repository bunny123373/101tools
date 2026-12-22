"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Check,
  Clock,
  Coins,
  ExternalLink,
  Heart,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Callout, PageCta, Prose } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { PLANS, getEntitlements, type Plan } from "@/lib/billing/plans";
import {
  COMPARISON_ROWS,
  CREDIT_PACKS,
  PLAN_PRICING,
  formatMoney,
  type BillingCurrency,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "@/lib/billing/catalog";
import { PLATFORM_STATS, TOOL_COUNT } from "@/lib/tools/registry";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { isTrustedStripeRedirect, useBilling } from "./useBilling";

export interface PricingViewProps {
  initialConfigured: boolean;
}

export function PricingView({ initialConfigured }: PricingViewProps) {
  const searchParams = useSearchParams();
  const { user, signIn, signingIn } = useAuth();
  const { snapshot, currency, setCurrency, refresh, getIdToken } = useBilling();

  const [interval, setInterval] = React.useState<BillingInterval>("yearly");
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const configured = snapshot ? snapshot.configured : initialConfigured;
  const activePlan = snapshot?.plan ?? "free";
  const checkoutState = searchParams.get("checkout");
  const creditsState = searchParams.get("credits");
  const returnedPlan = searchParams.get("plan");
  const returnedPack = searchParams.get("pack");

  React.useEffect(() => {
    if (checkoutState === "success" || creditsState === "success") {
      void refresh();
    }
  }, [checkoutState, creditsState, refresh]);

  const startSubscriptionCheckout = async (planId: PaidPlanId) => {
    setActionError(null);
    if (!configured) {
      toast.info(
        "Stripe is not connected yet",
        "Set PAYMENT_PROVIDER=stripe, STRIPE_SECRET_KEY, and STRIPE_WEBHOOK_SECRET to enable live checkout.",
      );
      return;
    }

    let token = await getIdToken();
    if (!token) {
      const signed = await signIn();
      if (!signed) return;
      token = await signed.user.getIdToken().catch(() => null);
      if (!token) {
        setActionError("Could not verify your sign-in session. Please try again.");
        return;
      }
    }

    setBusyKey(`plan:${planId}`);
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          plan: planId,
          interval,
          currency,
          successPath: "/pricing?checkout=success",
          cancelPath: "/pricing?checkout=cancelled",
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!response.ok || !data || !data.ok || !data.url) {
        setActionError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not start checkout (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setActionError("Checkout returned an unexpected redirect destination.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setActionError("Network error while creating Stripe Checkout session.");
    } finally {
      setBusyKey(null);
    }
  };

  const startCreditCheckout = async (packId: CreditPackId) => {
    setActionError(null);
    if (!configured) {
      toast.info(
        "Stripe is not connected yet",
        "Set PAYMENT_PROVIDER=stripe, STRIPE_SECRET_KEY, and STRIPE_WEBHOOK_SECRET to enable credit packs.",
      );
      return;
    }

    let token = await getIdToken();
    if (!token) {
      const signed = await signIn();
      if (!signed) return;
      token = await signed.user.getIdToken().catch(() => null);
      if (!token) {
        setActionError("Could not verify your sign-in session. Please try again.");
        return;
      }
    }

    setBusyKey(`pack:${packId}`);
    try {
      const response = await fetch("/api/billing/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          packId,
          currency,
          successPath: "/pricing?credits=success",
          cancelPath: "/pricing?credits=cancelled",
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!response.ok || !data || !data.ok || !data.url) {
        setActionError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not start credit pack checkout (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setActionError("Checkout returned an unexpected redirect destination.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setActionError("Network error while creating credit pack checkout.");
    } finally {
      setBusyKey(null);
    }
  };

  const openBillingPortal = async () => {
    setActionError(null);
    const token = await getIdToken();
    if (!token) {
      await signIn();
      return;
    }
    setBusyKey("portal");
    try {
      const response = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ returnPath: "/pricing" }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;
      if (!response.ok || !data || !data.ok || !data.url) {
        setActionError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not open billing portal (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setActionError("Billing portal returned an unexpected redirect destination.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setActionError("Network error while opening Stripe Billing Portal.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-12">
      {checkoutState === "success" ? (
        <Callout tone="success" title="Checkout completed">
          Thanks for upgrading{returnedPlan ? ` to ${returnedPlan}` : ""}. Stripe is syncing your
          subscription — your updated limits appear automatically in your{" "}
          <Link href="/dashboard" className="text-brand-500 underline underline-offset-2">
            Dashboard
          </Link>
          .
        </Callout>
      ) : null}

      {checkoutState === "cancelled" ? (
        <Callout tone="info" title="Checkout cancelled">
          No charge was made. You can keep using all browser-local tools and your free monthly AI
          allowance as normal.
        </Callout>
      ) : null}

      {creditsState === "success" ? (
        <Callout tone="success" title="Credit pack purchased">
          Payment succeeded{returnedPack ? ` (${returnedPack} pack)` : ""}. Your non-expiring AI
          credits are applied as soon as Stripe confirms the webhook event.
        </Callout>
      ) : null}

      {creditsState === "cancelled" ? (
        <Callout tone="info" title="Credit purchase cancelled">
          No charge was made. Your existing credits and monthly allowance are unchanged.
        </Callout>
      ) : null}

      {!configured ? (
        <Callout tone="warning" title="Stripe checkout is awaiting your keys">
          The pricing, USD/INR switcher, credit packs, and Stripe webhook endpoints are wired up.
          Live payments stay turned off until <code>PAYMENT_PROVIDER=stripe</code>,{" "}
          <code>STRIPE_SECRET_KEY</code>, and <code>STRIPE_WEBHOOK_SECRET</code> are configured on
          the server — nothing will ever simulate a fake charge.
        </Callout>
      ) : null}

      {actionError ? (
        <Callout tone="warning" title="Could not continue to Stripe">
          {actionError}
        </Callout>
      ) : null}

      <section aria-label="Pricing options" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1">
          {(
            [
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: "Yearly", badge: "Save 20%" },
            ] as const
          ).map((option) => {
            const active = interval === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setInterval(option.value)}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-brand-500 text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                )}
              >
                <span>{option.label}</span>
                {"badge" in option ? (
                  <span
                    className={cn(
                      "font-mono text-[10px] font-semibold uppercase tracking-[0.04em]",
                      active ? "text-white/90" : "text-emerald-500",
                    )}
                  >
                    {option.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {snapshot?.authenticated ? (
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>
                Plan:{" "}
                <strong className="font-semibold capitalize text-[var(--text-ink)]">
                  {activePlan}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[var(--text-ink)]">
                {snapshot.creditBalance.toLocaleString()} credits
              </span>
              {snapshot.hasPortalAccess && configured ? (
                <button
                  type="button"
                  disabled={busyKey === "portal"}
                  onClick={() => void openBillingPortal()}
                  className="ml-1 inline-flex items-center gap-1 font-medium text-brand-500 hover:underline disabled:opacity-60"
                >
                  Manage billing
                  <ExternalLink className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            role="group"
            aria-label="Currency"
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1"
          >
            {(["USD", "INR"] as const).map((code) => {
              const active = currency === code;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCurrency(code)}
                  className={cn(
                    "h-9 rounded-lg px-3 font-mono text-xs font-semibold transition-colors",
                    active
                      ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] ring-1 ring-[var(--surface-line-strong)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {code === "USD" ? "$ USD" : "₹ INR"}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section aria-label="Subscription plans" className="grid gap-4 lg:grid-cols-3">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            currency={currency}
            interval={interval}
            highlighted={plan.id === "pro"}
            configured={configured}
            isCurrent={activePlan === plan.id}
            hasPortalAccess={Boolean(snapshot?.hasPortalAccess)}
            busy={busyKey === `plan:${plan.id}` || busyKey === "portal" || signingIn}
            signedIn={Boolean(user)}
            onSubscribe={(paidPlan) => void startSubscriptionCheckout(paidPlan)}
            onManage={() => void openBillingPortal()}
          />
        ))}
      </section>

      <section
        id="credit-packs"
        aria-labelledby="credit-packs-heading"
        className="scroll-mt-24 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:p-7"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-brand-500">
              <Coins className="size-3.5" aria-hidden="true" />
              Pay as you go
            </p>
            <h2
              id="credit-packs-heading"
              className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-2xl"
            >
              Non-expiring AI credit packs
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--text-muted)]">
              Don&apos;t want a monthly subscription? Top up once. Credits never expire and kick in
              automatically only after your monthly AI allowance is used up.
            </p>
          </div>
          {snapshot?.authenticated ? (
            <p className="shrink-0 font-mono text-xs tabular-nums text-[var(--text-muted)]">
              Your balance:{" "}
              <span className="font-semibold text-[var(--text-ink)]">
                {snapshot.creditBalance.toLocaleString()} credits
              </span>
            </p>
          ) : null}
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-3">
          {CREDIT_PACKS.map((pack) => {
            const minor = pack.priceMinor[currency];
            const perCredit = minor / pack.credits;
            const busy = busyKey === `pack:${pack.id}`;

            return (
              <div
                key={pack.id}
                className={cn(
                  "flex flex-col rounded-xl border bg-[var(--surface-card-2)] p-5",
                  pack.popular ? "border-brand-500/45" : "border-[var(--surface-line)]",
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text-ink)]">{pack.name}</h3>
                  {pack.popular ? (
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-brand-500">
                      Best value
                    </span>
                  ) : null}
                </div>

                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
                  {pack.credits.toLocaleString()}{" "}
                  <span className="text-sm font-normal text-[var(--text-muted)]">credits</span>
                </p>

                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  <span className="font-mono font-medium text-[var(--text-ink)]">
                    {formatMoney(minor, currency)}
                  </span>{" "}
                  one-time ·{" "}
                  <span className="font-mono tabular-nums">
                    {formatMoney(Math.max(1, Math.round(perCredit)), currency)}
                  </span>{" "}
                  / credit
                </p>

                <p className="mt-3 flex-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {pack.description}
                </p>

                <Button
                  type="button"
                  variant={pack.popular ? "primary" : "secondary"}
                  className="mt-5 w-full"
                  loading={busy}
                  disabled={!configured || busyKey !== null}
                  onClick={() => void startCreditCheckout(pack.id)}
                >
                  {configured ? `Buy ${pack.credits.toLocaleString()} credits` : "Connect Stripe to buy"}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="compare-heading" className="space-y-4">
        <div className="flex flex-col gap-1">
          <h2
            id="compare-heading"
            className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)]"
          >
            Compare plans side by side
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Every browser-local tool stays free with zero watermarks. Free accounts see quiet,
            non-intrusive ads or a dismissible support note below tool workspaces — active Pro and
            Business subscribers never see ads anywhere.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]">
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Capability
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Free
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-brand-500">
                  Pro
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Business
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-line)]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.label} className="hover:bg-[var(--surface-card-2)]/60">
                  <th scope="row" className="px-4 py-3 font-medium text-[var(--text-ink)]">
                    {row.label}
                  </th>
                  <td className="px-4 py-3 text-[var(--text-muted)]">{row.free}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text-ink)]">{row.pro}</td>
                  <td className="px-4 py-3 text-[var(--text-muted)]">{row.business}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Heart className="mt-0.5 size-5 shrink-0 text-brand-500" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Prefer a one-time thank-you instead?
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
              Voluntary donations help cover hosting and are completely separate from subscriptions
              and AI credit packs.
            </p>
          </div>
        </div>
        <Button variant="secondary" href="/support" className="shrink-0">
          Support Balu Tools
        </Button>
      </div>

      <Prose>
        <h2>How Balu Tools pricing stays fair</h2>
        <p>
          All {TOOL_COUNT} tools across {PLATFORM_STATS.categories} categories work immediately with
          no trial timer and no export watermark. {PLATFORM_STATS.browserBased} utilities run
          completely inside your browser, so your files never hit our servers and carry no paywall.
        </p>
        <p>
          Paid plans and optional credit packs only apply where real server resources are involved:
          AI website, music, and image generation, larger server file jobs, cloud-synced history,
          and a guaranteed ad-free workspace.
        </p>

        <h2>Security &amp; billing guarantees</h2>
        <ul>
          <li>
            <strong>No card data touches this app.</strong> Subscriptions, credit packs, and
            invoices run directly on hosted Stripe Checkout and the Stripe Billing Portal.
          </li>
          <li>
            <strong>Server-authoritative pricing.</strong> Amounts in USD ($) and INR (₹) are
            always looked up on the server before creating a checkout session.
          </li>
          <li>
            <strong>Verified webhook fulfillment.</strong> Plans and credits only activate after a
            signature-verified Stripe webhook confirms payment, with idempotency protection so
            duplicate events can never double-grant credits.
          </li>
          <li>
            <strong>Cancel anytime.</strong> Manage or cancel your subscription directly inside the
            Stripe Customer Portal from your Dashboard.
          </li>
        </ul>

        <h2>Items still on the roadmap</h2>
        <p>
          Entries marked{" "}
          <span className="inline-flex items-center gap-1 font-mono text-[12px] text-amber-500">
            <Clock className="size-3" aria-hidden="true" /> planned
          </span>{" "}
          (API access, shared team seats, priority queue) are not sold yet and are enforced as off
          in the entitlement layer until shipped.
        </p>
      </Prose>

      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
        <ShieldCheck className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
        <span>
          Prices are displayed in {currency === "INR" ? "Indian Rupees (INR)" : "US Dollars (USD)"} and
          processed securely by Stripe.
        </span>
      </div>

      <PageCta
        title="Need custom volume or team billing?"
        body="Tell us what workflows you run most often and we will tailor the roadmap around real usage."
      />
    </div>
  );
}

interface PlanCardProps {
  plan: Plan;
  currency: BillingCurrency;
  interval: BillingInterval;
  highlighted: boolean;
  configured: boolean;
  isCurrent: boolean;
  hasPortalAccess: boolean;
  busy: boolean;
  signedIn: boolean;
  onSubscribe: (planId: PaidPlanId) => void;
  onManage: () => void;
}

function PlanCard({
  plan,
  currency,
  interval,
  highlighted,
  configured,
  isCurrent,
  hasPortalAccess,
  busy,
  signedIn,
  onSubscribe,
  onManage,
}: PlanCardProps) {
  const entitlements = getEntitlements(plan.id);
  const paidPlanId: PaidPlanId | null =
    plan.id === "pro" || plan.id === "business" ? plan.id : null;
  const priceEntry = paidPlanId ? PLAN_PRICING[paidPlanId][currency] : null;

  const displayMinor = priceEntry
    ? interval === "yearly"
      ? priceEntry.yearlyMonthlyEquivalentMinor
      : priceEntry.monthlyMinor
    : 0;

  return (
    <article
      className={cn(
        "flex flex-col rounded-2xl border p-6 transition-colors",
        highlighted
          ? "border-brand-500/50 bg-[var(--surface-card)] shadow-[0_0_0_1px_rgba(239,68,68,0.12)]"
          : "border-[var(--surface-line)] bg-[var(--surface-card)]",
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-[var(--text-ink)]">{plan.name}</h2>
        {isCurrent ? (
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-emerald-500">
            Current
          </span>
        ) : highlighted ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-brand-500">
            <Sparkles className="size-3" aria-hidden="true" />
            Most popular
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">{plan.tagline}</p>

      <div className="mt-5">
        <p className="flex items-baseline gap-1.5">
          <span className="font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
            {priceEntry ? formatMoney(displayMinor, currency) : "Free"}
          </span>
          {priceEntry ? (
            <span className="text-[13px] text-[var(--text-muted)]">/month</span>
          ) : null}
        </p>
        <p className="mt-1 min-h-[1.25rem] text-xs text-[var(--text-muted)]">
          {priceEntry
            ? interval === "yearly"
              ? priceEntry.yearlySavingsPercent > 0
                ? `Billed ${formatMoney(priceEntry.yearlyMinor, currency)} yearly (save ~${priceEntry.yearlySavingsPercent}%)`
                : `Billed ${formatMoney(priceEntry.yearlyMinor, currency)} yearly`
              : "Billed monthly · cancel anytime"
            : "Forever free · no card needed"}
        </p>
      </div>

      <div className="mt-5">
        {paidPlanId === null ? (
          <Button variant="secondary" href="/tools" className="w-full">
            {isCurrent ? "Keep using Free" : "Explore free tools"}
          </Button>
        ) : isCurrent && hasPortalAccess && configured ? (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            loading={busy}
            onClick={onManage}
          >
            Manage in Stripe
          </Button>
        ) : (
          <Button
            type="button"
            variant={highlighted ? "primary" : "secondary"}
            className="w-full"
            loading={busy}
            disabled={!configured || busy}
            onClick={() => onSubscribe(paidPlanId)}
          >
            {!configured
              ? "Connect Stripe to enable"
              : signedIn
                ? `Upgrade to ${plan.name}`
                : `Sign in & choose ${plan.name}`}
          </Button>
        )}
      </div>

      <ul className="mt-6 flex flex-1 flex-col gap-2.5">
        {plan.features.map((feature) => (
          <li key={feature.key} className="flex items-start gap-2.5 text-[13px] leading-relaxed">
            {feature.implemented ? (
              <Check
                aria-hidden="true"
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  highlighted ? "text-brand-500" : "text-emerald-500",
                )}
              />
            ) : (
              <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-500" />
            )}
            <span className="text-[var(--text-muted)]">
              {feature.label}
              {!feature.implemented ? (
                <span className="ml-1.5 font-mono text-[11px] text-amber-500">planned</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>

      {entitlements.pending.length > 0 ? (
        <p className="mt-4 border-t border-[var(--surface-line)] pt-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
          Includes {entitlements.pending.length} roadmap feature
          {entitlements.pending.length === 1 ? "" : "s"} not charged for until shipped.
        </p>
      ) : null}
    </article>
  );
}
