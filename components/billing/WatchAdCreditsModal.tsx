"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, Clock, Coins, LogIn, Play, Sparkles, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import {
  AD_REWARD_CREDITS,
  AD_REWARD_DAILY_LIMIT,
  AD_REWARD_VIEW_SECONDS,
  getRewardedAdsConfig,
  type AdRewardSnapshot,
} from "@/lib/billing/ad-rewards";
import { claimAdRewardCredits, getAdRewardSnapshot } from "@/lib/firebase/ad-rewards";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";
import { emitBillingRefresh } from "./useBilling";

interface GptRewardedEvent {
  makeRewardedVisible?: () => void;
  slot?: unknown;
}

interface GoogletagApi {
  cmd: Array<() => void>;
  enums: { OutOfPageFormat: { REWARDED: unknown } };
  defineOutOfPageSlot: (
    unitPath: string,
    format: unknown,
  ) => { addService: (svc: unknown) => unknown } | null;
  pubads: () => {
    addEventListener: (name: string, listener: (event: GptRewardedEvent) => void) => void;
    removeEventListener?: (name: string, listener: (event: GptRewardedEvent) => void) => void;
  };
  enableServices: () => void;
  display: (slot: unknown) => void;
  destroySlots?: (slots?: unknown[]) => boolean;
}

declare global {
  interface Window {
    googletag?: GoogletagApi;
  }
}

const GPT_SCRIPT_SRC = "https://securepubads.g.doubleclick.net/tag/js/gpt.js";

function loadGptScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser required."));
  if (window.googletag && typeof window.googletag.defineOutOfPageSlot === "function") {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GPT_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Could not load Google Ad Manager.")), {
        once: true,
      });
      return;
    }
    const script = document.createElement("script");
    script.src = GPT_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load Google Ad Manager."));
    document.head.appendChild(script);
  });
}

type ModalPhase = "idle" | "loading_gpt" | "watching" | "ready" | "claiming" | "claimed";

export interface WatchAdCreditsModalProps {
  open: boolean;
  onClose: () => void;
}

