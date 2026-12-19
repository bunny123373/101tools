"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  FolderOpen,
  Mail,
  MessageSquareText,
  Puzzle,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAuth } from "@/components/providers/AuthProvider";

interface ShortcutItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  workspaceKey?: "drive" | "gmail" | "calendar";
  highlight?: boolean;
}

const SHORTCUTS: ShortcutItem[] = [
  {
    id: "ai-chat",
    title: "AI Chat",
    subtitle: "Saved threads & Docs",
    href: "/tools/ai/chat",
    icon: MessageSquareText,
    highlight: true,
  },
  {
    id: "drive",
    title: "Google Drive",
    subtitle: "Browse & attach files",
    href: "/drive",
    icon: FolderOpen,
    workspaceKey: "drive",
  },
  {
    id: "gmail",
    title: "Gmail",
    subtitle: "Read & draft replies",
    href: "/gmail",
    icon: Mail,
    workspaceKey: "gmail",
  },
  {
    id: "calendar",
    title: "Calendar",
    subtitle: "Events & quick add",
    href: "/calendar",
    icon: Calendar,
    workspaceKey: "calendar",
  },
  {
    id: "plugins",
    title: "Plugin Hub",
    subtitle: "Templates & macros",
    href: "/plugins",
    icon: Puzzle,
  },
];

export function QuickLaunchStrip({
  className,
  heading = "Quick launch",
}: {
  className?: string;
  heading?: string;
}) {
  const { authReady, connectedServices, isAuthenticated } = useAuth();

  return (
    <section aria-label={heading} className={cn("min-w-0", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
          {heading}
        </h2>
        {authReady && isAuthenticated ? (
          <span className="text-[11.5px] text-[var(--text-muted)]">
            Single Google session active
          </span>
        ) : null}
      </div>

      <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:pb-0 [&::-webkit-scrollbar]:hidden">
        {SHORTCUTS.map((item) => {
          const Icon = item.icon;
          const isConnected =
            item.workspaceKey && authReady ? connectedServices[item.workspaceKey] : false;

          return (
            <Link
              key={item.id}
              href={item.href}
              className={cn(
                "group flex min-h-[58px] min-w-[184px] shrink-0 items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors lg:min-w-0",
                item.highlight
                  ? "border-brand-500/35 bg-[var(--surface-card)] hover:border-brand-500/60"
                  : "border-[var(--surface-line)] bg-[var(--surface-card)] hover:border-[var(--surface-line-strong)]",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-lg border",
                  item.highlight
                    ? "border-brand-500/30 bg-brand-500/10 text-brand-500"
                    : "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] group-hover:text-[var(--text-ink)]",
                )}
              >
                <Icon className="size-4" />
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-semibold leading-tight text-[var(--text-ink)]">
                    {item.title}
                  </span>
                  {isConnected ? (
                    <span
                      title="Connected"
                      className="size-1.5 shrink-0 rounded-full bg-emerald-500"
                    />
                  ) : null}
                </span>
                <span className="mt-0.5 block truncate text-[11.5px] leading-tight text-[var(--text-muted)]">
                  {item.subtitle}
                </span>
              </span>

              <ArrowUpRight
                className="size-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--text-ink)]"
                aria-hidden="true"
              />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
