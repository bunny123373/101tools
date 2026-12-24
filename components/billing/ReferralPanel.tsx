"use client";

import * as React from "react";
import {
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Gift,
  Loader2,
  LogIn,
  RefreshCw,
  Share2,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Callout } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import {
  REFERRAL_BONUS_CREDITS,
  buildReferralShareUrl,
  normalizeReferralCode,
  readPendingReferralCode,
  type ReferralSnapshot,
} from "@/lib/billing/referrals";
import { claimReferralCode, getReferralSnapshot } from "@/lib/firebase/referrals";
import { cn } from "@/lib/utils/cn";
import { formatDateTime } from "@/lib/utils/format";
import { toast } from "@/lib/utils/toast";

export function ReferralPanel() {
  const { user, authReady, signIn, signingIn } = useAuth();
  const [snapshot, setSnapshot] = React.useState<ReferralSnapshot | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [codeInput, setCodeInput] = React.useState("");
  const [pendingCode, setPendingCode] = React.useState<string | null>(null);
  const [claiming, setClaiming] = React.useState(false);
  const [claimError, setClaimError] = React.useState<string | null>(null);
  const [claimSuccess, setClaimSuccess] = React.useState<string | null>(null);

  const [copiedField, setCopiedField] = React.useState<"link" | "code" | null>(null);

  React.useEffect(() => {
    const stored = readPendingReferralCode();
    if (stored) {
      setPendingCode(stored);
      setCodeInput((prev) => prev || stored);
    }
  }, []);

  const loadSnapshot = React.useCallback(async () => {
    if (!user) {
      setSnapshot(null);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const next = await getReferralSnapshot(user);
      setSnapshot({
        ...next,
        shareUrl: buildReferralShareUrl(next.code),
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Could not load your referral details right now.",
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  React.useEffect(() => {
    if (!authReady) return;
    void loadSnapshot();
  }, [authReady, loadSnapshot]);

  const copyText = React.useCallback(async (text: string, field: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      toast.success(field === "link" ? "Referral link copied" : "Referral code copied");
      window.setTimeout(() => {
        setCopiedField((current) => (current === field ? null : current));
      }, 1800);
    } catch {
      toast.error("Could not copy automatically. Select and copy manually.");
    }
  }, []);

  const handleShare = React.useCallback(async () => {
    if (!snapshot) return;
    const shareText = `Join me on Balu Tools and we both get +${REFERRAL_BONUS_CREDITS} free AI credits! Use code ${snapshot.code}.`;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Get +${REFERRAL_BONUS_CREDITS} AI credits on Balu Tools`,
          text: shareText,
          url: snapshot.shareUrl,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
      }
    }
    await copyText(snapshot.shareUrl, "link");
  }, [copyText, snapshot]);

  const handleClaim = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setClaimError(null);
    setClaimSuccess(null);

    const normalized = normalizeReferralCode(codeInput);
    if (!normalized) {
      setClaimError("Enter a valid referral code (6–16 letters or numbers).");
      return;
    }

    setClaiming(true);
    try {
      const updated = await claimReferralCode(user, normalized);
      setSnapshot({
        ...updated,
        shareUrl: buildReferralShareUrl(updated.code),
      });
      setPendingCode(null);
      setCodeInput("");
      setClaimSuccess(
        `+${REFERRAL_BONUS_CREDITS} AI credits added to both your account and your friend's account!`,
      );
      toast.success(`+${REFERRAL_BONUS_CREDITS} referral credits added`);
      emitBillingRefresh();
    } catch (err) {
      setClaimError(
        err instanceof Error ? err.message : "Could not redeem that referral code right now.",
      );
    } finally {
      setClaiming(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6">
        <Loader2 className="size-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-col gap-5 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-brand-500">
              <Gift className="size-5 shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[var(--text-ink)]">
                Invite friends, earn +{REFERRAL_BONUS_CREDITS} AI credits each
              </h2>
            </div>
            <p className="max-w-xl text-[13px] leading-relaxed text-[var(--text-muted)]">
              Share your personal invite link. When a friend signs in with Google and redeems your
              code, both of you receive {REFERRAL_BONUS_CREDITS} non-expiring AI credits instantly.
            </p>
            {pendingCode ? (
              <p className="pt-1 text-xs text-[var(--text-ink)]">
                Invite code ready:{" "}
                <span className="font-mono font-semibold text-brand-500">{pendingCode}</span> — sign
                in below to claim your +{REFERRAL_BONUS_CREDITS} credits.
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="primary"
            loading={signingIn}
            onClick={() => void signIn()}
            className="shrink-0"
          >
            <LogIn className="size-4" aria-hidden="true" />
            Sign in with Google
          </Button>
        </div>

        <div className="grid gap-3 border-t border-[var(--surface-line)] pt-5 sm:grid-cols-3">
          {[
            {
              step: "1",
              title: "Share your link",
              detail: "Send your unique invite link or code to a friend.",
            },
            {
              step: "2",
              title: "Friend signs in",
              detail: "They sign in with Google and apply your code once.",
            },
            {
              step: "3",
              title: `Both earn +${REFERRAL_BONUS_CREDITS}`,
              detail: "Credits are added immediately and never expire.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5"
            >
              <p className="font-mono text-[11px] font-semibold text-brand-500">
                STEP {item.step}
              </p>
              <p className="mt-1 text-[13px] font-semibold text-[var(--text-ink)]">{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {loadError ? (
        <Callout tone="warning" title="Could not load referrals">
          {loadError}
        </Callout>
      ) : null}

      {/* Share link & code */}
      <section
        aria-labelledby="referral-share-heading"
        className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Gift className="size-4.5 shrink-0 text-brand-500" aria-hidden="true" />
              <h2
                id="referral-share-heading"
                className="text-base font-semibold text-[var(--text-ink)]"
              >
                Refer a friend — earn +{REFERRAL_BONUS_CREDITS} credits each
              </h2>
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
              When a friend signs in with your link and claims your code, you both receive{" "}
              <span className="font-medium text-[var(--text-ink)]">
                {REFERRAL_BONUS_CREDITS} AI credits
              </span>
              . Credits never expire.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSnapshot()}
            aria-label="Refresh referral stats"
            className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-50"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
          </button>
        </div>

        {/* Invite link input */}
        <div className="mt-5 space-y-3">
          <div>
            <label
              htmlFor="referral-share-link"
              className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]"
            >
              Your invite link
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="referral-share-link"
                type="text"
                readOnly
                value={loading && !snapshot ? "Generating your link…" : (snapshot?.shareUrl ?? "")}
                onFocus={(event) => event.currentTarget.select()}
                className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-xs text-[var(--text-ink)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              />
              <div className="flex shrink-0 gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={!snapshot}
                  onClick={() => snapshot && void copyText(snapshot.shareUrl, "link")}
                  className="h-10 flex-1 px-4 sm:flex-none"
                >
                  {copiedField === "link" ? (
                    <>
                      <Check className="size-4" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-4" aria-hidden="true" />
                      Copy link
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!snapshot}
                  onClick={() => void handleShare()}
                  className="h-10 flex-1 px-4 sm:flex-none"
                >
                  <Share2 className="size-4" aria-hidden="true" />
                  Share
                </Button>
              </div>
            </div>
          </div>

          {/* Code row */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="text-xs text-[var(--text-muted)]">Your code</span>
              <span className="font-mono text-sm font-semibold tracking-[0.06em] text-[var(--text-ink)]">
                {loading && !snapshot ? "••••••••" : (snapshot?.code ?? "—")}
              </span>
            </div>
            <button
              type="button"
              disabled={!snapshot}
              onClick={() => snapshot && void copyText(snapshot.code, "code")}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-canvas)] disabled:opacity-50"
            >
              {copiedField === "code" ? (
                <>
                  <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="size-3.5" aria-hidden="true" />
                  Copy code
                </>
              )}
            </button>
          </div>
        </div>

        {/* KPI strip */}
        <dl className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              <Coins className="size-3.5" aria-hidden="true" />
              Referral balance
            </dt>
            <dd className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-ink)]">
              {loading && !snapshot ? "—" : (snapshot?.credits ?? 0).toLocaleString()}
              <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">credits</span>
            </dd>
          </div>
          <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              <Gift className="size-3.5" aria-hidden="true" />
              Total earned
            </dt>
            <dd className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-ink)]">
              {loading && !snapshot ? "—" : (snapshot?.totalEarned ?? 0).toLocaleString()}
              <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">credits</span>
            </dd>
          </div>
          <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              <Users className="size-3.5" aria-hidden="true" />
              Friends joined
            </dt>
            <dd className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-ink)]">
              {loading && !snapshot ? "—" : (snapshot?.referralCount ?? 0).toLocaleString()}
            </dd>
          </div>
        </dl>
      </section>

      {/* Redeem a friend's code */}
      <section
        aria-labelledby="referral-redeem-heading"
        className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
      >
        <h3
          id="referral-redeem-heading"
          className="text-sm font-semibold text-[var(--text-ink)]"
        >
          Have a friend&apos;s code?
        </h3>

        {snapshot?.hasClaimedReferral ? (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 text-[13px] text-[var(--text-ink)]">
            <CheckCircle2
              className="mt-0.5 size-4 shrink-0 text-emerald-500"
              aria-hidden="true"
            />
            <div>
              <p className="font-medium">
                Referral bonus redeemed (+{REFERRAL_BONUS_CREDITS} credits)
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {snapshot.referredByCode
                  ? `Applied code ${snapshot.referredByCode}. Each account can claim one invite bonus.`
                  : "Each account can claim one invite bonus."}
              </p>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Redeem a friend&apos;s referral code once to give both of you +
              {REFERRAL_BONUS_CREDITS} AI credits.
            </p>
            <form onSubmit={(event) => void handleClaim(event)} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label htmlFor="referral-code-input" className="sr-only">
                Friend&apos;s referral code
              </label>
              <input
                id="referral-code-input"
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={16}
                value={codeInput}
                onChange={(event) => {
                  setCodeInput(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                  if (claimError) setClaimError(null);
                  if (claimSuccess) setClaimSuccess(null);
                }}
                placeholder="e.g. BALU7K2P9Q"
                className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-sm tracking-[0.04em] text-[var(--text-ink)] placeholder:font-sans placeholder:tracking-normal placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={claiming}
                disabled={claiming || codeInput.trim().length < 6}
                className="h-10 shrink-0 px-4"
              >
                Claim +{REFERRAL_BONUS_CREDITS} credits
              </Button>
            </form>
            {claimError ? (
              <p role="alert" className="mt-2 text-xs text-rose-500">
                {claimError}
              </p>
            ) : null}
            {claimSuccess ? (
              <p role="status" className="mt-2 text-xs text-emerald-500">
                {claimSuccess}
              </p>
            ) : null}
          </>
        )}
      </section>

      {/* Referral activity */}
      <section
        aria-labelledby="referral-history-heading"
        className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
      >
        <h3
          id="referral-history-heading"
          className="text-sm font-semibold text-[var(--text-ink)]"
        >
          Recent referral activity
        </h3>
        {!snapshot || snapshot.recentReferrals.length === 0 ? (
          <p className="mt-2 text-[13px] text-[var(--text-muted)]">
            No referrals yet. Share your link above to earn +{REFERRAL_BONUS_CREDITS} credits per
            friend.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--surface-line)]">
            {snapshot.recentReferrals.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--text-ink)]">
                    {entry.role === "referrer" ? "Friend joined with your link" : "Joined via friend invite"}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {entry.code ? `Code ${entry.code}` : "Referral bonus"}
                    {entry.createdAtMs ? ` · ${formatDateTime(entry.createdAtMs)}` : ""}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-emerald-500">
                  +{entry.rewardCredits} credits
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