export function WatchAdCreditsModal({ open, onClose }: WatchAdCreditsModalProps) {
  const { user, signIn, signingIn } = useAuth();
  const adsConfig = React.useMemo(() => getRewardedAdsConfig(), []);

  const [snapshot, setSnapshot] = React.useState<AdRewardSnapshot | null>(null);
  const [loadingState, setLoadingState] = React.useState(false);
  const [phase, setPhase] = React.useState<ModalPhase>("idle");
  const [secondsLeft, setSecondsLeft] = React.useState(AD_REWARD_VIEW_SECONDS);
  const [cooldownLeft, setCooldownLeft] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [mounted, setMounted] = React.useState(false);
  const gptSlotRef = React.useRef<unknown>(null);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const loadSnapshot = React.useCallback(async () => {
    if (!user?.emailVerified) {
      setSnapshot(null);
      setCooldownLeft(0);
      return;
    }
    setLoadingState(true);
    const next = await getAdRewardSnapshot(user.uid);
    setSnapshot(next);
    setCooldownLeft(next.cooldownRemainingSeconds);
    setLoadingState(false);
  }, [user]);

  React.useEffect(() => {
    if (!open) return;
    setPhase("idle");
    setError(null);
    setSecondsLeft(AD_REWARD_VIEW_SECONDS);
    void loadSnapshot();
  }, [open, loadSnapshot]);

  // Countdown while watching the sponsor preview timer.
  React.useEffect(() => {
    if (!open || phase !== "watching" || adsConfig.liveGptEnabled) return;
    if (secondsLeft <= 0) {
      setPhase("ready");
      return;
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [open, phase, secondsLeft, adsConfig.liveGptEnabled]);

  // Cooldown tick between rewarded ads.
  React.useEffect(() => {
    if (!open || cooldownLeft <= 0) return;
    const timer = window.setTimeout(() => setCooldownLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [open, cooldownLeft]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phase !== "claiming") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, phase, onClose]);

  React.useEffect(() => {
    return () => {
      if (gptSlotRef.current && window.googletag?.destroySlots) {
        try {
          window.googletag.destroySlots([gptSlotRef.current]);
        } catch {
          // Ignore cleanup errors.
        }
        gptSlotRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!mounted || !open) return null;

  const earnedToday = snapshot?.earnedToday ?? 0;
  const remainingToday = snapshot?.remainingToday ?? AD_REWARD_DAILY_LIMIT;
  const currentCredits = snapshot?.credits ?? 0;
  const dailyFull = remainingToday <= 0;
  const progressPct = Math.round(
    ((AD_REWARD_VIEW_SECONDS - secondsLeft) / AD_REWARD_VIEW_SECONDS) * 100,
  );

  const handleClaim = async () => {
    if (!user) return;
    setError(null);
    setPhase("claiming");
    try {
      const updated = await claimAdRewardCredits(user);
      setSnapshot(updated);
      setCooldownLeft(updated.cooldownRemainingSeconds);
      setPhase("claimed");
      emitBillingRefresh();
      toast.success(
        `+${AD_REWARD_CREDITS} AI credits unlocked`,
        `You now have ${updated.credits.toLocaleString()} ad-reward credits (${updated.earnedToday}/${AD_REWARD_DAILY_LIMIT} today).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not claim ad credits. Please try again.");
      setPhase("ready");
    }
  };

  const startLiveGptAd = async () => {
    if (!adsConfig.gptAdUnitPath) return;
    setError(null);
    setPhase("loading_gpt");
    try {
      await loadGptScript();
      const gt = window.googletag;
      if (!gt) throw new Error("Google Ad Manager did not initialize.");

      gt.cmd = gt.cmd || [];
      gt.cmd.push(() => {
        const slot = gt.defineOutOfPageSlot(adsConfig.gptAdUnitPath!, gt.enums.OutOfPageFormat.REWARDED);
        if (!slot) {
          setError("No rewarded ad slot is available right now. Please try again later.");
          setPhase("idle");
          return;
        }
        gptSlotRef.current = slot;
        const pubads = gt.pubads();

        let granted = false;
        pubads.addEventListener("rewardedSlotReady", (evt) => {
          if (evt.slot !== slot) return;
          setPhase("watching");
          evt.makeRewardedVisible?.();
        });
        pubads.addEventListener("rewardedSlotGranted", (evt) => {
          if (evt.slot !== slot) return;
          granted = true;
          void handleClaim();
        });
        pubads.addEventListener("rewardedSlotClosed", (evt) => {
          if (evt.slot !== slot) return;
          if (!granted) {
            setError("Ad closed before finishing. Watch the full ad to unlock +10 AI credits.");
            setPhase("idle");
          }
          gt.destroySlots?.([slot]);
          gptSlotRef.current = null;
        });

        slot.addService(pubads);
        gt.enableServices();
        gt.display(slot);
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load rewarded video ad. Disable ad blockers and try again.",
      );
      setPhase("idle");
    }
  };

  const handleStartAd = () => {
    setError(null);
    if (dailyFull) {
      setError(`You reached today's limit (${AD_REWARD_DAILY_LIMIT}/${AD_REWARD_DAILY_LIMIT}). Come back after 00:00 UTC.`);
      return;
    }
    if (cooldownLeft > 0) {
      setError(`Please wait ${cooldownLeft}s before starting the next ad.`);
      return;
    }
    if (adsConfig.liveGptEnabled) {
      void startLiveGptAd();
      return;
    }
    setSecondsLeft(AD_REWARD_VIEW_SECONDS);
    setPhase("watching");
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="watch-ad-credits-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget && phase !== "claiming") onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-500">
              <Play className="size-3.5" aria-hidden="true" />
              Rewarded Ad · +{AD_REWARD_CREDITS} AI Credits
            </p>
            <h2
              id="watch-ad-credits-title"
              className="mt-1 text-lg font-semibold tracking-[-0.02em] text-[var(--text-ink)]"
            >
              Watch 1 ad to unlock {AD_REWARD_CREDITS} AI credits
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Credits never expire and unlock AI Chat, Image, Website, Presentation, and Audio tools
              after your monthly free allowance.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close rewarded ad dialog"
            disabled={phase === "claiming"}
            onClick={onClose}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--text-muted)]">Ad-reward credits</p>
            <p className="mt-0.5 flex items-center gap-1.5 font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
              <Coins className="size-4 text-brand-500" aria-hidden="true" />
              {loadingState ? "—" : currentCredits.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--text-muted)]">Ads today (UTC)</p>
            <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
              {loadingState ? "—" : `${earnedToday} / ${AD_REWARD_DAILY_LIMIT}`}
            </p>
          </div>
        </div>

        {!user ? (
          <div className="mt-5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 text-center">
            <p className="text-sm font-medium text-[var(--text-ink)]">
              Sign in with Google to save your earned credits
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Your +{AD_REWARD_CREDITS} credits per ad sync across devices and unlock every AI tool.
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={signingIn}
              onClick={() => void signIn()}
              className="mt-3"
            >
              <LogIn className="size-3.5" aria-hidden="true" />
              Sign in with Google
            </Button>
          </div>
        ) : (
          <div className="mt-5">
            {phase === "watching" && !adsConfig.liveGptEnabled ? (
              <div className="rounded-xl border border-brand-500/35 bg-[var(--surface-card-2)] p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-brand-500">
                    Sponsor preview
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--text-ink)]">
                    <Clock className="size-3.5 text-brand-500" aria-hidden="true" />
                    {secondsLeft}s remaining
                  </span>
                </div>
                <p className="mt-3 text-sm font-semibold text-[var(--text-ink)]">
                  Keep Balu Tools free &amp; private for everyone
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  128 utilities run right in your browser with zero file uploads or watermarks. Watch
                  this preview finish to unlock {AD_REWARD_CREDITS} free AI credits.
                </p>
                <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-card)]">
                  <div
                    className="h-full rounded-full bg-brand-500 transition-[width] duration-700 ease-linear"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            ) : phase === "ready" ? (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-center">
                <CheckCircle2 className="mx-auto size-6 text-emerald-500" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-[var(--text-ink)]">
                  Ad completed — claim your {AD_REWARD_CREDITS} AI credits
                </p>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void handleClaim()}
                  className="mt-3 w-full"
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  Claim +{AD_REWARD_CREDITS} AI credits
                </Button>
              </div>
            ) : phase === "claimed" ? (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-center">
                <CheckCircle2 className="mx-auto size-6 text-emerald-500" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-[var(--text-ink)]">
                  +{AD_REWARD_CREDITS} AI credits added to your balance!
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {remainingToday > 0
                    ? `You can watch ${remainingToday} more ad${remainingToday === 1 ? "" : "s"} today${cooldownLeft > 0 ? ` (next in ${cooldownLeft}s)` : ""}.`
                    : "You earned all 50 bonus credits for today. Come back tomorrow!"}
                </p>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                    Continue to tool
                  </Button>
                  {remainingToday > 0 ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={cooldownLeft > 0}
                      onClick={handleStartAd}
                    >
                      {cooldownLeft > 0 ? `Next ad in ${cooldownLeft}s` : "Watch another"}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <Button
                  type="button"
                  variant="primary"
                  className="w-full"
                  loading={phase === "loading_gpt" || phase === "claiming"}
                  disabled={dailyFull || cooldownLeft > 0 || loadingState}
                  onClick={handleStartAd}
                >
                  <Play className="size-4" aria-hidden="true" />
                  {dailyFull
                    ? `Daily limit reached (${AD_REWARD_DAILY_LIMIT}/${AD_REWARD_DAILY_LIMIT})`
                    : cooldownLeft > 0
                      ? `Next ad ready in ${cooldownLeft}s`
                      : `Watch ad for +${AD_REWARD_CREDITS} AI credits`}
                </Button>
                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {adsConfig.liveGptEnabled ? (
                    "Served via Google Ad Manager rewarded video. Credits unlock automatically when the ad finishes."
                  ) : (
                    <>
                      Using house sponsor preview ({AD_REWARD_VIEW_SECONDS}s timer). To switch to
                      live Google rewarded video ads, set{" "}
                      <code className="font-mono text-[10px]">NEXT_PUBLIC_GPT_REWARDED_AD_UNIT</code>.
                    </>
                  )}
                </p>
              </div>
            )}

            {error ? (
              <p
                className={cn(
                  "mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-500",
                )}
              >
                {error}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
