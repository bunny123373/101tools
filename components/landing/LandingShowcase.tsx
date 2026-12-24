"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Layers, MailCheck } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface LandingCategoryItem {
  slug: string;
  name: string;
  blurb: string;
  route: string;
  count: number;
}

export interface LandingToolItem {
  id: string;
  name: string;
  description: string;
  category: string;
  route: string;
  processing: "local" | "server" | "ai";
}

function modeLabel(mode: LandingToolItem["processing"]): string {
  if (mode === "local") return "Browser only";
  if (mode === "ai") return "AI powered";
  return "Server assisted";
}

/**
 * Resilient media container matching the Zero-Broken-Image Policy:
 * falls back cleanly to a subtle studio surface if an asset fails to load.
 */
export function LandingMediaFrame({
  src,
  alt,
  className,
  fallbackTitle,
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = React.useState(false);

  if (failed) {
    return (
      <div
        className={cn(
          "flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--surface-card-2)] p-6 text-center",
          className,
        )}
      >
        <Layers className="size-6 text-brand-500" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--text-ink)]">{fallbackTitle}</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding={priority ? "sync" : "async"}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("h-full w-full object-cover", className)}
    />
  );
}

/**
 * Interactive category explorer backed by real registry tools so visitors can
 * jump straight into any workspace from the landing page.
 */
export function LandingCategoryExplorer({
  categories,
  tools,
}: {
  categories: readonly LandingCategoryItem[];
  tools: readonly LandingToolItem[];
}) {
  const [selected, setSelected] = React.useState<string>("all");

  const visibleTools = React.useMemo(() => {
    const filtered =
      selected === "all" ? tools : tools.filter((tool) => tool.category === selected);
    return filtered.slice(0, 8);
  }, [selected, tools]);

  const activeCategory = React.useMemo(
    () => categories.find((cat) => cat.slug === selected) ?? null,
    [categories, selected],
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Interactive filter control tabs */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter tools by category"
          className="scrollbar-none -mx-1 flex items-center gap-1 overflow-x-auto px-1 pb-1 sm:pb-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selected === "all"}
            onClick={() => setSelected("all")}
            className={cn(
              "h-9 shrink-0 rounded-lg px-3 text-[13px] font-medium transition-colors whitespace-nowrap",
              selected === "all"
                ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
            )}
          >
            All popular
          </button>
          {categories.map((cat) => {
            const active = selected === cat.slug;
            return (
              <button
                key={cat.slug}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelected(cat.slug)}
                className={cn(
                  "h-9 shrink-0 rounded-lg px-3 text-[13px] font-medium transition-colors whitespace-nowrap",
                  active
                    ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                )}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        <Link
          href={activeCategory ? activeCategory.route : "/tools"}
          className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-brand-500 transition-colors hover:underline whitespace-nowrap"
        >
          {activeCategory ? `View all ${activeCategory.name.toLowerCase()}` : "Browse full directory"}
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Tool grid — clean hairline rows/cards, zero pill enclosures */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleTools.map((tool) => {
          const catName =
            categories.find((c) => c.slug === tool.category)?.name ?? tool.category;
          return (
            <Link
              key={tool.id}
              href={tool.route}
              className="group flex flex-col justify-between gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 transition-colors hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)]"
            >
              <div className="flex flex-col gap-1.5">
                <p className="text-[12px] text-[var(--text-muted)]">
                  <span>{catName}</span>
                  <span className="mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  <span>{modeLabel(tool.processing)}</span>
                </p>
                <h3 className="text-[15px] font-semibold leading-snug text-[var(--text-ink)]">
                  {tool.name}
                </h3>
                <p className="line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {tool.description}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--text-ink)] transition-colors group-hover:text-brand-500 whitespace-nowrap">
                Open tool
                <ArrowRight
                  className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Compact validated tool-request prompt that guides users straight to the
 * working /request-tool submission form with immediate feedback.
 */
export function LandingToolRequestForm() {
  const [idea, setIdea] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState(false);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = idea.trim();
    if (cleaned.length < 4) {
      setError("Describe the tool you need in a few words.");
      setSubmitted(false);
      return;
    }
    setError(null);
    setSubmitted(true);
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2.5" noValidate>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="landing-tool-idea" className="sr-only">
          Suggest a tool
        </label>
        <input
          id="landing-tool-idea"
          type="text"
          value={idea}
          maxLength={120}
          onChange={(event) => {
            setIdea(event.target.value);
            if (error) setError(null);
            if (submitted) setSubmitted(false);
          }}
          placeholder="Need a converter, PDF helper, or developer utility?"
          className="h-11 min-w-0 flex-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-canvas)] px-3.5 text-[14px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--text-ink)] px-5 text-[13.5px] font-medium text-[var(--surface-card)] transition-opacity hover:opacity-90 whitespace-nowrap"
        >
          Send idea
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[12.5px] text-amber-600 dark:text-amber-400">
          {error}
        </p>
      ) : null}
      {submitted ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 text-[12.5px] text-emerald-600 dark:text-emerald-400"
        >
          <MailCheck className="size-4 shrink-0" aria-hidden="true" />
          <span>Ready to submit.</span>
          <Link
            href={`/request-tool?title=${encodeURIComponent(idea.trim())}`}
            className="font-medium text-[var(--text-ink)] underline underline-offset-2"
          >
            Finish on Request a Tool
          </Link>
        </div>
      ) : null}
    </form>
  );
}
