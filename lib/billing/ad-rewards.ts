/**
 * Rewarded Ad AI Credits — shared constants, validation, and config.
 *
 * Keeps constants synchronized verbatim with `firebase-blueprint.json` and
 * `firestore.rules` (`isValidAdRewardBalance` and `/users/{userId}/adRewards/current`).
 */

export const AD_REWARD_CREDITS = 10;
export const AD_REWARD_DAILY_LIMIT = 5;
export const AD_REWARD_COOLDOWN_SECONDS = 30;
export const AD_REWARD_MAX_BALANCE = 10_000;
export const AD_REWARD_MAX_TOTAL = 100_000;
export const AD_REWARD_VIEW_SECONDS = 15;
export const AD_REWARD_DOC_ID = "current";

export const AD_REWARD_DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Valid Google Publisher Tag (GPT) rewarded ad unit path format, e.g.:
 * `/1234567/balu_tools_rewarded`
 */
const GPT_AD_UNIT_RE = /^\/[0-9]{4,20}\/[a-zA-Z0-9._-]{1,100}(\/[a-zA-Z0-9._-]{1,100})*$/;

export interface RewardedAdsConfig {
  /** True only when a valid GPT rewarded ad unit path is configured. */
  liveGptEnabled: boolean;
  gptAdUnitPath: string | null;
}

export function getRewardedAdsConfig(): RewardedAdsConfig {
  const raw = process.env.NEXT_PUBLIC_GPT_REWARDED_AD_UNIT?.trim() ?? "";
  if (raw && GPT_AD_UNIT_RE.test(raw)) {
    return { liveGptEnabled: true, gptAdUnitPath: raw };
  }
  return { liveGptEnabled: false, gptAdUnitPath: null };
}

export interface AdRewardSnapshot {
  credits: number;
  earnedToday: number;
  dailyLimit: number;
  totalEarned: number;
  dayKey: string;
  lastClaimAtMs: number | null;
  remainingToday: number;
  cooldownRemainingSeconds: number;
  canClaimNow: boolean;
}

export function getUtcDayKey(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function computeAdRewardSnapshot(
  raw: {
    credits?: number;
    earnedToday?: number;
    totalEarned?: number;
    dayKey?: string;
    lastClaimAtMs?: number | null;
  } | null,
  nowMs: number = Date.now(),
): AdRewardSnapshot {
  const todayKey = getUtcDayKey(new Date(nowMs));
  const credits = Math.max(0, Math.min(AD_REWARD_MAX_BALANCE, Math.floor(raw?.credits ?? 0)));
  const totalEarned = Math.max(0, Math.min(AD_REWARD_MAX_TOTAL, Math.floor(raw?.totalEarned ?? 0)));
  const sameDay = raw?.dayKey === todayKey;
  const earnedToday = sameDay
    ? Math.max(0, Math.min(AD_REWARD_DAILY_LIMIT, Math.floor(raw?.earnedToday ?? 0)))
    : 0;
  const lastClaimAtMs = typeof raw?.lastClaimAtMs === "number" && Number.isFinite(raw.lastClaimAtMs)
    ? raw.lastClaimAtMs
    : null;
  const elapsedSeconds = lastClaimAtMs !== null ? (nowMs - lastClaimAtMs) / 1000 : Infinity;
  const cooldownRemainingSeconds =
    elapsedSeconds < AD_REWARD_COOLDOWN_SECONDS
      ? Math.max(1, Math.ceil(AD_REWARD_COOLDOWN_SECONDS - elapsedSeconds))
      : 0;
  const remainingToday = Math.max(0, AD_REWARD_DAILY_LIMIT - earnedToday);
  const canClaimNow =
    remainingToday > 0 &&
    cooldownRemainingSeconds === 0 &&
    credits + AD_REWARD_CREDITS <= AD_REWARD_MAX_BALANCE;

  return {
    credits,
    earnedToday,
    dailyLimit: AD_REWARD_DAILY_LIMIT,
    totalEarned,
    dayKey: todayKey,
    lastClaimAtMs,
    remainingToday,
    cooldownRemainingSeconds,
    canClaimNow,
  };
}
