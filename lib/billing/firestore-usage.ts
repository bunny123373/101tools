import "server-only";

import firebaseConfig from "@/firebase-applet-config.json";
import type { BillingUsageSnapshot } from "./catalog";
import type { PlanId } from "./plans";
import type { VerifiedFirebaseUser } from "./auth";
import {
  buildUsageSnapshot,
  getUsageSnapshot,
  getUtcDayKey,
  getUtcMonthKey,
  recordAiUsage,
  recordHeavyOpUsage,
  syncUsageRecord,
  type UsageRecord,
} from "./usage";

const REQUEST_TIMEOUT_MS = 4_500;
const UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirestoreDocResponse {
  name?: string;
  updateTime?: string;
  fields?: {
    ownerId?: { stringValue?: string };
    dayKey?: { stringValue?: string };
    monthKey?: { stringValue?: string };
    dailyOps?: { integerValue?: string; doubleValue?: number };
    aiMonthly?: { integerValue?: string; doubleValue?: number };
    tokensMonthly?: { integerValue?: string; doubleValue?: number };
    creditsSpent?: { integerValue?: string; doubleValue?: number };
  };
}

interface ParsedUsageDoc {
  exists: boolean;
  updateTime: string | null;
  record: UsageRecord;
  creditsSpent: number;
}

