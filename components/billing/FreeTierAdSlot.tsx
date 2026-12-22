"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Heart, Sparkles, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { getAdsConfig, isAdFreePlan, type AdPlacement } from "@/lib/billing/ads";
import { cn } from "@/lib/utils/cn";
import { useBilling } from "./useBilling";
import { WatchAdCreditsButton } from "./WatchAdCreditsButton";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

export interface FreeTierAdSlotProps {
  placement: AdPlacement;
  className?: string;
}

const DISMISS_KEY_PREFIX = "balu-tools:free-tier-note-dismissed:v1:";

/**
 * Non-intrusive ad / free-tier support slot.
 *
 * - Never flashes before auth & billing status resolve, so paying Pro and
 *   Business subscribers never see ads.
 * - When `NEXT_PUBLIC_ADSENSE_CLIENT` and a matching slot ID are configured,
 *   renders a labeled Google AdSense unit with a subtle "Remove ads" link.
 * - Otherwise renders a quiet, session-dismissible house note explaining how
 *   free tools stay free and linking to /pricing and /support (zero fake ads).
 */
export function FreeTierAdSlot({ placement, className }: FreeTierAdSlotProps) {
  const { authReady } = useAuth();
  const { snapshot, loading } = useBilling();
  const [dismissed, setDismissed] = React.useState(false);
  const adPushedRef = React.useRef(false);

  const adsConfig = React.useMemo(() => getAdsConfig(), []);
  const slotId = adsConfig.slots[placement];
  const liveAdEnabled = Boolean(adsConfig.enabled && adsConfig.client && slotId);
  const dismissKey = `${DISMISS_KEY_PREFIX}${placement}`;

  React.useEffect(() => {
    if (liveAdEnabled) return;
    try {
      if (window.sessionStorage.getItem(dismissKey) === "1") {
        setDismissed(true);
      }
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
  }, [dismissKey, liveAdEnabled]);

  const waitingForEntitlement = !authReady || (loading && !snapshot);
  const adFree = isAdFreePlan(snapshot);
  const hidden = waitingForEntitlement || adFree || (!liveAdEnabled && dismissed);

  React.useEffect(() => {
    if (hidden || !liveAdEnabled || adPushedRef.current) return;
    adPushedRef.current = true;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
    } catch {
      // Ignore ad-blocker or script-not-ready errors gracefully.
    }
  }, [hidden, liveAdEnabled]);

  if (hidden) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(dismissKey, "1");
    } catch {
      // Ignore storage write errors.
    }
  };

  if (liveAdEnabled && adsConfig.client && slotId) {
    return (
      <aside
        aria-label="Advertisement"
        className={cn(
          "rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3 sm:px-5",
          className,
        )}
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.09em] text-[var(--text-muted)]">
            Advertisement
          </span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <WatchAdCreditsButton
              variant="link"
              label={placement === "sidebar" ? "+10 credits" : undefined}
              className="text-[11px]"
            />
            <Link
              href="/pricing"
              className="whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
            >
              Plans
            </Link>
          </div>
        </div>
        <div className="min-h-[90px] w-full overflow-hidden rounded-lg bg-[var(--surface-card-2)]/60">
          <ins
            className="adsbygoogle"
            style={{ display: "block" }}
            data-ad-client={adsConfig.client}
            data-ad-slot={slotId}
            data-ad-format="auto"
            data-full-width-responsive="true"
          />
        </div>
      </aside>
    );
  }

  const isSidebar = placement === "sidebar";

  return (
    <aside
      aria-label="Free tier support note"
      className={cn(
        "min-w-0 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3.5 transition-colors hover:border-[var(--surface-line-strong)]",
        !isSidebar && "sm:px-5 sm:py-4",
        className,
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-3",
          !isSidebar && "sm:flex-row sm:items-center sm:justify-between",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]">
              Free tier · Ad-supported
            </p>
            {isSidebar ? (
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dismiss free tier notice for this session"
                className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-ink)]">
            Every browser tool stays free with zero watermarks.{" "}
            <span className="text-[var(--text-muted)]">
              Quiet ads keep hosting free — Pro and Business remove them completely.
            </span>
          </p>
        </div>

        <div
          className={cn(
            "flex flex-wrap items-center gap-2",
            isSidebar ? "w-full" : "shrink-0 sm:gap-2.5",
          )}
        >
          <WatchAdCreditsButton variant="secondary" className={isSidebar ? "w-full" : undefined} />

          <Link
            href="/pricing"
            className={cn(
              "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
              isSidebar && "flex-1",
            )}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            Plans
            <ArrowRight className="size-3" aria-hidden="true" />
          </Link>

          <Link
            href="/support"
            className={cn(
              "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
              isSidebar && "flex-1",
            )}
          >
            <Heart className="size-3.5" aria-hidden="true" />
            Support
          </Link>

          {!isSidebar ? (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss free tier notice for this session"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
