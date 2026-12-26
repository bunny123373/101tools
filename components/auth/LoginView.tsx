"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Cloud,
  CreditCard,
  Gift,
  HardDrive,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRoundCheck,
  Wrench,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { AUTH_PRICING_MESSAGES } from "@/lib/i18n/auth-pricing";
import { GoogleProfileAvatar } from "@/components/layout/GoogleProfileAvatar";
import { cn } from "@/lib/utils/cn";
import { SITE } from "@/lib/site";
import {
  REFERRAL_BONUS_CREDITS,
  readPendingReferralCode,
  savePendingReferralCode,
} from "@/lib/billing/referrals";

function getSafeNextPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return null;
  }
  if (trimmed === "/login" || trimmed.startsWith("/login?") || trimmed.startsWith("/login/")) {
    return null;
  }
  return trimmed;
}

function GoogleMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-[18px] shrink-0", className)}
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29A7.18 7.18 0 0 1 4.9 12c0-.8.14-1.57.37-2.29V6.62H1.29A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.69 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
      />
    </svg>
  );
}

export function LoginView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, messages } = useLanguage();
  const t = AUTH_PRICING_MESSAGES[locale].auth;
  const nextPath = getSafeNextPath(searchParams.get("next"));
  const refParam = searchParams.get("ref");
  const [pendingRefCode, setPendingRefCode] = React.useState<string | null>(null);

  const quickBenefits = React.useMemo(
    () => [
      { icon: Cloud, title: t.benefitSyncTitle, detail: t.benefitSyncDesc },
      { icon: Sparkles, title: t.benefitCreditsTitle, detail: t.benefitCreditsDesc },
      { icon: HardDrive, title: t.benefitWorkspaceTitle, detail: t.benefitWorkspaceDesc },
    ],
    [t],
  );

  React.useEffect(() => {
    if (refParam) {
      const saved = savePendingReferralCode(refParam);
      if (saved) {
        setPendingRefCode(saved);
        return;
      }
    }
    const existing = readPendingReferralCode();
    if (existing) setPendingRefCode(existing);
  }, [refParam]);

  const {
    user,
    authReady,
    isAdmin,
    signingIn,
    workspaceConnected,
    needsWorkspaceReconnect,
    signIn,
    logOut,
  } = useAuth();

  const [pendingAction, setPendingAction] = React.useState<"basic" | "workspace" | "switch" | null>(
    null,
  );

  const handleSignIn = React.useCallback(
    async (mode: "basic" | "workspace" | "switch") => {
      setPendingAction(mode);
      try {
        const result = await signIn(
          mode === "workspace"
            ? { withWorkspace: true }
            : mode === "switch"
              ? { forceAccountPicker: true }
              : undefined,
        );
        if (result && mode !== "switch") {
          if (nextPath) {
            router.replace(nextPath);
          } else if (pendingRefCode) {
            router.replace("/dashboard?tab=referrals");
          }
        }
      } finally {
        setPendingAction(null);
      }
    },
    [nextPath, pendingRefCode, router, signIn],
  );

  const isBusy = signingIn || pendingAction !== null;

  return (
    <section className="mx-auto flex min-h-[calc(100dvh-10rem)] w-full max-w-[1400px] items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-[440px]">
        <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 ring-hairline sm:p-8">
          {/* Brand mark */}
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-lg bg-brand-500 text-sm font-bold text-white"
            >
              B
            </span>
            <div>
              <p className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-ink)]">
                Balu <span className="text-brand-500">Tools</span>
              </p>
              <p className="text-[12px] text-[var(--text-muted)]">{SITE.tagline}</p>
            </div>
          </div>

          {!authReady ? (
            <div className="mt-8 flex min-h-[260px] flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="size-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
              <p className="text-sm text-[var(--text-muted)]">{t.checkingStatus}</p>
            </div>
          ) : user ? (
            <div className="mt-7 space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[var(--text-ink)]">
                  {t.signedInTitle}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
                  {t.signedInDesc}
                </p>
              </div>

              {/* Active account summary */}
              <div className="flex items-center gap-3.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5">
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
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <CheckCircle2
                      className={cn(
                        "size-3.5 shrink-0",
                        workspaceConnected ? "text-emerald-500" : "text-amber-400",
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {workspaceConnected
                        ? messages.nav.connectedStatus
                        : messages.nav.signedInStatus}
                    </span>
                  </p>
                </div>
              </div>

              {nextPath ? (
                <Link
                  href={nextPath}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600"
                >
                  {nextPath}
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              ) : pendingRefCode ? (
                <Link
                  href="/dashboard?tab=referrals"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600"
                >
                  <Gift className="size-4" aria-hidden="true" />
                  +{REFERRAL_BONUS_CREDITS} ({pendingRefCode})
                </Link>
              ) : null}

              {needsWorkspaceReconnect ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSignIn("workspace")}
                  className={cn(
                    "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors disabled:opacity-60",
                    nextPath
                      ? "border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] text-[var(--text-ink)] hover:bg-[var(--surface-canvas)]"
                      : "bg-brand-500 text-white hover:bg-brand-600",
                  )}
                >
                  <RefreshCw
                    className={cn("size-4", pendingAction === "workspace" && "animate-spin")}
                    aria-hidden="true"
                  />
                  {pendingAction === "workspace"
                    ? t.connectingWorkspace
                    : messages.nav.syncWorkspace}
                </button>
              ) : null}

              {/* Quick destinations */}
              <div>
                <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  {t.goTo}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: messages.nav.dashboard, href: "/dashboard", icon: LayoutDashboard },
                    { label: t.referLabel, href: "/dashboard?tab=referrals", icon: Gift },
                    { label: messages.nav.settings, href: "/settings", icon: Settings },
                    { label: t.browseTools, href: "/tools", icon: Wrench },
                    { label: messages.nav.pricing, href: "/pricing", icon: CreditCard },
                    ...(workspaceConnected
                      ? [
                          { label: messages.nav.drive, href: "/drive", icon: HardDrive },
                          { label: messages.nav.gmail, href: "/gmail", icon: Mail },
                          { label: messages.nav.calendar, href: "/calendar", icon: Calendar },
                        ]
                      : []),
                    ...(isAdmin ? [{ label: "Admin", href: "/admin", icon: ShieldCheck }] : []),
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="flex items-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-canvas)]"
                      >
                        <Icon className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* Account controls */}
              <div className="flex items-center gap-2 border-t border-[var(--surface-line)] pt-4">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSignIn("switch")}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:opacity-50"
                >
                  <UserRoundCheck className="size-4 shrink-0" aria-hidden="true" />
                  {messages.nav.switchAccount}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void logOut()}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3 text-sm font-medium text-brand-500 transition-colors hover:bg-brand-500/15 disabled:opacity-50"
                >
                  <LogOut className="size-4 shrink-0" aria-hidden="true" />
                  {messages.nav.signOut}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-7 space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[var(--text-ink)]">
                  {t.signInTitle}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
                  {t.signInDesc}
                </p>
                {pendingRefCode ? (
                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-brand-500/25 bg-brand-500/10 px-3 py-2.5 text-xs text-[var(--text-ink)]">
                    <Gift className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <p className="leading-relaxed">
                      <span className="font-mono font-semibold">{pendingRefCode}</span> ·{" "}
                      <span className="font-semibold">+{REFERRAL_BONUS_CREDITS} AI credits</span>
                    </p>
                  </div>
                ) : null}
                {nextPath ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    → <span className="font-mono text-[var(--text-ink)]">{nextPath}</span>
                  </p>
                ) : null}
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSignIn("basic")}
                  className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--surface-line-strong)] bg-[var(--text-ink)] px-4 text-sm font-semibold text-[var(--surface-canvas)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pendingAction === "basic" ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <GoogleMark />
                  )}
                  {pendingAction === "basic" ? t.openingGoogle : t.continueGoogle}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSignIn("workspace")}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 text-sm font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pendingAction === "workspace" ? (
                    <Loader2 className="size-4 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
                  ) : (
                    <HardDrive className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  )}
                  {pendingAction === "workspace" ? t.connectingWorkspace : t.signInWorkspace}
                </button>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-muted)]">{t.workspaceHint}</p>

              <ul className="space-y-3 border-t border-[var(--surface-line)] pt-5">
                {quickBenefits.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.title} className="flex items-start gap-3">
                      <Icon
                        className="mt-0.5 size-4 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-ink)]">{item.title}</p>
                        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                          {item.detail}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Outside card footer links */}
        <div className="mt-5 space-y-2 text-center text-xs text-[var(--text-muted)]">
          <p>
            {t.noAccountNote}{" "}
            <Link
              href="/tools"
              className="font-medium text-[var(--text-ink)] underline-offset-4 hover:underline"
            >
              {t.browseTools}
            </Link>{" "}
            ·{" "}
            <Link
              href="/pricing"
              className="font-medium text-brand-500 underline-offset-4 hover:underline"
            >
              {t.comparePlans}
            </Link>
          </p>
          <p>
            {t.agreePrefix}{" "}
            <Link href="/terms" className="underline underline-offset-2 hover:text-[var(--text-ink)]">
              {t.terms}
            </Link>{" "}
            {t.and}{" "}
            <Link href="/privacy" className="underline underline-offset-2 hover:text-[var(--text-ink)]">
              {t.privacyPolicy}
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
