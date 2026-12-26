"use client";

import * as React from "react";
import { Download, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/admin/csv";
import {
  adminAdjustUserCredits,
  adminUpdateUserPlan,
  listAdminUsersPage,
  type AdminUserRow,
  type EntitlementStatus,
  type PlanTier,
} from "@/lib/firebase/admin-console";
import { formatNumber } from "@/lib/utils/format";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

const TIER_FILTERS: Array<{ value: "all" | PlanTier; label: string }> = [
  { value: "all", label: "All" },
  { value: "free", label: "Free" },
  { value: "pro", label: "Pro" },
  { value: "business", label: "Business" },
];

export function AdminUsersClient() {
  const { user, isAdmin, signIn, signingIn } = useAuth();
  const [rows, setRows] = React.useState<AdminUserRow[]>([]);
  const [cursor, setCursor] = React.useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [queryText, setQueryText] = React.useState("");
  const [tierFilter, setTierFilter] = React.useState<"all" | PlanTier>("all");
  const [selected, setSelected] = React.useState<AdminUserRow | null>(null);

  // Drawer form state
  const [planDraft, setPlanDraft] = React.useState<PlanTier>("free");
  const [statusDraft, setStatusDraft] = React.useState<EntitlementStatus>("active");
  const [savingPlan, setSavingPlan] = React.useState(false);

  const [creditDelta, setCreditDelta] = React.useState("50");
  const [creditReason, setCreditReason] = React.useState("");
  const [savingCredits, setSavingCredits] = React.useState(false);

  const loadInitial = React.useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const page = await listAdminUsersPage(30, null);
      setRows(page.rows);
      setCursor(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load users from Firestore.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  React.useEffect(() => {
    if (isAdmin) void loadInitial();
  }, [isAdmin, loadInitial]);

  React.useEffect(() => {
    if (!selected) return;
    setPlanDraft(selected.plan);
    setStatusDraft(selected.plan === "free" ? "active" : selected.entitlementStatus === "none" ? "active" : selected.entitlementStatus);
    setCreditDelta("50");
    setCreditReason("");
  }, [selected]);

  React.useEffect(() => {
    if (!selected) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  const loadMore = async () => {
    if (!isAdmin || !hasMore || !cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await listAdminUsersPage(30, cursor);
      setRows((prev) => {
        const seen = new Set(prev.map((r) => r.uid));
        return [...prev, ...page.rows.filter((r) => !seen.has(r.uid))];
      });
      setCursor(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      toast.error("Load failed", err instanceof Error ? err.message : "Could not load more users.");
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return rows.filter((row) => {
      if (tierFilter !== "all" && row.plan !== tierFilter) return false;
      if (!q) return true;
      return `${row.displayName} ${row.email} ${row.uid}`.toLowerCase().includes(q);
    });
  }, [rows, tierFilter, queryText]);

  const totals = React.useMemo(() => {
    let totalCredits = 0;
    let paid = 0;
    for (const r of rows) {
      totalCredits += r.creditBalance;
      if (r.plan !== "free") paid += 1;
    }
    return { totalCredits, paid };
  }, [rows]);

  const handleExport = () => {
    downloadCsv(
      `balu-users-${new Date().toISOString().slice(0, 10)}.csv`,
      ["UID", "Name", "Email", "Plan", "Status", "AI Credits", "AI Runs (Month)", "Tokens (Month)", "Favorites", "Joined"],
      filtered.map((r) => [
        r.uid,
        r.displayName,
        r.email,
        r.plan,
        r.entitlementStatus,
        r.creditBalance,
        r.aiMonthly,
        r.tokensMonthly,
        r.favoriteCount,
        r.createdAt,
      ]),
    );
    toast.success("CSV exported", `${filtered.length} user row(s) downloaded.`);
  };

  const handleSavePlan = async () => {
    if (!user || !selected || savingPlan) return;
    setSavingPlan(true);
    try {
      await adminUpdateUserPlan(user, selected.uid, selected.email, planDraft, statusDraft);
      const nextStatus: EntitlementStatus = planDraft === "free" ? "none" : statusDraft;
      setRows((prev) =>
        prev.map((r) => (r.uid === selected.uid ? { ...r, plan: planDraft, entitlementStatus: nextStatus } : r)),
      );
      setSelected((prev) =>
        prev ? { ...prev, plan: planDraft, entitlementStatus: nextStatus } : null,
      );
      toast.success("Plan updated", `${selected.email || selected.uid} is now ${planDraft.toUpperCase()}.`);
    } catch (err) {
      toast.error("Plan update failed", err instanceof Error ? err.message : "Could not update entitlement.");
    } finally {
      setSavingPlan(false);
    }
  };

  const handleAdjustCredits = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !selected || savingCredits) return;
    const parsed = Number(creditDelta);
    if (!Number.isInteger(parsed) || parsed === 0) {
      toast.error("Invalid amount", "Enter a non-zero whole number (e.g. 50 or -10).");
      return;
    }
    if (creditReason.trim().length < 3) {
      toast.error("Reason required", "Add a short reason for the audit log.");
      return;
    }
    setSavingCredits(true);
    try {
      const updated = await adminAdjustUserCredits(user, selected.uid, selected.email, parsed, creditReason);
      setRows((prev) =>
        prev.map((r) =>
          r.uid === selected.uid
            ? { ...r, creditBalance: updated.credits, totalCreditsEarned: updated.totalEarned }
            : r,
        ),
      );
      setSelected((prev) =>
        prev ? { ...prev, creditBalance: updated.credits, totalCreditsEarned: updated.totalEarned } : null,
      );
      setCreditReason("");
      toast.success("Credits updated", `New balance: ${formatNumber(updated.credits)} AI credits.`);
    } catch (err) {
      toast.error("Credit update failed", err instanceof Error ? err.message : "Could not adjust credits.");
    } finally {
      setSavingCredits(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Google Admin required</h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Sign in with your verified Google Admin account to view users, edit plans, and adjust AI
          credit balances.
        </p>
        <Button className="mt-4" variant="primary" size="sm" loading={signingIn} onClick={() => void signIn()}>
          <ShieldCheck className="size-4" aria-hidden="true" />
          Sign in with Google
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            Users &amp; Credits
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            {formatNumber(rows.length)} loaded · {formatNumber(totals.paid)} paid ·{" "}
            <span className="font-mono tabular-nums">{formatNumber(totals.totalCredits)}</span> total AI credits
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleExport} disabled={filtered.length === 0}>
            <Download className="size-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Button variant="secondary" size="sm" loading={loading} onClick={() => void loadInitial()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-1">
          {TIER_FILTERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={tierFilter === opt.value}
              onClick={() => setTierFilter(opt.value)}
              className={cn(
                "h-8 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors",
                tierFilter === opt.value
                  ? "bg-brand-500 text-white"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search name, email, or UID…"
            aria-label="Search users"
            className="h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] ps-9 pe-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/35 bg-red-500/[0.06] px-4 py-3 text-[13px] text-red-500">
          {error}
        </div>
      ) : null}

      {loading && rows.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">Loading users…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-12 text-center">
          <p className="text-sm font-medium text-[var(--text-ink)]">No matching users</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Try clearing your search or selecting a different plan filter.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <table className="w-full min-w-[740px] border-collapse text-start text-[13px]">
            <thead>
              <tr className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]">
                <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">User</th>
                <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Plan</th>
                <th scope="col" className="px-4 py-3 text-end font-medium text-[var(--text-muted)]">Credits</th>
                <th scope="col" className="px-4 py-3 text-end font-medium text-[var(--text-muted)]">AI runs (mo)</th>
                <th scope="col" className="px-4 py-3 text-end font-medium text-[var(--text-muted)]">Joined</th>
                <th scope="col" className="px-4 py-3 text-end font-medium text-[var(--text-muted)]">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-line)]">
              {filtered.map((row) => (
                <tr key={row.uid} className="transition-colors hover:bg-[var(--surface-card-2)]/60">
                  <td className="px-4 py-3">
                    <p className="font-medium text-[var(--text-ink)]">{row.displayName}</p>
                    <p className="text-xs text-[var(--text-muted)]">{row.email || row.uid}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "capitalize font-medium",
                        row.plan === "business"
                          ? "text-sky-500"
                          : row.plan === "pro"
                            ? "text-emerald-500"
                            : "text-[var(--text-muted)]",
                      )}
                    >
                      {row.plan}
                    </span>
                    {row.plan !== "free" ? (
                      <span className="ms-1.5 text-xs text-[var(--text-muted)]">
                        · {row.entitlementStatus}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-end font-mono tabular-nums text-[var(--text-ink)]">
                    {formatNumber(row.creditBalance)}
                  </td>
                  <td className="px-4 py-3 text-end font-mono tabular-nums text-[var(--text-muted)]">
                    {formatNumber(row.aiMonthly)}
                  </td>
                  <td className="px-4 py-3 text-end font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {new Date(row.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-end">
                    <Button variant="ghost" size="sm" onClick={() => setSelected(row)}>
                      Manage
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore ? (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" loading={loadingMore} onClick={() => void loadMore()}>
            Load more users
          </Button>
        </div>
      ) : null}

      {/* Slide-over User Management Drawer */}
      {selected ? (
        <div className="fixed inset-0 z-[130]" role="dialog" aria-modal="true" aria-label={`Manage ${selected.displayName}`}>
          <button
            type="button"
            aria-label="Close user drawer"
            onClick={() => setSelected(null)}
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
          />
          <aside className="fixed inset-y-0 end-0 flex w-full max-w-md flex-col border-s border-[var(--surface-line)] bg-[var(--surface-card)] pt-[var(--safe-top,0px)] pb-[var(--safe-bottom,0px)] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--surface-line)] px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-[var(--text-ink)]">
                  {selected.displayName}
                </h3>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {selected.email || selected.uid}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setSelected(null)}
                className="flex size-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
              {/* Quick metrics */}
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                  <dt className="text-[var(--text-muted)]">AI credits</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
                    {formatNumber(selected.creditBalance)}
                  </dd>
                </div>
                <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                  <dt className="text-[var(--text-muted)]">AI runs this month</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
                    {formatNumber(selected.aiMonthly)}
                  </dd>
                </div>
                <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                  <dt className="text-[var(--text-muted)]">Saved favourites</dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[var(--text-ink)]">
                    {formatNumber(selected.favoriteCount)}
                  </dd>
                </div>
                <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                  <dt className="text-[var(--text-muted)]">Lifetime earned</dt>
                  <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[var(--text-ink)]">
                    {formatNumber(selected.totalCreditsEarned)}
                  </dd>
                </div>
              </dl>

              {/* Plan Entitlement */}
              <section className="space-y-3 border-t border-[var(--surface-line)] pt-5">
                <h4 className="text-sm font-semibold text-[var(--text-ink)]">Subscription Plan</h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-[var(--text-muted)]">
                    Plan tier
                    <select
                      value={planDraft}
                      onChange={(e) => setPlanDraft(e.target.value as PlanTier)}
                      className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none"
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="business">Business</option>
                    </select>
                  </label>
                  <label className="block text-xs text-[var(--text-muted)]">
                    Status
                    <select
                      value={statusDraft}
                      disabled={planDraft === "free"}
                      onChange={(e) => setStatusDraft(e.target.value as EntitlementStatus)}
                      className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none disabled:opacity-50"
                    >
                      <option value="active">Active</option>
                      <option value="trialing">Trialing</option>
                      <option value="past_due">Past due</option>
                      <option value="canceled">Canceled</option>
                    </select>
                  </label>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={savingPlan}
                  onClick={() => void handleSavePlan()}
                  className="w-full"
                >
                  Save plan
                </Button>
              </section>

              {/* Adjust AI Credits */}
              <form
                onSubmit={handleAdjustCredits}
                className="space-y-3 border-t border-[var(--surface-line)] pt-5"
              >
                <h4 className="text-sm font-semibold text-[var(--text-ink)]">Adjust AI Credits</h4>
                <p className="text-xs text-[var(--text-muted)]">
                  Use a positive number to grant bonus credits or a negative number to deduct. Every
                  adjustment is logged in the audit trail.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[25, 50, 100, 500, -25].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCreditDelta(String(preset))}
                      className="h-8 rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2.5 font-mono text-xs text-[var(--text-ink)] hover:border-brand-500/50"
                    >
                      {preset > 0 ? `+${preset}` : preset}
                    </button>
                  ))}
                </div>
                <label className="block text-xs text-[var(--text-muted)]">
                  Credit delta
                  <input
                    type="number"
                    step={1}
                    value={creditDelta}
                    onChange={(e) => setCreditDelta(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <label className="block text-xs text-[var(--text-muted)]">
                  Reason (required for audit log)
                  <input
                    type="text"
                    maxLength={120}
                    value={creditReason}
                    onChange={(e) => setCreditReason(e.target.value)}
                    placeholder="e.g. Support compensation or beta tester grant"
                    className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
                  />
                </label>
                <Button type="submit" variant="primary" size="sm" loading={savingCredits} className="w-full">
                  Apply credit adjustment
                </Button>
              </form>

              <p className="border-t border-[var(--surface-line)] pt-4 font-mono text-[11px] text-[var(--text-muted)] break-all">
                UID: {selected.uid}
              </p>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
