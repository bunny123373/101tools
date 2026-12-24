"use client";

import type { User } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./client";
import { ensureUserProfileReady } from "./db";
import {
  REFERRAL_BONUS_CREDITS,
  REFERRAL_DOC_ID,
  REFERRAL_MAX_BALANCE,
  buildReferralShareUrl,
  clearPendingReferralCode,
  generateReferralCode,
  normalizeReferralCode,
  type ReferralEntry,
  type ReferralSnapshot,
} from "@/lib/billing/referrals";

const referralStateDocRef = (uid: string) =>
  doc(db, "users", uid, "referralState", REFERRAL_DOC_ID);
const referralCodeDocRef = (code: string) => doc(db, "referralCodes", code);
const referralClaimDocRef = (refereeUid: string) => doc(db, "referrals", `ref_${refereeUid}`);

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

async function ensureReferralStateInternal(user: User): Promise<{
  code: string;
  credits: number;
  totalEarned: number;
  referralCount: number;
  referredByCode: string | null;
}> {
  const ready = await ensureUserProfileReady(user);
  if (!ready) {
    throw new Error("Could not initialize your account profile. Please try again.");
  }

  const stateRef = referralStateDocRef(user.uid);
  const statePath = `users/${user.uid}/referralState/${REFERRAL_DOC_ID}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(stateRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, statePath);
  }

  if (existingSnap && existingSnap.exists()) {
    const data = existingSnap.data();
    return {
      code: typeof data.code === "string" ? data.code : "",
      credits: typeof data.credits === "number" ? data.credits : 0,
      totalEarned: typeof data.totalEarned === "number" ? data.totalEarned : 0,
      referralCount: typeof data.referralCount === "number" ? data.referralCount : 0,
      referredByCode: typeof data.referredByCode === "string" ? data.referredByCode : null,
    };
  }

  // Generate an unused referral code and atomically initialize both lookup + user state.
  let chosenCode = "";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = generateReferralCode();
    try {
      const codeSnap = await getDoc(referralCodeDocRef(candidate));
      if (!codeSnap.exists()) {
        chosenCode = candidate;
        break;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `referralCodes/${candidate}`);
    }
  }
  if (!chosenCode) {
    throw new Error("Could not allocate a unique referral code right now. Please retry.");
  }

  try {
    const batch = writeBatch(db);
    batch.set(referralCodeDocRef(chosenCode), {
      code: chosenCode,
      ownerId: user.uid,
      createdAt: serverTimestamp(),
    });
    batch.set(stateRef, {
      ownerId: user.uid,
      code: chosenCode,
      credits: 0,
      totalEarned: 0,
      referralCount: 0,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, statePath);
  }

  return {
    code: chosenCode,
    credits: 0,
    totalEarned: 0,
    referralCount: 0,
    referredByCode: null,
  };
}

async function fetchRecentReferrals(uid: string): Promise<ReferralEntry[]> {
  const path = "referrals";
  const entries: ReferralEntry[] = [];
  try {
    const [asReferrerSnap, asRefereeSnap] = await Promise.all([
      getDocs(query(collection(db, path), where("referrerUid", "==", uid), limit(25))),
      getDocs(query(collection(db, path), where("refereeUid", "==", uid), limit(5))),
    ]);

    for (const docSnap of asReferrerSnap.docs) {
      const d = docSnap.data();
      entries.push({
        id: docSnap.id,
        code: typeof d.code === "string" ? d.code : "",
        rewardCredits: typeof d.rewardCredits === "number" ? d.rewardCredits : REFERRAL_BONUS_CREDITS,
        role: "referrer",
        createdAtMs: toMillisMaybe(d.createdAt),
      });
    }
    for (const docSnap of asRefereeSnap.docs) {
      const d = docSnap.data();
      entries.push({
        id: docSnap.id,
        code: typeof d.code === "string" ? d.code : "",
        rewardCredits: typeof d.rewardCredits === "number" ? d.rewardCredits : REFERRAL_BONUS_CREDITS,
        role: "referee",
        createdAtMs: toMillisMaybe(d.createdAt),
      });
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "permission-denied") {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Keep the rest of the referral card usable if history listing fails.
      }
    }
  }

  return entries.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));
}

export async function getReferralSnapshot(user: User): Promise<ReferralSnapshot> {
  if (!user.emailVerified) {
    throw new Error("Please verify your Google account email to use referrals.");
  }

  const state = await ensureReferralStateInternal(user);
  const recentReferrals = await fetchRecentReferrals(user.uid);
  const hasClaimedReferral =
    Boolean(state.referredByCode) || recentReferrals.some((entry) => entry.role === "referee");

  return {
    code: state.code,
    shareUrl: buildReferralShareUrl(state.code),
    credits: state.credits,
    totalEarned: state.totalEarned,
    referralCount: state.referralCount,
    referredByCode: state.referredByCode,
    hasClaimedReferral,
    recentReferrals,
  };
}

/**
 * Redeems a friend's referral code atomically, awarding +50 AI credits each
 * to the caller (referee) and the code owner (referrer).
 */
export async function claimReferralCode(user: User, rawCode: string): Promise<ReferralSnapshot> {
  if (!user.emailVerified) {
    throw new Error("Please verify your Google account email before claiming a referral code.");
  }

  const normalized = normalizeReferralCode(rawCode);
  if (!normalized) {
    throw new Error("Enter a valid referral code (6–16 letters or numbers).");
  }

  const myState = await ensureReferralStateInternal(user);
  if (myState.referredByCode) {
    throw new Error(`You already redeemed referral code ${myState.referredByCode}.`);
  }
  if (normalized === myState.code) {
    throw new Error("You cannot use your own referral code.");
  }
  if (myState.credits + REFERRAL_BONUS_CREDITS > REFERRAL_MAX_BALANCE) {
    throw new Error("Maximum referral credit balance reached. Spend some credits first.");
  }

  // Verify the code exists and map it to its owner UID.
  let codeSnap;
  try {
    codeSnap = await getDoc(referralCodeDocRef(normalized));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `referralCodes/${normalized}`);
  }
  if (!codeSnap || !codeSnap.exists()) {
    throw new Error("That referral code was not found. Double-check it and try again.");
  }

  const codeData = codeSnap.data();
  const referrerUid = typeof codeData.ownerId === "string" ? codeData.ownerId : "";
  if (!referrerUid) {
    throw new Error("That referral code is not valid right now.");
  }
  if (referrerUid === user.uid) {
    throw new Error("You cannot use your own referral code.");
  }

  // Ensure the caller has not already redeemed a referral claim.
  const claimRef = referralClaimDocRef(user.uid);
  try {
    const existingClaim = await getDoc(claimRef);
    if (existingClaim.exists()) {
      clearPendingReferralCode();
      throw new Error("You have already redeemed a referral bonus on this account.");
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("already redeemed")) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, `referrals/ref_${user.uid}`);
  }

  // Atomically record claim ledger entry + award +50 credits to both referee and referrer.
  try {
    const batch = writeBatch(db);
    batch.set(claimRef, {
      refereeUid: user.uid,
      referrerUid,
      code: normalized,
      rewardCredits: REFERRAL_BONUS_CREDITS,
      createdAt: serverTimestamp(),
    });
    batch.update(referralStateDocRef(user.uid), {
      credits: increment(REFERRAL_BONUS_CREDITS),
      totalEarned: increment(REFERRAL_BONUS_CREDITS),
      referredByCode: normalized,
      referredByUid: referrerUid,
      updatedAt: serverTimestamp(),
    });
    batch.update(referralStateDocRef(referrerUid), {
      credits: increment(REFERRAL_BONUS_CREDITS),
      totalEarned: increment(REFERRAL_BONUS_CREDITS),
      referralCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `referrals/ref_${user.uid}`);
  }

  clearPendingReferralCode();
  return getReferralSnapshot(user);
}
