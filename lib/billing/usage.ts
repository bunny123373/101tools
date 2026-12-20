import "server-only";

import { getEntitlements, type PlanId } from "./plans";
import type { BillingUsageSnapshot } from "./catalog";

interface UsageRecord {
  dayKey: string;
  monthKey: string;
  dailyOps: number;
  aiMonthly: number;
}

const usageStore = new Map<string, UsageRecord>();
const MAX_KEYS = 5_000;

function getUtcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function getUtcMonthKey(now = new Date()): string {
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
  }
  return existing;
}

export function getUsageSnapshot(key: string, plan: PlanId): BillingUsageSnapshot {
  const now = new Date();
  const record = getOrResetRecord(key, now);
  const entitlements = getEntitlements(plan);
  return {
    dailyOpsUsed: record.dailyOps,
    dailyOpsLimit: entitlements.limits.dailyOps ?? 10,
    aiUsedThisMonth: record.aiMonthly,
    aiLimit: entitlements.limits.aiMonthly ?? 50,
    dayResetAt: nextUtcMidnightIso(now),
    monthResetAt: nextUtcMonthIso(now),
  };
}

export function recordAiUsage(key: string): void {
  const record = getOrResetRecord(key);
  record.aiMonthly += 1;
}

export function recordHeavyOpUsage(key: string): void {
  const record = getOrResetRecord(key);
  record.dailyOps += 1;
}

export type QuotaCheckResult =
  | { allowed: true; usedCredit: false; usage: BillingUsageSnapshot }
  | { allowed: true; usedCredit: true; usage: BillingUsageSnapshot }
  | { allowed: false; reason: "ai_limit"; usage: BillingUsageSnapshot };

export function evaluateAiQuota(key: string, plan: PlanId, creditBalance: number): QuotaCheckResult {
  const usage = getUsageSnapshot(key, plan);
  if (usage.aiUsedThisMonth < usage.aiLimit) {
    return { allowed: true, usedCredit: false, usage };
  }
  if (creditBalance > 0) {
    return { allowed: true, usedCredit: true, usage };
  }
  return { allowed: false, reason: "ai_limit", usage };
}
