"use client";

import * as React from "react";
import { Check, Palette } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { THEMES, getThemeMeta, type Theme } from "@/lib/themes";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useTheme } from "./theme-provider";

function ThemeSwatchDots({ swatches }: { swatches: readonly [string, string, string] }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 w-8 shrink-0 items-center justify-center gap-0.5 rounded-md border border-black/15 p-0.5 sm:w-10"
      style={{ backgroundColor: swatches[0] }}
    >
      <span className="h-3.5 w-3 rounded-[3px] sm:w-3.5" style={{ backgroundColor: swatches[1] }} />
      <span className="h-3.5 w-2 rounded-[3px]" style={{ backgroundColor: swatches[2] }} />
    </span>
  );
}

export function ThemeMenu({
  variant = "desktop",
  onSelect,
}: {
  variant?: "desktop" | "mobile";
  onSelect?: () => void;
}) {
  const { theme, setTheme, mounted } = useTheme();
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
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
  }, [open]);

  const handlePick = (next: Theme, event: React.MouseEvent<HTMLButtonElement>) => {
    setTheme(next, event);
    setOpen(false);
    onSelect?.();
  };

  if (variant === "mobile") {
    return (
      <div className="space-y-2">
        <p className="px-0.5 text-xs font-medium text-[var(--text-muted)]">
          Theme · {mounted ? getThemeMeta(theme).label : "Obsidian"}
        </p>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Choose theme">
          {THEMES.map((item) => {
            const active = mounted && theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={(event) => handlePick(item.id, event)}
                className={cn(
                  "flex min-h-10 items-center gap-2 rounded-xl border px-2.5 py-2 text-start text-xs font-medium transition-colors",
                  active
                    ? "border-brand-500/60 bg-brand-500/10 text-[var(--text-ink)]"
                    : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
                )}
              >
                <ThemeSwatchDots swatches={item.swatches} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative hidden md:block">
      <Tooltip content={open ? "" : `Theme: ${mounted ? getThemeMeta(theme).label : "Obsidian"}`} side="bottom">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label="Choose theme"
        >
          <Palette className={cn("size-4", open && "text-brand-500")} aria-hidden="true" />
        </Button>
      </Tooltip>

      {open ? (
        <div
          role="menu"
          aria-label="Color themes"
          className="motion-fade-in absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-2 shadow-2xl"
        >
          <div className="flex items-baseline justify-between px-2.5 pb-1.5 pt-1">
            <span className="text-xs font-semibold text-[var(--text-ink)]">Themes</span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {mounted ? getThemeMeta(theme).label : "Obsidian"}
            </span>
          </div>
          <div className="grid max-h-[22rem] gap-1 overflow-y-auto pr-0.5">
            {THEMES.map((item) => {
              const active = mounted && theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={(event) => handlePick(item.id, event)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start transition-colors",
                    active
                      ? "bg-brand-500/12 text-[var(--text-ink)]"
                      : "text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                  )}
                >
                  <ThemeSwatchDots swatches={item.swatches} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium leading-tight">
                      {item.label}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--text-muted)]">
                      {item.description}
                    </span>
                  </span>
                  {active ? (
                    <Check className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
