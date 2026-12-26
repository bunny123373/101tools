"use client";

import * as React from "react";
import { Download, RotateCcw, Save, Search } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { ToolIcon } from "@/components/tools/ToolIcon";
import { downloadCsv } from "@/lib/admin/csv";
import {
  DEFAULT_TOOL_OVERRIDES,
  getToolOverrides,
  saveToolOverrides,
  type ToolOverrides,
} from "@/lib/firebase/admin-console";
import { CATEGORY_MAP, CATEGORY_ORDER, type ToolCategory, type ToolIconName } from "@/lib/tools/registry";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

export interface AdminToolRowInput {
  id: string;
  name: string;
  category: ToolCategory;
  route: string;
  icon: ToolIconName;
  processing: string;
  status: "stable" | "beta" | "setup-required";
  addedOn: string;
  popular: boolean;
  wired: boolean;
}

type OverrideFilter = "all" | "featured" | "hidden" | "beta" | "disabled";

function toggleInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

function serializeOverrides(o: ToolOverrides): string {
  return JSON.stringify({
    featuredIds: [...o.featuredIds].sort(),
    hiddenIds: [...o.hiddenIds].sort(),
    betaIds: [...o.betaIds].sort(),
    disabledIds: [...o.disabledIds].sort(),
  });
}

