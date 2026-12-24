"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  FileStack,
  Gift,
  HardDrive,
  Heart,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  TriangleAlert,
  UserRoundCheck,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { CATEGORY_MAP, TOOL_COUNT, getTool, type Tool } from "@/lib/tools/registry";
import {
  clearAll,
  useFavorites,
  useHistory,
  useLocalStats,
  useRecent,
} from "@/lib/user/hooks";
import { getFavorites, getHistory } from "@/lib/user/store";
import { useAppSettings } from "@/lib/user/settings";
import { loadLocalChatThreads } from "@/lib/ai/chat-threads";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleProfileAvatar } from "@/components/layout/GoogleProfileAvatar";
import { useBilling } from "@/components/billing/useBilling";
import { formatBytes, formatDateTime, formatNumber, formatRelativeTime } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import { SettingsWorkspace } from "@/components/user/SettingsWorkspace";
import { BillingPanel } from "@/components/billing/BillingPanel";
import { ReferralPanel } from "@/components/billing/ReferralPanel";
import { ToolEmptyState } from "@/components/tools/states";
import { ToolIcon } from "@/components/tools/ToolIcon";
import { ToolCard } from "@/components/tools/ToolCard";
import {
  resolveClientToolStatus,
  useClientLiveCapabilities,
} from "@/components/tools/workspaces/ai/ai-client";
import { QuickLaunchStrip } from "@/components/home/QuickLaunchStrip";
import { toast } from "@/lib/utils/toast";

/* ------------------------------------------------------------------ */
/*  Shared row type                                                    */
/* ------------------------------------------------------------------ */

interface ResolvedRecent {
  tool: Tool;
  lastUsedAt: number;
  openCount: number;
}

function useResolvedRecent(): ResolvedRecent[] {
  const { recent } = useRecent();
  return React.useMemo(
    () =>
      recent
        .map((entry) => ({
          tool: getTool(entry.toolId),
          lastUsedAt: entry.lastUsedAt,
          openCount: entry.openCount,
        }))
        .filter((row): row is ResolvedRecent => row.tool !== undefined),
    [recent],
  );
}

/* ------------------------------------------------------------------ */
/*  Overview                                                           */
/* ------------------------------------------------------------------ */

