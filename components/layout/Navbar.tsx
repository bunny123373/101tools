"use client";

import * as React from "react";
import Link from "next/link";
import {
  Calendar,
  CheckCircle2,
  CircleUserRound,
  Clock,
  Code,
  CreditCard,
  FileText,
  HardDrive,
  History,
  Home,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Mail,
  Menu,
  Moon,
  Music,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Type,
  UserRoundCheck,
  Video,
  Wrench,
  X,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils/cn";
import { CATEGORIES } from "@/lib/tools/categories";
import { TOOL_COUNT } from "@/lib/tools/registry";
import type { ToolCategory } from "@/lib/tools/types";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useTheme } from "./theme-provider";
import { ThemeMenu } from "./ThemeMenu";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { SearchDialog } from "./SearchDialog";
import { SiteAnnouncementBanner } from "./SiteAnnouncementBanner";
import { GoogleProfileAvatar } from "./GoogleProfileAvatar";
import { PWAInstallButton } from "@/components/pwa/PWAInstallButton";

const CATEGORY_ICONS: Record<ToolCategory, React.ComponentType<{ className?: string }>> = {
  image: ImageIcon,
  pdf: FileText,
  video: Video,
  audio: Music,
  text: Type,
  ai: Sparkles,
  developer: Code,
};

const WORKSPACE_ITEMS = [
  { label: "Google Drive", detail: "Browse & save files", href: "/drive", icon: HardDrive },
  { label: "Gmail", detail: "Send & manage mail", href: "/gmail", icon: Mail },
  { label: "Calendar", detail: "Schedule & events", href: "/calendar", icon: Calendar },
  { label: "Plugin Hub", detail: "Extensions & extras", href: "/plugins", icon: Puzzle },
] as const;

const LIBRARY_ITEMS = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Favourites", href: "/favorites", icon: Star },
  { label: "Recently used", href: "/recent", icon: History },
  { label: "Pricing & credits", href: "/pricing", icon: CreditCard },
] as const;

const LAUNCHER_ROUTES = [
  ...WORKSPACE_ITEMS.map((item) => item.href),
  ...LIBRARY_ITEMS.map((item) => item.href),
];

