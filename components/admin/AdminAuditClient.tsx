"use client";

import * as React from "react";
import { Download, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/admin/csv";
import {
  listAdminAuditLogs,
  type AdminAuditLogEntry,
  type AuditAction,
} from "@/lib/firebase/admin-console";
import { formatDateTime } from "@/lib/utils/format";
import { toast } from "@/lib/utils/toast";

const ACTION_LABELS: Record<AuditAction, string> = {
  credits_adjusted: "Credits adjusted",
  plan_updated: "Plan updated",
  site_config_updated: "Site controls saved",
  tool_overrides_updated: "Tool overrides saved",
  request_status_updated: "Request triaged",
  request_deleted: "Request deleted",
  contact_deleted: "Contact deleted",
  upi_reviewed: "UPI reviewed",
};

export function AdminAuditClient() {
  const { isAdmin, signIn, signingIn } = useAuth();
  const [entries, setEntries] = React.useState<AdminAuditLogEntry[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [actionFilter, setActionFilter] = React.useState<"all" | AuditAction>("all");
  const [search, setSearch] = React.useState("");

  const load = React.useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listAdminAuditLogs(100);
      setEntries(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load audit log.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  React.useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Google Admin required</h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Sign in with your verified Google Admin account to inspect the immutable audit trail.
        </p>
        <Button className="mt-4" variant="primary" size="sm" loading={signingIn} onClick={() => void signIn()}>
          <ShieldCheck className="size-4" aria-hidden="true" />
          Sign in with Google
        </Button>
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const visible = entries.filter((e) => {
    if (actionFilter !== "all" && e.action !== actionFilter) return false;
    if (!q) return true;
    return `${e.actorEmail} ${e.summary} ${e.targetId} ${e.action}`.toLowerCase().includes(q);
  });

  const handleExport = () => {
    downloadCsv(
      `balu-admin-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Timestamp", "Actor", "Action", "Target Type", "Target ID", "Summary"],
      visible.map((e) => [e.createdAt, e.actorEmail, e.action, e.targetType, e.targetId, e.summary]),
    );
    toast.success("CSV exported", `${visible.length} audit entry(s) downloaded.`);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            Admin Audit Log
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            Immutable record of administrative actions across users, credits, tools, and site
            controls.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleExport} disabled={visible.length === 0}>
            <Download className="size-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Button variant="secondary" size="sm" loading={loading} onClick={() => void load()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as "all" | AuditAction)}
          aria-label="Filter by action"
          className="h-9 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none sm:w-56"
        >
          <option value="all">All actions</option>
          {(Object.keys(ACTION_LABELS) as AuditAction[]).map((key) => (
            <option key={key} value={key}>
              {ACTION_LABELS[key]}
            </option>
          ))}
        </select>

        <div className="relative sm:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search summary or admin…"
            className="h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] ps-9 pe-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/35 bg-red-500/[0.06] px-4 py-3 text-[13px] text-red-500">
          {error}
        </div>
      ) : null}

      {loading && entries.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">Loading audit log…</p>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-12 text-center text-sm text-[var(--text-muted)]">
          No audit entries recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <table className="w-full min-w-[700px] border-collapse text-start text-[13px]">
            <thead>
              <tr className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]">
                <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Time</th>
                <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Action</th>
                <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Summary</th>
                <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-line)]">
              {visible.map((entry) => (
                <tr key={entry.id} className="hover:bg-[var(--surface-card-2)]/60">
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                    {formatDateTime(entry.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-[var(--text-ink)] whitespace-nowrap">
                    {ACTION_LABELS[entry.action] ?? entry.action}
                  </td>
                  <td className="px-4 py-3 text-[13px] text-[var(--text-ink)]">{entry.summary}</td>
                  <td className="px-4 py-3 text-xs text-[var(--text-muted)] whitespace-nowrap">
                    {entry.actorEmail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
