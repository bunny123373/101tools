"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getEntitlements, type PlanId } from "@/lib/billing/plans";
import { Segmented } from "@/components/ui/form";
import { useMounted } from "@/lib/hooks";

export interface TierUsageRecord {
  ownerId: string;
  plan: PlanId;
  dayKey: string;
  monthKey: string;
  dailyOps: number;
  aiMonthly: number;
  tokensMonthly: number;
  updatedAt: string | null;
}

type ChartView = "runs" | "tokens" | "utilization";

interface TierBucket {
  plan: PlanId;
  tier: string;
  users: number;
  aiRuns: number;
  dailyOps: number;
  tokens: number;
  aiLimitPerUser: number;
  dailyLimitPerUser: number;
  avgRunsPerUser: number;
  utilizationPct: number;
}

const TIER_ORDER: readonly PlanId[] = ["free", "pro", "business"];

const TIER_META: Readonly<Record<PlanId, { label: string; color: string }>> = {
  free: { label: "Free", color: "#ef4444" },
  pro: { label: "Pro", color: "#3b82f6" },
  business: { label: "Business", color: "#10b981" },
};

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

interface TooltipEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: TierBucket;
}

const TOOLTIP_WRAPPER_STYLE: React.CSSProperties = {
  outline: "none",
  zIndex: 20,
  pointerEvents: "none",
  transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out",
};

const TOOLTIP_CURSOR = {
  fill: "var(--text-ink)",
  fillOpacity: 0.05,
  radius: 8,
};

function getQuotaStatusBadge(pct: number): { label: string; className: string } {
  if (pct <= 0) {
    return {
      label: "Idle",
      className: "border-[var(--surface-line)] bg-[var(--surface-card-2)]/80 text-[var(--text-muted)]",
    };
  }
  if (pct >= 85) {
    return {
      label: "Near cap",
      className: "border-red-500/35 bg-red-500/12 text-red-400",
    };
  }
  if (pct >= 60) {
    return {
      label: "Elevated",
      className: "border-amber-500/35 bg-amber-500/12 text-amber-400",
    };
  }
  return {
    label: "Healthy",
    className: "border-emerald-500/35 bg-emerald-500/12 text-emerald-400",
  };
}

