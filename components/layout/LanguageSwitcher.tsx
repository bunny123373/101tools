"use client";

import * as React from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { LOCALES, type Locale } from "@/lib/i18n/config";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils/cn";

export interface LanguageSwitcherProps {
  variant: "navbar" | "mobile" | "footer" | "settings";
  className?: string;
  onSelect?: (locale: Locale) => void;
}

export function LanguageSwitcher({ variant, className, onSelect }: LanguageSwitcherProps) {
  const { locale, meta, messages, setLocale, mounted } = useLanguage();
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open || variant !== "navbar") return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, variant]);

  const choose = (next: Locale) => {
    setLocale(next);
    setOpen(false);
    onSelect?.(next);
  };

  if (variant === "footer") {
    return (
      <label
        className={cn(
          "inline-flex items-center gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-[12px] text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] focus-within:border-brand-500/60",
          className,
        )}
      >
        <Globe className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="sr-only">{messages.nav.language}</span>
        <select
          value={mounted ? locale : "en"}
          onChange={(event) => choose(event.target.value as Locale)}
          aria-label={messages.nav.language}
          className="cursor-pointer bg-transparent pe-1 text-[12px] font-medium text-[var(--text-ink)] focus:outline-none"
        >
          {LOCALES.map((item) => (
            <option
              key={item.code}
              value={item.code}
              className="bg-[var(--surface-card)] text-[var(--text-ink)]"
            >
              {item.nativeLabel} ({item.label})
            </option>
          ))}
        </select>
      </label>
    );
  }

  if (variant === "mobile") {
    return (
      <div className={cn("space-y-2", className)}>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex min-h-11 w-full items-center justify-between gap-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2 text-start text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Globe className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="truncate">{messages.nav.language}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span>{mounted ? meta.nativeLabel : "English"}</span>
            <ChevronDown
              className={cn("size-3.5 transition-transform duration-150", open && "rotate-180")}
              aria-hidden="true"
            />
          </span>
        </button>

        {open ? (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-2">
            {LOCALES.map((item) => {
              const active = mounted ? locale === item.code : item.code === "en";
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => choose(item.code)}
                  aria-pressed={active}
                  className={cn(
                    "flex min-h-10 items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-start text-xs font-medium transition-colors",
                    active
                      ? "border-brand-500/45 bg-brand-500/10 text-brand-500"
                      : "border-transparent bg-[var(--surface-card-2)]/70 text-[var(--text-ink)] hover:border-[var(--surface-line-strong)]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{item.nativeLabel}</span>
                    <span className="block truncate text-[10px] font-normal opacity-75">
                      {item.label}
                    </span>
                  </span>
                  {active ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  if (variant === "settings") {
    return (
      <div
        className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4", className)}
        role="group"
        aria-label={messages.nav.language}
      >
        {LOCALES.map((item) => {
          const active = mounted ? locale === item.code : item.code === "en";
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => choose(item.code)}
              aria-pressed={active}
              className={cn(
                "flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-start transition-colors",
                active
                  ? "border-brand-500/60 bg-brand-500/[0.08] text-[var(--text-ink)]"
                  : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
              )}
            >
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-[var(--text-ink)]">
                  {item.nativeLabel}
                </span>
                <span className="block truncate text-[11px] text-[var(--text-muted)]">
                  {item.label}
                  {item.dir === "rtl" ? " · RTL" : ""}
                </span>
              </span>
              {active ? (
                <Check className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }

  // Default: compact desktop navbar popover
  return (
    <div ref={containerRef} className={cn("relative hidden sm:block", className)}>
      <Tooltip content={open ? "" : `${messages.nav.language}: ${mounted ? meta.nativeLabel : "English"}`} side="bottom">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={messages.nav.language}
          className={cn(open && "bg-[var(--surface-card-2)] text-[var(--text-ink)]")}
        >
          <Globe className="size-4" aria-hidden="true" />
        </Button>
      </Tooltip>

      {open ? (
        <div
          role="menu"
          aria-label={messages.nav.language}
          className="animate-fade-up absolute end-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-2 shadow-2xl"
        >
          <p className="px-2 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
            {messages.nav.language}
          </p>
          <div className="max-h-80 space-y-0.5 overflow-y-auto overscroll-contain">
            {LOCALES.map((item) => {
              const active = mounted ? locale === item.code : item.code === "en";
              return (
                <button
                  key={item.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => choose(item.code)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start transition-colors",
                    active
                      ? "bg-brand-500/10 text-brand-500"
                      : "text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">
                      {item.nativeLabel}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--text-muted)]">
                      {item.label}
                      {item.dir === "rtl" ? " · RTL" : ""}
                    </span>
                  </span>
                  {active ? <Check className="size-4 shrink-0" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
