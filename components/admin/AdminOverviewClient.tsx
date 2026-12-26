"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CreditCard,
  Inbox,
  Mail,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  loadAdminOverviewStats,
  type AdminOverviewStats,
} from "@/lib/firebase/admin-console";
import { formatNumber } from "@/lib/utils/format";

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-[var(--text-ink)]">{label}</p>
      <div className="mt-1 space-y-0.5">
        {payload.map((entry, idx) => (
          <p key={idx} className="flex items-center justify-between gap-4 text-[var(--text-muted)]">
            <span>{entry.name}</span>
            <span className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
              {formatNumber(Number(entry.value ?? 0))}
            </span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function AdminOverviewClient() {
  const { isAdmin, signIn, signingIn } = useAuth();
  const [stats, setStats] = React.useState<AdminOverviewStats | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const next = await loadAdminOverviewStats();
      setStats(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load live Firestore metrics.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  React.useEffect(() => {
    if (isAdmin) {
      void refresh();
    }
  }, [isAdmin, refresh]);

  if (!isAdmin) {
    return (
      <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Connect Google Admin for live analytics
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
              You are viewing server-level status via environment password. Sign in with your
              verified Google Admin account to load real-time users, AI usage charts, and pending
              action queues from Firestore.
            </p>
          </div>
          <Button variant="primary" size="sm" loading={signingIn} onClick={() => void signIn()}>
            <ShieldCheck className="size-4" aria-hidden="true" />
            Sign in with Google
          </Button>
        </div>
      </section>
    );
  }

  const tierChartData = stats
    ? [
        { tier: "Free", users: stats.tierCounts.free, aiRuns: stats.tierAiRuns.free },
        { tier: "Pro", users: stats.tierCounts.pro, aiRuns: stats.tierAiRuns.pro },
        { tier: "Business", users: stats.tierCounts.business, aiRuns: stats.tierAiRuns.business },
      ]
    : [];

  const pendingTotal = stats ? stats.pendingUpiCount + stats.pendingRequestCount : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            Live Platform Overview
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            Real-time counts and activity aggregated directly from Firestore.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={loading}
          onClick={() => void refresh()}
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/35 bg-red-500/[0.06] px-4 py-3 text-[13px] text-red-500">
          {error}
        </div>
      ) : null}

      {loading && !stats ? (
        <p className="text-[13px] text-[var(--text-muted)]">Loading live metrics…</p>
      ) : null}

      {stats ? (
        <>
          {/* 4-Card KPI Row */}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Registered users"
              value={formatNumber(stats.totalUsers)}
              meta={`${formatNumber(stats.tierCounts.free)} free tier`}
              icon={Users}
            />
            <KpiCard
              label="Active paid plans"
              value={formatNumber(stats.activePaidPlans)}
              meta={`${formatNumber(stats.tierCounts.pro)} Pro · ${formatNumber(stats.tierCounts.business)} Business`}
              icon={CreditCard}
              accent={stats.activePaidPlans > 0}
            />
            <KpiCard
              label="Pending actions"
              value={formatNumber(pendingTotal)}
              meta={`${formatNumber(stats.pendingUpiCount)} UPI · ${formatNumber(stats.pendingRequestCount)} requests`}
              icon={Inbox}
              warn={pendingTotal > 0}
            />
            <KpiCard
              label="AI runs this month"
              value={formatNumber(stats.totalAiRunsMonth)}
              meta={`${formatNumber(stats.totalTokensMonth)} tokens tracked`}
              icon={Sparkles}
            />
          </dl>

          {/* Charts Row */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                  Users &amp; AI runs by tier
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Current month distribution across Free, Pro, and Business accounts.
                </p>
              </div>
              <div className="h-[240px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={tierChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                    <XAxis
                      dataKey="tier"
                      tick={{ fontSize: 12, fill: "var(--text-muted)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="users" name="Users" fill="#64748b" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    <Bar dataKey="aiRuns" name="AI Runs" fill="#ef4444" radius={[6, 6, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                  Tool requests by category
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Top categories requested by visitors in Firestore.
                </p>
              </div>
              {stats.requestsByCategory.length === 0 ? (
                <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-[var(--surface-line)] text-xs text-[var(--text-muted)]">
                  No tool requests submitted yet.
                </div>
              ) : (
                <div className="h-[240px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={stats.requestsByCategory.slice(0, 8)}
                      margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="count" name="Requests" fill="#0ea5e9" radius={[6, 6, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Action Queue + Recent Audit */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">Action queue</h3>
              <ul className="mt-3 divide-y divide-[var(--surface-line)]">
                <QueueRow
                  href="/admin/revenue"
                  icon={CreditCard}
                  label="Direct UPI verifications"
                  value={`${formatNumber(stats.pendingUpiCount)} pending`}
                  highlight={stats.pendingUpiCount > 0}
                />
                <QueueRow
                  href="/admin/requests"
                  icon={Inbox}
                  label="Tool requests to triage"
                  value={`${formatNumber(stats.pendingRequestCount)} pending`}
                  highlight={stats.pendingRequestCount > 0}
                />
                <QueueRow
                  href="/admin/requests?tab=messages"
                  icon={Mail}
                  label="Contact messages"
                  value={`${formatNumber(stats.contactMessageCount)} total`}
                />
                <QueueRow
                  href="/admin/site-controls"
                  icon={SlidersHorizontal}
                  label="Global banner & site flags"
                  value="Manage"
                />
              </ul>
            </section>

            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">Recent admin activity</h3>
                <Link
                  href="/admin/audit"
                  className="text-xs font-medium text-brand-500 hover:underline whitespace-nowrap"
                >
                  View all
                </Link>
              </div>
              {stats.recentAudit.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--text-muted)]">
                  Admin actions such as credit grants, plan updates, and site control saves will
                  appear here.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[var(--surface-line)]">
                  {stats.recentAudit.map((entry) => (
                    <li key={entry.id} className="py-2.5">
                      <p className="text-[13px] text-[var(--text-ink)]">{entry.summary}</p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {entry.actorEmail} ·{" "}
                        <span className="font-mono tabular-nums">
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

function KpiCard({
  label,
  value,
  meta,
  icon: Icon,
  accent = false,
  warn = false,
}: {
  label: string;
  value: string;
  meta: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: boolean;
  warn?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-[12.5px] font-medium text-[var(--text-muted)]">{label}</dt>
        <Icon className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
      </div>
      <dd
        className={`mt-2 font-mono text-2xl font-semibold tabular-nums tracking-[-0.02em] ${
          warn ? "text-amber-500" : accent ? "text-emerald-500" : "text-[var(--text-ink)]"
        }`}
      >
        {value}
      </dd>
      <p className="mt-1 text-xs text-[var(--text-muted)]">{meta}</p>
    </div>
  );
}

function QueueRow({
  href,
  icon: Icon,
  label,
  value,
  highlight = false,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-[44px] items-center justify-between gap-3 py-2.5 text-[13px] transition-colors hover:text-brand-500"
      >
        <span className="flex min-w-0 items-center gap-2.5 text-[var(--text-ink)]">
          <Icon className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span
            className={`font-mono text-xs tabular-nums ${
              highlight ? "font-semibold text-amber-500" : "text-[var(--text-muted)]"
            }`}
          >
            {value}
          </span>
          <ArrowRight className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
}
