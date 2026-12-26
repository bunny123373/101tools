"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { LayoutGrid, List, Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { CATEGORIES } from "@/lib/tools/categories";
import { searchTools, type Tool } from "@/lib/tools/registry";
import type { ToolCategory, ToolIconName, ToolStatus } from "@/lib/tools/types";
import { ToolCard } from "@/components/tools/ToolCard";
import { Button } from "@/components/ui/button";
import { Input, Segmented } from "@/components/ui/form";
import { ToolEmptyState } from "@/components/tools/states";
import { ToolIcon } from "@/components/tools/ToolIcon";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getToolOverrides, type ToolOverrides } from "@/lib/firebase/admin-console";

type SortMode = "popular" | "az" | "newest" | "category";
type Density = "grid" | "list";

function sortTools(tools: readonly Tool[], mode: SortMode): readonly Tool[] {
  const list = [...tools];
  switch (mode) {
    case "az":
      return list.sort((a, b) => a.name.localeCompare(b.name));
    case "newest":
      return list.sort(
        (a, b) => b.addedOn.localeCompare(a.addedOn) || a.name.localeCompare(b.name),
      );
    case "category":
      return list.sort(
        (a, b) =>
          a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
      );
    case "popular":
    default:
      // Curated popularity first, then the search relevance we already computed.
      return list.sort(
        (a, b) => Number(Boolean(b.popular)) - Number(Boolean(a.popular)) || a.name.localeCompare(b.name),
      );
  }
}

export interface ToolsBrowserProps {
  /** All tools, or just this category's when rendered on a category page. */
  tools: readonly Tool[];
  /** Locked category for a category landing page. */
  lockedCategory?: ToolCategory;
  /** Server-resolved runtime status overrides keyed by tool id. */
  statusMap?: Record<string, ToolStatus>;
}

/**
 * The /tools browser. Filtering, sorting and search all run against the
 * registry in memory — no request, so results are instant.
 *
 * The `?q=` / `?category=` / `?sort=` params are read on mount and written back
 * on change, which makes filtered views linkable and shareable without a
 * server round trip.
 */
