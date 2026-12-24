/**
 * Refer-a-Friend AI Credits — shared constants, validation, and URL helpers.
 *
 * Keeps constants synchronized verbatim with `firebase-blueprint.json` and
 * `firestore.rules` (`/referralCodes/{code}`, `/referrals/{claimId}`, and
 * `/users/{userId}/referralState/current`).
 */

export const REFERRAL_BONUS_CREDITS = 50;
export const REFERRAL_MAX_BALANCE = 10_000;
export const REFERRAL_MAX_TOTAL = 100_000;
export const REFERRAL_MAX_COUNT = 500;
export const REFERRAL_DOC_ID = "current";

export const REFERRAL_CODE_RE = /^[A-Z0-9]{6,16}$/;
export const PENDING_REFERRAL_STORAGE_KEY = "balu:pending-referral-code";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface ReferralEntry {
  id: string;
  code: string;
  rewardCredits: number;
  role: "referrer" | "referee";
  createdAtMs: number | null;
}

export interface ReferralSnapshot {
  code: string;
  shareUrl: string;
  credits: number;
  totalEarned: number;
  referralCount: number;
  referredByCode: string | null;
  hasClaimedReferral: boolean;
  recentReferrals: ReferralEntry[];
}

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!REFERRAL_CODE_RE.test(cleaned)) return null;
  return cleaned;
}

/**
 * Generates a unique, human-readable referral code using Web Crypto
 * (no ambiguous 0/O/1/I characters, length 10 matching `REFERRAL_CODE_RE`).
 */
export function generateReferralCode(): string {
  const bytes = new Uint8Array(6);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = "";
  for (let i = 0; i < bytes.length; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `BALU${suffix}`;
}

export function buildReferralShareUrl(code: string, origin?: string): string {
  const normalized = normalizeReferralCode(code);
  const safeOrigin =
    origin && /^https?:\/\//i.test(origin)
      ? origin.replace(/\/+$/, "")
      : typeof window !== "undefined"
        ? window.location.origin
        : "";
  const path = normalized ? `/login?ref=${encodeURIComponent(normalized)}` : "/login";
  return safeOrigin ? `${safeOrigin}${path}` : path;
}

export function savePendingReferralCode(raw: string | null | undefined): string | null {
  const normalized = normalizeReferralCode(raw);
  if (!normalized || typeof window === "undefined") return null;
  try {
    window.sessionStorage.setItem(PENDING_REFERRAL_STORAGE_KEY, normalized);
    return normalized;
  } catch {
    return null;
  }
}

export function readPendingReferralCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return normalizeReferralCode(window.sessionStorage.getItem(PENDING_REFERRAL_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearPendingReferralCode(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_REFERRAL_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted browsing modes.
  }
}
