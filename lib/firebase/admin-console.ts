"use client";

import type { User } from "firebase/auth";
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
  type Timestamp,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "./client";

/* ------------------------------------------------------------------ */
/*  Shared Types & Defaults                                            */
/* ------------------------------------------------------------------ */

export type BannerTone = "info" | "promo" | "warning";

export interface SiteConfig {
  bannerEnabled: boolean;
  bannerMessage: string;
  bannerTone: BannerTone;
  bannerLinkLabel: string;
  bannerLinkHref: string;
  bannerDismissible: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  aiToolsPaused: boolean;
  showAdSupportedNotice: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  bannerEnabled: false,
  bannerMessage: "",
  bannerTone: "info",
  bannerLinkLabel: "",
  bannerLinkHref: "",
  bannerDismissible: true,
  maintenanceMode: false,
  maintenanceMessage: "",
  aiToolsPaused: false,
  showAdSupportedNotice: true,
};

export interface ToolOverrides {
  featuredIds: string[];
  hiddenIds: string[];
  betaIds: string[];
  disabledIds: string[];
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_TOOL_OVERRIDES: ToolOverrides = {
  featuredIds: [],
  hiddenIds: [],
  betaIds: [],
  disabledIds: [],
};

export type AuditAction =
  | "credits_adjusted"
  | "plan_updated"
  | "site_config_updated"
  | "tool_overrides_updated"
  | "request_status_updated"
  | "request_deleted"
  | "contact_deleted"
  | "upi_reviewed";

export type AuditTargetType =
  | "user"
  | "site_config"
  | "tool_catalog"
  | "tool_request"
  | "contact_message"
  | "upi_payment";

export interface AdminAuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  summary: string;
  createdAt: string;
}

export type PlanTier = "free" | "pro" | "business";
export type EntitlementStatus = "none" | "active" | "trialing" | "past_due" | "canceled" | "incomplete";

