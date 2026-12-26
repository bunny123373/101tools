"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Mail,
  MessageSquareText,
  Puzzle,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";

interface ShortcutItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  workspaceKey?: "drive" | "gmail" | "calendar";
  highlight?: boolean;
}

export function QuickLaunchStrip({
  className,
  heading,
}: {
  className?: string;
  heading?: string;
}) {
  const { authReady, connectedServices, isAuthenticated } = useAuth();
  const { messages } = useLanguage();
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [scrollState, setScrollState] = React.useState({
    canLeft: false,
    canRight: false,
    ratio: 0,
  });

  const resolvedHeading = heading ?? messages.quickLaunch.heading;
  const shortcuts: readonly ShortcutItem[] = React.useMemo(
    () => [
      {
        id: "ai-chat",
        title: messages.quickLaunch.aiChat,
        subtitle: messages.quickLaunch.aiChatSub,
        href: "/tools/ai/chat",
        icon: MessageSquareText,
        highlight: true,
      },
      {
        id: "drive",
        title: messages.nav.drive,
        subtitle: messages.quickLaunch.driveSub,
        href: "/drive",
        icon: FolderOpen,
        workspaceKey: "drive",
      },
      {
        id: "gmail",
        title: messages.nav.gmail,
        subtitle: messages.quickLaunch.gmailSub,
        href: "/gmail",
        icon: Mail,
        workspaceKey: "gmail",
      },
      {
        id: "calendar",
        title: messages.nav.calendar,
        subtitle: messages.quickLaunch.calendarSub,
        href: "/calendar",
        icon: Calendar,
        workspaceKey: "calendar",
      },
      {
        id: "plugins",
        title: messages.nav.plugins,
        subtitle: messages.quickLaunch.pluginsSub,
        href: "/plugins",
        icon: Puzzle,
      },
    ],
    [messages],
  );

  const syncScroll = React.useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    setScrollState({
      canLeft: el.scrollLeft > 4,
      canRight: max - el.scrollLeft > 4,
      ratio: max > 0 ? Math.min(1, Math.max(0, el.scrollLeft / max)) : 0,
    });
  }, []);

  React.useEffect(() => {
    syncScroll();
    window.addEventListener("resize", syncScroll);
    return () => window.removeEventListener("resize", syncScroll);
  }, [syncScroll]);

  const slideBy = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(220, Math.round(el.clientWidth * 0.75));
    el.scrollBy({ left: direction * distance, behavior: "smooth" });
  };

  const hasOverflow = scrollState.canLeft || scrollState.canRight;

  return (
    <section aria-label={resolvedHeading} className={cn("min-w-0", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            {resolvedHeading}
          </h2>
          {authReady && isAuthenticated ? (
            <span className="truncate text-[12px] text-[var(--text-muted)]">
              {messages.quickLaunch.sessionActive}
            </span>
          ) : (
            <span className="truncate text-[12px] text-[var(--text-muted)]">
              {messages.quickLaunch.shortcuts}
            </span>
          )}
        </div>

        {hasOverflow ? (
          <div className="flex shrink-0 items-center gap-1 lg:hidden">
            <button
              type="button"
              onClick={() => slideBy(-1)}
              disabled={!scrollState.canLeft}
              aria-label="Scroll shortcuts left"
              className="grid size-8 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:opacity-35"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => slideBy(1)}
              disabled={!scrollState.canRight}
              aria-label="Scroll shortcuts right"
              className="grid size-8 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:opacity-35"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Unified hairline slider bar */}
      <div className="relative rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1.5">
        <div
          ref={trackRef}
          onScroll={syncScroll}
          className="scrollbar-none flex snap-x snap-mandatory gap-1.5 overflow-x-auto lg:grid lg:grid-cols-5 lg:gap-1.5 lg:overflow-visible"
        >
          {shortcuts.map((item) => {
            const Icon = item.icon;
            const isConnected =
              item.workspaceKey && authReady ? connectedServices[item.workspaceKey] : false;

            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "group flex min-h-[60px] min-w-[208px] shrink-0 snap-start items-center gap-3 rounded-[10px] px-3.5 py-2.5 transition-colors duration-150 ease-[var(--ease-out-soft)] lg:min-w-0",
                  "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500",
                  item.highlight
                    ? "bg-[var(--surface-card-2)] hover:bg-brand-500/10"
                    : "hover:bg-[var(--surface-card-2)]",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-lg border transition-colors duration-150",
                    item.highlight
                      ? "border-brand-500/35 bg-brand-500/10 text-brand-500"
                      : "border-[var(--surface-line)] bg-[var(--surface-canvas)] text-[var(--text-muted)] group-hover:border-[var(--surface-line-strong)] group-hover:text-[var(--text-ink)]",
                  )}
                >
                  <Icon className="size-4" />
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-1.5">
                    <span className="truncate text-[13px] font-semibold leading-tight text-[var(--text-ink)]">
                      {item.title}
                    </span>
                    {isConnected ? (
                      <span className="shrink-0 text-[11px] font-medium text-emerald-500">
                        · {messages.quickLaunch.active}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] leading-tight text-[var(--text-muted)]">
                    {item.subtitle}
                  </span>
                </span>

                <ArrowUpRight
                  className="size-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-150 ease-[var(--ease-out-soft)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-500"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>

        {/* Scroll progress rail shown only when horizontally scrollable */}
        {hasOverflow ? (
          <div className="mt-1.5 px-2 pb-1 lg:hidden" aria-hidden="true">
            <div className="relative h-1 w-full overflow-hidden rounded-full bg-[var(--surface-line)]">
              <div
                className="h-full w-1/3 rounded-full bg-brand-500 transition-transform duration-150 ease-out"
                style={{ transform: `translateX(${scrollState.ratio * 200}%)` }}
              />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
