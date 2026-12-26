"use client";

import * as React from "react";
import { AlertTriangle, Bell, EyeOff, RefreshCw, Send, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_SITE_CONFIG,
  getSiteConfig,
  isSafeBannerHref,
  saveSiteConfig,
  type BannerTone,
  type SiteConfig,
} from "@/lib/firebase/admin-console";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

const TONE_PREVIEW: Record<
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
    barClass: "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-ink)]",
    badgeClass: "text-sky-600 dark:text-sky-400",
    dotClass: "bg-sky-500",
  },
  promo: {
    label: "New",
    icon: Sparkles,
    barClass: "border-brand-500/35 bg-brand-500/[0.08] text-[var(--text-ink)]",
    badgeClass: "text-brand-600 dark:text-brand-400",
    dotClass: "bg-brand-500",
  },
  warning: {
    label: "Notice",
    icon: AlertTriangle,
    barClass: "border-amber-500/35 bg-amber-500/[0.12] text-amber-950 dark:text-amber-100",
    badgeClass: "text-amber-700 dark:text-amber-300",
    dotClass: "bg-amber-500",
  },
};

const QUICK_TEMPLATES: readonly {
  id: string;
  label: string;
  patch: Partial<SiteConfig>;
}[] = [
  {
    id: "new-feature",
    label: "New feature",
    patch: {
      bannerEnabled: true,
      bannerTone: "promo",
      bannerMessage: "New tools and updates are now live in Balu Tools.",
      bannerLinkLabel: "Explore tools",
      bannerLinkHref: "/tools",
      bannerDismissible: true,
    },
  },
  {
    id: "maintenance",
    label: "Maintenance notice",
    patch: {
      bannerEnabled: true,
      bannerTone: "warning",
      bannerMessage: "Scheduled maintenance is underway. Browser-local tools remain available.",
      bannerLinkLabel: "",
      bannerLinkHref: "",
      bannerDismissible: true,
    },
  },
  {
    id: "offer",
    label: "Pricing update",
    patch: {
      bannerEnabled: true,
      bannerTone: "info",
      bannerMessage: "Unlock extra AI credits or explore updated plans.",
      bannerLinkLabel: "View pricing",
      bannerLinkHref: "/pricing",
      bannerDismissible: true,
    },
  },
];

