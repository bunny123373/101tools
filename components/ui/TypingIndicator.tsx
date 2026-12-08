"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

export interface TypingIndicatorProps {
  /** Subtle helper copy displayed next to the dots (also announced to assistive tech). */
  label?: string;
  /** Visual size preset. */
  size?: "sm" | "md";
  /**
   * `bubble` wraps the indicator in a quiet surface matching assistant chat
   * messages; `plain` renders inline for document/card interiors.
   */
  surface?: "plain" | "bubble";
  className?: string;
}

/**
 * Subtle three-dot wave typing indicator shown while the AI assistant is
 * generating its response, using compositor-only `transform` and `opacity`
 * animations with automatic `prefers-reduced-motion` support.
 */
export function TypingIndicator({
  label = "Typing",
  size = "md",
  surface = "plain",
  className,
}: TypingIndicatorProps) {
  const dotSize = size === "sm" ? "size-[5px]" : "size-[6px]";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-2.5 select-none animate-[fade-in_180ms_var(--ease-out-soft)_both]",
        surface === "bubble" &&
          "rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3.5 py-2.5",
        className,
      )}
    >
      <span className="inline-flex items-center gap-[5px] py-1" aria-hidden="true">
        <span className={cn("typing-dot typing-dot-1 rounded-full bg-[var(--text-muted)]", dotSize)} />
        <span className={cn("typing-dot typing-dot-2 rounded-full bg-[var(--text-muted)]", dotSize)} />
        <span className={cn("typing-dot typing-dot-3 rounded-full bg-[var(--text-muted)]", dotSize)} />
      </span>
      {label ? (
        <span
          className={cn(
            "font-normal text-[var(--text-muted)]",
            size === "sm" ? "text-[12.5px]" : "text-[13px]",
          )}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Subtle live-generation tail shown beneath streaming text so brief pauses
 * between streamed chunks still feel responsive without visual jitter.
 */
export function StreamingTypingTail({
  size = "md",
  className,
}: {
  size?: "sm" | "md";
  className?: string;
}) {
  const dotSize = size === "sm" ? "size-[4px]" : "size-[4.5px]";

  return (
    <span
      className={cn("mt-1.5 inline-flex items-center gap-2 align-middle", className)}
      aria-hidden="true"
    >
      <span
        className={cn(
          "typing-caret inline-block rounded-[1px] bg-[var(--text-ink)]/80",
          size === "sm" ? "h-[14px] w-[2px]" : "h-[16px] w-[2px]",
        )}
      />
      <span className="inline-flex items-center gap-[4px] opacity-75">
        <span className={cn("typing-dot typing-dot-1 rounded-full bg-[var(--text-muted)]", dotSize)} />
        <span className={cn("typing-dot typing-dot-2 rounded-full bg-[var(--text-muted)]", dotSize)} />
        <span className={cn("typing-dot typing-dot-3 rounded-full bg-[var(--text-muted)]", dotSize)} />
      </span>
    </span>
  );
}