function getFirestoreTarget(): { projectId: string; databaseId: string } | null {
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

async function readUsageDoc(
  uid: string,
  idToken: string,
): Promise<ParsedUsageDoc | null> {
  const target = getFirestoreTarget();
  if (!target || !UID_RE.test(uid)) return null;

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}` +
    `/databases/${encodeURIComponent(target.databaseId)}` +
    `/documents/users/${encodeURIComponent(uid)}/usage/current`;

  try {
    const res = await fetchWithTimeout(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
    });

    if (res.status === 404) {
      return {
        exists: false,
        updateTime: null,
        record: {
          dayKey: getUtcDayKey(),
          monthKey: getUtcMonthKey(),
          dailyOps: 0,
          aiMonthly: 0,
        },
        creditsSpent: 0,
      };
    }

    if (!res.ok) {
      return null;
    }

    const doc = (await res.json()) as FirestoreDocResponse;
    const now = new Date();
    const fallbackDay = getUtcDayKey(now);
    const fallbackMonth = getUtcMonthKey(now);

    const record: UsageRecord = {
      dayKey: typeof doc.fields?.dayKey?.stringValue === "string" ? doc.fields.dayKey.stringValue : fallbackDay,
      monthKey:
        typeof doc.fields?.monthKey?.stringValue === "string" ? doc.fields.monthKey.stringValue : fallbackMonth,
      dailyOps: parseIntField(doc.fields?.dailyOps),
      aiMonthly: parseIntField(doc.fields?.aiMonthly),
      tokensMonthly: parseIntField(doc.fields?.tokensMonthly),
    };

    return {
      exists: true,
      updateTime: typeof doc.updateTime === "string" ? doc.updateTime : null,
      record,
      creditsSpent: parseIntField(doc.fields?.creditsSpent),
    };
  } catch {
    return null;
  }
}

/**
 * Loads the caller's usage snapshot from Firestore using their own Firebase
 * ID token (enforced directly by firestore.rules, zero IAM required).
 * Falls back cleanly to the in-memory store for guests, unverified accounts,
 * or transient network/permission issues.
 */
export async function getPersistedUsageSnapshot(
  user: VerifiedFirebaseUser | null,
  usageKey: string,
  plan: PlanId,
  idToken?: string | null,
): Promise<BillingUsageSnapshot> {
  if (!user || !user.emailVerified || !idToken) {
    return getUsageSnapshot(usageKey, plan);
  }

  const remote = await readUsageDoc(user.uid, idToken);
  if (!remote) {
    return getUsageSnapshot(`uid:${user.uid}`, plan);
  }

  syncUsageRecord(`uid:${user.uid}`, remote.record);
  return buildUsageSnapshot(remote.record, plan);
}

async function commitUsageIncrement(
  user: VerifiedFirebaseUser,
  idToken: string,
  kind: "ai" | "dailyOp",
  tokensUsed = 0,
): Promise<boolean> {
  const target = getFirestoreTarget();
  if (!target || !UID_RE.test(user.uid)) return false;

  const docName =
    `projects/${target.projectId}/databases/${target.databaseId}` +
    `/documents/users/${user.uid}/usage/current`;
  const commitUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}` +
    `/databases/${encodeURIComponent(target.databaseId)}/documents:commit`;

  // Retry once on optimistic concurrency conflict (409 / FAILED_PRECONDITION).
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await readUsageDoc(user.uid, idToken);
    if (!existing) return false;

    const now = new Date();
    const today = getUtcDayKey(now);
    const thisMonth = getUtcMonthKey(now);

    const dayChanged = existing.record.dayKey !== today;
    const monthChanged = existing.record.monthKey !== thisMonth;

    // Never attempt to move calendar keys backwards against firestore.rules.
    if (existing.exists && (existing.record.dayKey > today || existing.record.monthKey > thisMonth)) {
      return false;
    }

    const safeTokens =
      kind === "ai" && Number.isFinite(tokensUsed) && tokensUsed > 0
        ? Math.min(100_000, Math.floor(tokensUsed))
        : 0;
    const baseDailyOps = dayChanged ? 0 : existing.record.dailyOps;
    const baseAiMonthly = monthChanged ? 0 : existing.record.aiMonthly;
    const baseTokensMonthly = monthChanged ? 0 : (existing.record.tokensMonthly ?? 0);
    const nextDailyOps = kind === "dailyOp" ? baseDailyOps + 1 : baseDailyOps;
    const nextAiMonthly = kind === "ai" ? baseAiMonthly + 1 : baseAiMonthly;
    const nextTokensMonthly = safeTokens > 0 ? Math.min(50_000_000, baseTokensMonthly + safeTokens) : baseTokensMonthly;
    const includeTokens = safeTokens > 0;

    const isCreate = !existing.exists;
    const isRollover = existing.exists && (dayChanged || monthChanged);

    let writePayload: Record<string, unknown>;
    if (isCreate) {
      const fields: Record<string, unknown> = {
        ownerId: { stringValue: user.uid },
        dayKey: { stringValue: today },
        monthKey: { stringValue: thisMonth },
        dailyOps: { integerValue: String(nextDailyOps) },
        aiMonthly: { integerValue: String(nextAiMonthly) },
      };
      if (includeTokens) {
        fields.tokensMonthly = { integerValue: String(nextTokensMonthly) };
      }
      writePayload = {
        update: {
          name: docName,
          fields,
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      };
    } else if (isRollover) {
      const fields: Record<string, unknown> = {
        dayKey: { stringValue: today },
        monthKey: { stringValue: thisMonth },
        dailyOps: { integerValue: String(nextDailyOps) },
        aiMonthly: { integerValue: String(nextAiMonthly) },
      };
      const fieldPaths = ["dayKey", "monthKey", "dailyOps", "aiMonthly"];
      if (includeTokens || monthChanged) {
        fields.tokensMonthly = { integerValue: String(monthChanged ? safeTokens : nextTokensMonthly) };
        fieldPaths.push("tokensMonthly");
      }
      writePayload = {
        update: {
          name: docName,
          fields,
        },
        updateMask: { fieldPaths },
        currentDocument: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      };
    } else {
      const changedField = kind === "ai" ? "aiMonthly" : "dailyOps";
      const nextValue = kind === "ai" ? nextAiMonthly : nextDailyOps;
      const fields: Record<string, unknown> = {
        [changedField]: { integerValue: String(nextValue) },
      };
      const fieldPaths = [changedField];
      if (includeTokens) {
        fields.tokensMonthly = { integerValue: String(nextTokensMonthly) };
        fieldPaths.push("tokensMonthly");
      }
      writePayload = {
        update: {
          name: docName,
          fields,
        },
        updateMask: { fieldPaths },
        currentDocument: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      };
    }

    try {
      const res = await fetchWithTimeout(commitUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ writes: [writePayload] }),
      });

      if (res.ok) {
        syncUsageRecord(`uid:${user.uid}`, {
          dayKey: today,
          monthKey: thisMonth,
          dailyOps: nextDailyOps,
          aiMonthly: nextAiMonthly,
          tokensMonthly: includeTokens || monthChanged ? (monthChanged ? safeTokens : nextTokensMonthly) : baseTokensMonthly,
        });
        return true;
      }

      if ((res.status === 409 || res.status === 400) && attempt === 0) {
        continue;
      }
      return false;
    } catch {
      return false;
    }
  }

  return false;
}

export async function recordPersistedAiUsage(
  user: VerifiedFirebaseUser | null,
  usageKey: string,
  idToken?: string | null,
  tokensUsed = 0,
): Promise<void> {
  if (user && user.emailVerified && idToken) {
    const persisted = await commitUsageIncrement(user, idToken, "ai", tokensUsed);
    if (persisted) return;
  }
  recordAiUsage(usageKey, tokensUsed);
}

