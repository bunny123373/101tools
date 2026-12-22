import "server-only";

import { getEntitlements, type PlanId } from "./plans";
import type { BillingUsageSnapshot } from "./catalog";

export interface UsageRecord {
  dayKey: string;
  monthKey: string;
  dailyOps: number;
  aiMonthly: number;
  tokensMonthly?: number;
}

const usageStore = new Map<string, UsageRecord>();
const MAX_KEYS = 5_000;

export function getUtcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getUtcMonthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function nextUtcMidnightIso(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)).toISOString();
}

function nextUtcMonthIso(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0)).toISOString();
}

function getOrResetRecord(key: string, now = new Date()): UsageRecord {
  const dayKey = getUtcDayKey(now);
  const monthKey = getUtcMonthKey(now);
  const existing = usageStore.get(key);

  if (!existing) {
    if (usageStore.size >= MAX_KEYS) {
      const oldestKey = usageStore.keys().next().value;
      if (oldestKey) usageStore.delete(oldestKey);
    }
    const fresh: UsageRecord = { dayKey, monthKey, dailyOps: 0, aiMonthly: 0 };
    usageStore.set(key, fresh);
    return fresh;
  }

  if (existing.dayKey !== dayKey) {
    existing.dayKey = dayKey;
    existing.dailyOps = 0;
  }
  if (existing.monthKey !== monthKey) {
    existing.monthKey = monthKey;
    existing.aiMonthly = 0;
    existing.tokensMonthly = 0;
  }
  return existing;
}

export function syncUsageRecord(key: string, record: UsageRecord): void {
  const now = new Date();
  const dayKey = getUtcDayKey(now);
  const monthKey = getUtcMonthKey(now);
  const normalized: UsageRecord = {
    dayKey,
    monthKey,
    dailyOps: record.dayKey === dayKey ? Math.max(0, Math.floor(record.dailyOps)) : 0,
    aiMonthly: record.monthKey === monthKey ? Math.max(0, Math.floor(record.aiMonthly)) : 0,
    tokensMonthly: record.monthKey === monthKey ? Math.max(0, Math.floor(record.tokensMonthly ?? 0)) : 0,
  };
  if (!usageStore.has(key) && usageStore.size >= MAX_KEYS) {
    const oldestKey = usageStore.keys().next().value;
    if (oldestKey) usageStore.delete(oldestKey);
  }
  usageStore.set(key, normalized);
}

export function buildUsageSnapshot(record: UsageRecord, plan: PlanId, now = new Date()): BillingUsageSnapshot {
  const dayKey = getUtcDayKey(now);
  const monthKey = getUtcMonthKey(now);
  const entitlements = getEntitlements(plan);
  return {
    dailyOpsUsed: record.dayKey === dayKey ? Math.max(0, Math.floor(record.dailyOps)) : 0,
    dailyOpsLimit: entitlements.limits.dailyOps ?? 10,
    aiUsedThisMonth: record.monthKey === monthKey ? Math.max(0, Math.floor(record.aiMonthly)) : 0,
    aiLimit: entitlements.limits.aiMonthly ?? 50,
    dayResetAt: nextUtcMidnightIso(now),
    monthResetAt: nextUtcMonthIso(now),
  };
}

export function getUsageSnapshot(key: string, plan: PlanId): BillingUsageSnapshot {
  const now = new Date();
  const record = getOrResetRecord(key, now);
  return buildUsageSnapshot(record, plan, now);
}

export function recordAiUsage(key: string, tokensUsed = 0): void {
  const record = getOrResetRecord(key);
  record.aiMonthly += 1;
  const safeTokens = Number.isFinite(tokensUsed) && tokensUsed > 0 ? Math.min(100_000, Math.floor(tokensUsed)) : 0;
  if (safeTokens > 0) {
    record.tokensMonthly = (record.tokensMonthly ?? 0) + safeTokens;
  }
}

export function recordHeavyOpUsage(key: string): void {
  const record = getOrResetRecord(key);
  record.dailyOps += 1;
}

export type QuotaCheckResult =
  | { allowed: true; usedCredit: false; usage: BillingUsageSnapshot }
  | { allowed: true; usedCredit: true; usage: BillingUsageSnapshot }
  | { allowed: false; reason: "ai_limit"; usage: BillingUsageSnapshot };

export function evaluateAiQuotaFromUsage(
  usage: BillingUsageSnapshot,
  creditBalance: number,
): QuotaCheckResult {
  if (usage.aiUsedThisMonth < usage.aiLimit) {
    return { allowed: true, usedCredit: false, usage };
  }
  if (creditBalance > 0) {
    return { allowed: true, usedCredit: true, usage };
  }
  return { allowed: false, reason: "ai_limit", usage };
}

export function evaluateAiQuota(key: string, plan: PlanId, creditBalance: number): QuotaCheckResult {
  return evaluateAiQuotaFromUsage(getUsageSnapshot(key, plan), creditBalance);
}

export interface MonthlyPlatformUsageSummary {
  monthKey: string;
  activeUsers: number;
  totalAiRuns: number;
  totalTokens: number;
}

/**
 * Aggregates current UTC-month AI runs and tokens held in the server-side
 * usage store. Returns counts only — never user IDs or session keys.
 */
export function getMonthlyPlatformUsageSummary(now = new Date()): MonthlyPlatformUsageSummary {
  const monthKey = getUtcMonthKey(now);
  let activeUsers = 0;
  let totalAiRuns = 0;
  let totalTokens = 0;

  for (const record of usageStore.values()) {
    if (record.monthKey !== monthKey) continue;
    activeUsers += 1;
    totalAiRuns += Math.max(0, Math.floor(record.aiMonthly));
    totalTokens += Math.max(0, Math.floor(record.tokensMonthly ?? 0));
  }

  return { monthKey, activeUsers, totalAiRuns, totalTokens };
}
