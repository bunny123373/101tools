"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Lock } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export interface AiToolGateProps {
  toolName: string;
  /** When true, centers cleanly inside the edge-to-edge full-screen AI Chat shell. */
  fullScreen?: boolean;
  children: React.ReactNode;
}

/**
 * Client-side Google Sign-In gate for AI tool workspaces.
 *
 * Server routes enforce the same requirement independently with HTTP 401; this
 * component gives signed-out visitors a clear, one-click sign-in panel before
 * they spend time filling out a prompt or uploading a file.
 */
export function AiToolGate({ toolName, fullScreen = false, children }: AiToolGateProps) {
  const { user, authReady, signingIn, signIn } = useAuth();

  if (!authReady) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "flex flex-col items-center justify-center gap-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-16 text-center",
          fullScreen && "m-4 flex-1 sm:m-6",
        )}
      >
        <Loader2 className="size-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
        <p className="text-[13px] text-[var(--text-muted)]">Checking sign-in status…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div
        className={cn(
          "motion-fade-up flex flex-col items-center justify-center rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-14 text-center ring-hairline sm:py-20",
          fullScreen && "m-4 flex-1 sm:m-6",
        )}
      >
        <div className="mx-auto grid size-12 place-items-center rounded-xl border border-brand-500/25 bg-brand-500/10 text-brand-500">
          <Lock className="size-5" aria-hidden="true" />
        </div>

        <h2 className="mt-5 max-w-md text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-2xl">
          Sign in to use {toolName}
        </h2>
        <p className="mt-2 max-w-md text-[14px] leading-relaxed text-[var(--text-muted)]">
          All AI tools require a free Google sign-in to protect usage limits and track your AI
          credits. Browser-only tools stay open without signing in.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            variant="primary"
            size="lg"
            disabled={signingIn}
            onClick={() => {
              void signIn();
            }}
          >
            {signingIn ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Lock className="size-4" aria-hidden="true" />
            )}
            {signingIn ? "Signing in…" : "Sign in with Google"}
          </Button>
          <Link
            href="/tools"
            className="inline-flex h-11 items-center gap-1.5 rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 text-[14px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)]"
          >
            Browse browser tools
            <ArrowRight className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
          </Link>
        </div>

        <p className="mt-5 text-[12px] text-[var(--text-muted)]">
          Includes free monthly AI requests once signed in.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