export interface AdminUserRow {
  uid: string;
  displayName: string;
  email: string;
  favoriteCount: number;
  plan: PlanTier;
  entitlementStatus: EntitlementStatus;
  creditBalance: number;
  totalCreditsEarned: number;
  aiMonthly: number;
  tokensMonthly: number;
  dailyOps: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminToolRequestRow {
  id: string;
  ownerId: string;
  toolName: string;
  category: string;
  description: string;
  reason?: string;
  email?: string;
  status: "pending" | "planned" | "completed" | "declined";
  createdAt: string;
  updatedAt: string;
}

export interface AdminContactMessageRow {
  id: string;
  ownerId: string;
  name: string;
  email: string;
  message: string;
  context?: string;
  createdAt: string;
}

export interface AdminOverviewStats {
  totalUsers: number;
  activePaidPlans: number;
  pendingUpiCount: number;
  pendingRequestCount: number;
  contactMessageCount: number;
  totalAiRunsMonth: number;
  totalTokensMonth: number;
  tierCounts: { free: number; pro: number; business: number };
  tierAiRuns: { free: number; pro: number; business: number };
  requestsByCategory: Array<{ category: string; count: number }>;
  requestsByStatus: Array<{ status: string; count: number }>;
  recentRequests: AdminToolRequestRow[];
  recentAudit: AdminAuditLogEntry[];
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

function toIso(ts: unknown): string {
  if (ts && typeof ts === "object" && "toDate" in ts && typeof (ts as Timestamp).toDate === "function") {
    return (ts as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function utcDayKeyNow(): string {
  return new Date().toISOString().slice(0, 10);
}

function utcMonthKeyNow(): string {
  return new Date().toISOString().slice(0, 7);
}

export function isSafeBannerHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  return /^https?:\/\/.+/.test(trimmed);
}

function sanitizeIdList(ids: string[]): string[] {
  const unique = new Set<string>();
  for (const id of ids) {
    const clean = id.trim().slice(0, 120);
    if (clean && VALID_ID_RE.test(clean)) {
      unique.add(clean);
      if (unique.size >= 120) break;
    }
  }
  return [...unique];
}

/* ------------------------------------------------------------------ */
/*  Admin Audit Log                                                    */
/* ------------------------------------------------------------------ */

export async function appendAdminAuditLog(
  actor: User,
  entry: {
    action: AuditAction;
    targetType: AuditTargetType;
    targetId: string;
    summary: string;
  },
): Promise<void> {
  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ref = doc(db, "adminAuditLogs", logId);
  await setDoc(ref, {
    actorUid: actor.uid,
    actorEmail: (actor.email ?? "admin@unknown").trim().slice(0, 254),
    action: entry.action,
    targetType: entry.targetType,
    targetId: sanitizeId(entry.targetId, 128),
    summary: entry.summary.trim().slice(0, 300) || entry.action,
    createdAt: serverTimestamp(),
  });
}

export async function listAdminAuditLogs(maxCount = 60): Promise<AdminAuditLogEntry[]> {
  const col = collection(db, "adminAuditLogs");
  const q = query(col, orderBy("createdAt", "desc"), limit(Math.min(100, Math.max(1, maxCount))));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      actorUid: typeof data.actorUid === "string" ? data.actorUid : "",
      actorEmail: typeof data.actorEmail === "string" ? data.actorEmail : "",
      action: (data.action as AuditAction) ?? "site_config_updated",
      targetType: (data.targetType as AuditTargetType) ?? "site_config",
      targetId: typeof data.targetId === "string" ? data.targetId : "",
      summary: typeof data.summary === "string" ? data.summary : "",
      createdAt: toIso(data.createdAt),
    };
  });
}

/* ------------------------------------------------------------------ */
/*  Public Site Config (/adminSettings/siteConfig)                     */
/* ------------------------------------------------------------------ */

function parseSiteConfig(d: Record<string, unknown> | undefined): SiteConfig {
  if (!d) return DEFAULT_SITE_CONFIG;
  const tone = d.bannerTone === "promo" || d.bannerTone === "warning" ? d.bannerTone : "info";
  const href = typeof d.bannerLinkHref === "string" && isSafeBannerHref(d.bannerLinkHref)
    ? d.bannerLinkHref
    : "";
  return {
    bannerEnabled: Boolean(d.bannerEnabled),
    bannerMessage: typeof d.bannerMessage === "string" ? d.bannerMessage : "",
    bannerTone: tone,
    bannerLinkLabel: typeof d.bannerLinkLabel === "string" ? d.bannerLinkLabel : "",
    bannerLinkHref: href,
    bannerDismissible: d.bannerDismissible !== false,
    maintenanceMode: Boolean(d.maintenanceMode),
    maintenanceMessage: typeof d.maintenanceMessage === "string" ? d.maintenanceMessage : "",
    aiToolsPaused: Boolean(d.aiToolsPaused),
    showAdSupportedNotice: d.showAdSupportedNotice !== false,
    updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : undefined,
    updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
  };
}

export async function getSiteConfig(): Promise<SiteConfig> {
  const ref = doc(db, "adminSettings", "siteConfig");
  const snap = await getDoc(ref);
  if (!snap.exists()) return DEFAULT_SITE_CONFIG;
  return parseSiteConfig(snap.data() as Record<string, unknown>);
}

/**
 * Subscribes to live admin updates pushed to `/adminSettings/siteConfig`.
 * Single compact document listener keeps Firestore quota usage minimal while
 * delivering real-time notification bar updates to every open tab.
 */
export function subscribeSiteConfig(
  onUpdate: (config: SiteConfig) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const ref = doc(db, "adminSettings", "siteConfig");
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_SITE_CONFIG);
        return;
      }
      onUpdate(parseSiteConfig(snap.data() as Record<string, unknown>));
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error("Could not subscribe to live site updates."));
    },
  );
}

