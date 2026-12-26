"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Blocks,
  Boxes,
  Cpu,
  KeyRound,
  LayoutDashboard,
  Menu,
  MessageSquareCode,
  PlugZap,
  Settings2,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";

const NAV_ITEMS = [
  { href: "/ai-platform", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/ai-platform/chat", label: "AI Chat", icon: MessageSquareCode },
  { href: "/ai-platform/providers", label: "AI Providers", icon: Cpu },
  { href: "/ai-platform/keys", label: "API Keys", icon: KeyRound },
  { href: "/ai-platform/models", label: "Models", icon: Blocks },
  { href: "/ai-platform/plugins", label: "Plugin Manager", icon: PlugZap },
  { href: "/ai-platform/my-plugins", label: "My Plugins", icon: Boxes },
  { href: "/ai-platform/marketplace", label: "Plugin Marketplace", icon: Store },
  { href: "/ai-platform/usage", label: "Usage History", icon: Activity },
  { href: "/ai-platform/settings", label: "Settings", icon: Settings2 },
] as const;

export function AiPlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { connections, runtimeKeys, storedVaultIds, vaultUnlocked } = useAiPlatform();

  const loadedKeyCount = Object.keys(runtimeKeys).length;
  const connectedCount = connections.filter((c) => c.status === "connected").length;

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const navContent = (
    <div className="flex h-full flex-col">
      <div className="border-b border-line px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-500">
              AI Ecosystem
            </p>
            <h2 className="mt-0.5 text-sm font-semibold text-ink">
              Balu AI Platform
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="rounded-lg p-1.5 text-ink-3 hover:bg-surface-2 hover:text-ink lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-1.5">
            <span className="block text-ink-3">Verified</span>
            <span className="font-semibold text-ink">{connectedCount}</span>
          </div>
          <div className="rounded-lg border border-line bg-surface-2/60 px-2.5 py-1.5">
            <span className="block text-ink-3">Keys loaded</span>
            <span className="font-semibold text-ink">{loadedKeyCount}</span>
          </div>
        </div>
      </div>

      <nav aria-label="AI Platform Navigation" className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href, "exact" in item ? item.exact : false);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setDrawerOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-brand-500/12 text-brand-400 border border-brand-500/25"
                  : "border border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
              )}
            >
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-brand-400" : "text-ink-3")} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-line p-3">
        <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2.5 text-[11px] leading-relaxed text-ink-3">
          <div className="flex items-center gap-1.5 font-medium text-ink-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span>
              {storedVaultIds.length > 0
                ? vaultUnlocked
                  ? "Encrypted vault unlocked"
                  : "Encrypted vault locked"
                : "In-memory BYOK mode"}
            </span>
          </div>
          <p className="mt-1">
            API keys are never saved to server databases or plaintext localStorage.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:flex-row">
      {/* Mobile sub-header */}
      <div className="sticky top-14 z-30 flex items-center justify-between border-b border-line bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface-2 text-ink"
            aria-label="Open AI Platform menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold text-ink">AI Platform</span>
        </div>
        <Link
          href="/ai-platform/chat"
          className="rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-600"
        >
          Open Chat
        </Link>
      </div>

      {/* Mobile slide-over drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close menu backdrop"
            className="fixed inset-0 bg-black/60"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 max-w-[82vw] border-r border-line bg-surface">
            {navContent}
          </aside>
        </div>
      ) : null}

      {/* Desktop persistent sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-line bg-surface/70 lg:block">
        <div className="sticky top-16 h-[calc(100dvh-4rem)]">{navContent}</div>
      </aside>

      {/* Main content area */}
      <div className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}