export function ToolsBrowser({ tools, lockedCategory, statusMap }: ToolsBrowserProps) {
  const searchParams = useSearchParams();
  const { messages, fmt } = useLanguage();

  const sortOptions = React.useMemo<{ value: SortMode; label: string }[]>(
    () => [
      { value: "popular", label: messages.toolsBrowser.popular },
      { value: "az", label: messages.toolsBrowser.az },
      { value: "newest", label: messages.toolsBrowser.newest },
      { value: "category", label: messages.toolsBrowser.category },
    ],
    [messages],
  );

  const [query, setQuery] = React.useState(searchParams.get("q") ?? "");
  const [category, setCategory] = React.useState<ToolCategory | "all">(
    lockedCategory ?? ((searchParams.get("category") as ToolCategory | null) ?? "all"),
  );
  const [sort, setSort] = React.useState<SortMode>(
    (searchParams.get("sort") as SortMode | null) ?? "popular",
  );
  const [density, setDensity] = React.useState<Density>("grid");
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [overrides, setOverrides] = React.useState<ToolOverrides | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void getToolOverrides()
      .then((data) => {
        if (!cancelled) setOverrides(data);
      })
      .catch(() => {
        // Silent fail — static catalog works offline.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the URL in sync so the view can be shared and survives a refresh.
  React.useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (!lockedCategory && category !== "all") params.set("category", category);
    if (sort !== "popular") params.set("sort", sort);
    const next = params.toString();
    window.history.replaceState(null, "", next ? `?${next}` : window.location.pathname);
  }, [query, category, sort, lockedCategory]);

  const effectiveTools = React.useMemo(() => {
    if (!overrides) return tools;
    const hiddenSet = new Set(overrides.hiddenIds);
    const featuredSet = new Set(overrides.featuredIds);
    return tools
      .filter((t) => !hiddenSet.has(t.id))
      .map((t) => (featuredSet.has(t.id) ? { ...t, popular: true } : t));
  }, [tools, overrides]);

  const effectiveStatusMap = React.useMemo(() => {
    if (!overrides) return statusMap;
    const next: Record<string, ToolStatus> = { ...(statusMap ?? {}) };
    for (const id of overrides.betaIds) next[id] = "beta";
    for (const id of overrides.disabledIds) next[id] = "setup-required";
    return next;
  }, [statusMap, overrides]);

  const results = React.useMemo(() => {
    const activeCat = lockedCategory ?? (category === "all" ? undefined : category);
    const hiddenSet = overrides ? new Set(overrides.hiddenIds) : null;
    const featuredSet = overrides ? new Set(overrides.featuredIds) : null;
    const searched = query.trim()
      ? searchTools(query, { category: activeCat, limit: 200 })
          .filter((tool) => !hiddenSet?.has(tool.id))
          .map((tool) => (featuredSet?.has(tool.id) ? { ...tool, popular: true } : tool))
      : activeCat
        ? effectiveTools.filter((tool) => tool.category === activeCat)
        : effectiveTools;
    return sortTools(searched, sort);
  }, [query, sort, effectiveTools, lockedCategory, category, overrides]);

  const categoryCounts = React.useMemo(() => {
    const counts = new Map<ToolCategory, number>();
    for (const tool of tools) counts.set(tool.category, (counts.get(tool.category) ?? 0) + 1);
    return counts;
  }, [tools]);

  const hasFilters = query.trim().length > 0 || (!lockedCategory && category !== "all");

  const reset = () => {
    setQuery("");
    if (!lockedCategory) setCategory("all");
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Search + view controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <label htmlFor="tools-search" className="sr-only">
            {messages.toolsBrowser.searchLabel}
          </label>
          <Input
            id="tools-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={messages.toolsBrowser.searchPlaceholder}
            className="h-11 ps-9 pe-9 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={messages.toolsBrowser.clearSearch}
              className="absolute end-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-[var(--text-muted)] hover:text-[var(--text-ink)]"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {!lockedCategory ? (
            <Button
              variant={category !== "all" ? "primary" : "secondary"}
              onClick={() => setFiltersOpen((value) => !value)}
              aria-expanded={filtersOpen}
              aria-controls="tools-filters"
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              {messages.toolsBrowser.filter}
              {category !== "all" ? (
                <span className="ms-0.5 size-1.5 rounded-full bg-current" aria-hidden="true" />
              ) : null}
            </Button>
          ) : null}

          <Segmented
            label="View density"
            size="sm"
            value={density}
            onChange={setDensity}
            className="w-auto"
            options={[
              { value: "grid", label: "", icon: <LayoutGrid className="size-3.5" />, title: messages.toolsBrowser.gridView },
              { value: "list", label: "", icon: <List className="size-3.5" />, title: messages.toolsBrowser.listView },
            ]}
          />
        </div>
      </div>

      {/* Category + sort filters */}
      <div
        id="tools-filters"
        className={cn(
          "flex flex-col gap-3",
          !lockedCategory && !filtersOpen ? "hidden sm:flex" : "flex",
        )}
      >
        {!lockedCategory ? (
          <div className="scrollbar-none -mx-1 flex snap-x snap-mandatory gap-1.5 overflow-x-auto scroll-smooth px-1 pb-1">
            <CategoryPill
              active={category === "all"}
              onClick={() => setCategory("all")}
              label={messages.toolsBrowser.all}
              count={tools.length}
            />
            {CATEGORIES.map((item) => {
              const count = categoryCounts.get(item.slug) ?? 0;
              if (count === 0) return null;
              return (
                <CategoryPill
                  key={item.slug}
                  active={category === item.slug}
                  onClick={() => setCategory(category === item.slug ? "all" : item.slug)}
                  label={messages.categories[item.slug]}
                  count={count}
                  icon={item.icon}
                />
              );
            })}
          </div>
        ) : null}

        <div className="scrollbar-none -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5">
          <span className="shrink-0 text-[12px] text-[var(--text-muted)]">
            {messages.toolsBrowser.sort}
          </span>
          <Segmented
            label={messages.toolsBrowser.sort}
            size="sm"
            value={sort}
            onChange={setSort}
            className="w-auto shrink-0"
            options={sortOptions}
          />
        </div>
      </div>

      {/* Result count + reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--surface-line)] pt-4">
        <p className="text-[13px] text-[var(--text-muted)]" role="status" aria-live="polite">
          <span className="font-mono tabular-nums text-[var(--text-ink)]">{results.length}</span>{" "}
          {results.length === 1 ? messages.toolsBrowser.tool : messages.toolsBrowser.tools}
          {query.trim() ? ` ${fmt(messages.toolsBrowser.matching, { query: query.trim() })}` : ""}
        </p>
        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={reset}>
            <X className="size-3.5" aria-hidden="true" />
            {messages.toolsBrowser.clearFilters}
          </Button>
        ) : null}
      </div>

      {/* Results */}
      {results.length === 0 ? (
        <div className="panel-hover rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <ToolEmptyState
            title={fmt(messages.toolsBrowser.noMatchTitle, { query: query.trim() })}
            description={messages.toolsBrowser.noMatchDesc}
            icon={<Search className="size-5" />}
          >
            <Button variant="secondary" size="sm" onClick={reset} className="mt-1">
              {messages.toolsBrowser.clearFilters}
            </Button>
          </ToolEmptyState>
        </div>
      ) : density === "grid" ? (
        <div className="stagger-grid grid-auto-fill-tools grid gap-2.5 sm:gap-3">
          {results.map((tool) => (
            <ToolCard key={tool.id} tool={tool} status={effectiveStatusMap?.[tool.id]} />
          ))}
        </div>
      ) : (
        <ul className="stagger-grid grid gap-2">
          {results.map((tool) => (
            <li key={tool.id}>
              <ToolCard key={tool.id} tool={tool} status={effectiveStatusMap?.[tool.id]} variant="row" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CategoryPill({
  active,
  onClick,
  label,
  count,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  icon?: ToolIconName;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors duration-150",
        active
          ? "border-brand-500/40 bg-brand-500/10 text-brand-500"
          : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
      )}
    >
      {icon ? <ToolIcon name={icon} size={13} /> : null}
      {label}
      <span className="font-mono tabular-nums opacity-60">{count}</span>
    </button>
  );
}
