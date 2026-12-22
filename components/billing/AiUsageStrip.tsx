"use client";

import * as React from "react";
import Link from "next/link";
import { Coins, LogIn } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { cn } from "@/lib/utils/cn";
import { useBilling } from "./useBilling";
import { WatchAdCreditsButton } from "./WatchAdCreditsButton";

export interface AiUsageStripProps {
  /** Tighter single-line layout for full-screen workspaces such as AI Chat. */
  compact?: boolean;
  className?: string;
}

type MeterState = "healthy" | "low" | "credits" | "exhausted";

function resolveMeterState(used: number, limit: number, credits: number): MeterState {
  if (limit <= 0) return credits > 0 ? "credits" : "exhausted";
  if (used >= limit) return credits > 0 ? "credits" : "exhausted";
  if (used / limit >= 0.75) return "low";
  return "healthy";
}

const STATE_META: Readonly<Record<MeterState, { label: string; bar: string; text: string }>> = {
  healthy: {
    label: "Healthy",
    bar: "bg-emerald-500",
    text: "text-emerald-400",
  },
  low: {
    label: "Running low",
    bar: "bg-amber-500",
    text: "text-amber-400",
  },
  credits: {
    label: "Using credits",
    bar: "bg-brand-500",
    text: "text-[var(--text-ink)]",
  },
  exhausted: {
    label: "Limit reached",
    bar: "bg-rose-500",
    text: "text-rose-400",
  },
};

export function AiUsageStrip({ compact = false, className }: AiUsageStripProps) {
  const { user, signIn, signingIn } = useAuth();
  const { snapshot, loading } = useBilling();

  const usage = snapshot?.usage;
  const used = usage?.aiUsedThisMonth ?? 0;
  const limit = usage?.aiLimit ?? 50;
  const credits = snapshot?.creditBalance ?? 0;
  const remaining = Math.max(0, limit - used);
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const state = resolveMeterState(used, limit, credits);
  const meta = STATE_META[state];

  if (!snapshot && loading) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "flex items-center justify-between gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]/60 px-3.5",
          compact ? "h-9 py-1.5" : "min-h-11 py-2.5",
          className,
        )}
      >
        <div className="h-3 w-40 animate-pulse rounded bg-[var(--surface-card-2)]" />
        <div className="h-3 w-24 animate-pulse rounded bg-[var(--surface-card-2)]" />
      </div>
    );
  }

  if (!snapshot) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]/70 px-3.5 text-xs",
        compact ? "py-1.5" : "py-2.5",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-medium text-[var(--text-ink)]">
          AI allowance
          <span className="ml-1.5 capitalize text-[var(--text-muted)]">({snapshot.plan})</span>
        </span>

        <div className="flex items-center gap-2">
          <div
            aria-hidden="true"
            className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--surface-card-2)] sm:w-24"
          >
            <div
              className={cn("h-full rounded-full transition-[width] duration-300", meta.bar)}
              style={{ width: `${percent}%` }}
            />
          </div>
          <span className="font-mono tabular-nums text-[var(--text-ink)]">
            {used.toLocaleString()} / {limit.toLocaleString()}
          </span>
          {!compact ? (
            <span className="hidden text-[var(--text-muted)] sm:inline">
              ({remaining.toLocaleString()} left)
            </span>
          ) : null}
        </div>

        <span className={cn("font-medium", meta.text)}>{meta.label}</span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1 font-mono tabular-nums text-[var(--text-muted)]">
          <Coins className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="text-[var(--text-ink)]">{credits.toLocaleString()}</span>
          <span>{credits === 1 ? "credit" : "credits"}</span>
        </span>

        {!user ? (
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signIn()}
            title="Sign in with Google to save your monthly usage across devices"
            className="inline-flex items-center gap-1 font-medium text-[var(--text-ink)] underline decoration-[var(--surface-line)] underline-offset-4 transition-colors hover:decoration-[var(--text-ink)] disabled:opacity-50"
          >
            <LogIn className="size-3" aria-hidden="true" />
            Sign in to sync
          </button>
        ) : null}

        <WatchAdCreditsButton
          variant="link"
          label={state === "exhausted" || state === "low" ? "Watch ad (+10 credits)" : "+10 credits"}
          className="text-xs"
        />

        {state === "exhausted" || state === "low" ? (
          <Link
            href="/pricing#credit-packs"
            className="font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
          >
            Plans
          </Link>
        ) : null}
      </div>
    </div>
  );
}