function OverviewTab() {
  const stats = useLocalStats();
  const { history } = useHistory();
  const { favorites } = useFavorites();
  const recentTools = useResolvedRecent();

  return (
    <div className="flex flex-col gap-8">
      <QuickLaunchStrip />
      <section>
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Overview</h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Real numbers read from this browser. Nothing here is estimated or sampled.
        </p>

        <dl className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Stat label="Tools used" value={formatNumber(stats.toolsUsed)} hint={`of ${TOOL_COUNT}`} />
          <Stat label="Total opens" value={formatNumber(stats.totalOpens)} />
          <Stat label="Favourites" value={formatNumber(stats.favorites)} />
          <Stat
            label="Jobs completed"
            value={formatNumber(stats.jobsCompleted)}
            hint={stats.bytesProcessed > 0 ? `${formatBytes(stats.bytesProcessed)} output` : undefined}
            tone={stats.jobsCompleted > 0 ? "success" : "default"}
          />
        </dl>
      </section>

      <section>
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Recent tools</h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          {recentTools.length === 0
            ? "Nothing recorded yet"
            : `${recentTools.length} recorded, newest first`}
        </p>

        {recentTools.length === 0 ? (
          <div className="mt-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
            <ToolEmptyState
              title="No tools used yet"
              description="Open any tool and it will appear here with the time you last used it."
              icon={<Eye className="size-5" />}
            >
              <Button variant="secondary" size="sm" href="/tools" className="mt-1">
                Browse tools
              </Button>
            </ToolEmptyState>
          </div>
        ) : (
          <ul className="mt-3 grid gap-2">
            {recentTools.slice(0, 5).map(({ tool, lastUsedAt, openCount }) => (
              <li key={tool.id}>
                <Link
                  href={tool.route}
                  className="group flex items-center gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 py-2.5 transition-colors hover:border-[var(--surface-line-strong)]"
                >
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)]"
                  >
                    <ToolIcon name={tool.icon} size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--text-ink)]">
                      {tool.name}
                    </span>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      {CATEGORY_MAP[tool.category].name} · {formatRelativeTime(lastUsedAt)}
                      {openCount > 1 ? ` · opened ${openCount}×` : ""}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Favourites</h2>
        {favorites.length === 0 ? (
          <p className="mt-2 text-[13px] text-[var(--text-muted)]">
            You haven&apos;t saved any tools yet. Tap the heart on a tool card to pin it.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {favorites.slice(0, 12).map((entry) => {
              const tool = getTool(entry.toolId);
              if (!tool) return null;
              return (
                <Link
                  key={entry.toolId}
                  href={tool.route}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 py-1.5 text-[12px] text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]"
                >
                  <Heart className="size-3 fill-brand-500 text-brand-500" aria-hidden="true" />
                  {tool.name}
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {history.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
          No processing history yet. Run a tool and a metadata record appears in the History tab —
          the tool, the file name, the date, the status and the output size. Your file itself is
          never stored.
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Favourites                                                         */
/* ------------------------------------------------------------------ */

function FavoritesTab() {
  const { favorites, clear, count } = useFavorites();
  const [query, setQuery] = React.useState("");
  const [confirmClear, setConfirmClear] = React.useState(false);
  const caps = useClientLiveCapabilities();

  const tools = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return favorites
      .map((entry) => getTool(entry.toolId))
      .filter((tool): tool is Tool => tool !== undefined)
      .filter((tool) => {
        if (!q) return true;
        return `${tool.name} ${tool.description} ${CATEGORY_MAP[tool.category].name}`
          .toLowerCase()
          .includes(q);
      });
  }, [favorites, query]);

  if (count === 0) {
    return (
      <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
        <ToolEmptyState
          title="No favourites yet"
          description="Tap the heart on any tool to pin it here. Favourites are stored in this browser, so they work with no sign-in and are never transmitted to us."
          icon={<Heart className="size-5" />}
        >
          <Button variant="primary" size="sm" href="/tools" className="mt-1">
            Browse tools
          </Button>
        </ToolEmptyState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:max-w-xs sm:flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <label htmlFor="dash-favorites-search" className="sr-only">
            Filter favourites
          </label>
          <input
            id="dash-favorites-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter your favourites…"
            className="h-10 w-full rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)] pl-9 pr-3 text-sm text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setConfirmClear(true)}
          className="self-start sm:self-auto"
        >
          <Trash2 className="size-4" aria-hidden="true" />
          Clear all
        </Button>
      </div>

      {tools.length === 0 ? (
        <div className="panel-hover rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <ToolEmptyState
            title="Nothing matches that filter"
            description="Try a different word."
            icon={<Search className="size-5" />}
          />
        </div>
      ) : (
        <div className="stagger-grid grid-auto-fill-tools grid gap-3">
          {tools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} status={resolveClientToolStatus(tool, caps)} />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          clear();
          setConfirmClear(false);
          toast.info("Favourites cleared");
        }}
        title="Clear all favourites?"
        message={`This removes all ${count} saved tools from this browser. It cannot be undone.`}
        confirmLabel="Clear favourites"
        destructive
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  History                                                            */
/* ------------------------------------------------------------------ */

function HistoryTab() {
  const { history, remove, clear } = useHistory();
  const [confirmClear, setConfirmClear] = React.useState(false);

  if (history.length === 0) {
    return (
      <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
        <ToolEmptyState
          title="No processing history"
          description="When you run a tool, a metadata record appears here: the tool, the file name, the date, the status and the result size. File contents are never stored — ever."
          icon={<FileStack className="size-5" />}
        >
          <Button variant="secondary" size="sm" href="/tools" className="mt-1">
            Run a tool
          </Button>
        </ToolEmptyState>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-[var(--text-muted)]" role="status" aria-live="polite">
          <span className="font-mono tabular-nums text-[var(--text-ink)]">{history.length}</span>{" "}
          {history.length === 1 ? "record" : "records"} · newest first
        </p>
        <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
          <Trash2 className="size-4" aria-hidden="true" />
          Clear all
        </Button>
      </div>

      <ul className="grid gap-2">
        {history.map((entry) => {
          const tool = getTool(entry.toolId);
          const success = entry.status === "success";
          return (
            <li
              key={entry.id}
              className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 py-3"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border",
                  success
                    ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-500"
                    : "border-brand-500/25 bg-brand-500/10 text-brand-500",
                )}
              >
                {success ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <TriangleAlert className="size-4" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-[13px] font-medium text-[var(--text-ink)]">
                    {tool?.name ?? entry.toolId}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {CATEGORY_MAP[entry.category]?.name ?? entry.category}
                  </span>
                </div>

                <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                  {entry.fileName ?? (entry.fileCount > 1 ? `${entry.fileCount} files` : "no file")}
                  {entry.outputName ? ` → ${entry.outputName}` : ""}
                </p>

                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                  <time dateTime={new Date(entry.createdAt).toISOString()}>
                    {formatDateTime(entry.createdAt)}
                  </time>
                  <span className={success ? "text-emerald-500" : "text-brand-500"}>
                    {success ? "Completed" : "Failed"}
                  </span>
                  {entry.inputBytes !== undefined ? (
                    <span className="font-mono tabular-nums">
                      {formatBytes(entry.inputBytes)}
                      {entry.outputBytes !== undefined ? ` → ${formatBytes(entry.outputBytes)}` : ""}
                    </span>
                  ) : null}
                  <span className={entry.processing === "local" ? "text-emerald-500/80" : "text-amber-500/80"}>
                    {entry.processing === "local" ? "Local" : "Server"}
                  </span>
                </p>

                {!success && entry.errorMessage ? (
                  <p className="mt-1.5 text-[11px] leading-relaxed text-brand-500/90">
                    {entry.errorMessage}
                  </p>
                ) : null}
              </div>

              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete history record from ${formatDateTime(entry.createdAt)}`}
                onClick={() => {
                  remove(entry.id);
                  toast.info("Record deleted");
                }}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>

      <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
        This is metadata only: which tool ran, the file name, the sizes, the outcome and the
        timestamp. Never the file, and never the text you typed into a text tool.
      </p>

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          clear();
          setConfirmClear(false);
          toast.info("History cleared");
        }}
        title="Clear all history?"
        message={`This permanently deletes all ${history.length} records from this browser.`}
        confirmLabel="Delete everything"
        destructive
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Profile                                                            */
/* ------------------------------------------------------------------ */

function exportLocalBackup(settings: ReturnType<typeof useAppSettings>["settings"]) {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    favorites: getFavorites(),
    history: getHistory(),
    chatThreads: loadLocalChatThreads(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `balu-tools-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ProfileTab({ onNavigateTab }: { onNavigateTab: (tab: TabValue) => void }) {
  const {
    user,
    authReady,
    signingIn,
    workspaceConnected,
    needsWorkspaceReconnect,
    signIn,
    logOut,
  } = useAuth();
  const { snapshot } = useBilling();
  const { settings } = useAppSettings();
  const stats = useLocalStats();
  const [confirmClear, setConfirmClear] = React.useState(false);

  const handleExport = () => {
    try {
      exportLocalBackup(settings);
      toast.success("Backup downloaded", "Saved your local favourites, history, and settings.");
    } catch {
      toast.error("Export failed", "Could not create the backup file in this browser.");
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {!authReady ? (
        <div className="min-h-[160px] animate-pulse rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]" />
      ) : user ? (
        <section className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <GoogleProfileAvatar
                user={user}
                size="lg"
                status={workspaceConnected ? "connected" : "paused"}
              />
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-[var(--text-ink)]">
                  {user.displayName ?? "Google Account"}
                </h2>
                <p className="truncate text-sm text-[var(--text-muted)]">
                  {user.email ?? "Signed in with Google"}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <CheckCircle2
                    className={cn(
                      "size-3.5 shrink-0",
                      workspaceConnected ? "text-emerald-500" : "text-amber-500",
                    )}
                    aria-hidden="true"
                  />
                  {workspaceConnected
                    ? "Cloud sync & Workspace connected"
                    : "Cloud sync active"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={signingIn}
                onClick={() => void signIn({ forceAccountPicker: true })}
              >
                <UserRoundCheck className="size-3.5" aria-hidden="true" />
                Switch account
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={signingIn}
                onClick={() => void logOut()}
                className="text-brand-500 hover:bg-brand-500/10 hover:text-brand-500"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                Sign out
              </Button>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-[var(--surface-line)] pt-5 sm:grid-cols-4">
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                Plan
              </dt>
              <dd className="mt-1 text-sm font-semibold capitalize text-[var(--text-ink)]">
                {snapshot?.plan ?? "Free"}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                AI credits
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-[var(--text-ink)]">
                {(snapshot?.creditBalance ?? 0).toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                Favourites
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-[var(--text-ink)]">
                {formatNumber(stats.favorites)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                Jobs run
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-[var(--text-ink)]">
                {formatNumber(stats.jobsCompleted)}
              </dd>
            </div>
          </dl>

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--surface-line)] pt-4">
            <Button type="button" variant="secondary" size="sm" onClick={() => onNavigateTab("billing")}>
              <CreditCard className="size-3.5" aria-hidden="true" />
              Billing &amp; credits
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => onNavigateTab("referrals")}>
              <Gift className="size-3.5 text-brand-500" aria-hidden="true" />
              Refer (+50 credits)
            </Button>
            {needsWorkspaceReconnect ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={signingIn}
                onClick={() => void signIn({ withWorkspace: true })}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Connect Workspace
              </Button>
            ) : (
              <Button variant="ghost" size="sm" href="/drive">
                <HardDrive className="size-3.5" aria-hidden="true" />
                Google Drive
              </Button>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[var(--text-ink)]">
                Sign in with Google
              </h2>
              <p className="max-w-xl text-[13px] leading-relaxed text-[var(--text-muted)]">
                Local browser tools work without an account. Sign in with Google to sync favourites
                across devices, track AI credits, and earn +50 credits per friend referral.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={signingIn}
                onClick={() => void signIn()}
              >
                <LogIn className="size-4" aria-hidden="true" />
                Sign in with Google
              </Button>
              <Button variant="secondary" size="sm" href="/login">
                More options
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Real local backup & reset controls */}
      <section className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
        <div className="flex items-start gap-2.5">
          <Shield className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-[14px] font-semibold text-[var(--text-ink)]">
              Your browser data
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
              Favourites, recent tools, preferences, and local chat history are saved right in this
              browser. Export a JSON backup anytime or wipe local data in one click.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={handleExport}>
                <Download className="size-3.5" aria-hidden="true" />
                Export backup (.json)
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmClear(true)}
                className="text-rose-500 hover:bg-rose-500/10 hover:text-rose-500"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Clear local data
              </Button>
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear all local data?"
        message="This removes your browser-saved favourites, recents, and tool history. Your Google account and cloud credits are not affected."
        confirmLabel="Clear local data"
        destructive
        onConfirm={() => {
          clearAll();
          setConfirmClear(false);
          toast.success("Local data cleared");
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Settings                                                           */
/* ------------------------------------------------------------------ */

function SettingsTab() {
  return <SettingsWorkspace embedded />;
}

/* ------------------------------------------------------------------ */
/*  Shell                                                              */
/* ------------------------------------------------------------------ */

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "favorites", label: "Favourites" },
  { value: "history", label: "History" },
  { value: "billing", label: "Billing & credits" },
  { value: "referrals", label: "Refer (+50)" },
  { value: "profile", label: "Profile" },
  { value: "settings", label: "Settings" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

function isValidTab(raw: string | null): raw is TabValue {
  return TABS.some((item) => item.value === raw);
}

export function DashboardTabs() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const [tab, setTab] = React.useState<TabValue>(() =>
    isValidTab(requestedTab) ? requestedTab : "overview",
  );

  React.useEffect(() => {
    if (isValidTab(requestedTab)) {
      setTab(requestedTab);
    }
  }, [requestedTab]);

  return (
    <div>
      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto border-b border-[var(--surface-line)] px-1"
      >
        {TABS.map((item) => {
          const active = tab === item.value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`dash-panel-${item.value}`}
              id={`dash-tab-${item.value}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(item.value)}
              className={cn(
                "relative shrink-0 px-3 py-2.5 text-[13px] font-medium transition-colors",
                active
                  ? "text-[var(--text-ink)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              )}
            >
              {item.label}
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand-500"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`dash-panel-${tab}`}
        aria-labelledby={`dash-tab-${tab}`}
        tabIndex={0}
        className="animate-fade-in py-7 focus-visible:outline-none"
      >
        {tab === "overview" ? <OverviewTab /> : null}
        {tab === "favorites" ? <FavoritesTab /> : null}
        {tab === "history" ? <HistoryTab /> : null}
        {tab === "billing" ? <BillingPanel onOpenReferrals={() => setTab("referrals")} /> : null}
        {tab === "referrals" ? <ReferralPanel /> : null}
        {tab === "profile" ? <ProfileTab onNavigateTab={setTab} /> : null}
        {tab === "settings" ? <SettingsTab /> : null}
      </div>
    </div>
  );
}
