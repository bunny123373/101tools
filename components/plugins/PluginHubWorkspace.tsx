"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Cloud,
  Globe,
  Layers,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Webhook,
  Workflow,
  X,
} from "lucide-react";
import { usePlugins } from "@/components/providers/PluginProvider";
import { useFirebase } from "@/components/providers/FirebaseProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  WORKFLOW_MACROS,
  type BuiltinPlugin,
  type BuiltinPluginId,
  type CustomPlugin,
  type CustomPluginDraft,
  type PluginCategory,
  type WorkflowMacro,
} from "@/lib/plugins/registry";
import { CustomPluginModal } from "./CustomPluginModal";
import { UrlReaderDialog } from "./UrlReaderDialog";
import { WebhookRunDialog } from "./WebhookRunDialog";
import { WorkflowMacroRunnerModal } from "./WorkflowMacroRunnerModal";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";

type FilterTab = "all" | PluginCategory;

const FILTER_TABS: readonly { id: FilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "ai", label: "AI Capabilities" },
  { id: "workspace", label: "Workspace" },
  { id: "workflows", label: "Workflows" },
  { id: "custom", label: "Custom" },
];

function BuiltinIcon({ id }: { id: BuiltinPluginId }) {
  switch (id) {
    case "web-search":
      return <Search className="size-4" aria-hidden="true" />;
    case "url-reader":
      return <Globe className="size-4" aria-hidden="true" />;
    case "workspace-actions":
      return <Layers className="size-4" aria-hidden="true" />;
    case "workflow-macros":
      return <Workflow className="size-4" aria-hidden="true" />;
  }
}