export async function saveSiteConfig(actor: User, config: SiteConfig): Promise<void> {
  const safeHref = isSafeBannerHref(config.bannerLinkHref) ? config.bannerLinkHref.trim().slice(0, 240) : "";
  const ref = doc(db, "adminSettings", "siteConfig");
  await setDoc(ref, {
    bannerEnabled: Boolean(config.bannerEnabled),
    bannerMessage: config.bannerMessage.trim().slice(0, 220),
    bannerTone: config.bannerTone,
    bannerLinkLabel: config.bannerLinkLabel.trim().slice(0, 40),
    bannerLinkHref: safeHref,
    bannerDismissible: Boolean(config.bannerDismissible),
    maintenanceMode: Boolean(config.maintenanceMode),
    maintenanceMessage: config.maintenanceMessage.trim().slice(0, 240),
    aiToolsPaused: Boolean(config.aiToolsPaused),
    showAdSupportedNotice: Boolean(config.showAdSupportedNotice),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  await appendAdminAuditLog(actor, {
    action: "site_config_updated",
    targetType: "site_config",
    targetId: "siteConfig",
    summary: `Banner ${config.bannerEnabled ? "enabled" : "off"} · Maintenance ${config.maintenanceMode ? "on" : "off"} · AI ${config.aiToolsPaused ? "paused" : "active"}`,
  }).catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/*  Tool Catalog Overrides (/adminSettings/toolOverrides)              */
/* ------------------------------------------------------------------ */

export async function getToolOverrides(): Promise<ToolOverrides> {
  const ref = doc(db, "adminSettings", "toolOverrides");
  const snap = await getDoc(ref);
  if (!snap.exists()) return DEFAULT_TOOL_OVERRIDES;
  const d = snap.data();
  const pick = (v: unknown) =>
    Array.isArray(v) ? sanitizeIdList(v.filter((x): x is string => typeof x === "string")) : [];
  return {
    featuredIds: pick(d.featuredIds),
    hiddenIds: pick(d.hiddenIds),
    betaIds: pick(d.betaIds),
    disabledIds: pick(d.disabledIds),
    updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : undefined,
    updatedAt: d.updatedAt ? toIso(d.updatedAt) : undefined,
  };
}

export async function saveToolOverrides(actor: User, overrides: ToolOverrides): Promise<void> {
  const clean = {
    featuredIds: sanitizeIdList(overrides.featuredIds),
    hiddenIds: sanitizeIdList(overrides.hiddenIds),
    betaIds: sanitizeIdList(overrides.betaIds),
    disabledIds: sanitizeIdList(overrides.disabledIds),
  };
  await setDoc(doc(db, "adminSettings", "toolOverrides"), {
    ...clean,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  await appendAdminAuditLog(actor, {
    action: "tool_overrides_updated",
    targetType: "tool_catalog",
    targetId: "toolOverrides",
    summary: `Saved overrides: ${clean.featuredIds.length} featured, ${clean.hiddenIds.length} hidden, ${clean.betaIds.length} beta, ${clean.disabledIds.length} paused`,
  }).catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/*  Overview Analytics (bounded one-time reads, quota-efficient)       */
/* ------------------------------------------------------------------ */

export async function loadAdminOverviewStats(): Promise<AdminOverviewStats> {
  const currentMonth = utcMonthKeyNow();

  const [
    usersCountSnap,
    pendingUpiCountSnap,
    pendingReqCountSnap,
    contactCountSnap,
    entitlementsSnap,
    usageSnap,
    requestsSnap,
    auditSnap,
  ] = await Promise.all([
    getCountFromServer(collection(db, "users")).catch(() => null),
    getCountFromServer(query(collection(db, "upiPayments"), where("status", "==", "pending"))).catch(() => null),
    getCountFromServer(query(collection(db, "toolRequests"), where("status", "==", "pending"))).catch(() => null),
    getCountFromServer(collection(db, "contactMessages")).catch(() => null),
    getDocs(query(collectionGroup(db, "entitlements"), limit(200))).catch(() => null),
    getDocs(query(collectionGroup(db, "usage"), limit(200))).catch(() => null),
    getDocs(query(collection(db, "toolRequests"), orderBy("createdAt", "desc"), limit(50))).catch(() => null),
    listAdminAuditLogs(6).catch(() => []),
  ]);

  const userPlanMap = new Map<string, PlanTier>();
  const tierCounts = { free: 0, pro: 0, business: 0 };
  let activePaidPlans = 0;

  if (entitlementsSnap) {
    for (const d of entitlementsSnap.docs) {
      const data = d.data();
      const ownerId = typeof data.ownerId === "string" ? data.ownerId : "";
      const status = typeof data.status === "string" ? data.status : "none";
      const plan: PlanTier =
        (status === "active" || status === "trialing") &&
        (data.plan === "pro" || data.plan === "business")
          ? data.plan
          : "free";
      if (ownerId) userPlanMap.set(ownerId, plan);
      tierCounts[plan] += 1;
      if (plan !== "free") activePaidPlans += 1;
    }
  }

  const totalUsers = usersCountSnap?.data().count ?? 0;
  const accounted = tierCounts.free + tierCounts.pro + tierCounts.business;
  if (totalUsers > accounted) {
    tierCounts.free += totalUsers - accounted;
  }

  let totalAiRunsMonth = 0;
  let totalTokensMonth = 0;
  const tierAiRuns = { free: 0, pro: 0, business: 0 };

  if (usageSnap) {
    for (const d of usageSnap.docs) {
      const data = d.data();
      if (data.monthKey !== currentMonth) continue;
      const ownerId = typeof data.ownerId === "string" ? data.ownerId : "";
      const aiRuns = typeof data.aiMonthly === "number" ? data.aiMonthly : 0;
      const tokens = typeof data.tokensMonthly === "number" ? data.tokensMonthly : 0;
      const plan = userPlanMap.get(ownerId) ?? "free";
      totalAiRunsMonth += aiRuns;
      totalTokensMonth += tokens;
      tierAiRuns[plan] += aiRuns;
    }
  }

  const catMap = new Map<string, number>();
  const statusMap = new Map<string, number>();
  const recentRequests: AdminToolRequestRow[] = [];

  if (requestsSnap) {
    for (const d of requestsSnap.docs) {
      const data = d.data();
      const category = typeof data.category === "string" ? data.category : "other";
      const status =
        data.status === "planned" || data.status === "completed" || data.status === "declined"
          ? data.status
          : "pending";
      catMap.set(category, (catMap.get(category) ?? 0) + 1);
      statusMap.set(status, (statusMap.get(status) ?? 0) + 1);
      if (recentRequests.length < 5) {
        recentRequests.push({
          id: d.id,
          ownerId: typeof data.ownerId === "string" ? data.ownerId : "",
          toolName: typeof data.toolName === "string" ? data.toolName : "Untitled",
          category,
          description: typeof data.description === "string" ? data.description : "",
          reason: typeof data.reason === "string" ? data.reason : undefined,
          email: typeof data.email === "string" ? data.email : undefined,
          status,
          createdAt: toIso(data.createdAt),
          updatedAt: toIso(data.updatedAt),
        });
      }
    }
  }

  return {
    totalUsers,
    activePaidPlans,
    pendingUpiCount: pendingUpiCountSnap?.data().count ?? 0,
    pendingRequestCount: pendingReqCountSnap?.data().count ?? 0,
    contactMessageCount: contactCountSnap?.data().count ?? 0,
    totalAiRunsMonth,
    totalTokensMonth,
    tierCounts,
    tierAiRuns,
    requestsByCategory: [...catMap.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    requestsByStatus: ["pending", "planned", "completed", "declined"].map((status) => ({
      status,
      count: statusMap.get(status) ?? 0,
    })),
    recentRequests,
    recentAudit: auditSnap,
  };
}

/* ------------------------------------------------------------------ */
/*  Users & Credits Management Console                                 */
/* ------------------------------------------------------------------ */

export async function listAdminUsersPage(
  pageSize = 30,
  cursor?: QueryDocumentSnapshot | null,
): Promise<{ rows: AdminUserRow[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const col = collection(db, "users");
  const q = cursor
    ? query(col, orderBy(documentId()), startAfter(cursor), limit(pageSize + 1))
    : query(col, orderBy(documentId()), limit(pageSize + 1));

  const snap = await getDocs(q);
  const hasMore = snap.docs.length > pageSize;
  const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
  const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1]! : null;

  const rows = await Promise.all(
    pageDocs.map(async (userDoc): Promise<AdminUserRow> => {
      const data = userDoc.data();
      const uid = userDoc.id;

      const [entSnap, rewardSnap, usageSnap] = await Promise.all([
        getDoc(doc(db, "users", uid, "entitlements", "current")).catch(() => null),
        getDoc(doc(db, "users", uid, "adRewards", "current")).catch(() => null),
        getDoc(doc(db, "users", uid, "usage", "current")).catch(() => null),
      ]);

      const entData = entSnap?.exists() ? entSnap.data() : null;
      const rewardData = rewardSnap?.exists() ? rewardSnap.data() : null;
      const usageData = usageSnap?.exists() ? usageSnap.data() : null;

      const rawPlan = entData?.plan;
      const plan: PlanTier = rawPlan === "pro" || rawPlan === "business" ? rawPlan : "free";
      const rawStatus = entData?.status;
      const entitlementStatus: EntitlementStatus =
        rawStatus === "active" ||
        rawStatus === "trialing" ||
        rawStatus === "past_due" ||
        rawStatus === "canceled" ||
        rawStatus === "incomplete"
          ? rawStatus
          : "none";

      return {
        uid,
        displayName: typeof data.displayName === "string" && data.displayName.trim()
          ? data.displayName.trim()
          : "Unnamed user",
        email: typeof data.email === "string" ? data.email : "",
        favoriteCount: Array.isArray(data.favoriteIds) ? data.favoriteIds.length : 0,
        plan,
        entitlementStatus,
        creditBalance: typeof rewardData?.credits === "number" ? rewardData.credits : 0,
        totalCreditsEarned: typeof rewardData?.totalEarned === "number" ? rewardData.totalEarned : 0,
        aiMonthly:
          usageData && usageData.monthKey === utcMonthKeyNow() && typeof usageData.aiMonthly === "number"
            ? usageData.aiMonthly
            : 0,
        tokensMonthly:
          usageData && usageData.monthKey === utcMonthKeyNow() && typeof usageData.tokensMonthly === "number"
            ? usageData.tokensMonthly
            : 0,
        dailyOps:
          usageData && usageData.dayKey === utcDayKeyNow() && typeof usageData.dailyOps === "number"
            ? usageData.dailyOps
            : 0,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    }),
  );

  return { rows, lastDoc, hasMore };
}

export async function adminUpdateUserPlan(
  actor: User,
  targetUid: string,
  targetEmail: string,
  plan: PlanTier,
  status: EntitlementStatus,
): Promise<void> {
  const ref = doc(db, "users", targetUid, "entitlements", "current");
  await setDoc(ref, {
    ownerId: targetUid,
    plan,
    status: plan === "free" ? "none" : status,
    updatedAt: serverTimestamp(),
  });

  await appendAdminAuditLog(actor, {
    action: "plan_updated",
    targetType: "user",
    targetId: targetUid,
    summary: `Set ${targetEmail || targetUid} plan to ${plan.toUpperCase()} (${plan === "free" ? "none" : status})`,
  }).catch(() => undefined);
}

export async function adminAdjustUserCredits(
  actor: User,
  targetUid: string,
  targetEmail: string,
  delta: number,
  reason: string,
): Promise<{ credits: number; totalEarned: number }> {
  const safeDelta = Math.trunc(delta);
  if (!Number.isFinite(safeDelta) || safeDelta === 0) {
    throw new Error("Enter a non-zero integer credit adjustment.");
  }
  const ref = doc(db, "users", targetUid, "adRewards", "current");
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    const nextCredits = Math.max(0, Math.min(100000, safeDelta));
    await setDoc(ref, {
      ownerId: targetUid,
      credits: nextCredits,
      earnedToday: 0,
      totalEarned: nextCredits,
      dayKey: utcDayKeyNow(),
      lastClaimAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAdminAuditLog(actor, {
      action: "credits_adjusted",
      targetType: "user",
      targetId: targetUid,
      summary: `${safeDelta > 0 ? "+" : ""}${safeDelta} credits for ${targetEmail || targetUid} (balance: ${nextCredits}) — ${reason.trim().slice(0, 120)}`,
    }).catch(() => undefined);
    return { credits: nextCredits, totalEarned: nextCredits };
  }

  const data = snap.data();
  const currentCredits = typeof data.credits === "number" ? data.credits : 0;
  const currentEarned = typeof data.totalEarned === "number" ? data.totalEarned : 0;
  const nextCredits = Math.max(0, Math.min(100000, currentCredits + safeDelta));
  const nextEarned =
    safeDelta > 0 ? Math.min(100000, currentEarned + safeDelta) : currentEarned;

  await updateDoc(ref, {
    credits: nextCredits,
    totalEarned: nextEarned,
    updatedAt: serverTimestamp(),
  });

  await appendAdminAuditLog(actor, {
    action: "credits_adjusted",
    targetType: "user",
    targetId: targetUid,
    summary: `${safeDelta > 0 ? "+" : ""}${safeDelta} credits for ${targetEmail || targetUid} (${currentCredits} → ${nextCredits}) — ${reason.trim().slice(0, 120)}`,
  }).catch(() => undefined);

  return { credits: nextCredits, totalEarned: nextEarned };
}

/* ------------------------------------------------------------------ */
/*  Firestore Tool Requests & Contact Messages Inbox                   */
/* ------------------------------------------------------------------ */

export async function listFirestoreToolRequests(maxCount = 100): Promise<AdminToolRequestRow[]> {
  const q = query(
    collection(db, "toolRequests"),
    orderBy("createdAt", "desc"),
    limit(Math.min(200, Math.max(1, maxCount))),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ownerId: typeof data.ownerId === "string" ? data.ownerId : "",
      toolName: typeof data.toolName === "string" ? data.toolName : "Untitled",
      category: typeof data.category === "string" ? data.category : "other",
      description: typeof data.description === "string" ? data.description : "",
      reason: typeof data.reason === "string" ? data.reason : undefined,
      email: typeof data.email === "string" ? data.email : undefined,
      status:
        data.status === "planned" || data.status === "completed" || data.status === "declined"
          ? data.status
          : "pending",
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
    };
  });
}

export async function updateFirestoreToolRequestStatus(
  actor: User,
  requestId: string,
  toolName: string,
  status: AdminToolRequestRow["status"],
): Promise<void> {
  await updateDoc(doc(db, "toolRequests", requestId), {
    status,
    updatedAt: serverTimestamp(),
  });
  await appendAdminAuditLog(actor, {
    action: "request_status_updated",
    targetType: "tool_request",
    targetId: requestId,
    summary: `Marked "${toolName.slice(0, 80)}" as ${status}`,
  }).catch(() => undefined);
}

export async function deleteFirestoreToolRequest(
  actor: User,
  requestId: string,
  toolName: string,
): Promise<void> {
  await deleteDoc(doc(db, "toolRequests", requestId));
  await appendAdminAuditLog(actor, {
    action: "request_deleted",
    targetType: "tool_request",
    targetId: requestId,
    summary: `Deleted tool request "${toolName.slice(0, 80)}"`,
  }).catch(() => undefined);
}

export async function listFirestoreContactMessages(maxCount = 100): Promise<AdminContactMessageRow[]> {
  const q = query(
    collection(db, "contactMessages"),
    orderBy("createdAt", "desc"),
    limit(Math.min(200, Math.max(1, maxCount))),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ownerId: typeof data.ownerId === "string" ? data.ownerId : "",
      name: typeof data.name === "string" ? data.name : "Anonymous",
      email: typeof data.email === "string" ? data.email : "",
      message: typeof data.message === "string" ? data.message : "",
      context: typeof data.context === "string" ? data.context : undefined,
      createdAt: toIso(data.createdAt),
    };
  });
}

export async function deleteFirestoreContactMessage(
  actor: User,
  messageId: string,
  senderEmail: string,
): Promise<void> {
  await deleteDoc(doc(db, "contactMessages", messageId));
  await appendAdminAuditLog(actor, {
    action: "contact_deleted",
    targetType: "contact_message",
    targetId: messageId,
    summary: `Deleted contact message from ${senderEmail || "unknown"}`,
  }).catch(() => undefined);
}
