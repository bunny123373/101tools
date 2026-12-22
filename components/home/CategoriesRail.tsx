"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { ToolCategory } from "@/lib/tools/types";
import { CategoryCard } from "@/components/tools/ToolCard";

export interface CategoryRailItem {
  slug: ToolCategory;
  toolCount: number;
}

function padTwo(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Responsive category collection:
 * - Mobile (`< sm`): horizontal snap slider showing exactly two cards per view
 *   with a minimal progress bar and prev/next controls.
 * - Tablet & desktop (`sm+`): standard responsive `grid-auto-fill-cats` grid.
 */
export function CategoriesRail({ items }: { items: readonly CategoryRailItem[] }) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = React.useState(0);
  const [canLeft, setCanLeft] = React.useState(false);
  const [canRight, setCanRight] = React.useState(items.length > 2);

  const syncMetrics = React.useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const overflow = maxScroll > 4;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
    setProgress(overflow ? Math.min(1, Math.max(0, el.scrollLeft / maxScroll)) : 0);
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(syncMetrics);
    window.addEventListener("resize", syncMetrics);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", syncMetrics);
    };
  }, [syncMetrics, items.length]);

  const slideByPair = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    // Advance cleanly by one full two-card mobile viewport (including 12px gap).
    el.scrollBy({ left: direction * (el.clientWidth + 12), behavior: "smooth" });
  };

  const total = items.length;
  const maxStart = Math.max(0, total - 2);
  const firstVisible = Math.min(maxStart, Math.round(progress * maxStart)) + 1;
  const lastVisible = Math.min(total, firstVisible + 1);

  return (
    <div className="min-w-0">
      <div
        ref={trackRef}
        onScroll={syncMetrics}
        className={cn(
          "scrollbar-none flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1",
          "sm:stagger-grid sm:grid sm:grid-auto-fill-cats sm:overflow-visible sm:pb-0",
        )}
      >
        {items.map((item) => (
          <div
            key={item.slug}
            className="w-[calc((100%-0.75rem)/2)] shrink-0 snap-start sm:w-auto sm:shrink"
          >
            <CategoryCard
              categorySlug={item.slug}
              toolCount={item.toolCount}
              className="h-full"
            />
          </div>
        ))}
      </div>

      {total > 2 ? (
        <div className="mt-3 flex items-center justify-between gap-3 sm:hidden">
          <div className="flex flex-1 items-center gap-2.5">
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {padTwo(firstVisible)}–{padTwo(lastVisible)} / {padTwo(total)}
            </span>
            <div
              aria-hidden="true"
              className="relative h-1 flex-1 overflow-hidden rounded-full bg-[var(--surface-line)]"
            >
              <div
                className="absolute inset-0 rounded-full bg-brand-500 transition-transform duration-150 ease-out will-change-transform"
                style={{
                  transform: `scaleX(${Math.max(2 / total, (lastVisible - firstVisible + 1) / total + progress * (1 - 2 / total))})`,
                  transformOrigin: "left",
                }}
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => slideByPair(-1)}
              disabled={!canLeft}
              aria-label="Previous categories"
              className="grid size-8 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => slideByPair(1)}
              disabled={!canRight}
              aria-label="Next categories"
              className="grid size-8 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
