"use client";

import type { User } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, type Timestamp } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./client";
import { ensureUserProfileReady } from "./db";
import {
  AD_REWARD_CREDITS,
  AD_REWARD_DAILY_LIMIT,
  AD_REWARD_DOC_ID,
  AD_REWARD_MAX_BALANCE,
  computeAdRewardSnapshot,
  getUtcDayKey,
  type AdRewardSnapshot,
} from "@/lib/billing/ad-rewards";

const adRewardDocRef = (uid: string) => doc(db, "users", uid, "adRewards", AD_REWARD_DOC_ID);

function toMillisMaybe(value: unknown): number | null {
  if (
    value &&
    typeof value === "object" &&
    "toMillis" in value &&
    typeof (value as Timestamp).toMillis === "function"
  ) {
    return (value as Timestamp).toMillis();
  }
  return null;
}

export async function getAdRewardSnapshot(uid: string): Promise<AdRewardSnapshot> {
  const path = `users/${uid}/adRewards/${AD_REWARD_DOC_ID}`;
  try {
    const snap = await getDoc(adRewardDocRef(uid));
    if (!snap.exists()) {
      return computeAdRewardSnapshot(null);
    }
    const data = snap.data();
    return computeAdRewardSnapshot({
      credits: typeof data.credits === "number" ? data.credits : 0,
      earnedToday: typeof data.earnedToday === "number" ? data.earnedToday : 0,
      totalEarned: typeof data.totalEarned === "number" ? data.totalEarned : 0,
      dayKey: typeof data.dayKey === "string" ? data.dayKey : "",
      lastClaimAtMs: toMillisMaybe(data.lastClaimAt),
    });
  } catch (err) {
    // Surface permission diagnostics without breaking UI rendering on first load.
    const code = (err as { code?: string })?.code;
    if (code === "permission-denied") {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch {
        // Swallow rethrown diagnostic error on passive read.
      }
    }
    return computeAdRewardSnapshot(null);
  }
}

/**
 * Claims +10 AI credits after a rewarded ad completes.
 * Enforces daily limit (5/day UTC), cooldown (30s server time), and exact +10
 * delta matching `firestore.rules` `/users/{userId}/adRewards/current`.
 */
export async function claimAdRewardCredits(user: User): Promise<AdRewardSnapshot> {
  if (!user.emailVerified) {
    throw new Error("Please verify your Google account email before claiming ad credits.");
  }

  const ready = await ensureUserProfileReady(user);
  if (!ready) {
    throw new Error("Could not initialize your account profile. Please retry in a moment.");
  }

  const ref = adRewardDocRef(user.uid);
  const path = `users/${user.uid}/adRewards/${AD_REWARD_DOC_ID}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  const todayKey = getUtcDayKey();

  if (!existingSnap || !existingSnap.exists()) {
    try {
      await setDoc(ref, {
        ownerId: user.uid,
        credits: AD_REWARD_CREDITS,
        earnedToday: 1,
        totalEarned: AD_REWARD_CREDITS,
        dayKey: todayKey,
        lastClaimAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return computeAdRewardSnapshot({
      credits: AD_REWARD_CREDITS,
      earnedToday: 1,
      totalEarned: AD_REWARD_CREDITS,
      dayKey: todayKey,
      lastClaimAtMs: Date.now(),
    });
  }

  const data = existingSnap.data();
  const current = computeAdRewardSnapshot({
    credits: typeof data.credits === "number" ? data.credits : 0,
    earnedToday: typeof data.earnedToday === "number" ? data.earnedToday : 0,
    totalEarned: typeof data.totalEarned === "number" ? data.totalEarned : 0,
    dayKey: typeof data.dayKey === "string" ? data.dayKey : "",
    lastClaimAtMs: toMillisMaybe(data.lastClaimAt),
  });

  if (current.remainingToday <= 0) {
    throw new Error(
      `Daily limit reached (${AD_REWARD_DAILY_LIMIT}/${AD_REWARD_DAILY_LIMIT} ads today). Come back tomorrow after 00:00 UTC.`,
    );
  }
  if (current.cooldownRemainingSeconds > 0) {
    throw new Error(
      `Please wait ${current.cooldownRemainingSeconds}s before watching another rewarded ad.`,
    );
  }
  if (current.credits + AD_REWARD_CREDITS > AD_REWARD_MAX_BALANCE) {
    throw new Error("Maximum rewarded-ad credit balance reached. Spend some credits first.");
  }

  const nextCredits = current.credits + AD_REWARD_CREDITS;
  const nextEarnedToday = current.earnedToday + 1;
  const nextTotalEarned = current.totalEarned + AD_REWARD_CREDITS;

  try {
    await updateDoc(ref, {
      credits: nextCredits,
      earnedToday: nextEarnedToday,
      totalEarned: nextTotalEarned,
      dayKey: todayKey,
      lastClaimAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  return computeAdRewardSnapshot({
    credits: nextCredits,
    earnedToday: nextEarnedToday,
    totalEarned: nextTotalEarned,
    dayKey: todayKey,
    lastClaimAtMs: Date.now(),
  });
}
