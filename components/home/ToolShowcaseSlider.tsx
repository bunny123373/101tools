"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Sparkles,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { CATEGORY_MAP, getTool, type Tool } from "@/lib/tools/registry";
import type { ToolStatus } from "@/lib/tools/types";
import { ToolIcon } from "@/components/tools/ToolIcon";
import { FavoriteButton } from "@/components/user/FavoriteButton";
import { useFavorites, useRecent } from "@/lib/user/hooks";
import { useMounted } from "@/lib/hooks";
import { useLanguage } from "@/components/providers/LanguageProvider";
import {
  resolveClientToolStatus,
  useClientLiveCapabilities,
} from "@/components/tools/workspaces/ai/ai-client";

type ShowcaseTab = "popular" | "new" | "recent" | "favorites";

interface TabDef {
  id: ShowcaseTab;
  label: string;
  viewAllHref: string;
  viewAllLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface ToolShowcaseSliderProps {
  popular: readonly Tool[];
  newest: readonly Tool[];
  statusMap: Record<string, ToolStatus>;
}

function padTwo(n: number): string {
  return String(n).padStart(2, "0");
}

export function ToolShowcaseSlider({ popular, newest, statusMap }: ToolShowcaseSliderProps) {
  const { messages } = useLanguage();
  const [activeTab, setActiveTab] = React.useState<ShowcaseTab>("popular");
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = React.useState(0);
  const [canLeft, setCanLeft] = React.useState(false);
  const [canRight, setCanRight] = React.useState(true);
  const [hasOverflow, setHasOverflow] = React.useState(true);

  const mounted = useMounted();
  const { ids: favoriteIds, count: favoriteCount } = useFavorites();
  const { recent } = useRecent();
  const caps = useClientLiveCapabilities();

  const tabs = React.useMemo<readonly TabDef[]>(
    () => [
      {
        id: "popular",
        label: messages.showcase.popular,
        viewAllHref: "/tools",
        viewAllLabel: messages.showcase.allTools,
        icon: Zap,
      },
      {
        id: "new",
        label: messages.showcase.newTab,
        viewAllHref: "/tools?sort=newest",
        viewAllLabel: messages.showcase.browseNewest,
        icon: Sparkles,
      },
      {
        id: "recent",
        label: messages.showcase.recent,
        viewAllHref: "/recent",
        viewAllLabel: messages.showcase.viewHistory,
        icon: Clock,
      },
      {
        id: "favorites",
        label: messages.showcase.favorites,
        viewAllHref: "/favorites",
        viewAllLabel: messages.showcase.manageSaved,
        icon: Heart,
      },
    ],
    [messages],
  );

  const localizedProcessingLabel = (processing: Tool["processing"]): string => {
    if (processing === "local") return messages.showcase.onDevice;
    if (processing === "ai") return messages.showcase.aiPowered;
    return messages.showcase.server;
  };

  const activeItems = React.useMemo<readonly Tool[]>(() => {
    if (activeTab === "popular") return popular;
    if (activeTab === "new") return newest;
    if (!mounted) return [];
    if (activeTab === "recent") {
      return recent
        .map((entry) => getTool(entry.toolId))
        .filter((tool): tool is Tool => Boolean(tool));
    }
    return favoriteIds
      .map((id) => getTool(id))
      .filter((tool): tool is Tool => Boolean(tool));
  }, [activeTab, popular, newest, mounted, recent, favoriteIds]);

  const syncMetrics = React.useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const overflow = maxScroll > 4;
    setHasOverflow(overflow);
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
    setProgress(overflow ? Math.min(1, Math.max(0, el.scrollLeft / maxScroll)) : 0);
  }, []);

  // Reset scroll to the start whenever the user switches sections.
  React.useEffect(() => {
    const el = trackRef.current;
    if (el) {
      el.scrollTo({ left: 0, behavior: "auto" });
    }
    const frame = requestAnimationFrame(syncMetrics);
    return () => cancelAnimationFrame(frame);
  }, [activeTab, activeItems.length, syncMetrics]);

  React.useEffect(() => {
    window.addEventListener("resize", syncMetrics);
    return () => window.removeEventListener("resize", syncMetrics);
  }, [syncMetrics]);

  const slideBy = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(296, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  const scrubTo = (nextValue: number) => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    el.scrollLeft = (nextValue / 100) * maxScroll;
    setProgress(nextValue / 100);
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = tabs.findIndex((t) => t.id === activeTab);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(index + delta + tabs.length) % tabs.length];
    if (next) setActiveTab(next.id);
  };

  const currentTab: TabDef = tabs.find((t) => t.id === activeTab) ?? tabs[0]!;
  const currentPosition =
    activeItems.length > 0 ? Math.min(activeItems.length, Math.max(1, Math.round(progress * (activeItems.length - 1)) + 1)) : 0;

  return (
    <section
      aria-label="Featured tools slider"
      className="min-w-0 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-6"
    >
      {/* Top header: title + interactive section switcher + prev/next controls */}
      <div className="flex flex-col gap-4 border-b border-[var(--surface-line)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-xl">
            Explore tools
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Slide across curated lists or jump right back into your browser history.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
          {/* Interactive segmented switcher */}
          <div
            role="tablist"
            aria-label="Tool slider sections"
            onKeyDown={handleTabKeyDown}
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-canvas)] p-1 scrollbar-none"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = tab.id === activeTab;
              const count =
                mounted && tab.id === "favorites" && favoriteCount > 0
                  ? favoriteCount
                  : mounted && tab.id === "recent" && recent.length > 0
                    ? recent.length
                    : null;

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors duration-150",
                    "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500",
                    selected
                      ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-[inset_0_0_0_1px_var(--surface-line-strong)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <Icon
                    className={cn("size-3.5 shrink-0", selected && "text-brand-500")}
                    aria-hidden="true"
                  />
                  <span>{tab.label}</span>
                  {count !== null ? (
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Slider navigation buttons */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => slideBy(-1)}
              disabled={!canLeft}
              aria-label="Previous tools"
              className="grid size-10 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-canvas)] text-[var(--text-ink)] transition-colors duration-150 hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => slideBy(1)}
              disabled={!canRight}
              aria-label="Next tools"
              className="grid size-10 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-canvas)] text-[var(--text-ink)] transition-colors duration-150 hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal slide rail */}
      {activeItems.length === 0 ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--surface-line-strong)] bg-[var(--surface-canvas)] px-6 py-12 text-center">
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)]"
          >
            {activeTab === "favorites" ? <Heart className="size-4" /> : <Clock className="size-4" />}
          </span>
          <h3 className="mt-3 text-sm font-semibold text-[var(--text-ink)]">
            {activeTab === "favorites" ? "No favourites saved yet" : "No recent tools yet"}
          </h3>
          <p className="mt-1 max-w-sm text-[13px] text-[var(--text-muted)]">
            {activeTab === "favorites"
              ? "Click the heart icon on any tool card to pin it to this slider on this device."
              : "Open any tool to build your personal quick-return list in this browser."}
          </p>
          <button
            type="button"
            onClick={() => setActiveTab("popular")}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-4 text-xs font-medium text-white transition-colors hover:bg-brand-600"
          >
            Browse popular tools
          </button>
        </div>
      ) : (
        <div className="relative mt-5">
          {/* Subtle edge fades hinting at horizontal scroll */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-[var(--surface-card)] to-transparent transition-opacity duration-200",
              canLeft ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-[var(--surface-card)] to-transparent transition-opacity duration-200",
              canRight ? "opacity-100" : "opacity-0",
            )}
          />

          <div
            ref={trackRef}
            onScroll={syncMetrics}
            className="scrollbar-none flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1"
          >
            {activeItems.map((tool, index) => {
              const category = CATEGORY_MAP[tool.category];
              const baseStatus = statusMap[tool.id] ?? tool.status;
              const effectiveStatus = mounted
                ? resolveClientToolStatus(tool, caps)
                : baseStatus;
              const statusNote =
                effectiveStatus === "beta"
                  ? "Beta"
                  : effectiveStatus === "setup-required"
                    ? "Setup"
                    : effectiveStatus === "stable" && tool.status === "setup-required"
                      ? "Live"
                      : null;

              return (
                <div
                  key={`${activeTab}-${tool.id}`}
                  className="group relative w-[min(82vw,288px)] shrink-0 snap-start sm:w-[292px]"
                >
                  <Link
                    href={tool.route}
                    prefetch={false}
                    className={cn(
                      "flex h-full min-w-0 flex-col rounded-[12px] border border-[var(--surface-line)] bg-[var(--surface-canvas)] p-4",
                      "transition-[transform,border-color,background-color] duration-150 ease-[var(--ease-out-soft)]",
                      "hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)]",
                      "active:scale-[0.98] active:border-brand-500/50 active:bg-[var(--surface-card-2)]",
                      "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="grid size-10 shrink-0 place-items-center rounded-[9px] border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] transition-colors duration-150 group-hover:border-brand-500/40 group-hover:text-brand-500"
                      >
                        <ToolIcon name={tool.icon} size={18} />
                      </span>

                      <div className="min-w-0 flex-1 pr-10">
                        <span className="block font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          {padTwo(index + 1)}
                        </span>
                        <h3 className="mt-0.5 truncate text-sm font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
                          {tool.name}
                        </h3>
                      </div>
                    </div>

                    <p className="mt-3 line-clamp-2 flex-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                      {tool.description}
                    </p>

                    {/* Zero-pill unboxed metadata row */}
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--surface-line)] pt-3">
                      <div className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-[var(--text-muted)]">
                        <span>{messages.categories[category.slug] ?? category.navLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{localizedProcessingLabel(tool.processing)}</span>
                        {statusNote ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                statusNote === "Live"
                                  ? "text-emerald-500"
                                  : "text-amber-500"
                              }
                            >
                              {statusNote}
                            </span>
                          </>
                        ) : null}
                      </div>

                      <ArrowRight
                        className="size-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-150 ease-[var(--ease-out-soft)] group-hover:translate-x-0.5 group-hover:text-brand-500"
                        aria-hidden="true"
                      />
                    </div>
                  </Link>

                  <div className="absolute right-2.5 top-2.5 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                    <FavoriteButton toolId={tool.id} toolName={tool.name} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scrubbable slider bar footer */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--surface-line)] pt-4">
        <div className="flex min-w-[200px] flex-1 items-center gap-3 sm:max-w-md">
          <span className="shrink-0 font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
            {padTwo(currentPosition)} / {padTwo(activeItems.length)}
          </span>

          {hasOverflow && activeItems.length > 0 ? (
            <div className="group/scrub relative flex h-7 flex-1 items-center">
              <div
                aria-hidden="true"
                className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-line-strong)]"
              >
                <div
                  className="absolute inset-0 rounded-full bg-brand-500 transition-transform duration-75 ease-out will-change-transform"
                  style={{
                    transform: `scaleX(${Math.max(0.08, progress)})`,
                    transformOrigin: "left",
                  }}
                />
              </div>

              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(progress * 100)}
                onChange={(e) => scrubTo(Number(e.target.value))}
                aria-label="Slide through tools"
                className="peer absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none opacity-0"
              />

              <span
                aria-hidden="true"
                style={{ left: `calc(${progress * 100}% + ${8 - progress * 16}px)` }}
                className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand-500 bg-[var(--surface-card)] shadow transition-transform duration-150 group-hover/scrub:scale-110 peer-focus-visible:ring-4 peer-focus-visible:ring-brand-500/30"
              />
            </div>
          ) : (
            <div className="h-1 flex-1 rounded-full bg-[var(--surface-line)]" aria-hidden="true" />
          )}
        </div>

        <Link
          href={currentTab.viewAllHref}
          className="group inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-[var(--text-muted)] transition-colors hover:text-brand-500"
        >
          <span>{currentTab.viewAllLabel}</span>
          <ArrowRight
            className="size-3.5 transition-transform duration-150 ease-[var(--ease-out-soft)] group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      </div>
    </section>
  );
}