export async function recordPersistedHeavyOpUsage(
  user: VerifiedFirebaseUser | null,
  usageKey: string,
  idToken?: string | null,
): Promise<void> {
  if (user && user.emailVerified && idToken) {
    const persisted = await commitUsageIncrement(user, idToken, "dailyOp");
    if (persisted) return;
  }
  recordHeavyOpUsage(usageKey);
}

/**
 * Reads cumulative credits spent from the user's persisted usage document so
 * Direct UPI approved credits can never be spent twice.
 */
export async function getPersistedCreditsSpent(
  user: VerifiedFirebaseUser | null,
  idToken?: string | null,
): Promise<number> {
  if (!user || !user.emailVerified || !idToken) return 0;
  const existing = await readUsageDoc(user.uid, idToken);
  return existing?.creditsSpent ?? 0;
}

/**
 * Atomically increments monotonic `creditsSpent` (bounded +1..+20 per commit)
 * on `users/{uid}/usage/current`, enforced by `firestore.rules`.
 */
export async function recordPersistedCreditsSpent(
  user: VerifiedFirebaseUser,
  amount: number,
  idToken?: string | null,
): Promise<number> {
  const delta = Math.max(1, Math.min(20, Math.floor(amount)));
  if (!Number.isFinite(delta) || delta <= 0) return 0;
  if (!user.emailVerified || !idToken) return 0;

  const target = getFirestoreTarget();
  if (!target || !UID_RE.test(user.uid)) return 0;

  const docName =
    `projects/${target.projectId}/databases/${target.databaseId}` +
    `/documents/users/${user.uid}/usage/current`;
  const commitUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}` +
    `/databases/${encodeURIComponent(target.databaseId)}/documents:commit`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await readUsageDoc(user.uid, idToken);
    if (!existing) return 0;

    const now = new Date();
    const today = getUtcDayKey(now);
    const thisMonth = getUtcMonthKey(now);
    const dayChanged = existing.record.dayKey !== today;
    const monthChanged = existing.record.monthKey !== thisMonth;

    if (existing.exists && (existing.record.dayKey > today || existing.record.monthKey > thisMonth)) {
      return 0;
    }

    const nextCreditsSpent = Math.min(1_000_000, existing.creditsSpent + delta);
    if (nextCreditsSpent === existing.creditsSpent) return 0;

    let writePayload: Record<string, unknown>;
    if (!existing.exists) {
      writePayload = {
        update: {
          name: docName,
          fields: {
            ownerId: { stringValue: user.uid },
            dayKey: { stringValue: today },
            monthKey: { stringValue: thisMonth },
            dailyOps: { integerValue: "0" },
            aiMonthly: { integerValue: "0" },
            creditsSpent: { integerValue: String(nextCreditsSpent) },
          },
        },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      };
    } else if (dayChanged || monthChanged) {
      const nextDailyOps = dayChanged ? 0 : existing.record.dailyOps;
      const nextAiMonthly = monthChanged ? 0 : existing.record.aiMonthly;
      const fields: Record<string, unknown> = {
        dayKey: { stringValue: today },
        monthKey: { stringValue: thisMonth },
        dailyOps: { integerValue: String(nextDailyOps) },
        aiMonthly: { integerValue: String(nextAiMonthly) },
        creditsSpent: { integerValue: String(nextCreditsSpent) },
      };
      const fieldPaths = ["dayKey", "monthKey", "dailyOps", "aiMonthly", "creditsSpent"];
      if (monthChanged) {
        fields.tokensMonthly = { integerValue: "0" };
        fieldPaths.push("tokensMonthly");
      }
      writePayload = {
        update: { name: docName, fields },
        updateMask: { fieldPaths },
        currentDocument: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      };
    } else {
      writePayload = {
        update: {
          name: docName,
          fields: {
            creditsSpent: { integerValue: String(nextCreditsSpent) },
          },
        },
        updateMask: { fieldPaths: ["creditsSpent"] },
        currentDocument: existing.updateTime ? { updateTime: existing.updateTime } : { exists: true },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      };
    }

    try {
      const res = await fetchWithTimeout(commitUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ writes: [writePayload] }),
      });

      if (res.ok) return nextCreditsSpent - existing.creditsSpent;
      if ((res.status === 409 || res.status === 400) && attempt === 0) continue;
      return 0;
    } catch {
      return 0;
    }
  }
  return 0;
}