export function AdminToolsClient({ tools }: { tools: AdminToolRowInput[] }) {
  const { user, isAdmin } = useAuth();
  const [overrides, setOverrides] = React.useState<ToolOverrides>(DEFAULT_TOOL_OVERRIDES);
  const [savedOverrides, setSavedOverrides] = React.useState<ToolOverrides>(DEFAULT_TOOL_OVERRIDES);
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState<"all" | ToolCategory>("all");
  const [stateFilter, setStateFilter] = React.useState<OverrideFilter>("all");

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getToolOverrides()
      .then((data) => {
        if (cancelled) return;
        setOverrides(data);
        setSavedOverrides(data);
      })
      .catch(() => {
        // Keep defaults if offline or uninitialized.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = serializeOverrides(overrides) !== serializeOverrides(savedOverrides);

  const visible = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return tools.filter((tool) => {
      if (category !== "all" && tool.category !== category) return false;
      if (stateFilter === "featured" && !overrides.featuredIds.includes(tool.id)) return false;
      if (stateFilter === "hidden" && !overrides.hiddenIds.includes(tool.id)) return false;
      if (stateFilter === "beta" && !overrides.betaIds.includes(tool.id)) return false;
      if (stateFilter === "disabled" && !overrides.disabledIds.includes(tool.id)) return false;
      if (!q) return true;
      return `${tool.name} ${tool.id} ${tool.category} ${tool.processing}`.toLowerCase().includes(q);
    });
  }, [tools, search, category, stateFilter, overrides]);

  const handleToggle = (key: "featuredIds" | "hiddenIds" | "betaIds" | "disabledIds", id: string) => {
    if (!isAdmin) {
      toast.info("Google Admin required", "Sign in with Google Admin to save catalog overrides.");
      return;
    }
    setOverrides((prev) => ({ ...prev, [key]: toggleInList(prev[key], id) }));
  };

  const handleSave = async () => {
    if (!user || !isAdmin || saving) return;
    setSaving(true);
    try {
      await saveToolOverrides(user, overrides);
      setSavedOverrides(overrides);
      toast.success("Tool overrides saved", "Live catalog flags updated in Firestore.");
    } catch (err) {
      toast.error("Save failed", err instanceof Error ? err.message : "Could not save overrides.");
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    downloadCsv(
      `balu-tools-${new Date().toISOString().slice(0, 10)}.csv`,
      ["ID", "Name", "Category", "Mode", "Status", "Wired", "Featured Override", "Hidden Override", "Beta Override", "Paused Override"],
      visible.map((t) => [
        t.id,
        t.name,
        t.category,
        t.processing,
        t.status,
        t.wired ? "yes" : "no",
        overrides.featuredIds.includes(t.id) ? "yes" : "no",
        overrides.hiddenIds.includes(t.id) ? "yes" : "no",
        overrides.betaIds.includes(t.id) ? "yes" : "no",
        overrides.disabledIds.includes(t.id) ? "yes" : "no",
      ]),
    );
    toast.success("CSV exported", `${visible.length} tool row(s) downloaded.`);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Live override KPIs */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Featured overrides" value={overrides.featuredIds.length} />
        <MiniStat label="Hidden tools" value={overrides.hiddenIds.length} />
        <MiniStat label="Beta overrides" value={overrides.betaIds.length} />
        <MiniStat label="Paused tools" value={overrides.disabledIds.length} />
      </dl>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tools…"
              aria-label="Search tools"
              className="h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] ps-9 pe-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as "all" | ToolCategory)}
            aria-label="Filter by category"
            className="h-9 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none"
          >
            <option value="all">All categories</option>
            {CATEGORY_ORDER.map((slug) => (
              <option key={slug} value={slug}>
                {CATEGORY_MAP[slug].name}
              </option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as OverrideFilter)}
            aria-label="Filter by override"
            className="h-9 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none"
          >
            <option value="all">All states</option>
            <option value="featured">Featured override</option>
            <option value="hidden">Hidden</option>
            <option value="beta">Beta override</option>
            <option value="disabled">Paused</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dirty ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setOverrides(savedOverrides)}
                disabled={saving}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Reset
              </Button>
              <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSave()}>
                <Save className="size-3.5" aria-hidden="true" />
                Save overrides
              </Button>
            </>
          ) : null}
          <Button variant="secondary" size="sm" onClick={handleExport} disabled={visible.length === 0}>
            <Download className="size-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      {loading ? <p className="text-xs text-[var(--text-muted)]">Loading live tool overrides…</p> : null}

      <div className="overflow-x-auto rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
        <table className="w-full min-w-[760px] border-collapse text-start text-[13px]">
          <thead>
            <tr className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]">
              <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Tool</th>
              <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Category</th>
              <th scope="col" className="px-4 py-3 font-medium text-[var(--text-muted)]">Status</th>
              <th scope="col" className="px-4 py-3 text-center font-medium text-[var(--text-muted)]">Featured</th>
              <th scope="col" className="px-4 py-3 text-center font-medium text-[var(--text-muted)]">Beta</th>
              <th scope="col" className="px-4 py-3 text-center font-medium text-[var(--text-muted)]">Hidden</th>
              <th scope="col" className="px-4 py-3 text-center font-medium text-[var(--text-muted)]">Paused</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--surface-line)]">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
                  No tools match the current filters.
                </td>
              </tr>
            ) : (
              visible.map((tool) => {
                const isFeatured = overrides.featuredIds.includes(tool.id);
                const isBeta = overrides.betaIds.includes(tool.id);
                const isHidden = overrides.hiddenIds.includes(tool.id);
                const isDisabled = overrides.disabledIds.includes(tool.id);
                return (
                  <tr key={tool.id} className="hover:bg-[var(--surface-card-2)]/60">
                    <td className="px-4 py-2.5">
                      <a href={tool.route} className="flex items-center gap-2 font-medium text-[var(--text-ink)] hover:underline">
                        <ToolIcon name={tool.icon} size={14} />
                        <span>{tool.name}</span>
                      </a>
                      <p className="mt-0.5 ps-6 font-mono text-[11px] text-[var(--text-muted)]">
                        {tool.id} · {tool.processing}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-[var(--text-muted)]">
                      {CATEGORY_MAP[tool.category].name}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span
                        className={cn(
                          tool.wired
                            ? tool.status === "stable"
                              ? "text-emerald-500"
                              : "text-amber-500"
                            : "text-brand-500",
                        )}
                      >
                        {tool.wired ? tool.status : "missing workspace"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToggleBtn
                        active={isFeatured}
                        label="Featured"
                        activeClass="border-brand-500/40 bg-brand-500/10 text-brand-500"
                        onClick={() => handleToggle("featuredIds", tool.id)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToggleBtn
                        active={isBeta}
                        label="Beta"
                        activeClass="border-amber-500/40 bg-amber-500/10 text-amber-500"
                        onClick={() => handleToggle("betaIds", tool.id)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToggleBtn
                        active={isHidden}
                        label="Hidden"
                        activeClass="border-slate-500/40 bg-slate-500/15 text-[var(--text-ink)]"
                        onClick={() => handleToggle("hiddenIds", tool.id)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToggleBtn
                        active={isDisabled}
                        label="Paused"
                        activeClass="border-red-500/40 bg-red-500/10 text-red-500"
                        onClick={() => handleToggle("disabledIds", tool.id)}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3">
      <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
      <dd className="mt-1 font-mono text-xl font-semibold tabular-nums text-[var(--text-ink)]">
        {value}
      </dd>
    </div>
  );
}

function ToggleBtn({
  active,
  label,
  activeClass,
  onClick,
}: {
  active: boolean;
  label: string;
  activeClass: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center rounded-md border px-2.5 text-[11px] font-medium transition-colors",
        active
          ? activeClass
          : "border-[var(--surface-line)] text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
      )}
    >
      {active ? label : "Off"}
    </button>
  );
}
