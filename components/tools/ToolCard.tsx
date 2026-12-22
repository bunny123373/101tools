import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { CATEGORY_MAP, type Tool } from "@/lib/tools/registry";
import type { ToolCategory, ToolStatus } from "@/lib/tools/types";
import { ToolIcon } from "@/components/tools/ToolIcon";
import { Badge } from "@/components/ui/badge";
import { FavoriteButton } from "@/components/user/FavoriteButton";

/* ------------------------------------------------------------------ */
/*  Tool card                                                          */
/* ------------------------------------------------------------------ */

export interface ToolCardProps {
  tool: Tool;
  status?: ToolStatus;
  className?: string;
  /** `grid` is the standard card; `dense` trims padding; `row` is the /tools list view. */
  variant?: "grid" | "dense" | "row";
}

/**
 * The canonical tool card. Used on the homepage, /tools, category pages,
 * favourites, recents and related-tools — one component, so they all match.
 */
export function ToolCard({ tool, status, className, variant = "grid" }: ToolCardProps) {
  const category = CATEGORY_MAP[tool.category];
  const row = variant === "row";
  const effectiveStatus = status ?? tool.status;
  const isLive = effectiveStatus === "stable" && tool.status === "setup-required";

  return (
    <div className={cn("group relative", className)}>
      <Link
        href={tool.route}
        className={cn(
          "flex h-full rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]",
          "ring-hairline",
          row ? "card-hover-row" : "card-hover",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
          row
            ? "flex-row items-center gap-3 p-3 sm:gap-4 sm:p-3.5"
            : "flex-col p-3 sm:p-4",
        )}
      >
        <div
          className={cn(
            "flex",
            row ? "min-w-0 flex-1 items-center gap-3" : "flex-col items-start gap-2.5 sm:flex-row sm:gap-3",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "grid shrink-0 place-items-center rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)]",
              "text-[var(--text-muted)] transition-[transform,border-color,background-color,color] duration-200 ease-[var(--ease-out-soft)]",
              "group-hover:scale-[1.04] group-hover:border-brand-500/40 group-hover:bg-brand-500/10 group-hover:text-brand-500",
              "motion-reduce:group-hover:scale-100",
              variant === "dense" ? "size-8" : row ? "size-9" : "size-9 sm:size-10",
            )}
          >
            <ToolIcon name={tool.icon} size={variant === "dense" ? 16 : 18} />
          </span>

          <div className="min-w-0 w-full flex-1">
            <h3
              className={cn(
                "font-semibold leading-snug tracking-[-0.01em] text-[var(--text-ink)] transition-colors duration-150",
                !row && "line-clamp-2 sm:line-clamp-none",
                variant === "dense" ? "text-[13px]" : "text-[13px] sm:text-sm",
              )}
            >
              {tool.name}
            </h3>
            <p
              className={cn(
                "mt-1 leading-relaxed text-[var(--text-muted)]",
                row ? "line-clamp-1 text-[12px]" : "line-clamp-2 text-[11px] sm:text-[12px]",
              )}
            >
              {tool.description}
            </p>
            {row ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge tone="outline">{category.navLabel}</Badge>
                {effectiveStatus === "beta" ? <Badge tone="warning">Beta</Badge> : null}
                {effectiveStatus === "setup-required" ? <Badge tone="warning">Setup</Badge> : null}
                {isLive ? <Badge tone="success">Live</Badge> : null}
                {tool.processing === "local" ? <Badge tone="success">Local</Badge> : null}
              </div>
            ) : null}
          </div>
        </div>

        {row ? null : (
          <div className="mt-auto flex flex-col gap-2 pt-3">
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              <Badge tone="outline">{category.navLabel}</Badge>
              {effectiveStatus === "beta" ? <Badge tone="warning">Beta</Badge> : null}
              {effectiveStatus === "setup-required" ? <Badge tone="warning">Setup</Badge> : null}
              {isLive ? <Badge tone="success">Live</Badge> : null}
              {tool.processing === "local" ? (
                <Badge tone="success" className="hidden sm:inline-flex">
                  Local
                </Badge>
              ) : null}
            </div>

            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-500 sm:text-[12px]">
              <span className="sm:hidden">Open</span>
              <span className="hidden sm:inline">Open Tool</span>
              <ArrowRight
                aria-hidden="true"
                className="size-3.5 transition-transform duration-200 ease-[var(--ease-out-soft)] group-hover:translate-x-1 motion-reduce:translate-x-0"
              />
            </span>
          </div>
        )}

        {row ? (
          <span className="inline-flex shrink-0 items-center gap-1 pr-9 text-[12px] font-medium text-brand-500 sm:pr-0">
            Open
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 transition-transform duration-200 ease-[var(--ease-out-soft)] group-hover:translate-x-1 motion-reduce:translate-x-0"
            />
          </span>
        ) : null}
      </Link>

      {/* Sits above the card link so it stays independently clickable. */}
      <div
        className={cn(
          "absolute right-1.5 top-1.5 transition-[opacity,transform] duration-200 ease-[var(--ease-out-soft)] sm:right-2 sm:top-2",
          "opacity-0 scale-95 focus-within:opacity-100 focus-within:scale-100 group-hover:opacity-100 group-hover:scale-100 max-sm:opacity-100 max-sm:scale-100",
        )}
      >
        <FavoriteButton toolId={tool.id} toolName={tool.name} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Category card                                                      */
/* ------------------------------------------------------------------ */

export interface CategoryCardProps {
  categorySlug: ToolCategory;
  toolCount: number;
  className?: string;
}

export function CategoryCard({ categorySlug, toolCount, className }: CategoryCardProps) {
  const category = CATEGORY_MAP[categorySlug];

  return (
    <Link
      href={category.route}
      className={cn(
        "group flex h-full flex-col rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]",
        "ring-hairline card-hover p-4 hover:border-brand-500/40 sm:p-5",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-9 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] transition-[transform,border-color,background-color,color] duration-200 ease-[var(--ease-out-soft)] group-hover:scale-[1.05] group-hover:border-brand-500/40 group-hover:bg-brand-500/10 group-hover:text-brand-500 motion-reduce:group-hover:scale-100 sm:size-11 sm:rounded-xl"
      >
        <ToolIcon name={category.icon} size={20} />
      </span>

      <h3 className="mt-3 text-[14px] font-semibold leading-snug tracking-[-0.01em] text-[var(--text-ink)] sm:mt-4 sm:text-[15px]">
        {category.name}
      </h3>
      <p className="mt-1 line-clamp-2 flex-1 text-[12px] leading-relaxed text-[var(--text-muted)] sm:mt-1.5 sm:line-clamp-none sm:text-[13px]">
        {category.tagline}
      </p>

      <span className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors duration-200 group-hover:text-brand-500 sm:mt-4">
        {toolCount} {toolCount === 1 ? "tool" : "tools"}
        <ArrowRight
          aria-hidden="true"
          className="size-3.5 transition-transform duration-200 ease-[var(--ease-out-soft)] group-hover:translate-x-1 motion-reduce:translate-x-0"
        />
      </span>
    </Link>
  );
}