export function AdminSiteControlsClient() {
  const { user, isAdmin, signIn, signingIn } = useAuth();
  const [config, setConfig] = React.useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [savedSnapshot, setSavedSnapshot] = React.useState<string>(JSON.stringify(DEFAULT_SITE_CONFIG));
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getSiteConfig();
      setConfig(data);
      setSavedSnapshot(JSON.stringify({ ...data, updatedAt: undefined, updatedBy: undefined }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load site controls.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const dirty =
    JSON.stringify({ ...config, updatedAt: undefined, updatedBy: undefined }) !== savedSnapshot;

  const linkInvalid = !isSafeBannerHref(config.bannerLinkHref);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !isAdmin || saving) return;
    if (linkInvalid) {
      toast.error("Invalid link URL", "Use a relative path like /pricing or an https:// URL.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveSiteConfig(user, config);
      const updated = { ...config, updatedAt: new Date().toISOString() };
      setConfig(updated);
      setSavedSnapshot(JSON.stringify({ ...updated, updatedAt: undefined, updatedBy: undefined }));
      toast.success("Notification pushed live", "Open visitor tabs will update immediately.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save site controls.";
      setError(msg);
      toast.error("Save failed", msg);
    } finally {
      setSaving(false);
    }
  };

  const handleHideBar = async () => {
    if (!user || !isAdmin || saving) return;
    const nextConfig: SiteConfig = { ...config, bannerEnabled: false };
    setSaving(true);
    setError(null);
    try {
      await saveSiteConfig(user, nextConfig);
      const updated = { ...nextConfig, updatedAt: new Date().toISOString() };
      setConfig(updated);
      setSavedSnapshot(JSON.stringify({ ...updated, updatedAt: undefined, updatedBy: undefined }));
      toast.success("Notification bar hidden", "Cleared from all live visitor headers.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not hide notification bar.";
      setError(msg);
      toast.error("Update failed", msg);
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Google Admin required</h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Sign in with your verified Google Admin account to publish global announcement banners and
          manage live platform switches.
        </p>
        <Button className="mt-4" variant="primary" size="sm" loading={signingIn} onClick={() => void signIn()}>
          <ShieldCheck className="size-4" aria-hidden="true" />
          Sign in with Google
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            Top Header Notification Bar & Site Controls
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            Push live updates straight to the top header notification bar in real time for all open visitors.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" size="sm" loading={loading} onClick={() => void load()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Reload
          </Button>
          {config.bannerEnabled ? (
            <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => void handleHideBar()}>
              <EyeOff className="size-3.5" aria-hidden="true" />
              Hide bar
            </Button>
          ) : null}
          <Button type="submit" variant="primary" size="sm" loading={saving} disabled={!dirty || linkInvalid}>
            <Send className="size-3.5" aria-hidden="true" />
            {dirty ? "Push live update" : "Live"}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/35 bg-red-500/[0.06] px-4 py-3 text-[13px] text-red-500">
          {error}
        </div>
      ) : null}

      {/* Live Preview */}
      <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-[var(--text-muted)]">Live top header preview</p>
          {config.updatedAt ? (
            <p className="text-[11px] text-[var(--text-muted)]">
              Last pushed: {new Date(config.updatedAt).toLocaleString()}
            </p>
          ) : null}
        </div>
        <div className="mt-3">
          {(() => {
            const isMaint = config.maintenanceMode && Boolean(config.maintenanceMessage.trim());
            const active = isMaint || (config.bannerEnabled && Boolean(config.bannerMessage.trim()));
            if (!active) {
              return (
                <div className="rounded-lg border border-dashed border-[var(--surface-line)] px-4 py-3 text-center text-xs text-[var(--text-muted)]">
                  Notification bar is hidden. Enable it or choose a quick template below to preview and push live.
                </div>
              );
            }
            const tone: BannerTone = isMaint ? "warning" : config.bannerTone;
            const meta = TONE_PREVIEW[tone];
            const Icon = meta.icon;
            const msg = isMaint ? config.maintenanceMessage.trim() : config.bannerMessage.trim();
            return (
              <div
                className={cn(
                  "flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-lg border px-4 py-2 text-center text-[12.5px]",
                  meta.barClass,
                )}
              >
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]",
                    meta.badgeClass,
                  )}
                >
                  <span aria-hidden="true" className={cn("size-1.5 rounded-full", meta.dotClass)} />
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{isMaint ? "Maintenance" : meta.label}</span>
                </span>
                <span className="font-medium">{msg}</span>
                {!isMaint && config.bannerLinkLabel.trim() && config.bannerLinkHref.trim() && !linkInvalid ? (
                  <span className="font-semibold text-brand-500 underline underline-offset-2">
                    {config.bannerLinkLabel}
                  </span>
                ) : null}
              </div>
            );
          })()}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--surface-line)] pt-3">
          <span className="text-[11px] font-medium text-[var(--text-muted)]">Quick presets:</span>
          {QUICK_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, ...tpl.patch }))}
              className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2.5 py-1 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-brand-500/40"
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </section>

      {/* Banner Settings */}
      <section className="space-y-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">Global Announcement Banner</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Displays cleanly above the main navigation across every public page.
            </p>
          </div>
          <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-sm text-[var(--text-ink)]">
            <input
              type="checkbox"
              checked={config.bannerEnabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, bannerEnabled: e.target.checked }))}
              className="size-4 accent-brand-500"
            />
            Enabled
          </label>
        </div>

        <label className="block text-xs text-[var(--text-muted)]">
          Banner message ({config.bannerMessage.length}/220)
          <input
            type="text"
            maxLength={220}
            value={config.bannerMessage}
            onChange={(e) => setConfig((prev) => ({ ...prev, bannerMessage: e.target.value }))}
            placeholder="e.g. New multi-language support is now live across 11 languages!"
            className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block text-xs text-[var(--text-muted)]">
            Tone
            <select
              value={config.bannerTone}
              onChange={(e) => setConfig((prev) => ({ ...prev, bannerTone: e.target.value as BannerTone }))}
              className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] focus:border-brand-500 focus:outline-none"
            >
              <option value="info">Info</option>
              <option value="promo">Promo / Announcement</option>
              <option value="warning">Warning / Notice</option>
            </select>
          </label>
          <label className="block text-xs text-[var(--text-muted)]">
            Link label (optional)
            <input
              type="text"
              maxLength={40}
              value={config.bannerLinkLabel}
              onChange={(e) => setConfig((prev) => ({ ...prev, bannerLinkLabel: e.target.value }))}
              placeholder="e.g. View pricing"
              className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-[var(--text-muted)]">
            Link destination (optional)
            <input
              type="text"
              maxLength={240}
              value={config.bannerLinkHref}
              onChange={(e) => setConfig((prev) => ({ ...prev, bannerLinkHref: e.target.value }))}
              placeholder="/pricing or https://..."
              className={cn(
                "mt-1 h-10 w-full rounded-lg border bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none",
                linkInvalid
                  ? "border-red-500 focus:border-red-500"
                  : "border-[var(--surface-line)] focus:border-brand-500",
              )}
            />
            {linkInvalid ? (
              <span className="mt-1 block text-[11px] text-red-500">
                Use a relative path starting with / or an http(s):// URL.
              </span>
            ) : null}
          </label>
        </div>

        <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-[13px] text-[var(--text-ink)]">
          <input
            type="checkbox"
            checked={config.bannerDismissible}
            onChange={(e) => setConfig((prev) => ({ ...prev, bannerDismissible: e.target.checked }))}
            className="size-4 accent-brand-500"
          />
          Allow visitors to dismiss this banner
        </label>
      </section>

      {/* Operational Flags */}
      <section className="space-y-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
        <h3 className="text-sm font-semibold text-[var(--text-ink)]">Platform Switches</h3>
        <div className="divide-y divide-[var(--surface-line)]">
          <SwitchRow
            title="Maintenance notice"
            description="Display a non-blocking maintenance notice in the global banner area."
            checked={config.maintenanceMode}
            onChange={(checked) => setConfig((prev) => ({ ...prev, maintenanceMode: checked }))}
          />
          <SwitchRow
            title="Pause AI tool indicator"
            description="Signal maintenance status for AI tools during provider upgrades or limits."
            checked={config.aiToolsPaused}
            onChange={(checked) => setConfig((prev) => ({ ...prev, aiToolsPaused: checked }))}
          />
          <SwitchRow
            title="Show ad-supported mode notice"
            description="Display free ad-supported messaging where applicable."
            checked={config.showAdSupportedNotice}
            onChange={(checked) => setConfig((prev) => ({ ...prev, showAdSupportedNotice: checked }))}
          />
        </div>

        {config.maintenanceMode ? (
          <label className="block text-xs text-[var(--text-muted)]">
            Maintenance message ({config.maintenanceMessage.length}/240)
            <input
              type="text"
              maxLength={240}
              value={config.maintenanceMessage}
              onChange={(e) => setConfig((prev) => ({ ...prev, maintenanceMessage: e.target.value }))}
              placeholder="Scheduled maintenance in progress. Browser-local tools remain available."
              className="mt-1 h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none"
            />
          </label>
        ) : null}
      </section>
    </form>
  );
}

function SwitchRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 py-3">
      <span className="min-w-0">
        <span className="block text-[13.5px] font-medium text-[var(--text-ink)]">{title}</span>
        <span className="block text-xs text-[var(--text-muted)]">{description}</span>
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 shrink-0 accent-brand-500"
      />
    </label>
  );
}
