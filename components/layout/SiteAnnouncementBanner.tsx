"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Bell, Sparkles, X } from "lucide-react";
import {
  isSafeBannerHref,
  subscribeSiteConfig,
  type BannerTone,
  type SiteConfig,
} from "@/lib/firebase/admin-console";
import { cn } from "@/lib/utils/cn";

const DISMISS_KEY = "balu:banner-dismissed:v2";

const TONE_META: Record<
  BannerTone,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    barClass: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  info: {
    label: "Update",
    icon: Bell,
    barClass:
      "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)]",
    badgeClass:
      "text-sky-600 dark:text-sky-400",
    dotClass: "bg-sky-500",
  },
  promo: {
    label: "New",
    icon: Sparkles,
    barClass:
      "border-brand-500/30 bg-brand-500/[0.08] text-[var(--text-ink)]",
    badgeClass:
      "text-brand-600 dark:text-brand-400",
    dotClass: "bg-brand-500",
  },
  warning: {
    label: "Notice",
    icon: AlertTriangle,
    barClass:
      "border-amber-500/35 bg-amber-500/[0.12] text-amber-950 dark:text-amber-100",
    badgeClass:
      "text-amber-700 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
};

export function SiteAnnouncementBanner() {
  const [config, setConfig] = React.useState<SiteConfig | null>(null);
  const [dismissedKey, setDismissedKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      setDismissedKey(window.localStorage.getItem(DISMISS_KEY));
    } catch {
      // Ignore storage failures in restricted browsing contexts.
    }

    // Live subscription to the single adminSettings/siteConfig document so any
    // update pushed by an admin appears immediately without a page reload.
    const unsubscribe = subscribeSiteConfig(
      (next) => {
        setConfig(next);
      },
      () => {
        // Non-critical public enhancement — stay silent on transient offline errors.
      },
    );

    return () => {
      unsubscribe();
    };
  }, []);

  if (!config) return null;

  const isMaintenance = config.maintenanceMode && Boolean(config.maintenanceMessage.trim());
  const showBanner = isMaintenance || (config.bannerEnabled && Boolean(config.bannerMessage.trim()));
  if (!showBanner) return null;

  const message = isMaintenance ? config.maintenanceMessage.trim() : config.bannerMessage.trim();
  const tone: BannerTone = isMaintenance ? "warning" : config.bannerTone;
  const meta = TONE_META[tone];
  const Icon = meta.icon;
  const label = isMaintenance ? "Maintenance" : meta.label;
  // Include updatedAt so re-pushed or edited admin updates reappear even if an older banner was dismissed.
  const fingerprint = `${tone}:${config.updatedAt ?? ""}:${message}`;
  const dismissible = !isMaintenance && config.bannerDismissible;

  if (dismissible && dismissedKey === fingerprint) {
    return null;
  }

  const safeHref =
    !isMaintenance && config.bannerLinkHref.trim() && isSafeBannerHref(config.bannerLinkHref)
      ? config.bannerLinkHref.trim()
      : "";
  const isExternal = safeHref.startsWith("http://") || safeHref.startsWith("https://");

  const dismiss = () => {
    setDismissedKey(fingerprint);
    try {
      window.localStorage.setItem(DISMISS_KEY, fingerprint);
    } catch {
      // Ignore storage failures.
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "relative flex min-h-[38px] items-center justify-center border-b px-10 py-1.5 text-center text-[12.5px] leading-snug transition-colors",
        meta.barClass,
      )}
    >
      <div className="flex max-w-[1320px] flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]",
            meta.badgeClass,
          )}
        >
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", meta.dotClass)} />
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>

        <span className="font-medium">{message}</span>

        {safeHref && config.bannerLinkLabel.trim() ? (
          isExternal ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-brand-500 underline underline-offset-2 transition-opacity hover:opacity-80"
            >
              {config.bannerLinkLabel}
            </a>
          ) : (
            <Link
              href={safeHref}
              className="font-semibold text-brand-500 underline underline-offset-2 transition-opacity hover:opacity-80"
            >
              {config.bannerLinkLabel}
            </Link>
          )
        ) : null}
      </div>

      {dismissible ? (
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={dismiss}
          className="absolute end-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
