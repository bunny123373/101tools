"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Download, RefreshCw, Search, Trash2 } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { downloadCsv } from "@/lib/admin/csv";
import {
  deleteFirestoreContactMessage,
  deleteFirestoreToolRequest,
  listFirestoreContactMessages,
  listFirestoreToolRequests,
  updateFirestoreToolRequestStatus,
  type AdminContactMessageRow,
  type AdminToolRequestRow,
} from "@/lib/firebase/admin-console";
import { AdminRequestsClient } from "./AdminRequestsClient";
import type { ToolRequestRecord } from "@/lib/storage";
import { toast } from "@/lib/utils/toast";
import { formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

type RequestStatus = AdminToolRequestRow["status"];
const STATUSES: RequestStatus[] = ["pending", "planned", "completed", "declined"];

export function AdminInboxClient({ legacyInitial }: { legacyInitial: ToolRequestRecord[] }) {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "messages" ? "messages" : "requests";
  const { user, isAdmin } = useAuth();

  const [tab, setTab] = React.useState<"requests" | "messages">(initialTab);
  const [requests, setRequests] = React.useState<AdminToolRequestRow[]>([]);
  const [messages, setMessages] = React.useState<AdminContactMessageRow[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState<"all" | RequestStatus>("all");
  const [search, setSearch] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<
    | { kind: "request"; item: AdminToolRequestRow }
    | { kind: "message"; item: AdminContactMessageRow }
    | null
  >(null);

  const load = React.useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [reqs, msgs] = await Promise.all([
        listFirestoreToolRequests(100),
        listFirestoreContactMessages(100),
      ]);
      setRequests(reqs);
      setMessages(msgs);
    } catch (err) {
      toast.error("Load failed", err instanceof Error ? err.message : "Could not load inbox.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  React.useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-xs text-[var(--text-muted)]">
          Showing server submission store (password session). Sign in with Google Admin to triage
          live Firestore tool requests and contact messages.
        </p>
        <AdminRequestsClient initial={legacyInitial} />
      </div>
    );
  }

  const q = search.trim().toLowerCase();
  const visibleRequests = requests.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (!q) return true;
    return `${r.toolName} ${r.category} ${r.description} ${r.email ?? ""}`.toLowerCase().includes(q);
  });

  const visibleMessages = messages.filter((m) => {
    if (!q) return true;
    return `${m.name} ${m.email} ${m.message} ${m.context ?? ""}`.toLowerCase().includes(q);
  });

  const handleStatusChange = async (req: AdminToolRequestRow, status: RequestStatus) => {
    if (!user || busyId) return;
    setBusyId(req.id);
    try {
      await updateFirestoreToolRequestStatus(user, req.id, req.toolName, status);
      setRequests((prev) => prev.map((item) => (item.id === req.id ? { ...item, status } : item)));
      toast.success(`Marked ${status}`, req.toolName);
    } catch (err) {
      toast.error("Update failed", err instanceof Error ? err.message : "Could not update request.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteTarget) return;
    setBusyId(deleteTarget.item.id);
    try {
      if (deleteTarget.kind === "request") {
        await deleteFirestoreToolRequest(user, deleteTarget.item.id, deleteTarget.item.toolName);
        setRequests((prev) => prev.filter((item) => item.id !== deleteTarget.item.id));
        toast.info("Request deleted", deleteTarget.item.toolName);
      } else {
        await deleteFirestoreContactMessage(user, deleteTarget.item.id, deleteTarget.item.email);
        setMessages((prev) => prev.filter((item) => item.id !== deleteTarget.item.id));
        toast.info("Message deleted", deleteTarget.item.email);
      }
    } catch (err) {
      toast.error("Delete failed", err instanceof Error ? err.message : "Could not delete entry.");
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  };

  const handleExport = () => {
    if (tab === "requests") {
      downloadCsv(
        `balu-tool-requests-${new Date().toISOString().slice(0, 10)}.csv`,
        ["ID", "Tool Name", "Category", "Status", "Email", "Description", "Reason", "Created"],
        visibleRequests.map((r) => [r.id, r.toolName, r.category, r.status, r.email ?? "", r.description, r.reason ?? "", r.createdAt]),
      );
      toast.success("CSV exported", `${visibleRequests.length} request(s) downloaded.`);
    } else {
      downloadCsv(
        `balu-contact-messages-${new Date().toISOString().slice(0, 10)}.csv`,
        ["ID", "Name", "Email", "Context", "Message", "Created"],
        visibleMessages.map((m) => [m.id, m.name, m.email, m.context ?? "", m.message, m.createdAt]),
      );
      toast.success("CSV exported", `${visibleMessages.length} message(s) downloaded.`);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-1">
          <button
            type="button"
            aria-pressed={tab === "requests"}
            onClick={() => setTab("requests")}
            className={cn(
              "h-8 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors",
              tab === "requests" ? "bg-brand-500 text-white" : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
            )}
          >
            Tool Requests ({requests.length})
          </button>
          <button
            type="button"
            aria-pressed={tab === "messages"}
            onClick={() => setTab("messages")}
            className={cn(
              "h-8 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-colors",
              tab === "messages" ? "bg-brand-500 text-white" : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
            )}
          >
            Contact Messages ({messages.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleExport}>
            <Download className="size-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Button variant="secondary" size="sm" loading={loading} onClick={() => void load()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {tab === "requests" ? (
          <div className="flex flex-wrap gap-1.5">
            {(["all", ...STATUSES] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={statusFilter === st}
                onClick={() => setStatusFilter(st)}
                className={cn(
                  "h-8 rounded-md border px-2.5 text-xs font-medium capitalize transition-colors",
                  statusFilter === st
                    ? "border-brand-500/40 bg-brand-500/10 text-brand-500"
                    : "border-[var(--surface-line)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                )}
              >
                {st}
              </button>
            ))}
          </div>
        ) : (
          <div />
        )}

        <div className="relative sm:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === "requests" ? "Search requests…" : "Search messages…"}
            className="h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] ps-9 pe-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
          />
        </div>
      </div>

      {loading && requests.length === 0 && messages.length === 0 ? (
        <p className="text-[13px] text-[var(--text-muted)]">Loading inbox…</p>
      ) : tab === "requests" ? (
        visibleRequests.length === 0 ? (
          <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-12 text-center text-sm text-[var(--text-muted)]">
            No matching tool requests.
          </div>
        ) : (
          <ul className="grid gap-3">
            {visibleRequests.map((req) => (
              <li
                key={req.id}
                className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h3 className="text-[14px] font-semibold text-[var(--text-ink)]">{req.toolName}</h3>
                    <span className="text-xs text-[var(--text-muted)]">{req.category}</span>
                    <span className="text-xs text-[var(--text-muted)]">·</span>
                    <span
                      className={cn(
                        "text-xs font-medium capitalize",
                        req.status === "completed"
                          ? "text-emerald-500"
                          : req.status === "planned"
                            ? "text-sky-500"
                            : req.status === "declined"
                              ? "text-red-500"
                              : "text-amber-500",
                      )}
                    >
                      {req.status}
                    </span>
                  </div>
                  <time className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {formatDateTime(req.createdAt)}
                  </time>
                </div>

                <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {req.description}
                </p>
                {req.email ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    Submitted by <a href={`mailto:${req.email}`} className="text-brand-500 hover:underline">{req.email}</a>
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--surface-line)] pt-3">
                  {STATUSES.map((st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={req.status === st ? "primary" : "ghost"}
                      disabled={busyId === req.id || req.status === st}
                      onClick={() => void handleStatusChange(req, st)}
                      className="capitalize"
                    >
                      {st}
                    </Button>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ms-auto"
                    disabled={busyId === req.id}
                    onClick={() => setDeleteTarget({ kind: "request", item: req })}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : visibleMessages.length === 0 ? (
        <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-12 text-center text-sm text-[var(--text-muted)]">
          No matching contact messages.
        </div>
      ) : (
        <ul className="grid gap-3">
          {visibleMessages.map((msg) => (
            <li
              key={msg.id}
              className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[14px] font-semibold text-[var(--text-ink)]">
                  {msg.name}{" "}
                  <a href={`mailto:${msg.email}`} className="ms-1 text-xs font-normal text-brand-500 hover:underline">
                    {msg.email}
                  </a>
                </p>
                <time className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {formatDateTime(msg.createdAt)}
                </time>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-muted)]">
                {msg.message}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-[var(--surface-line)] pt-2.5">
                <span className="text-[11px] text-[var(--text-muted)]">{msg.context ?? ""}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === msg.id}
                  onClick={() => setDeleteTarget({ kind: "message", item: msg })}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={deleteTarget?.kind === "request" ? "Delete this request?" : "Delete this message?"}
        message="This record will be permanently removed from Firestore."
        confirmLabel="Delete"
        destructive
        loading={busyId === deleteTarget?.item.id}
      />
    </div>
  );
}
