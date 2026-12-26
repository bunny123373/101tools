"use client";

import * as React from "react";
import Link from "next/link";
import { LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { AdminShell } from "./AdminShell";
import { AdminSignIn } from "./AdminSignIn";

export interface AdminAccessGateProps {
  passwordModeEnabled: boolean;
  passwordAuthenticated: boolean;
  children: React.ReactNode;
}

export function AdminAccessGate({
  passwordModeEnabled,
  passwordAuthenticated,
  children,
}: AdminAccessGateProps) {
  const { user, isAdmin, authReady, signingIn, signIn, logOut } = useAuth();

  if (passwordAuthenticated || isAdmin) {
    return (
      <AdminShell passwordAuthenticated={passwordAuthenticated}>
        {children}
      </AdminShell>
    );
  }

  if (!authReady) {
    return (
      <div className="mx-auto flex min-h-[50dvh] max-w-md items-center justify-center px-4 py-16">
        <p className="text-sm text-[var(--text-muted)]">Checking admin access…</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:px-6 sm:py-20">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--text-ink)]">
          Admin Control Center
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
          Sign in with an authorized Google Admin account
          {passwordModeEnabled ? " or your deployment password" : ""} to manage users, credits,
          site controls, and platform analytics.
        </p>
      </div>

      {user && !isAdmin ? (
        <div className="mb-5 rounded-xl border border-amber-500/35 bg-amber-500/[0.06] p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-amber-500" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-ink)]">Access restricted</p>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                Signed in as <span className="font-mono text-[var(--text-ink)]">{user.email}</span>,
                which is not listed as a verified admin. Switch to your admin Google account
                {passwordModeEnabled ? " or enter the environment password below." : "."}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => void logOut()}>
                  <LogOut className="size-3.5" aria-hidden="true" />
                  Sign out
                </Button>
                <Button variant="ghost" size="sm" href="/">
                  Back to site
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand-500" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                Continue with Google Admin
              </h2>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                Recommended for full live access to users, AI credit adjustments, site controls,
                tool overrides, and the audit log.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="primary"
            className="mt-4 w-full"
            loading={signingIn}
            onClick={() => void signIn()}
          >
            Sign in with Google
          </Button>
        </div>
      )}

      {passwordModeEnabled ? (
        <div className="mt-6">
          <div className="mb-3 flex items-center gap-3 text-xs text-[var(--text-muted)]">
            <span className="h-px flex-1 bg-[var(--surface-line)]" />
            <span>or use environment password</span>
            <span className="h-px flex-1 bg-[var(--surface-line)]" />
          </div>
          <AdminSignIn />
        </div>
      ) : null}

      <p className="mt-6 text-center text-xs text-[var(--text-muted)]">
        Looking for regular tools?{" "}
        <Link href="/tools" className="text-brand-500 hover:underline">
          Open the toolbox
        </Link>
      </p>
    </div>
  );
}
