"use client";

import * as React from "react";
import Link from "next/link";
import { collectionGroup, getDocs, limit, query, type Timestamp } from "firebase/firestore";
import { BellRing, LogIn, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { db } from "@/lib/firebase/client";
import { Callout } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { formatMoney, type BillingCurrency } from "@/lib/billing/catalog";
import { isPlanId, type PlanId } from "@/lib/billing/plans";
import { formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { TierUsageBreakdownChart, type TierUsageRecord } from "./TierUsageBreakdownChart";
import { DirectUpiAdminSection } from "./DirectUpiAdminSection";

type AdminPaymentKind = "subscription" | "credits" | "donation";
type CurrencyFilter = "ALL" | BillingCurrency;
type KindFilter = "all" | AdminPaymentKind;

interface CurrencyTotals {
  USD: number;
  INR: number;
}

interface AdminPaymentRow {
  id: string;
  createdAt: string;
  kind: AdminPaymentKind;
  amountMinor: number;
  currency: BillingCurrency;
  status: string;
  customerEmail: string | null;
  detail: string;
}

interface AdminBillingResponse {
  ok: true;
  stripeConfigured: boolean;
  keyStatus: "valid" | "missing" | "publishable_key" | "invalid_format";
  subscriptions: {
    active: number;
    trialing: number;
    pastDue: number;
    canceled: number;
    mrrMinor: CurrencyTotals;
    truncated: boolean;
  } | null;
  revenue: {
    creditsMinor: CurrencyTotals;
    donationsMinor: CurrencyTotals;
    subscriptionCheckoutsMinor: CurrencyTotals;
    windowSize: number;
    truncated: boolean;
  } | null;
  recentPayments: AdminPaymentRow[];
}

type UsageAggregateRow = TierUsageRecord;

function kindLabel(kind: AdminPaymentKind): string {
  if (kind === "subscription") return "Subscription";
  if (kind === "credits") return "Credit pack";
  return "Donation";
}

function toIsoMaybe(value: unknown): string | null {
  if (value && typeof value === "object" && "toDate" in value && typeof (value as Timestamp).toDate === "function") {
    return (value as Timestamp).toDate().toISOString();
  }
  return null;
}

function shortId(id: string): string {
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}…${id.slice(-6)}`;
}

export interface AdminAdsStatus {
  enabled: boolean;
  client: string | null;
  homeSlot: boolean;
  toolSlot: boolean;
  sidebarSlot: boolean;
  rewardedGptUnit?: boolean;
  gatewaysPaused: boolean;
}

export function AdminRevenueClient({ adsStatus }: { adsStatus?: AdminAdsStatus } = {}) {
  const { user, authReady, signIn, signingIn } = useAuth();

  const [billingData, setBillingData] = React.useState<AdminBillingResponse | null>(null);
  const [billingLoading, setBillingLoading] = React.useState(true);
  const [billingError, setBillingError] = React.useState<string | null>(null);

  const [currencyFilter, setCurrencyFilter] = React.useState<CurrencyFilter>("ALL");
  const [kindFilter, setKindFilter] = React.useState<KindFilter>("all");
  const [search, setSearch] = React.useState("");

  const [usageRows, setUsageRows] = React.useState<UsageAggregateRow[]>([]);
  const [usageLoading, setUsageLoading] = React.useState(false);
  const [usageError, setUsageError] = React.useState<string | null>(null);
  const [usageDenied, setUsageDenied] = React.useState(false);
  const [entitlementsLoaded, setEntitlementsLoaded] = React.useState(false);

  const loadBilling = React.useCallback(async () => {
    setBillingLoading(true);
    setBillingError(null);
    try {
      const response = await fetch("/api/admin/billing", { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as
        | AdminBillingResponse
        | { ok: false; error?: { message?: string } }
        | null;
      if (!response.ok || !data || !data.ok) {
        setBillingError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not load revenue metrics (HTTP ${response.status}).`,
        );
        return;
      }
      setBillingData(data);
    } catch {
      setBillingError("Could not reach /api/admin/billing right now.");
    } finally {
      setBillingLoading(false);
    }
  }, []);

  const loadUsage = React.useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setUsageRows([]);
      setUsageError(null);
      setUsageDenied(false);
      return;
    }

    setUsageLoading(true);
    setUsageError(null);
    setUsageDenied(false);
    try {
      const [usageSnapshot, entSnapshot] = await Promise.all([
        getDocs(query(collectionGroup(db, "usage"), limit(100))),
        getDocs(query(collectionGroup(db, "entitlements"), limit(100))).catch(() => null),
      ]);

      const tierByOwner = new Map<string, PlanId>();
      if (entSnapshot) {
        for (const docSnap of entSnapshot.docs) {
          const d = docSnap.data();
          const ownerId = typeof d.ownerId === "string" ? d.ownerId : "";
          const rawPlan = typeof d.plan === "string" ? d.plan : "";
          const status = typeof d.status === "string" ? d.status : "";
          if (ownerId && isPlanId(rawPlan) && (status === "active" || status === "trialing")) {
            tierByOwner.set(ownerId, rawPlan);
          }
        }
        setEntitlementsLoaded(true);
      } else {
        setEntitlementsLoaded(false);
      }

      const rows: UsageAggregateRow[] = [];
      for (const docSnap of usageSnapshot.docs) {
        const d = docSnap.data();
        const ownerId = typeof d.ownerId === "string" ? d.ownerId : docSnap.id;
        rows.push({
          ownerId,
          plan: tierByOwner.get(ownerId) ?? "free",
          dayKey: typeof d.dayKey === "string" ? d.dayKey : "—",
          monthKey: typeof d.monthKey === "string" ? d.monthKey : "—",
          dailyOps: typeof d.dailyOps === "number" ? d.dailyOps : 0,
          aiMonthly: typeof d.aiMonthly === "number" ? d.aiMonthly : 0,
          tokensMonthly: typeof d.tokensMonthly === "number" ? d.tokensMonthly : 0,
          updatedAt: toIsoMaybe(d.updatedAt),
        });
      }
      rows.sort((a, b) => b.aiMonthly - a.aiMonthly || b.tokensMonthly - a.tokensMonthly || b.dailyOps - a.dailyOps);
      setUsageRows(rows);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "permission-denied") {
        setUsageDenied(true);
      } else {
        setUsageError("Could not load persisted usage records from Firestore.");
      }
    } finally {
      setUsageLoading(false);
    }
  }, [authReady, user]);

  React.useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  React.useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const filteredPayments = React.useMemo(() => {
    const rows = billingData?.recentPayments ?? [];
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (currencyFilter !== "ALL" && row.currency !== currencyFilter) return false;
      if (kindFilter !== "all" && row.kind !== kindFilter) return false;
      if (q) {
        const haystack = `${row.id} ${row.detail} ${row.customerEmail ?? ""} ${row.kind}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [billingData?.recentPayments, currencyFilter, kindFilter, search]);

  const currentUtcDay = new Date().toISOString().slice(0, 10);
  const currentUtcMonth = new Date().toISOString().slice(0, 7);

  const usageSummary = React.useMemo(() => {
    let aiThisMonth = 0;
    let opsToday = 0;
    let tokensThisMonth = 0;
    for (const row of usageRows) {
      if (row.monthKey === currentUtcMonth) {
        aiThisMonth += row.aiMonthly;
        tokensThisMonth += row.tokensMonthly;
      }
      if (row.dayKey === currentUtcDay) opsToday += row.dailyOps;
    }
    return { users: usageRows.length, aiThisMonth, opsToday, tokensThisMonth };
  }, [usageRows, currentUtcDay, currentUtcMonth]);

  const setupMessage = React.useMemo(() => {
    if (!billingData || billingData.stripeConfigured) return null;
    if (billingData.keyStatus === "publishable_key") {
      return "STRIPE_SECRET_KEY currently holds a publishable key (pk_...). Replace it with your Stripe secret key (sk_test_... or sk_live_...) in Secrets and restart the server to display live revenue and subscriptions.";
    }
    if (billingData.keyStatus === "invalid_format") {
      return "STRIPE_SECRET_KEY is not in a valid Stripe secret key format. Replace it with a key starting with sk_test_, sk_live_, or rk_ and restart.";
    }
    return "Add PAYMENT_PROVIDER=stripe, STRIPE_SECRET_KEY, and STRIPE_WEBHOOK_SECRET in your environment to populate live subscriptions, MRR, credit sales, and donations.";
  }, [billingData]);

  return (
    <div className="flex flex-col gap-10">
      {adsStatus ? (
        <section className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                Monetization mode &amp; Google AdSense
              </h2>
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                Hosted payment gateways (Stripe &amp; Razorpay) are{" "}
                <strong className="text-[var(--text-ink)]">
                  {adsStatus.gatewaysPaused ? "paused" : "active"}
                </strong>
                .{" "}
                {adsStatus.enabled
                  ? `Google AdSense is active (${adsStatus.client}).`
                  : "Set your public Google AdSense IDs in environment variables to serve live ads."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span
                className={cn(
                  "rounded-md px-2 py-1 font-semibold uppercase tracking-[0.04em]",
                  adsStatus.gatewaysPaused
                    ? "bg-amber-500/15 text-amber-500"
                    : "bg-emerald-500/15 text-emerald-500",
                )}
              >
                Gateways: {adsStatus.gatewaysPaused ? "Paused" : "Active"}
              </span>
              <span
                className={cn(
                  "rounded-md px-2 py-1 font-semibold uppercase tracking-[0.04em]",
                  adsStatus.enabled
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-[var(--surface-card-2)] text-[var(--text-muted)]",
                )}
              >
                AdSense: {adsStatus.enabled ? "Live" : "Awaiting keys"}
              </span>
            </div>
          </div>

          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: "Publisher ID", ok: adsStatus.enabled, env: "NEXT_PUBLIC_ADSENSE_CLIENT" },
              { label: "Home ad slot", ok: adsStatus.homeSlot, env: "NEXT_PUBLIC_ADSENSE_SLOT_HOME" },
              { label: "Tool ad slot", ok: adsStatus.toolSlot, env: "NEXT_PUBLIC_ADSENSE_SLOT_TOOL" },
              { label: "Sidebar ad slot", ok: adsStatus.sidebarSlot, env: "NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR" },
              { label: "Rewarded (+10 cr)", ok: Boolean(adsStatus.rewardedGptUnit), env: "NEXT_PUBLIC_GPT_REWARDED_AD_UNIT" },
            ].map((item) => (
              <div
                key={item.env}
                className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-ink)]">{item.label}</span>
                  <span
                    className={cn(
                      "font-mono text-[10px] font-semibold uppercase tracking-[0.05em]",
                      item.ok ? "text-emerald-500" : "text-[var(--text-muted)]",
                    )}
                  >
                    {item.ok ? "Set" : "Unset"}
                  </span>
                </div>
                <code className="mt-1 block truncate font-mono text-[10px] text-[var(--text-muted)]">
                  {item.env}
                </code>
              </div>
            ))}
          </div>

          <p className="mt-3 text-[11px] text-[var(--text-muted)]">
            <code>/ads.txt</code> updates automatically when <code>NEXT_PUBLIC_ADSENSE_CLIENT</code>{" "}
            is set. To resume Stripe or Razorpay later, set{" "}
            <code>PAYMENT_GATEWAYS_PAUSED=false</code>.
          </p>
        </section>
      ) : null}

      {/* Section 0: Direct UPI (Zero-gateway, no Razorpay) */}
      <DirectUpiAdminSection />

      {/* Section 1: Stripe Revenue & Subscriptions */}
      <section className="space-y-5 border-t border-[var(--surface-line)] pt-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Revenue &amp; subscriptions
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Live figures pulled directly from Stripe. USD and INR are reported separately without
              estimated FX conversion.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={billingLoading}
            onClick={() => void loadBilling()}
          >
            <RefreshCw className={cn("size-3.5", billingLoading && "animate-spin")} aria-hidden="true" />
            Refresh
          </Button>
        </div>

        {billingError ? (
          <Callout tone="warning" title="Could not load Stripe data">
            {billingError}
          </Callout>
        ) : null}

        {setupMessage ? (
          <Callout tone="info" title="Stripe revenue feed is not active yet">
            {setupMessage}
          </Callout>
        ) : null}

        {billingLoading && !billingData ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]"
              />
            ))}
          </div>
        ) : billingData?.stripeConfigured && billingData.subscriptions && billingData.revenue ? (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MetricCard
                label="Active subscriptions"
                value={billingData.subscriptions.active.toLocaleString()}
                meta={`${billingData.subscriptions.trialing} trialing · ${billingData.subscriptions.pastDue} past due`}
              />
              <MetricCard
                label="MRR (USD)"
                value={formatMoney(billingData.subscriptions.mrrMinor.USD, "USD")}
                meta="Active & trialing USD plans"
              />
              <MetricCard
                label="MRR (INR)"
                value={formatMoney(billingData.subscriptions.mrrMinor.INR, "INR")}
                meta="Active & trialing INR plans"
              />
              <MetricCard
                label="Credit packs (last 50)"
                value={`${formatMoney(billingData.revenue.creditsMinor.USD, "USD")}`}
                meta={`INR: ${formatMoney(billingData.revenue.creditsMinor.INR, "INR")}`}
              />
            </dl>

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <MetricCard
                label="One-time donations (last 50)"
                value={formatMoney(billingData.revenue.donationsMinor.USD, "USD")}
                meta={`INR: ${formatMoney(billingData.revenue.donationsMinor.INR, "INR")} · Separate from MRR`}
              />
              <MetricCard
                label="Subscription checkouts (last 50)"
                value={formatMoney(billingData.revenue.subscriptionCheckoutsMinor.USD, "USD")}
                meta={`INR: ${formatMoney(billingData.revenue.subscriptionCheckoutsMinor.INR, "INR")}`}
              />
              <MetricCard
                label="Canceled subscriptions"
                value={billingData.subscriptions.canceled.toLocaleString()}
                meta={billingData.subscriptions.truncated ? "First 100 returned" : "All subscriptions loaded"}
              />
            </dl>

            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Segmented
                    label="Filter currency"
                    value={currencyFilter}
                    onChange={(v) => setCurrencyFilter(v as CurrencyFilter)}
                    options={[
                      { value: "ALL", label: "All" },
                      { value: "USD", label: "USD" },
                      { value: "INR", label: "INR" },
                    ]}
                  />
                  <Segmented
                    label="Filter payment type"
                    value={kindFilter}
                    onChange={(v) => setKindFilter(v as KindFilter)}
                    options={[
                      { value: "all", label: "All" },
                      { value: "subscription", label: "Subscriptions" },
                      { value: "credits", label: "Credit packs" },
                      { value: "donation", label: "Donations" },
                    ]}
                  />
                </div>

                <label className="relative flex w-full items-center sm:w-64">
                  <Search
                    className="pointer-events-none absolute left-3 size-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter email or session…"
                    className="h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] pl-8 pr-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-[var(--surface-line-strong)] focus:outline-none"
                  />
                </label>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
                <table className="w-full min-w-[680px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--surface-line)] text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      <th scope="col" className="px-4 py-2.5 font-semibold">Date</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Type</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Detail</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Customer</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                      <th scope="col" className="px-4 py-2.5 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayments.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-8 text-center text-[13px] text-[var(--text-muted)]"
                        >
                          No completed Stripe checkout sessions match these filters yet.
                        </td>
                      </tr>
                    ) : (
                      filteredPayments.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-[var(--surface-line)] last:border-0"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                            {formatDateTime(new Date(row.createdAt).getTime())}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-[var(--text-ink)]">
                            {kindLabel(row.kind)}
                          </td>
                          <td className="px-4 py-3 text-[var(--text-muted)]">{row.detail}</td>
                          <td className="max-w-[200px] truncate px-4 py-3 text-[var(--text-muted)]">
                            {row.customerEmail ?? "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs capitalize text-emerald-400">
                            {row.status}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium tabular-nums text-[var(--text-ink)]">
                            {formatMoney(row.amountMinor, row.currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* Section 2: Persisted Firestore AI Usage */}
      <section className="space-y-5 border-t border-[var(--surface-line)] pt-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Persisted AI &amp; daily tool usage
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Bounded read (up to 100 user records) directly from Firestore{" "}
              <code className="font-mono text-xs">users/*/usage/current</code>, verified against your
              Firebase admin account.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/settings#credit-alerts"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
            >
              <BellRing className="size-3.5 text-brand-500" aria-hidden="true" />
              Email alerts
            </Link>
            {user ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={usageLoading}
                onClick={() => void loadUsage()}
              >
                <RefreshCw className={cn("size-3.5", usageLoading && "animate-spin")} aria-hidden="true" />
                Refresh usage
              </Button>
            ) : null}
          </div>
        </div>

        {!user ? (
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-[var(--text-muted)]">
              Sign in with your verified Firebase admin Google account to inspect per-user Firestore
              usage counters.
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={signingIn}
              onClick={() => void signIn()}
              className="shrink-0"
            >
              <LogIn className="size-3.5" aria-hidden="true" />
              Sign in with Google
            </Button>
          </div>
        ) : usageDenied ? (
          <Callout tone="warning" title="Signed-in Google account is not a Firestore admin">
            This account ({user.email ?? user.uid}) does not have admin access in{" "}
            <code className="font-mono text-xs">firestore.rules</code>. Sign in with the configured
            admin account to view aggregate usage records.
          </Callout>
        ) : usageError ? (
          <Callout tone="warning" title="Could not load Firestore usage">
            {usageError}
          </Callout>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MetricCard
                label="Tracked users"
                value={usageSummary.users.toLocaleString()}
                meta="Up to 100 recent records"
              />
              <MetricCard
                label={`AI runs (${currentUtcMonth})`}
                value={usageSummary.aiThisMonth.toLocaleString()}
                meta="Current UTC month total"
              />
              <MetricCard
                label={`Tokens (${currentUtcMonth})`}
                value={usageSummary.tokensThisMonth.toLocaleString()}
                meta="Persisted provider totals"
              />
              <MetricCard
                label={`Heavy ops (${currentUtcDay})`}
                value={usageSummary.opsToday.toLocaleString()}
                meta="Current UTC day total"
              />
            </dl>

            <TierUsageBreakdownChart
              rows={usageRows}
              currentUtcMonth={currentUtcMonth}
              currentUtcDay={currentUtcDay}
              entitlementsLoaded={entitlementsLoaded}
            />

            <div className="overflow-x-auto rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
              <table className="w-full min-w-[700px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--surface-line)] text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    <th scope="col" className="px-4 py-2.5 font-semibold">User ID</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Tier</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Month / Day (UTC)</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">AI runs (mo)</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">Tokens (mo)</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">Heavy ops (day)</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">Last updated</th>
                  </tr>
                </thead>
                <tbody>
                  {usageLoading && usageRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                        Loading usage records…
                      </td>
                    </tr>
                  ) : usageRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                        No persisted user usage records yet. They appear after a signed-in user runs
                        an AI tool.
                      </td>
                    </tr>
                  ) : (
                    usageRows.map((row) => (
                      <tr
                        key={row.ownerId}
                        className="border-b border-[var(--surface-line)] last:border-0"
                      >
                        <td
                          title={row.ownerId}
                          className="px-4 py-3 font-mono text-xs text-[var(--text-ink)]"
                        >
                          {shortId(row.ownerId)}
                        </td>
                        <td className="px-4 py-3 text-xs capitalize text-[var(--text-ink)]">
                          {row.plan}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                          {row.monthKey} · {row.dayKey}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[var(--text-ink)]">
                          {row.aiMonthly.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[var(--text-ink)]">
                          {row.tokensMonthly.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                          {row.dailyOps.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                          {row.updatedAt ? formatDateTime(new Date(row.updatedAt).getTime()) : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function MetricCard({ label, value, meta }: { label: string; value: string; meta: string }) {
  return (
    <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
        {label}
      </dt>
      <dd className="mt-2 font-mono text-xl font-semibold tabular-nums text-[var(--text-ink)]">
        {value}
      </dd>
      <p className="mt-1 text-xs text-[var(--text-muted)]">{meta}</p>
    </div>
  );
}
