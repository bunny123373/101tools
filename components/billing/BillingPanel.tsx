"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Coins,
  CreditCard,
  ExternalLink,
  Gift,
  LogIn,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Callout } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { formatDateTime } from "@/lib/utils/format";
import { isTrustedStripeRedirect, useBilling } from "./useBilling";

function meterPercent(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export function BillingPanel({ onOpenReferrals }: { onOpenReferrals?: () => void } = {}) {
  const { user, signIn, signingIn } = useAuth();
  const { snapshot, loading, error, refresh, getIdToken } = useBilling();
  const [openingPortal, setOpeningPortal] = React.useState(false);
  const [portalError, setPortalError] = React.useState<string | null>(null);

  const handleOpenPortal = async () => {
    setPortalError(null);
    const token = await getIdToken();
    if (!token) {
      await signIn();
      return;
    }
    setOpeningPortal(true);
    try {
      const response = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ returnPath: "/dashboard" }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;
      if (!response.ok || !data || !data.ok || !data.url) {
        setPortalError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not open billing portal (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setPortalError("Billing portal returned an unexpected redirect URL.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setPortalError("Network error while opening Stripe Billing Portal.");
    } finally {
      setOpeningPortal(false);
    }
  };

  const plan = snapshot?.plan ?? "free";
  const usage = snapshot?.usage;
  const aiPercent = usage ? meterPercent(usage.aiUsedThisMonth, usage.aiLimit) : 0;
  const opsPercent = usage ? meterPercent(usage.dailyOpsUsed, usage.dailyOpsLimit) : 0;

  return (
    <div className="flex flex-col gap-6">
      {!user ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Sign in to link your plan and AI credits
            </h2>
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              Local browser tools work without an account. Sign in with Google to view your
              subscription, manage invoices, and carry non-expiring credits across devices.
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            loading={signingIn}
            onClick={() => void signIn()}
            className="shrink-0"
          >
            <LogIn className="size-4" aria-hidden="true" />
            Sign in with Google
          </Button>
        </div>
      ) : null}

      {error ? (
        <Callout tone="warning" title="Could not load billing status">
          {error}
        </Callout>
      ) : null}

      {portalError ? (
        <Callout tone="warning" title="Could not open Stripe Billing Portal">
          {portalError}
        </Callout>
      ) : null}

      {snapshot && !snapshot.configured ? (
        <Callout tone="info" title="Stripe billing is not connected on this server yet">
          Usage tracking works right now. Once <code>PAYMENT_PROVIDER=stripe</code>,{" "}
          <code>STRIPE_SECRET_KEY</code>, and <code>STRIPE_WEBHOOK_SECRET</code> are added,
          subscriptions, credit packs, and the Stripe Billing Portal go live automatically.
        </Callout>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                <CreditCard className="size-3.5" aria-hidden="true" />
                Current plan
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => void refresh()}
                aria-label="Refresh billing status"
                className="rounded-md p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-50"
              >
                <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-2xl font-semibold capitalize tracking-[-0.02em] text-[var(--text-ink)]">
              {loading && !snapshot ? "Loading…" : plan}
            </p>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              {snapshot?.status === "active" || snapshot?.status === "trialing"
                ? snapshot.cancelAtPeriodEnd && snapshot.currentPeriodEnd
                  ? `Cancels on ${formatDateTime(new Date(snapshot.currentPeriodEnd).getTime())}`
                  : snapshot.currentPeriodEnd
                    ? `Renews ${formatDateTime(new Date(snapshot.currentPeriodEnd).getTime())}`
                    : `Active ${snapshot.interval ?? "monthly"} subscription`
                : snapshot?.status === "past_due"
                  ? "Payment past due — please update your card in Stripe."
                  : "All browser-local tools included plus free monthly AI allowance."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" href="/pricing">
              {plan === "free" ? "Upgrade plan" : "View plans"}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
            {snapshot?.hasPortalAccess && snapshot.configured ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={openingPortal}
                onClick={() => void handleOpenPortal()}
              >
                Manage in Stripe
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              <Coins className="size-3.5" aria-hidden="true" />
              AI credit balance
            </p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
              {loading && !snapshot ? "—" : (snapshot?.creditBalance ?? 0).toLocaleString()}
              <span className="ml-1.5 text-sm font-normal text-[var(--text-muted)]">credits</span>
            </p>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Non-expiring top-up credits. Spent only after your monthly plan allowance is used up.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" href="/pricing#credit-packs">
              Buy credit pack
            </Button>
            {onOpenReferrals ? (
              <Button type="button" variant="ghost" size="sm" onClick={onOpenReferrals}>
                <Gift className="size-3.5 text-brand-500" aria-hidden="true" />
                Refer (+50 credits)
              </Button>
            ) : (
              <Button variant="ghost" size="sm" href="/dashboard?tab=referrals">
                <Gift className="size-3.5 text-brand-500" aria-hidden="true" />
                Refer (+50 credits)
              </Button>
            )}
            <Link
              href="/support"
              className="px-2 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
            >
              One-time support
            </Link>
          </div>
        </div>
      </div>

      {usage ? (
        <section
          aria-labelledby="billing-usage-heading"
          className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
        >
          <h2 id="billing-usage-heading" className="text-sm font-semibold text-[var(--text-ink)]">
            Current usage allowance
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Daily limits reset at midnight UTC. Monthly AI allowances reset on the 1st of each UTC
            month.
          </p>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="font-medium text-[var(--text-ink)]">AI operations (this month)</span>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {usage.aiUsedThisMonth.toLocaleString()} / {usage.aiLimit.toLocaleString()}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-card-2)]">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-300",
                    aiPercent >= 100
                      ? "bg-rose-500"
                      : aiPercent >= 75
                        ? "bg-amber-500"
                        : "bg-brand-500",
                  )}
                  style={{ width: `${aiPercent}%` }}
                />
              </div>
              <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                Resets {formatDateTime(new Date(usage.monthResetAt).getTime())}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="font-medium text-[var(--text-ink)]">Heavy operations (today)</span>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {usage.dailyOpsUsed.toLocaleString()} / {usage.dailyOpsLimit.toLocaleString()}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-card-2)]">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-300",
                    opsPercent >= 100
                      ? "bg-rose-500"
                      : opsPercent >= 75
                        ? "bg-amber-500"
                        : "bg-emerald-500",
                  )}
                  style={{ width: `${opsPercent}%` }}
                />
              </div>
              <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                Resets {formatDateTime(new Date(usage.dayResetAt).getTime())}
              </p>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
