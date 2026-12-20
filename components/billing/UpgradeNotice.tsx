"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface UpgradeNoticeProps {
  title?: string;
  message: string;
  used?: number;
  limit?: number;
  creditBalance?: number;
  compact?: boolean;
  className?: string;
}

export function UpgradeNotice({
  title = "Monthly AI allowance reached",
  message,
  used,
  limit,
  creditBalance,
  compact = false,
  className,
}: UpgradeNoticeProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "rounded-xl border border-amber-500/30 bg-amber-500/[0.07] text-[var(--text-ink)]",
        compact ? "p-3" : "p-4 sm:p-5",
        className,
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-ink)]">
            <Sparkles className="size-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span>{title}</span>
          </p>
          <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">{message}</p>
          {typeof used === "number" && typeof limit === "number" ? (
            <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {used.toLocaleString()} / {limit.toLocaleString()} AI runs used this month
              {typeof creditBalance === "number" ? ` · ${creditBalance.toLocaleString()} credits left` : ""}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href="/pricing#credit-packs"
            className="inline-flex h-9 items-center justify-center rounded-lg border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
          >
            Buy credits
          </Link>
          <Link
            href="/pricing"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-xs font-medium text-white transition-colors hover:bg-brand-600"
          >
            Upgrade to Pro
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
