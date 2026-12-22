"use client";

import * as React from "react";
import { Play } from "lucide-react";
import { AD_REWARD_CREDITS } from "@/lib/billing/ad-rewards";
import { cn } from "@/lib/utils/cn";
import { WatchAdCreditsModal } from "./WatchAdCreditsModal";

export interface WatchAdCreditsButtonProps {
  label?: string;
  variant?: "primary" | "secondary" | "link";
  className?: string;
}

export function WatchAdCreditsButton({
  label = `Watch ad · +${AD_REWARD_CREDITS} credits`,
  variant = "primary",
  className,
}: WatchAdCreditsButtonProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "shrink-0 cursor-pointer whitespace-nowrap active:scale-[0.98] motion-reduce:active:scale-100",
          variant === "primary"
            ? "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-xs font-semibold text-white transition-[transform,background-color] duration-100 hover:bg-brand-600"
            : variant === "secondary"
              ? "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-brand-500/35 bg-brand-500/10 px-3 text-[12px] font-medium text-brand-500 transition-[transform,background-color,border-color] duration-100 hover:border-brand-500/55 hover:bg-brand-500/15"
              : "inline-flex items-center gap-1 font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-4 transition-[transform,color] duration-100 hover:text-brand-400",
          className,
        )}
      >
        <Play className="size-3 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
      {open ? <WatchAdCreditsModal open={open} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
