"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpRight,
  DollarSign,
  Gauge,
  History,
  Inbox,
  LogOut,
  Menu,
  Settings2,
  SlidersHorizontal,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { cn } from "@/lib/utils/cn";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Control",
    items: [
      { href: "/admin", label: "Overview", icon: Gauge },
      { href: "/admin/users", label: "Users & Credits", icon: Users },
      { href: "/admin/revenue", label: "Revenue", icon: DollarSign },
    ],
  },
  {
    title: "Platform",
    items: [
      { href: "/admin/tools", label: "Tools", icon: Wrench },
      { href: "/admin/site-controls", label: "Site Controls", icon: SlidersHorizontal },
      { href: "/admin/requests", label: "Requests & Inbox", icon: Inbox },
    ],
  },
  {
    title: "System",
    items: [
      { href: "/admin/audit", label: "Audit Log", icon: History },
      { href: "/admin/settings", label: "Settings", icon: Settings2 },
    ],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

function getActiveItem(pathname: string): NavItem {
  if (pathname === "/admin") return ALL_ITEMS[0]!;
  return ALL_ITEMS.find((item) => item.href !== "/admin" && pathname.startsWith(item.href)) ?? ALL_ITEMS[0]!;
}

export interface AdminShellProps {
  children: React.ReactNode;
  passwordAuthenticated: boolean;
}

export function AdminShell({ children, passwordAuthenticated }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAdmin, logOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  const activeItem = getActiveItem(pathname);

  React.useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const tasks: Promise<unknown>[] = [];
      if (passwordAuthenticated) {
        tasks.push(
          fetch("/api/admin/session", {
            method: "DELETE",
            headers: { "x-requested-with": "fetch" },
          }),
        );
      }
      if (user) {
        tasks.push(logOut());
      }
      await Promise.allSettled(tasks);
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const identityLabel = isAdmin && user?.email
    ? user.email
    : passwordAuthenticated
      ? "Environment session"
      : "Admin";

  const authMethodLabel =
    isAdmin && passwordAuthenticated
      ? "Google + Password"
      : isAdmin
        ? "Google Admin"
        : "Password Session";

  const renderNavLinks = (mobile: boolean) => (
    <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.title}>
          <p className="px-3 text-[11px] font-medium text-[var(--text-muted)]">{group.title}</p>
          <ul className="mt-1.5 flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active =
                item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      if (mobile) setDrawerOpen(false);
                    }}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 text-[13.5px] font-medium whitespace-nowrap transition-colors",
                      mobile ? "min-h-[44px]" : "h-9",
                      active
                        ? "bg-brand-500/10 text-brand-500"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  const renderFooter = () => (
    <div className="border-t border-[var(--surface-line)] p-3">
      <div className="rounded-lg bg-[var(--surface-card-2)] px-3 py-2.5">
        <p className="truncate text-[12.5px] font-medium text-[var(--text-ink)]">{identityLabel}</p>
        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{authMethodLabel}</p>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <Link
          href="/"
          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-line)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] whitespace-nowrap transition-colors hover:bg-[var(--surface-card-2)]"
        >
          Live site
          <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-line)] px-3 text-[12px] font-medium text-[var(--text-muted)] whitespace-nowrap transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-60"
        >
          <LogOut className="size-3.5 shrink-0" aria-hidden="true" />
          {signingOut ? "Leaving…" : "Sign out"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-[1600px]">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Admin navigation"
        className="hidden w-64 shrink-0 flex-col border-e border-[var(--surface-line)] bg-[var(--surface-card)] lg:flex"
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--surface-line)] px-5">
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-ink)] whitespace-nowrap">
            Admin Control Center
          </span>
        </div>
        {renderNavLinks(false)}
        {renderFooter()}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-[120] lg:hidden" role="dialog" aria-modal="true" aria-label="Admin navigation menu">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
          />
          <aside className="fixed inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col border-e border-[var(--surface-line)] bg-[var(--surface-card)] pt-[var(--safe-top,0px)] pb-[var(--safe-bottom,0px)] shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-[var(--surface-line)] px-4">
              <span className="text-[14px] font-semibold text-[var(--text-ink)]">
                Admin Control Center
              </span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
                className="flex size-11 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            {renderNavLinks(true)}
            {renderFooter()}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[var(--surface-line)] bg-[var(--surface-canvas)]/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open admin navigation"
              className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] lg:hidden"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-[13.5px]">
              <Link
                href="/admin"
                className="hidden text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)] sm:inline whitespace-nowrap"
              >
                Admin
              </Link>
              <span aria-hidden="true" className="hidden text-[var(--text-muted)] sm:inline">
                /
              </span>
              <h1 className="truncate font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
                {activeItem.label}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/admin/site-controls"
              className="hidden h-9 items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-[12.5px] font-medium text-[var(--text-ink)] whitespace-nowrap transition-colors hover:bg-[var(--surface-card-2)] sm:inline-flex"
            >
              Site controls
            </Link>
            <Link
              href="/admin/users"
              className="inline-flex h-9 items-center rounded-lg bg-brand-500 px-3 text-[12.5px] font-medium text-white whitespace-nowrap transition-colors hover:bg-brand-600"
            >
              Users &amp; Credits
            </Link>
          </div>
        </header>

        <div className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </div>
      </div>
    </div>
  );
}