function PluginSwitch({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
        checked
          ? "border-brand-500 bg-brand-500"
          : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]",
      )}
    >
      <span
        className={cn(
          "inline-block size-4 rounded-full bg-white shadow-sm transition-transform",
          checked ? "translate-x-5.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

export function PluginHubWorkspace() {
  const {
    builtins,
    enabledBuiltinIds,
    customPlugins,
    syncing,
    isBuiltinEnabled,
    toggleBuiltin,
    createCustomPlugin,
    updateCustomPlugin,
    toggleCustomPlugin,
    deleteCustomPlugin,
    activePluginCount,
  } = usePlugins();
  const { user: firebaseUser } = useFirebase();
  const { signIn, signingIn } = useAuth();

  const [tab, setTab] = React.useState<FilterTab>("all");
  const [query, setQuery] = React.useState("");

  const [builderOpen, setBuilderOpen] = React.useState(false);
  const [editingPlugin, setEditingPlugin] = React.useState<CustomPlugin | null>(null);
  const [deletingPlugin, setDeletingPlugin] = React.useState<CustomPlugin | null>(null);
  const [deletingBusy, setDeletingBusy] = React.useState(false);

  const [urlReaderOpen, setUrlReaderOpen] = React.useState(false);
  const [macroRunnerOpen, setMacroRunnerOpen] = React.useState(false);
  const [selectedMacroId, setSelectedMacroId] = React.useState<WorkflowMacro["id"] | undefined>(
    undefined,
  );
  const [runningWebhook, setRunningWebhook] = React.useState<CustomPlugin | null>(null);

  const q = query.trim().toLowerCase();

  const filteredBuiltins = React.useMemo(() => {
    if (tab === "custom") return [];
    return builtins.filter((plugin) => {
      if (tab !== "all" && plugin.category !== tab) return false;
      if (!q) return true;
      return (
        plugin.name.toLowerCase().includes(q) ||
        plugin.tagline.toLowerCase().includes(q) ||
        plugin.description.toLowerCase().includes(q)
      );
    });
  }, [builtins, tab, q]);

  const filteredCustom = React.useMemo(() => {
    if (tab !== "all" && tab !== "custom") return [];
    return customPlugins.filter((plugin) => {
      if (!q) return true;
      return (
        plugin.name.toLowerCase().includes(q) ||
        plugin.description.toLowerCase().includes(q) ||
        (plugin.slashCommand?.toLowerCase().includes(q) ?? false) ||
        (plugin.webhookUrl?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [customPlugins, tab, q]);

  const handleSaveCustom = async (draft: CustomPluginDraft, existingId?: string) => {
    if (existingId) {
      await updateCustomPlugin(existingId, draft);
      toast.success("Plugin updated", `"${draft.name}" changes saved.`);
    } else {
      await createCustomPlugin(draft);
      toast.success("Plugin created", `"${draft.name}" is now active.`);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingPlugin || deletingBusy) return;
    setDeletingBusy(true);
    try {
      const removedName = deletingPlugin.name;
      await deleteCustomPlugin(deletingPlugin.id);
      setDeletingPlugin(null);
      toast.success("Plugin deleted", `"${removedName}" was removed.`);
    } catch {
      toast.error("Could not delete plugin");
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleBuiltinAction = (plugin: BuiltinPlugin) => {
    if (plugin.id === "url-reader") {
      setUrlReaderOpen(true);
      return;
    }
    if (plugin.id === "workflow-macros") {
      setSelectedMacroId(WORKFLOW_MACROS[0]!.id);
      setMacroRunnerOpen(true);
    }
  };

  const totalPlugins = builtins.length + customPlugins.length;

  return (
    <div className="space-y-8">
      {/* Top metrics & sync strip */}
      <div className="flex flex-col gap-4 border-b border-[var(--surface-line)] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-7 gap-y-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Active
            </p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
              {activePluginCount}
              <span className="text-[14px] font-normal text-[var(--text-muted)]">
                {" "}
                / {totalPlugins}
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Built-in
            </p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
              {enabledBuiltinIds.length}
              <span className="text-[14px] font-normal text-[var(--text-muted)]">
                {" "}
                / {builtins.length}
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">
              Custom
            </p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
              {customPlugins.length}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
            <Cloud className="size-3.5 text-brand-500" aria-hidden="true" />
            {firebaseUser ? (
              <span>
                {syncing
                  ? "Syncing with Google account…"
                  : `Cloud synced · ${firebaseUser.email ?? "Google account"}`}
              </span>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signIn()}
                className="underline-offset-2 hover:text-[var(--text-ink)] hover:underline"
              >
                Saved locally · Sign in to sync
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingPlugin(null);
              setBuilderOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white transition-colors hover:bg-brand-600"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>New Plugin</span>
          </button>
        </div>
      </div>

      {/* Filter bar & search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter plugins by category"
          className="scrollbar-none flex items-center gap-1 overflow-x-auto"
        >
          {FILTER_TABS.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center rounded-lg px-3 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search plugins or /commands…"
            aria-label="Search plugins"
            className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] pr-3 pl-9 text-base text-[var(--text-ink)] outline-none transition-colors focus:border-[var(--surface-line-strong)] sm:text-sm"
          />
        </div>
      </div>

      {/* Built-in Plugins Grid */}
      {filteredBuiltins.length > 0 ? (
        <section aria-labelledby="builtin-plugins-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="builtin-plugins-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]"
            >
              Built-in Plugins
            </h2>
            <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
              {filteredBuiltins.length} shown
            </span>
          </div>

          <div className="stagger-grid grid gap-3.5 md:grid-cols-2">
            {filteredBuiltins.map((plugin) => {
              const enabled = isBuiltinEnabled(plugin.id);
              const scopeLabel = plugin.scopes
                .map((s) => (s === "ai-chat" ? "AI Chat" : "Tools"))
                .join(" · ");

              return (
                <article
                  key={plugin.id}
                  className="card-hover flex flex-col justify-between rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--surface-card-2)] text-brand-500">
                          <BuiltinIcon id={plugin.id} />
                        </span>
                        <div>
                          <h3 className="text-[15px] font-semibold text-[var(--text-ink)]">
                            {plugin.name}
                          </h3>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            {scopeLabel} · {enabled ? "Active" : "Paused"}
                          </p>
                        </div>
                      </div>
                      <PluginSwitch
                        checked={enabled}
                        label={`Toggle ${plugin.name}`}
                        onChange={() => {
                          void toggleBuiltin(plugin.id);
                          toast.success(
                            enabled ? `${plugin.name} paused` : `${plugin.name} enabled`,
                          );
                        }}
                      />
                    </div>

                    <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                      {plugin.description}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[var(--surface-line)] pt-3.5">
                    <span className="text-[12px] text-[var(--text-muted)]">{plugin.tagline}</span>
                    {plugin.actionHref ? (
                      <Link
                        href={plugin.actionHref}
                        className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-brand-500 hover:underline"
                      >
                        <span>{plugin.actionLabel}</span>
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleBuiltinAction(plugin)}
                        className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-brand-500 hover:underline"
                      >
                        <span>{plugin.actionLabel}</span>
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Custom Plugins Section */}
      {tab === "all" || tab === "custom" ? (
        <section aria-labelledby="custom-plugins-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="custom-plugins-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]"
            >
              Your Custom Plugins
            </h2>
            <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
              {filteredCustom.length} saved
            </span>
          </div>

          {filteredCustom.length === 0 ? (
            <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-dashed border-[var(--surface-line-strong)] bg-[var(--surface-card)]/60 p-6 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <p className="text-[14.5px] font-semibold text-[var(--text-ink)]">
                  {q ? "No custom plugins match that search" : "Build your own Prompt or Webhook plugin"}
                </p>
                <p className="max-w-xl text-[13px] text-[var(--text-muted)]">
                  Create reusable AI Chat slash commands (like <code className="font-mono">/release-notes</code>) or connect HTTPS API webhooks and sync them to your Google account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingPlugin(null);
                  setBuilderOpen(true);
                }}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-4 text-[13px] font-medium text-[var(--text-ink)] transition-colors hover:border-brand-500"
              >
                <Plus className="size-4 text-brand-500" aria-hidden="true" />
                <span>Create custom plugin</span>
              </button>
            </div>
          ) : (
            <div className="stagger-grid grid gap-3.5 md:grid-cols-2">
              {filteredCustom.map((plugin) => (
                <article
                  key={plugin.id}
                  className="card-hover flex flex-col justify-between rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--surface-card-2)] text-brand-500">
                          {plugin.kind === "webhook" ? (
                            <Webhook className="size-4" aria-hidden="true" />
                          ) : (
                            <Sparkles className="size-4" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-[15px] font-semibold text-[var(--text-ink)]">
                            {plugin.name}
                          </h3>
                          <p className="truncate text-[12px] text-[var(--text-muted)]">
                            {plugin.kind === "webhook"
                              ? `Webhook · ${plugin.webhookMethod ?? "POST"}`
                              : `Prompt Skill${plugin.slashCommand ? ` · /${plugin.slashCommand}` : ""}`}
                            {" · "}
                            {plugin.enabled ? "Active" : "Paused"}
                          </p>
                        </div>
                      </div>
                      <PluginSwitch
                        checked={plugin.enabled}
                        label={`Toggle ${plugin.name}`}
                        onChange={() => void toggleCustomPlugin(plugin.id)}
                      />
                    </div>

                    <p className="mt-3 text-[13.5px] leading-relaxed text-[var(--text-muted)]">
                      {plugin.description ||
                        (plugin.kind === "webhook"
                          ? plugin.webhookUrl
                          : plugin.promptInstruction?.slice(0, 140))}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--surface-line)] pt-3.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPlugin(plugin);
                          setBuilderOpen(true);
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingPlugin(plugin)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>

                    {plugin.kind === "webhook" ? (
                      <button
                        type="button"
                        onClick={() => setRunningWebhook(plugin)}
                        className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-500 hover:underline"
                      >
                        <Play className="size-3.5" aria-hidden="true" />
                        <span>Run webhook</span>
                      </button>
                    ) : (
                      <Link
                        href="/tools/ai/chat"
                        className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-500 hover:underline"
                      >
                        <span>Use in AI Chat</span>
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Chained Workflow Macros Launcher */}
      {tab === "all" || tab === "workflows" ? (
        <section aria-labelledby="workflow-macros-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="workflow-macros-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]"
            >
              Chained Workflow Macros
            </h2>
            <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
              {WORKFLOW_MACROS.length} recipes
            </span>
          </div>

          <div className="stagger-grid grid gap-3.5 sm:grid-cols-2">
            {WORKFLOW_MACROS.map((macro) => (
              <div
                key={macro.id}
                className="card-hover flex flex-col justify-between rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4"
              >
                <div>
                  <h3 className="text-[14.5px] font-semibold text-[var(--text-ink)]">
                    {macro.name}
                  </h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                    {macro.description}
                  </p>
                  <p className="mt-2.5 text-[11.5px] text-[var(--text-muted)]">
                    {macro.steps.join(" → ")}
                  </p>
                </div>
                <div className="mt-3.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMacroId(macro.id);
                      setMacroRunnerOpen(true);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 text-[12px] font-medium text-[var(--text-ink)] hover:border-brand-500"
                  >
                    <Play className="size-3 text-brand-500" aria-hidden="true" />
                    <span>Launch macro</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Modals */}
      <CustomPluginModal
        open={builderOpen}
        editingPlugin={editingPlugin}
        onClose={() => {
          setBuilderOpen(false);
          setEditingPlugin(null);
        }}
        onSave={handleSaveCustom}
      />

      <UrlReaderDialog
        open={urlReaderOpen}
        onClose={() => setUrlReaderOpen(false)}
      />

      <WorkflowMacroRunnerModal
        open={macroRunnerOpen}
        initialMacroId={selectedMacroId}
        onClose={() => setMacroRunnerOpen(false)}
      />

      <WebhookRunDialog
        open={Boolean(runningWebhook)}
        plugin={runningWebhook}
        onClose={() => setRunningWebhook(null)}
      />

      {/* Delete confirmation dialog */}
      {deletingPlugin ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-plugin-title"
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deletingBusy) setDeletingPlugin(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="delete-plugin-title"
                className="text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Delete custom plugin?
              </h2>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingPlugin(null)}
                aria-label="Cancel delete"
                className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
              Remove <span className="font-medium text-[var(--text-ink)]">{deletingPlugin.name}</span> from your Plugin Hub and AI Chat? This cannot be undone.
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingPlugin(null)}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-red-600 px-4 text-[13px] font-medium text-white hover:bg-red-700 disabled:opacity-40"
              >
                {deletingBusy ? "Deleting…" : "Delete plugin"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
