"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Modal } from "@/components/ui/modal";
import { usePWAInstall } from "@/lib/hooks/usePWAInstall";
import { useMounted } from "@/lib/hooks";

export interface PWAInstallButtonProps {
  /**
   * - `header`: Compact 40px icon button below `sm` (safe at 320px) expanding to a labelled button from `sm:` up.
   * - `mobile-card`: Full-width tactile install row for the mobile navigation sheet.
   * - `banner`: Feature banner card matching the homepage section layout.
   * - `footer`: Compact secondary button for the site footer brand column.
   */
  variant?: "header" | "mobile-card" | "banner" | "footer";
  className?: string;
  /** Invoked when a Chromium prompt is triggered or the guide closes (e.g. close mobile sheet). */
  onAfterAction?: () => void;
}

export function PWAInstallButton({
  variant = "header",
  className,
  onAfterAction,
}: PWAInstallButtonProps) {
  const mounted = useMounted();
  const {
    canShowInstall,
    isChromiumInstallable,
    isIOS,
    platform,
    isInIframe,
    isStandalone,
    installing,
    showInstallGuide,
    setShowInstallGuide,
    promptInstall,
  } = usePWAInstall();
  const [copiedUrl, setCopiedUrl] = React.useState(false);

  const handleInstall = async () => {
    const result = await promptInstall();
    if (result === "accepted" || result === "dismissed") {
      onAfterAction?.();
    }
  };

  const handleCopyUrl = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  if (!mounted || isStandalone || !canShowInstall) {
    return null;
  }

  const buttonLabel = isChromiumInstallable
    ? "Install App"
    : isIOS
      ? "Add to Home Screen"
      : platform === "android"
        ? "Install Mobile App"
        : "Install App";

  return (
    <>
      {variant === "header" ? (
        <Tooltip
          content={
            isChromiumInstallable
              ? "Install Balu Tools app on this device"
              : "Install Balu Tools on mobile or desktop"
          }
        >
          <Button
            variant="ghost"
            size="md"
            loading={installing}
            onClick={() => void handleInstall()}
            aria-label="Install mobile app"
            className={cn(
              "h-10 w-10 justify-center px-0 text-brand-500 hover:bg-brand-500/10 hover:text-brand-500 sm:w-auto sm:gap-1.5 sm:px-3 lg:w-10 lg:justify-center lg:px-0 xl:w-auto xl:gap-1.5 xl:px-3",
              className,
            )}
          >
            <Smartphone className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden text-[13px] font-medium sm:inline lg:hidden xl:inline">
              Install app
            </span>
          </Button>
        </Tooltip>
      ) : null}

      {variant === "mobile-card" ? (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleInstall()}
          className={cn(
            "flex w-full items-center justify-between gap-3 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3.5 py-3 text-left transition-colors hover:bg-brand-500/15 disabled:opacity-60",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-500 text-white"
            >
              <Download className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-[var(--text-ink)]">
                Install Balu Tools mobile app
              </span>
              <span className="block truncate text-xs text-[var(--text-muted)]">
                {isChromiumInstallable
                  ? "One-tap install with offline tool shell"
                  : isIOS
                    ? "Add to your iPhone / iPad Home Screen"
                    : "Save to your Home Screen for app-mode launch"}
              </span>
            </span>
          </span>
          <span className="shrink-0 rounded-md bg-brand-500 px-2.5 py-1 text-xs font-medium text-white">
            {installing ? "Opening…" : isChromiumInstallable ? "Install" : "Get app"}
          </span>
        </button>
      ) : null}

      {variant === "banner" ? (
        <div
          className={cn(
            "motion-fade-up panel-hover flex flex-col gap-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between",
            className,
          )}
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-brand-500"
            >
              <Smartphone className="size-4" />
            </span>
            <div>
              <h3 className="text-[14px] font-semibold text-[var(--text-ink)]">
                Install Balu Tools Mobile App
              </h3>
              <p className="mt-1 max-w-md text-[13px] leading-relaxed text-[var(--text-muted)]">
                {isIOS
                  ? "Add Balu Tools to your iPhone or iPad Home Screen for full-screen launch and offline interface caching."
                  : "Adds a Home Screen app shortcut and caches the interface for offline browsing. Server and AI tools still require a connection — each one says so."}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            loading={installing}
            className="shrink-0"
            onClick={() => void handleInstall()}
          >
            <Download className="size-3.5" aria-hidden="true" />
            {buttonLabel}
          </Button>
        </div>
      ) : null}

      {variant === "footer" ? (
        <div className={cn("mt-4", className)}>
          <Button
            variant="secondary"
            size="sm"
            loading={installing}
            onClick={() => void handleInstall()}
          >
            <Smartphone className="size-3.5 text-brand-500" aria-hidden="true" />
            Install mobile app
          </Button>
        </div>
      ) : null}

      <Modal
        open={showInstallGuide}
        onClose={() => {
          setShowInstallGuide(false);
          onAfterAction?.();
        }}
        title={
          platform === "ios"
            ? "Install Balu Tools on iPhone / iPad"
            : platform === "android"
              ? "Install Balu Tools on Android"
              : "Install Balu Tools App"
        }
        description="Install directly from your browser in a few seconds — no app store download required."
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {isInIframe ? (
              <Button variant="secondary" size="sm" onClick={() => void handleCopyUrl()}>
                {copiedUrl ? (
                  <>
                    <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
                    Copied link
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" aria-hidden="true" />
                    Copy app link
                  </>
                )}
              </Button>
            ) : (
              <span />
            )}
            <Button
              variant="primary"
              size="sm"
              data-autofocus
              onClick={() => {
                setShowInstallGuide(false);
                onAfterAction?.();
              }}
            >
              Got it
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {isInIframe ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-ink)]">
              You&apos;re viewing Balu Tools inside an embedded preview frame, where browsers block
              one-tap install prompts. Copy the app link and open it directly in Chrome or Safari to
              install it.
            </div>
          ) : null}

          {platform === "ios" ? (
            <ol className="space-y-3 text-sm text-[var(--text-ink)]">
              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  1
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Tap the Safari Share button</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    Look for the square-and-arrow icon{" "}
                    <Share className="inline size-3.5 text-brand-500" aria-hidden="true" /> at the
                    bottom of Safari.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  2
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Scroll and choose &ldquo;Add to Home Screen&rdquo;</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    Tap <PlusSquare className="inline size-3.5 text-brand-500" aria-hidden="true" />{" "}
                    in the action sheet list.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  3
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Tap &ldquo;Add&rdquo; in the top-right corner</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Balu Tools opens in its own standalone app window from your Home Screen.
                  </p>
                </div>
              </li>
            </ol>
          ) : platform === "android" ? (
            <ol className="space-y-3 text-sm text-[var(--text-ink)]">
              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  1
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Open your browser menu</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    Tap the three-dot menu{" "}
                    <MoreVertical className="inline size-3.5 text-brand-500" aria-hidden="true" />{" "}
                    in Chrome, Edge, or Samsung Internet.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  2
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Tap &ldquo;Add to Home screen&rdquo; or &ldquo;Install app&rdquo;</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Choose <span className="text-[var(--text-ink)]">Install</span> when Android prompts you.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  3
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Launch from your Android app drawer</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Balu Tools runs as an installed standalone mobile app with offline shell support.
                  </p>
                </div>
              </li>
            </ol>
          ) : (
            <ol className="space-y-3 text-sm text-[var(--text-ink)]">
              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  1
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Open in Chrome, Edge, or mobile Safari</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Click the install icon in the browser address bar or open browser menu →{" "}
                    <span className="text-[var(--text-ink)]">Install Balu Tools</span>.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-semibold text-white">
                  2
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">On Android or iPhone</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Use Chrome&apos;s <span className="text-[var(--text-ink)]">Install app</span>{" "}
                    option or Safari&apos;s{" "}
                    <span className="text-[var(--text-ink)]">Share → Add to Home Screen</span>.
                  </p>
                </div>
              </li>
            </ol>
          )}
        </div>
      </Modal>
    </>
  );
}