function ChartTooltip({
  active,
  payload,
  label,
  view,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  view: ChartView;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const bucket = payload[0]?.payload;
  const plan: PlanId = bucket?.plan ?? "free";
  const meta = TIER_META[plan];
  const userCount = bucket?.users ?? 0;

  return (
    <div
      key={`${view}-${label ?? ""}`}
      className="recharts-tooltip-glass min-w-[216px] rounded-xl border border-[var(--surface-line-strong)]/85 px-3.5 py-3"
    >
      <div className="mb-2 flex items-center justify-between gap-3 border-b border-[var(--surface-line)]/75 pb-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--text-ink)]"
          style={{
            borderColor: `color-mix(in srgb, ${meta.color} 42%, transparent)`,
            backgroundColor: `color-mix(in srgb, ${meta.color} 14%, transparent)`,
          }}
        >
          <span className="relative flex size-1.5 shrink-0 items-center justify-center" aria-hidden="true">
            <span
              className="chart-tooltip-pulse absolute inline-flex size-full rounded-full"
              style={{ backgroundColor: meta.color }}
            />
            <span
              className="relative inline-flex size-1.5 rounded-full"
              style={{ backgroundColor: meta.color }}
            />
          </span>
          {meta.label} tier
        </span>

        {bucket ? (
          <span className="rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)]/80 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
            {userCount} {userCount === 1 ? "user" : "users"}
          </span>
        ) : null}
      </div>

      <ul className="space-y-1.5 text-[12px]">
        {payload.map((entry, idx) => {
          const numeric = typeof entry.value === "number" ? entry.value : 0;
          const swatchColor = entry.color ?? meta.color;
          const quotaBadge = view === "utilization" ? getQuotaStatusBadge(numeric) : null;
          const showCompactBadge = view === "tokens" && numeric >= 1_000;

          return (
            <li
              key={`${entry.dataKey ?? idx}`}
              className="chart-tooltip-row flex items-center justify-between gap-4"
            >
              <span className="flex items-center gap-2 text-[var(--text-muted)]">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-[3px]"
                  style={{
                    backgroundColor: swatchColor,
                    boxShadow: `0 0 8px color-mix(in srgb, ${swatchColor} 55%, transparent)`,
                  }}
                />
                {entry.name}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="font-mono font-semibold tabular-nums text-[var(--text-ink)]">
                  {view === "utilization"
                    ? `${numeric.toFixed(1)}%`
                    : numeric.toLocaleString()}
                </span>
                {quotaBadge ? (
                  <span
                    className={`rounded border px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.04em] ${quotaBadge.className}`}
                  >
                    {quotaBadge.label}
                  </span>
                ) : showCompactBadge ? (
                  <span className="rounded border border-[var(--surface-line)] bg-[var(--surface-card-2)]/80 px-1.5 py-px font-mono text-[9px] font-medium tabular-nums text-[var(--text-muted)]">
                    {formatCompact(numeric)}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>

      {bucket && view === "runs" ? (
        <div className="mt-2 flex items-center justify-between gap-3 border-t border-[var(--surface-line)]/65 pt-1.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
          <span>Avg {bucket.avgRunsPerUser}/user</span>
          <span>Cap {bucket.aiLimitPerUser.toLocaleString()}/mo</span>
        </div>
      ) : null}
    </div>
  );
}

export function TierUsageBreakdownChart({
  rows,
  currentUtcMonth,
  currentUtcDay,
  entitlementsLoaded,
}: {
  rows: readonly TierUsageRecord[];
  currentUtcMonth: string;
  currentUtcDay: string;
  entitlementsLoaded: boolean;
}) {
  const mounted = useMounted();
  const [view, setView] = React.useState<ChartView>("runs");

  const buckets = React.useMemo<TierBucket[]>(() => {
    const map = new Map<PlanId, TierBucket>();
    for (const plan of TIER_ORDER) {
      const ent = getEntitlements(plan);
      map.set(plan, {
        plan,
        tier: TIER_META[plan].label,
        users: 0,
        aiRuns: 0,
        dailyOps: 0,
        tokens: 0,
        aiLimitPerUser: ent.limits.aiMonthly ?? 50,
        dailyLimitPerUser: ent.limits.dailyOps ?? 10,
        avgRunsPerUser: 0,
        utilizationPct: 0,
      });
    }

    for (const row of rows) {
      const bucket = map.get(row.plan) ?? map.get("free");
      if (!bucket) continue;
      bucket.users += 1;
      if (row.monthKey === currentUtcMonth) {
        bucket.aiRuns += row.aiMonthly;
        bucket.tokens += row.tokensMonthly;
      }
      if (row.dayKey === currentUtcDay) {
        bucket.dailyOps += row.dailyOps;
      }
    }

    return TIER_ORDER.map((plan) => {
      const bucket = map.get(plan)!;
      const totalCapacity = bucket.users * bucket.aiLimitPerUser;
      return {
        ...bucket,
        avgRunsPerUser: bucket.users > 0 ? Math.round((bucket.aiRuns / bucket.users) * 10) / 10 : 0,
        utilizationPct:
          totalCapacity > 0
            ? Math.min(100, Math.round((bucket.aiRuns / totalCapacity) * 1000) / 10)
            : 0,
      };
    });
  }, [rows, currentUtcMonth, currentUtcDay]);

  const totalTokens = buckets.reduce((sum, b) => sum + b.tokens, 0);
  const totalRuns = buckets.reduce((sum, b) => sum + b.aiRuns, 0);
  const totalDailyOps = buckets.reduce((sum, b) => sum + b.dailyOps, 0);
  const hasAnyActivity = totalRuns > 0 || totalDailyOps > 0 || totalTokens > 0;

  return (
    <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-[var(--surface-line)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
            Usage breakdown by subscriber tier
          </h3>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Live Firestore totals for {currentUtcMonth} (UTC)
            {entitlementsLoaded
              ? " joined with active tier entitlements."
              : " (entitlements unavailable — defaulting users to Free)."}
          </p>
        </div>

        <div className="scrollbar-none overflow-x-auto">
          <Segmented
            label="Chart metric view"
            size="sm"
            value={view}
            onChange={(next) => setView(next as ChartView)}
            className="w-auto shrink-0"
            options={[
              { value: "runs", label: "API & ops" },
              { value: "tokens", label: "Tokens" },
              { value: "utilization", label: "Quota %" },
            ]}
          />
        </div>
      </div>

      {view === "tokens" && totalTokens === 0 ? (
        <p className="mt-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 px-3.5 py-2.5 text-[12px] text-[var(--text-muted)]">
          No token totals have been recorded yet for {currentUtcMonth}. Token tracking saves
          automatically whenever signed-in users run AI chat, text, PDF, or vision endpoints that
          report token usage.
        </p>
      ) : null}

      {!hasAnyActivity && view === "runs" ? (
        <p className="mt-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 px-3.5 py-2.5 text-[12px] text-[var(--text-muted)]">
          No API runs or heavy operations recorded for {currentUtcMonth} yet. Values below stay at
          zero until signed-in users run AI tools.
        </p>
      ) : null}

      <div className="mt-5 h-[260px] w-full sm:h-[300px]">
        {!mounted ? (
          <div className="h-full w-full animate-pulse rounded-xl bg-[var(--surface-card-2)]/50" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {view === "runs" ? (
              <BarChart data={buckets} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-line)" vertical={false} />
                <XAxis
                  dataKey="tier"
                  tick={{ fill: "var(--text-muted)", fontSize: 12 }}
                  axisLine={{ stroke: "var(--surface-line)" }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tickFormatter={formatCompact}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={TOOLTIP_CURSOR}
                  offset={14}
                  isAnimationActive
                  animationDuration={180}
                  animationEasing="ease-out"
                  wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                  content={<ChartTooltip view="runs" />}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12, color: "var(--text-muted)", paddingTop: 8 }}
                />
                <Bar
                  dataKey="aiRuns"
                  name="AI runs (month)"
                  fill="#ef4444"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                  activeBar={{ fillOpacity: 0.9, stroke: "#fca5a5", strokeWidth: 1.5 }}
                />
                <Bar
                  dataKey="dailyOps"
                  name="Heavy ops (today)"
                  fill="#10b981"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                  activeBar={{ fillOpacity: 0.9, stroke: "#6ee7b7", strokeWidth: 1.5 }}
                />
              </BarChart>
            ) : view === "tokens" ? (
              <BarChart data={buckets} margin={{ top: 8, right: 12, left: -4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-line)" vertical={false} />
                <XAxis
                  dataKey="tier"
                  tick={{ fill: "var(--text-muted)", fontSize: 12 }}
                  axisLine={{ stroke: "var(--surface-line)" }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tickFormatter={formatCompact}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={TOOLTIP_CURSOR}
                  offset={14}
                  isAnimationActive
                  animationDuration={180}
                  animationEasing="ease-out"
                  wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                  content={<ChartTooltip view="tokens" />}
                />
                <Bar
                  dataKey="tokens"
                  name="Tokens consumed"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={64}
                  activeBar={{ fillOpacity: 0.92, stroke: "var(--text-ink)", strokeOpacity: 0.35, strokeWidth: 1.5 }}
                >
                  {buckets.map((bucket) => (
                    <Cell key={bucket.plan} fill={TIER_META[bucket.plan].color} />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <BarChart data={buckets} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-line)" vertical={false} />
                <XAxis
                  dataKey="tier"
                  tick={{ fill: "var(--text-muted)", fontSize: 12 }}
                  axisLine={{ stroke: "var(--surface-line)" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v: number) => `${v}%`}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={TOOLTIP_CURSOR}
                  offset={14}
                  isAnimationActive
                  animationDuration={180}
                  animationEasing="ease-out"
                  wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                  content={<ChartTooltip view="utilization" />}
                />
                <Bar
                  dataKey="utilizationPct"
                  name="Monthly AI quota used"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={64}
                  activeBar={{ fillOpacity: 0.92, stroke: "var(--text-ink)", strokeOpacity: 0.35, strokeWidth: 1.5 }}
                >
                  {buckets.map((bucket) => (
                    <Cell key={bucket.plan} fill={TIER_META[bucket.plan].color} />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>

      {/* Exact numeric per-tier breakdown */}
      <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[var(--surface-line)] pt-4 sm:grid-cols-3">
        {buckets.map((bucket) => (
          <div
            key={bucket.plan}
            className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-ink)]">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ backgroundColor: TIER_META[bucket.plan].color }}
                />
                {bucket.tier}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                Cap: {bucket.aiLimitPerUser.toLocaleString()}/mo
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
              <div>
                <dt className="text-[var(--text-muted)]">Users</dt>
                <dd className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
                  {bucket.users.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">AI runs (mo)</dt>
                <dd className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
                  {bucket.aiRuns.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Tokens (mo)</dt>
                <dd className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
                  {bucket.tokens.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-muted)]">Heavy ops (day)</dt>
                <dd className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
                  {bucket.dailyOps.toLocaleString()}
                </dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}