export function Navbar() {
  const pathname = usePathname();
  const { resolvedTheme, toggle, mounted } = useTheme();
  const { messages, fmt } = useLanguage();
  const {
    user,
    workspaceConnected,
    needsWorkspaceReconnect,
    authReady,
    signingIn,
    signIn,
    logOut,
  } = useAuth();

  const desktopLinks = React.useMemo(
    () => [
      { label: messages.nav.home, href: "/" },
      { label: messages.nav.allTools, href: "/tools" },
      ...CATEGORIES.map((category) => ({
        label: messages.categories[category.slug],
        href: category.route,
      })),
    ],
    [messages],
  );

  const workspaceItems = React.useMemo(
    () => [
      { label: messages.nav.drive, detail: messages.nav.driveDetail, href: "/drive", icon: HardDrive },
      { label: messages.nav.gmail, detail: messages.nav.gmailDetail, href: "/gmail", icon: Mail },
      { label: messages.nav.calendar, detail: messages.nav.calendarDetail, href: "/calendar", icon: Calendar },
      { label: messages.nav.plugins, detail: messages.nav.pluginsDetail, href: "/plugins", icon: Puzzle },
    ],
    [messages],
  );

  const libraryItems = React.useMemo(
    () => [
      { label: messages.nav.dashboard, href: "/dashboard", icon: LayoutDashboard },
      { label: messages.nav.favorites, href: "/favorites", icon: Star },
      { label: messages.nav.recent, href: "/recent", icon: History },
      { label: messages.nav.pricing, href: "/pricing", icon: CreditCard },
    ],
    [messages],
  );

  const [searchOpen, setSearchOpen] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [appsOpen, setAppsOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);

  const appsRef = React.useRef<HTMLDivElement>(null);
  const profileRef = React.useRef<HTMLDivElement>(null);

  // Subtle surface elevation once content scrolls under the sticky header.
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Global Ctrl/Cmd + K, and "/" as a secondary trigger.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable === true;

      if ((event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close menus on navigation.
  React.useEffect(() => {
    setMobileOpen(false);
    setAppsOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  // Close desktop popovers on outside click or Escape.
  React.useEffect(() => {
    if (!appsOpen && !profileOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (appsOpen && appsRef.current && !appsRef.current.contains(target)) {
        setAppsOpen(false);
      }
      if (profileOpen && profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAppsOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [appsOpen, profileOpen]);

  // Lock background scroll and allow Escape to dismiss the mobile sheet.
  React.useEffect(() => {
    if (!mobileOpen) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const launcherActive = LAUNCHER_ROUTES.some((href) => isActive(href));

  return (
    <>
      <header
        className={cn(
          "sticky top-0 z-50 border-b backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-200",
          scrolled
            ? "border-[var(--surface-line-strong)] bg-[var(--surface-canvas)]/95 shadow-[0_8px_24px_-18px_rgba(0,0,0,0.55)]"
            : "border-[var(--surface-line)] bg-[var(--surface-canvas)]/90",
        )}
      >
        <SiteAnnouncementBanner />
        <nav
          aria-label="Main"
          className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6 lg:px-6 xl:px-8"
        >
          {/* Brand mark */}
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 rounded-lg py-1 pr-1 text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-ink)]"
          >
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-md bg-brand-500 text-[13px] font-bold text-white"
            >
              B
            </span>
            <span className="hidden whitespace-nowrap min-[370px]:inline">
              Balu <span className="text-brand-500">Tools</span>
            </span>
          </Link>

          {/* Desktop primary navigation */}
          <div className="hidden min-w-0 flex-1 items-center gap-0.5 lg:flex xl:gap-1">
            {desktopLinks.map((link) => {
              const active = isActive(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors duration-150 xl:px-2.5",
                    active
                      ? "text-[var(--text-ink)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)]/70 hover:text-[var(--text-ink)]",
                  )}
                >
                  {link.label}
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand-500 xl:inset-x-2.5"
                    />
                  ) : null}
                </Link>
              );
            })}
          </div>

          {/* Right action cluster */}
          <div className="ml-auto flex shrink-0 items-center gap-1 lg:ml-0">
            <HeaderClock />

            <Tooltip content={messages.nav.searchTooltip} side="bottom">
              <Button
                variant="ghost"
                size="md"
                onClick={() => setSearchOpen(true)}
                aria-label={messages.nav.searchAria}
                aria-keyshortcuts="Control+K"
                className="w-10 justify-center px-0 xl:w-auto xl:justify-start xl:border xl:border-[var(--surface-line)] xl:bg-[var(--surface-card-2)]/60 xl:px-3 xl:hover:border-[var(--surface-line-strong)] xl:hover:bg-[var(--surface-card-2)]"
              >
                <Search className="size-4 shrink-0" aria-hidden="true" />
                <span className="hidden text-[13px] xl:inline">{messages.nav.search}</span>
                <kbd className="hidden shrink-0 rounded border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-1 py-0.5 font-mono text-[10px] text-[var(--text-muted)] xl:inline">
                  Ctrl K
                </kbd>
              </Button>
            </Tooltip>

            {/* Unified Workspace & Library launcher */}
            <div ref={appsRef} className="relative hidden sm:block">
              <Tooltip content={appsOpen ? "" : messages.nav.workspaceApps} side="bottom">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setProfileOpen(false);
                    setAppsOpen((open) => !open);
                  }}
                  aria-expanded={appsOpen}
                  aria-haspopup="menu"
                  aria-label={messages.nav.workspaceApps}
                  className={cn(
                    appsOpen && "bg-[var(--surface-card-2)] text-[var(--text-ink)]",
                    launcherActive && !appsOpen && "text-brand-500",
                  )}
                >
                  <LayoutGrid className="size-4" aria-hidden="true" />
                </Button>
              </Tooltip>

              {appsOpen ? (
                <div
                  role="menu"
                  aria-label={messages.nav.workspaceApps}
                  className="animate-fade-up absolute end-0 top-[calc(100%+8px)] z-50 w-72 overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-2xl"
                >
                  <div className="p-2">
                    <p className="px-2 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                      {messages.nav.workspace}
                    </p>
                    <div className="grid grid-cols-1 gap-0.5">
                      {workspaceItems.map((item) => {
                        const Icon = item.icon;
                        const active = isActive(item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            role="menuitem"
                            onClick={() => setAppsOpen(false)}
                            className={cn(
                              "flex items-center gap-3 rounded-xl px-2.5 py-2 transition-colors",
                              active
                                ? "bg-brand-500/10 text-brand-500"
                                : "text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                            )}
                          >
                            <Icon
                              className={cn(
                                "size-4 shrink-0",
                                active ? "text-brand-500" : "text-[var(--text-muted)]",
                              )}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium">
                                {item.label}
                              </span>
                              <span className="block truncate text-[11px] text-[var(--text-muted)]">
                                {item.detail}
                              </span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-[var(--surface-line)] p-2">
                    <p className="px-2 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                      {messages.nav.library}
                    </p>
                    <div className="grid grid-cols-2 gap-1">
                      {libraryItems.map((item) => {
                        const Icon = item.icon;
                        const active = isActive(item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            role="menuitem"
                            onClick={() => setAppsOpen(false)}
                            className={cn(
                              "flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                              active
                                ? "bg-brand-500/10 text-brand-500"
                                : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                            )}
                          >
                            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <LanguageSwitcher variant="navbar" />

            <Tooltip content={messages.nav.settings} side="bottom">
              <Button
                variant="ghost"
                size="icon"
                href="/settings"
                aria-label={messages.nav.settings}
                aria-current={isActive("/settings") ? "page" : undefined}
                className="hidden md:inline-flex"
              >
                <Settings
                  className={cn("size-4", isActive("/settings") && "text-brand-500")}
                  aria-hidden="true"
                />
              </Button>
            </Tooltip>

            <ThemeMenu />

            <Tooltip
              content={
                mounted && resolvedTheme === "dark"
                  ? messages.nav.switchToLight
                  : messages.nav.switchToDark
              }
              side="bottom"
            >
              <Button
                variant="ghost"
                size="icon"
                onClick={(event) => toggle(event)}
                aria-label={
                  mounted && resolvedTheme === "dark"
                    ? messages.nav.switchToLight
                    : messages.nav.switchToDark
                }
              >
                <Sun className="dark-only theme-icon-swap size-4" aria-hidden="true" />
                <Moon className="light-only theme-icon-swap size-4" aria-hidden="true" />
              </Button>
            </Tooltip>

            {authReady && user ? (
              <div ref={profileRef} className="relative">
                <Tooltip
                  side="bottom"
                  content={
                    profileOpen
                      ? ""
                      : `${user.displayName ?? user.email ?? "Google Profile"} · ${workspaceConnected ? "Workspace connected" : "Signed in"}`
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setAppsOpen(false);
                      setProfileOpen((open) => !open);
                    }}
                    aria-expanded={profileOpen}
                    aria-haspopup="menu"
                    aria-label={`Google profile menu (${user.displayName ?? user.email ?? "account"})`}
                    className={cn(
                      "inline-flex size-10 items-center justify-center rounded-[10px] transition-colors duration-150",
                      "hover:bg-[var(--surface-card-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                      profileOpen && "bg-[var(--surface-card-2)]",
                    )}
                  >
                    <GoogleProfileAvatar
                      user={user}
                      size="sm"
                      status={workspaceConnected ? "connected" : "paused"}
                    />
                  </button>
                </Tooltip>

                {profileOpen ? (
                  <div
                    role="menu"
                    aria-label="Google profile"
                    className="animate-fade-up fixed inset-x-3 top-[calc(3.5rem+6px)] z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:max-h-none sm:w-80 sm:overflow-hidden"
                  >
                    <div className="border-b border-[var(--surface-line)] p-4">
                      <div className="flex items-center gap-3">
                        <GoogleProfileAvatar
                          user={user}
                          size="lg"
                          status={workspaceConnected ? "connected" : "paused"}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
                            {user.displayName ?? "Google Account"}
                          </p>
                          <p className="truncate text-xs text-[var(--text-muted)]">
                            {user.email ?? "Signed in with Google"}
                          </p>
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                            <CheckCircle2
                              className={cn(
                                "size-3 shrink-0",
                                workspaceConnected ? "text-emerald-500" : "text-amber-400",
                              )}
                              aria-hidden="true"
                            />
                            {workspaceConnected
                              ? messages.nav.connectedStatus
                              : messages.nav.signedInStatus}
                          </p>
                        </div>
                      </div>

                      {needsWorkspaceReconnect ? (
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={() => {
                            setProfileOpen(false);
                            void signIn({ withWorkspace: true });
                          }}
                          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={cn("size-3.5", signingIn && "animate-spin")}
                            aria-hidden="true"
                          />
                          {signingIn ? messages.nav.syncing : messages.nav.syncWorkspace}
                        </button>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-1 p-2">
                      {[
                        { label: messages.nav.drive, href: "/drive", icon: HardDrive },
                        { label: messages.nav.gmail, href: "/gmail", icon: Mail },
                        { label: messages.nav.calendar, href: "/calendar", icon: Calendar },
                        { label: messages.nav.dashboard, href: "/dashboard", icon: LayoutDashboard },
                      ].map((item) => {
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            role="menuitem"
                            onClick={() => setProfileOpen(false)}
                            className={cn(
                              "flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                              isActive(item.href)
                                ? "bg-brand-500/10 text-brand-500"
                                : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                            )}
                          >
                            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>

                    <div className="border-t border-[var(--surface-line)] p-2">
                      <Link
                        href="/pricing"
                        role="menuitem"
                        onClick={() => setProfileOpen(false)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors",
                          isActive("/pricing")
                            ? "bg-brand-500/10 text-brand-500"
                            : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                        )}
                      >
                        <CreditCard className="size-3.5 shrink-0" aria-hidden="true" />
                        {messages.nav.pricing}
                      </Link>
                      <Link
                        href="/settings"
                        role="menuitem"
                        onClick={() => setProfileOpen(false)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors",
                          isActive("/settings")
                            ? "bg-brand-500/10 text-brand-500"
                            : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                        )}
                      >
                        <Settings className="size-3.5 shrink-0" aria-hidden="true" />
                        {messages.nav.settings}
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={signingIn}
                        onClick={() => {
                          setProfileOpen(false);
                          void signIn({ forceAccountPicker: true });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-50"
                      >
                        <UserRoundCheck className="size-3.5 shrink-0" aria-hidden="true" />
                        {messages.nav.switchAccount}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileOpen(false);
                          void logOut();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-brand-500 transition-colors hover:bg-brand-500/10"
                      >
                        <LogOut className="size-3.5 shrink-0" aria-hidden="true" />
                        {messages.nav.signOut}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <Tooltip content={messages.nav.signIn} side="bottom">
                <Button
                  variant="secondary"
                  size="md"
                  href="/login"
                  aria-label={messages.nav.signIn}
                  aria-current={isActive("/login") ? "page" : undefined}
                  className={cn(
                    "w-10 justify-center px-0 border-[var(--surface-line-strong)] text-[var(--text-ink)] hover:border-brand-500/50 hover:bg-brand-500/10 hover:text-brand-500 xl:w-auto xl:gap-1.5 xl:px-3",
                    isActive("/login") &&
                      "border-brand-500/50 bg-brand-500/10 text-brand-500 hover:bg-brand-500/15",
                  )}
                >
                  <CircleUserRound className="size-[18px] shrink-0" aria-hidden="true" />
                  <span className="hidden whitespace-nowrap text-[13px] xl:inline">
                    {messages.nav.signIn}
                  </span>
                </Button>
              </Tooltip>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => {
                setAppsOpen(false);
                setProfileOpen(false);
                setMobileOpen((value) => !value);
              }}
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav"
              aria-label={mobileOpen ? messages.nav.closeMenu : messages.nav.openMenu}
            >
              {mobileOpen ? (
                <X className="size-5" aria-hidden="true" />
              ) : (
                <Menu className="size-5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </nav>

        {mobileOpen ? (
          <div
            id="mobile-nav"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="animate-fade-in absolute inset-x-0 top-full z-50 max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-[var(--surface-line)] bg-[var(--surface-canvas)] pb-[max(4rem,var(--safe-bottom))] shadow-2xl sm:max-h-[calc(100dvh-4rem)] lg:hidden"
          >
              <div className="mx-auto max-w-2xl space-y-5 px-4 py-4 sm:px-6">
                {/* Quick search bar */}
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setSearchOpen(true);
                  }}
                  className="flex h-11 w-full items-center gap-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 text-left text-sm text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]"
                >
                  <Search className="size-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1 truncate">
                    {fmt(messages.nav.searchToolsCount, { count: TOOL_COUNT })}
                  </span>
                </button>

                {/* Account / Sign in at top for effortless thumb access */}
                <div>
                  {authReady && user ? (
                    <div className="space-y-3 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5">
                      <div className="flex items-center gap-3">
                        <GoogleProfileAvatar
                          user={user}
                          size="md"
                          status={workspaceConnected ? "connected" : "paused"}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
                            {user.displayName ?? "Google Account"}
                          </p>
                          <p className="truncate text-xs text-[var(--text-muted)]">
                            {user.email ?? "Signed in with Google"}
                          </p>
                        </div>
                      </div>

                      {needsWorkspaceReconnect ? (
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={() => {
                            setMobileOpen(false);
                            void signIn({ withWorkspace: true });
                          }}
                          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-3 text-xs font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={cn("size-3.5", signingIn && "animate-spin")}
                            aria-hidden="true"
                          />
                          {signingIn ? messages.nav.syncing : messages.nav.syncWorkspace}
                        </button>
                      ) : (
                        <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <CheckCircle2
                            className="size-3.5 shrink-0 text-emerald-500"
                            aria-hidden="true"
                          />
                          {messages.nav.connectedStatus}
                        </p>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={signingIn}
                          onClick={() => {
                            setMobileOpen(false);
                            void signIn({ forceAccountPicker: true });
                          }}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:opacity-50"
                        >
                          <UserRoundCheck className="size-3.5 shrink-0" aria-hidden="true" />
                          {messages.nav.switchAccount}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileOpen(false);
                            void logOut();
                          }}
                          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3 text-xs font-medium text-brand-500 transition-colors hover:bg-brand-500/15"
                        >
                          <LogOut className="size-3.5 shrink-0" aria-hidden="true" />
                          {messages.nav.signOut}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Link
                      href="/login"
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                        isActive("/login")
                          ? "border-brand-500/40 bg-brand-500/10"
                          : "border-[var(--surface-line)] bg-[var(--surface-card)] hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)]",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "grid size-10 shrink-0 place-items-center rounded-xl border",
                            isActive("/login")
                              ? "border-brand-500/40 bg-brand-500/15 text-brand-500"
                              : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] text-[var(--text-ink)]",
                          )}
                        >
                          <CircleUserRound className="size-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-[var(--text-ink)]">
                            {messages.nav.signInWithGoogle}
                          </span>
                          <span className="block truncate text-xs text-[var(--text-muted)]">
                            {messages.nav.signInSubtitle}
                          </span>
                        </span>
                      </span>
                    </Link>
                  )}
                </div>

                {/* Categories */}
                <div>
                  <p className="px-1 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                    {messages.nav.browseTools}
                  </p>
                  <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    <li>
                      <Link
                        href="/"
                        aria-current={isActive("/") ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                          isActive("/")
                            ? "border-brand-500/35 bg-brand-500/10 text-brand-500"
                            : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                        )}
                      >
                        <Home className="size-4 shrink-0 opacity-75" aria-hidden="true" />
                        <span className="truncate">{messages.nav.home}</span>
                      </Link>
                    </li>
                    <li>
                      <Link
                        href="/tools"
                        aria-current={pathname === "/tools" ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                          pathname === "/tools"
                            ? "border-brand-500/35 bg-brand-500/10 text-brand-500"
                            : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                        )}
                      >
                        <Wrench className="size-4 shrink-0 opacity-75" aria-hidden="true" />
                        <span className="truncate">
                          {messages.toolsBrowser.all} ({TOOL_COUNT})
                        </span>
                      </Link>
                    </li>
                    {CATEGORIES.map((category) => {
                      const Icon = CATEGORY_ICONS[category.slug];
                      const active = isActive(category.route);
                      return (
                        <li key={category.slug}>
                          <Link
                            href={category.route}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                              active
                                ? "border-brand-500/35 bg-brand-500/10 text-brand-500"
                                : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                            )}
                          >
                            <Icon className="size-4 shrink-0 opacity-75" aria-hidden="true" />
                            <span className="truncate">{messages.categories[category.slug]}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Workspace & Library */}
                <div>
                  <p className="px-1 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                    {messages.nav.workspaceLibrary}
                  </p>
                  <ul className="grid grid-cols-2 gap-1">
                    {[
                      ...workspaceItems.map(({ label, href, icon }) => ({ label, href, icon })),
                      ...libraryItems,
                    ].map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                              active
                                ? "bg-brand-500/10 font-medium text-brand-500"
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

                {/* Preferences row + language selector */}
                <div className="space-y-2 border-t border-[var(--surface-line)] pt-4">
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href="/settings"
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                        isActive("/settings")
                          ? "border-brand-500/40 bg-brand-500/10 text-brand-500"
                          : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
                      )}
                    >
                      <Settings className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                      <span className="truncate">{messages.nav.settings}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={(event) => toggle(event)}
                      aria-label={
                        mounted && resolvedTheme === "dark"
                          ? messages.nav.switchToLight
                          : messages.nav.switchToDark
                      }
                      className="flex min-h-11 items-center gap-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2 text-start text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
                    >
                      <Sun
                        className="dark-only theme-icon-swap size-4 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <Moon
                        className="light-only theme-icon-swap size-4 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {mounted && resolvedTheme === "dark"
                          ? messages.nav.darkMode
                          : messages.nav.lightMode}
                      </span>
                    </button>
                  </div>

                  <ThemeMenu variant="mobile" onSelect={() => setMobileOpen(false)} />

                  <LanguageSwitcher variant="mobile" />
                </div>

                <PWAInstallButton
                  variant="mobile-card"
                  onAfterAction={() => setMobileOpen(false)}
                />
              </div>
            </div>
        ) : null}
      </header>

      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileOpen(false)}
          className="animate-fade-in fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] lg:hidden"
        />
      ) : null}

      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  Live header clock                                                          */
/* -------------------------------------------------------------------------- */

function HeaderClock() {
  const [now, setNow] = React.useState(0);

  React.useEffect(() => {
    const start = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
    };
  }, []);

  const time = React.useMemo(
    () =>
      now === 0
        ? ""
        : new Intl.DateTimeFormat(undefined, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false,
          }).format(now),
    [now],
  );

  const date = React.useMemo(
    () =>
      now === 0
        ? ""
        : new Intl.DateTimeFormat(undefined, {
            weekday: "short",
            day: "numeric",
            month: "short",
            year: "numeric",
          }).format(now),
    [now],
  );

  const zone = React.useMemo(() => {
    if (now === 0) return "";
    try {
      const part = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" })
        .formatToParts(now)
        .find((piece) => piece.type === "timeZoneName");
      return part?.value ?? "";
    } catch {
      return "";
    }
  }, [now]);

  const ready = now !== 0;

  return (
    <div
      className="hidden items-center gap-2 rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 px-2.5 py-1.5 text-[12px] leading-none text-[var(--text-muted)] xl:flex"
      role="timer"
      aria-live="off"
    >
      <Clock className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="font-mono tabular-nums text-[var(--text-ink)]">
        {ready ? time : "--:--:--"}
      </span>
      <span className="hidden items-center gap-2 2xl:flex">
        <span aria-hidden="true" className="text-[var(--surface-line-strong)]">
          |
        </span>
        <span className="whitespace-nowrap">
          {ready ? date : "-- --- ----"}
          {ready && zone ? <span className="ml-1.5 opacity-70">{zone}</span> : null}
        </span>
      </span>
    </div>
  );
}
