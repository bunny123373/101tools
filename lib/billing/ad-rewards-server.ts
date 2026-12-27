import "server-only";

import firebaseConfig from "@/firebase-applet-config.json";
import type { VerifiedFirebaseUser } from "./auth";
import { AD_REWARD_DOC_ID, AD_REWARD_MAX_BALANCE } from "./ad-rewards";

const REQUEST_TIMEOUT_MS = 4_500;
const UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirestoreTarget {
  projectId: string;
  databaseId: string;
}

interface AdRewardRestDoc {
  updateTime?: string;
  fields?: {
    ownerId?: { stringValue?: string };
    credits?: { integerValue?: string; doubleValue?: number };
    earnedToday?: { integerValue?: string; doubleValue?: number };
    totalEarned?: { integerValue?: string; doubleValue?: number };
    dayKey?: { stringValue?: string };
  };
}

function getFirestoreTarget(): FirestoreTarget | null {
  const cfg = firebaseConfig as { projectId?: string; firestoreDatabaseId?: string };
  const projectId = cfg.projectId?.trim();
  const databaseId = cfg.firestoreDatabaseId?.trim();
  if (!projectId || !databaseId) return null;
  return { projectId, databaseId };
}

function parseIntField(field?: { integerValue?: string; doubleValue?: number }): number {
  if (!field) return 0;
  if (typeof field.integerValue === "string") {
    const parsed = Number.parseInt(field.integerValue, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }
  if (typeof field.doubleValue === "number" && Number.isFinite(field.doubleValue) && field.doubleValue >= 0) {
    return Math.floor(field.doubleValue);
  }
  return 0;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

async function readAdRewardDoc(
  uid: string,
  idToken: string,
): Promise<{ credits: number; updateTime: string | null } | null> {
  const target = getFirestoreTarget();
  if (!target || !UID_RE.test(uid)) return null;

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}` +
    `/databases/${encodeURIComponent(target.databaseId)}` +
    `/documents/users/${encodeURIComponent(uid)}/adRewards/${AD_REWARD_DOC_ID}`;

  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.status === 404 || !res.ok) return null;
    const doc = (await res.json()) as AdRewardRestDoc;
    if (doc.fields?.ownerId?.stringValue !== uid) return null;
    const credits = Math.min(AD_REWARD_MAX_BALANCE, parseIntField(doc.fields?.credits));
    return {
      credits,
      updateTime: typeof doc.updateTime === "string" ? doc.updateTime : null,
    };
  } catch {
    return null;
  }
}

/**
 * Reads the caller's persisted rewarded-ad AI credit balance using their own
 * verified Firebase ID token (zero IAM / Admin SDK required).
 */
export async function getPersistedAdRewardCredits(
  user: VerifiedFirebaseUser | null,
  idToken?: string | null,
): Promise<number> {
  if (!user || !user.emailVerified || !idToken) return 0;
  const doc = await readAdRewardDoc(user.uid, idToken);
  return doc?.credits ?? 0;
}

/**
 * Atomically deducts up to `amount` (bounded 1..20) rewarded-ad AI credits
 * using optimistic concurrency (`currentDocument.updateTime`) enforced by
 * `firestore.rules`. Returns the exact number of credits deducted.
 */
export async function consumeAdRewardCredits(
  user: VerifiedFirebaseUser,
  amount: number,
  idToken?: string | null,
): Promise<number> {
  const requested = Math.max(1, Math.min(20, Math.floor(amount)));
  if (!Number.isFinite(requested) || requested <= 0) return 0;
  if (!user.emailVerified || !idToken) return 0;
  const target = getFirestoreTarget();
  if (!target || !UID_RE.test(user.uid)) return 0;

  const docName =
    `projects/${target.projectId}/databases/${target.databaseId}` +
    `/documents/users/${user.uid}/adRewards/${AD_REWARD_DOC_ID}`;
  const commitUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}` +
    `/databases/${encodeURIComponent(target.databaseId)}/documents:commit`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await readAdRewardDoc(user.uid, idToken);
    if (!current || current.credits <= 0) return 0;

    const toSpend = Math.min(current.credits, requested);
    const writePayload = {
      update: {
        name: docName,
        fields: {
          credits: { integerValue: String(current.credits - toSpend) },
        },
      },
      updateMask: { fieldPaths: ["credits"] },
      currentDocument: current.updateTime ? { updateTime: current.updateTime } : { exists: true },
      updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
    };

    try {
      const res = await fetchWithTimeout(commitUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ writes: [writePayload] }),
      });

      if (res.ok) return toSpend;
      if ((res.status === 409 || res.status === 400) && attempt === 0) continue;
      return 0;
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Atomically deducts 1 rewarded-ad AI credit using optimistic concurrency
 * (`currentDocument.updateTime`) enforced by `firestore.rules`.
 */
export async function consumeOneAdRewardCredit(
  user: VerifiedFirebaseUser,
  idToken?: string | null,
): Promise<boolean> {
  return (await consumeAdRewardCredits(user, 1, idToken)) === 1;
}
