"use client";

/**
 * Floating Ask AI messenger launcher.
 *
 * Accessible across the site (except `/tools/ai/chat`) as a crisp circular
 * chat bubble that opens the clean Messages sheet (Cmd/Ctrl+J on desktop).
 */

import * as React from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { BotMessageSquare } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAppSettings } from "@/lib/user/settings";

const AgentPanel = dynamic(
  () => import("./AgentPanel").then((module) => module.AgentPanel),
  { ssr: false },
);

const CACHE_KEY = "balu:assistant-ai-ready-v2";
const CACHE_TTL_MS = 3 * 60 * 1000;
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
      typeof parsed.available === "boolean" &&
      Date.now() - parsed.at < CACHE_TTL_MS
    ) {
      return parsed.available;
    }
  } catch {
    // Ignore storage access errors in restricted modes.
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

function clearCache(): void {
  try {
    window.sessionStorage.removeItem(CACHE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function FloatingAgent() {
  const pathname = usePathname();
  const { settings } = useAppSettings();
  const [aiAvailable, setAiAvailable] = React.useState<boolean | null>(null);
  const [statusAttempt, setStatusAttempt] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);
  const [isMobile, setIsMobile] = React.useState(false);

  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const hidden =
    !settings.showFloatingAssistant ||
    HIDDEN_PATHS.some((path) => pathname === path || pathname?.startsWith(`${path}/`));

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (hidden) return;

    if (statusAttempt === 0) {
      const cached = readCache();
      if (cached !== null) {
        setAiAvailable(cached);
        return;
      }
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
  }, [hidden, statusAttempt]);

  const retryStatus = React.useCallback(() => {
    clearCache();
    setAiAvailable(null);
    setStatusAttempt((prev) => prev + 1);
  }, []);

  React.useEffect(() => {
    if (!open || !isMobile) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [open, isMobile]);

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

  React.useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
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

  return (
    <>
      <div
        onClick={() => setOpen(false)}
        aria-hidden="true"
        className={cn(
          "fixed inset-0 z-[60] bg-black/45 transition-opacity duration-200 sm:hidden",
          open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-label="Messages"
        aria-modal={isMobile && open ? true : false}
        aria-hidden={!open}
        inert={!open}
        className={cn(
          "fixed z-[70] flex flex-col overflow-hidden bg-[var(--surface-card)] shadow-2xl",
          "transition-[opacity,transform] duration-200 ease-[var(--ease-out-soft)]",
          "inset-0 h-[100dvh] w-full pt-[var(--safe-top)] pb-[var(--safe-bottom)]",
          "sm:inset-auto sm:bottom-[max(1.25rem,var(--safe-bottom))] sm:right-[max(1.25rem,var(--safe-right))]",
          "sm:h-[min(39rem,calc(100dvh-4.5rem))] sm:w-[24.5rem] sm:rounded-2xl sm:border sm:border-[var(--surface-line)] sm:pt-0 sm:pb-0",
          open
            ? "visible translate-y-0 opacity-100 sm:scale-100"
            : "invisible pointer-events-none translate-y-3 opacity-0 sm:translate-y-2 sm:scale-[0.97]",
        )}
      >
        {hasOpened ? (
          <AgentPanel
            aiAvailable={aiAvailable}
            pathname={pathname ?? "/"}
            open={open}
            onRetryStatus={retryStatus}
            onClose={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
          />
        ) : null}
      </div>

      {/* Crisp circular blue chat bubble launcher matching the messenger widget */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setHasOpened(true);
          setOpen((current) => !current);
        }}
        aria-expanded={open}
        aria-label={open ? "Close chat" : "Open chat"}
        title="Ask AI (Ctrl+J)"
        className={cn(
          "fixed z-[70] grid size-13 place-items-center rounded-full shadow-lg shadow-brand-500/30 transition-[opacity,transform] duration-150 sm:size-14",
          "bottom-[max(1rem,var(--safe-bottom))] right-[max(1rem,var(--safe-right))] sm:bottom-[max(1.25rem,var(--safe-bottom))] sm:right-[max(1.25rem,var(--safe-right))]",
          "bg-brand-500 text-white hover:scale-105 hover:bg-brand-600 active:scale-95",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
          open ? "pointer-events-none scale-90 opacity-0" : "scale-100 opacity-100",
        )}
      >
        <BotMessageSquare className="size-7" strokeWidth={1.9} aria-hidden="true" />
      </button>
    </>
  );
}
