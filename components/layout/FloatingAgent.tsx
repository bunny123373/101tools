"use client";

/**
 * Floating AI & Quick Tool Assistant launcher.
 *
 * Always accessible on every page (except `/tools/ai/chat`) so visitors on
 * mobile or desktop can ask which tool fits their task or jump directly to
 * any of the 107 tools in one tap.
 *
 * The panel itself is dynamically imported on first open to keep initial
 * page bundles light, and probes `/api/ai/status` once per session to know
 * whether live AI chat is ready alongside the instant Quick Tools finder.
 */

import * as React from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAppSettings } from "@/lib/user/settings";

/** Loaded on open, so its dependencies stay out of every other page's bundle. */
const AgentPanel = dynamic(
  () => import("./AgentPanel").then((module) => module.AgentPanel),
  { ssr: false },
);

const CACHE_KEY = "balu:assistant-ai-ready-v2";
const CACHE_TTL_MS = 3 * 60 * 1000;

/** Paths where a second chat window would be redundant or competing. */
const HIDDEN_PATHS = ["/tools/ai/chat"];

function readCache(): boolean | null {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "at" in parsed &&
      "available" in parsed &&
      typeof parsed.at === "number" &&
      typeof parsed.available === "boolean"
    ) {
      if (Date.now() - parsed.at < CACHE_TTL_MS) return parsed.available;
    }
  } catch {
    // Private mode or disabled storage.
  }
  return null;
}

function writeCache(available: boolean): void {
  try {
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), available }));
  } catch {
    // Ignore storage quota errors.
  }
}

export function FloatingAgent() {
  const pathname = usePathname();
  const { settings } = useAppSettings();
  const [aiAvailable, setAiAvailable] = React.useState<boolean | null>(null);
  const [open, setOpen] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const hidden =
    !settings.showFloatingAssistant ||
    HIDDEN_PATHS.some((path) => pathname === path || pathname?.startsWith(`${path}/`));

  // Close automatically when navigating to a tool or another route so mobile
  // users land straight on the tool workspace.
  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (hidden) return;

    const cached = readCache();
    if (cached !== null) {
      setAiAvailable(cached);
      return;
    }

    const controller = new AbortController();
    let active = true;

    void fetch("/api/ai/status", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return false;
        const body: unknown = await response.json();
        if (typeof body !== "object" || body === null) return false;
        const record = body as { configured?: unknown; features?: { chat?: unknown } };
        return record.configured === true && record.features?.chat === true;
      })
      .then((result) => {
        if (!active) return;
        writeCache(result);
        setAiAvailable(result);
      })
      .catch(() => {
        if (active) setAiAvailable(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [hidden]);

  // Lock background page scroll while full-screen mobile sheet is open.
  React.useEffect(() => {
    if (!open) return;
    const isPhone = typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches;
    if (!isPhone) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [open]);

  // Global keyboard shortcut: Cmd/Ctrl + J toggles the AI assistant anywhere.
  React.useEffect(() => {
    if (hidden) return;
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setHasOpened(true);
        setOpen((current) => !current);
      }
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, [hidden]);

  // Escape closes, and clicking outside closes on desktop.
  React.useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  if (hidden) return null;

  const toggleOpen = () => {
    setHasOpened(true);
    setOpen((current) => !current);
  };

  return (
    <>
      {/* Backdrop on phones when the sheet is open */}
      {open ? (
        <div
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px] sm:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <div
        ref={panelRef}
        role="dialog"
        aria-label="AI Tools Assistant"
        aria-modal="false"
        className={cn(
          "fixed z-[70] flex flex-col overflow-hidden border-0 border-[var(--surface-line)] bg-[var(--surface-card)] shadow-2xl transition-opacity duration-150",
          // Full-height mobile sheet respecting notch & home indicator, docked
          // card on sm+ screens.
          "inset-0 h-[100dvh] w-full max-w-[100vw] pt-[var(--safe-top)] pb-[var(--safe-bottom)]",
          "sm:inset-auto sm:bottom-[max(1.25rem,var(--safe-bottom))] sm:right-[max(1.25rem,var(--safe-right))]",
          "sm:h-[min(41rem,calc(100dvh-5.5rem))] sm:w-[26rem] sm:rounded-2xl sm:border sm:pt-0 sm:pb-0",
          open ? "flex opacity-100" : "hidden opacity-0",
        )}
      >
        {hasOpened ? (
          <AgentPanel
            aiAvailable={aiAvailable}
            pathname={pathname ?? "/"}
            onClose={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
          />
        ) : null}
      </div>

      {/* Thumb-friendly floating assistant launcher bar (48px tall on mobile & desktop) */}
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-label={open ? "Close AI assistant" : "Open AI assistant"}
        title="Open AI assistant (Ctrl+J)"
        className={cn(
          "fixed z-[70] inline-flex h-12 items-center justify-center gap-2 rounded-full px-4 shadow-xl shadow-black/20 transition-all duration-150",
          "bottom-[max(1.25rem,var(--safe-bottom))] right-[max(1.25rem,var(--safe-right))]",
          "border border-[var(--surface-line-strong)] bg-[var(--text-ink)] text-[var(--surface-card)] hover:opacity-95 active:scale-95",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
          open ? "pointer-events-none scale-90 opacity-0" : "scale-100 opacity-100",
        )}
      >
        {open ? (
          <X className="size-5" aria-hidden="true" />
        ) : (
          <>
            <Sparkles className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <span className="text-[13px] font-semibold tracking-[-0.01em]">
              Ask AI
            </span>
            <kbd className="hidden rounded border border-current/20 px-1.5 py-0.5 font-mono text-[10px] leading-none opacity-65 md:inline">
              ⌘J
            </kbd>
          </>
        )}
      </button>
    </>
  );
}
