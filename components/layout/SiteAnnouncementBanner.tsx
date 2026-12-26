"use client";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";
import {
  getSiteConfig,
  isSafeBannerHref,
  type SiteConfig,
} from "@/lib/firebase/admin-console";
import { cn } from "@/lib/utils/cn";

const DISMISS_KEY = "balu:banner-dismissed:v1";

export function SiteAnnouncementBanner() {
  const [config, setConfig] = React.useState<SiteConfig | null>(null);
  const [dismissedKey, setDismissedKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    try {
      setDismissedKey(window.localStorage.getItem(DISMISS_KEY));
    } catch {
      // Ignore storage failures.
    }
    void getSiteConfig()
      .then((next) => {
        if (!cancelled) setConfig(next);
      })
      .catch(() => {
        // Silent fail — banner is non-critical public enhancement.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!config) return null;

  const isMaintenance = config.maintenanceMode && Boolean(config.maintenanceMessage.trim());
  const showBanner = isMaintenance || (config.bannerEnabled && Boolean(config.bannerMessage.trim()));
  if (!showBanner) return null;

  const message = isMaintenance ? config.maintenanceMessage.trim() : config.bannerMessage.trim();
  const tone = isMaintenance ? "warning" : config.bannerTone;
  const fingerprint = `${tone}:${message}`;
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
      className={cn(
        "relative flex min-h-[38px] items-center justify-center border-b px-10 py-2 text-center text-[12.5px] leading-snug",
        tone === "warning"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
          : tone === "promo"
            ? "border-brand-500/30 bg-brand-500/10 text-[var(--text-ink)]"
            : "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-ink)]",
      )}
    >
      <p className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5">
        <span>{message}</span>
        {safeHref && config.bannerLinkLabel.trim() ? (
          isExternal ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2"
            >
              {config.bannerLinkLabel}
            </a>
          ) : (
            <Link href={safeHref} className="font-semibold underline underline-offset-2">
              {config.bannerLinkLabel}
            </Link>
          )
        ) : null}
      </p>

      {dismissible ? (
        <button
          type="button"
          aria-label="Dismiss announcement"
          onClick={dismiss}
          className="absolute end-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
