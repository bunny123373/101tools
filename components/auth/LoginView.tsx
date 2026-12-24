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

const QUICK_BENEFITS = [
  {
    icon: Cloud,
    title: "Sync across devices",
    detail: "Keep favourites, recent tools, and preferences in sync.",
  },
  {
    icon: Sparkles,
    title: "AI credits & history",
    detail: "Track usage and return to saved generations anytime.",
  },
  {
    icon: HardDrive,
    title: "Optional Workspace access",
    detail: "Connect Drive, Gmail, Calendar, and Docs only when you want.",
  },
] as const;

export function LoginView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get("next"));
  const refParam = searchParams.get("ref");
  const [pendingRefCode, setPendingRefCode] = React.useState<string | null>(null);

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
              <p className="text-sm text-[var(--text-muted)]">Checking sign-in status…</p>
            </div>
          ) : user ? (
            <div className="mt-7 space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[var(--text-ink)]">
                  You&apos;re signed in
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
                  Your Google account is active in this browser.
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
                        ? "Drive, Gmail, Calendar & sync active"
                        : "Cloud sync active"}
                    </span>
                  </p>
                </div>
              </div>

              {nextPath ? (
                <Link
                  href={nextPath}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600"
                >
                  Continue to {nextPath}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              ) : pendingRefCode ? (
                <Link
                  href="/dashboard?tab=referrals"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600"
                >
                  <Gift className="size-4" aria-hidden="true" />
                  Claim +{REFERRAL_BONUS_CREDITS} credits ({pendingRefCode})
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
                    ? "Connecting Workspace…"
                    : "Connect Drive, Gmail & Calendar"}
                </button>
              ) : null}

              {/* Quick destinations */}
              <div>
                <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                  Go to
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
                    { label: "Refer (+50)", href: "/dashboard?tab=referrals", icon: Gift },
                    { label: "Settings", href: "/settings", icon: Settings },
                    { label: "Browse tools", href: "/tools", icon: Wrench },
                    { label: "Pricing & credits", href: "/pricing", icon: CreditCard },
                    ...(workspaceConnected
                      ? [
                          { label: "Google Drive", href: "/drive", icon: HardDrive },
                          { label: "Gmail", href: "/gmail", icon: Mail },
                          { label: "Calendar", href: "/calendar", icon: Calendar },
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
                  Switch account
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void logOut()}
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-brand-500/30 bg-brand-500/10 px-3 text-sm font-medium text-brand-500 transition-colors hover:bg-brand-500/15 disabled:opacity-50"
                >
                  <LogOut className="size-4 shrink-0" aria-hidden="true" />
                  Sign out
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-7 space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[var(--text-ink)]">
                  Sign in
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
                  Continue with your Google account to sync favourites, AI credits, and settings
                  across devices.
                </p>
                {pendingRefCode ? (
                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-brand-500/25 bg-brand-500/10 px-3 py-2.5 text-xs text-[var(--text-ink)]">
                    <Gift className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <p className="leading-relaxed">
                      Invited by a friend! Sign in to redeem code{" "}
                      <span className="font-mono font-semibold">{pendingRefCode}</span> and earn{" "}
                      <span className="font-semibold">+{REFERRAL_BONUS_CREDITS} AI credits</span>{" "}
                      each.
                    </p>
                  </div>
                ) : null}
                {nextPath ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">
                    After signing in, you&apos;ll return to{" "}
                    <span className="font-mono text-[var(--text-ink)]">{nextPath}</span>.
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
                  {pendingAction === "basic" ? "Opening Google…" : "Continue with Google"}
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
                  {pendingAction === "workspace"
                    ? "Connecting Workspace…"
                    : "Sign in with Drive, Gmail & Calendar"}
                </button>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                Standard sign-in only asks for your basic Google profile (name, email, and photo).
                Workspace permissions are only requested if you choose them above or open Drive,
                Gmail, Calendar, or Docs.
              </p>

              <ul className="space-y-3 border-t border-[var(--surface-line)] pt-5">
                {QUICK_BENEFITS.map((item) => {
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
            No account required for local browser tools.{" "}
            <Link
              href="/tools"
              className="font-medium text-[var(--text-ink)] underline-offset-4 hover:underline"
            >
              Browse tools
            </Link>
          </p>
          <p>
            By signing in, you agree to our{" "}
            <Link href="/terms" className="underline underline-offset-2 hover:text-[var(--text-ink)]">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline underline-offset-2 hover:text-[var(--text-ink)]">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
