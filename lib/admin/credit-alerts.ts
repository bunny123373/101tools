import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const tierSnapshotSchema = z.object({
  plan: z.enum(["free", "pro", "business"]),
  tier: z.string().min(1).max(40),
  users: z.number().int().min(0).max(1_000_000),
  aiRuns: z.number().int().min(0).max(100_000_000),
  tokens: z.number().int().min(0).max(10_000_000_000),
  utilizationPct: z.number().min(0).max(100),
});

export type TierSnapshot = z.infer<typeof tierSnapshotSchema>;

export const alertConfigSchema = z.object({
  enabled: z.boolean(),
  recipientEmail: z.string().trim().email().max(254),
  monthlyTokenThreshold: z.number().int().min(1_000).max(500_000_000),
  monthlyAiRunThreshold: z.number().int().min(10).max(1_000_000),
  quotaUtilizationPct: z.number().int().min(10).max(100),
  cooldownHours: z.number().int().min(1).max(720),
  notifyOnFreeTierSpike: z.boolean(),
  notifyOnProTierSpike: z.boolean(),
  notifyOnBusinessTierSpike: z.boolean(),
  lastTriggeredAt: z.string().datetime().nullable().optional(),
});

export type AlertConfigInput = z.infer<typeof alertConfigSchema>;

export const cronAlertBodySchema = z
  .object({
    dryRun: z.boolean().optional(),
    config: alertConfigSchema.optional(),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    totalTokens: z.number().int().min(0).max(10_000_000_000).optional(),
    totalAiRuns: z.number().int().min(0).max(100_000_000).optional(),
    tiers: z.array(tierSnapshotSchema).max(6).optional(),
  })
  .optional();

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const globalForCronAlerts = globalThis as typeof globalThis & {
  __baluLastCronAlertAt?: string | null;
};

function readEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  if (!raw) return fallback;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/** Checks whether `CRON_SECRET` is configured (presence only). */
export function isCronSecretConfigured(): boolean {
  return readEnv("CRON_SECRET").length >= 16;
}

/**
 * Verifies a scheduled trigger request against `CRON_SECRET` in constant time.
 * Accepts `Authorization: Bearer <secret>` or `x-cron-secret: <secret>`.
 */
export function verifyCronSecretHeader(request: Request): boolean {
  const expected = readEnv("CRON_SECRET");
  if (expected.length < 16) return false;

  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  const header = request.headers.get("x-cron-secret")?.trim() ?? "";

  return [bearer, header].some((candidate) => candidate.length > 0 && safeEqual(candidate, expected));
}

/** Builds server-side alert thresholds from environment variables. */
export function readAlertConfigFromEnv(defaultRecipient: string): AlertConfigInput {
  const envEmail = readEnv("ALERT_RECIPIENT_EMAIL");
  const recipientEmail =
    envEmail && envEmail.length <= 254 && SIMPLE_EMAIL_RE.test(envEmail)
      ? envEmail
      : defaultRecipient;

  const enabledEnv = readEnv("ALERT_EMAIL_ENABLED").toLowerCase();
  const enabled = enabledEnv ? enabledEnv === "true" || enabledEnv === "1" : true;

  return {
    enabled,
    recipientEmail,
    monthlyTokenThreshold: clampInt(readEnv("ALERT_MONTHLY_TOKEN_THRESHOLD"), 1_000, 500_000_000, 500_000),
    monthlyAiRunThreshold: clampInt(readEnv("ALERT_MONTHLY_AI_RUN_THRESHOLD"), 10, 1_000_000, 1_000),
    quotaUtilizationPct: clampInt(readEnv("ALERT_QUOTA_UTILIZATION_PCT"), 10, 100, 80),
    cooldownHours: clampInt(readEnv("ALERT_COOLDOWN_HOURS"), 1, 720, 24),
    notifyOnFreeTierSpike: true,
    notifyOnProTierSpike: true,
    notifyOnBusinessTierSpike: true,
    lastTriggeredAt: getLastCronAlertAt(),
  };
}

export function evaluateCreditThresholds(input: {
  config: AlertConfigInput;
  totalTokens: number;
  totalAiRuns: number;
  tiers?: readonly TierSnapshot[];
}): { reasons: string[]; breached: boolean } {
  const { config, totalTokens, totalAiRuns, tiers = [] } = input;
  const reasons: string[] = [];

  if (totalTokens >= config.monthlyTokenThreshold) {
    reasons.push(
      `Monthly token usage (${totalTokens.toLocaleString()}) reached threshold (${config.monthlyTokenThreshold.toLocaleString()}).`,
    );
  }

  if (totalAiRuns >= config.monthlyAiRunThreshold) {
    reasons.push(
      `Monthly AI runs (${totalAiRuns.toLocaleString()}) reached threshold (${config.monthlyAiRunThreshold.toLocaleString()}).`,
    );
  }

  const watchedTierMap: Record<"free" | "pro" | "business", boolean> = {
    free: config.notifyOnFreeTierSpike,
    pro: config.notifyOnProTierSpike,
    business: config.notifyOnBusinessTierSpike,
  };

  for (const tier of tiers) {
    if (watchedTierMap[tier.plan] && tier.users > 0 && tier.utilizationPct >= config.quotaUtilizationPct) {
      reasons.push(
        `${tier.tier} tier AI quota reached ${tier.utilizationPct.toFixed(1)}% (threshold ${config.quotaUtilizationPct}%).`,
      );
    }
  }

  return { reasons, breached: reasons.length > 0 };
}

export function isCooldownActive(
  lastTriggeredAt: string | null | undefined,
  cooldownHours: number,
  nowMs = Date.now(),
): boolean {
  if (!lastTriggeredAt) return false;
  const lastMs = new Date(lastTriggeredAt).getTime();
  if (!Number.isFinite(lastMs)) return false;
  const elapsedMs = nowMs - lastMs;
  const cooldownMs = cooldownHours * 60 * 60 * 1000;
  return elapsedMs >= 0 && elapsedMs < cooldownMs;
}

export function getLastCronAlertAt(): string | null {
  return globalForCronAlerts.__baluLastCronAlertAt ?? null;
}

export function recordCronAlertSent(iso = new Date().toISOString()): void {
  globalForCronAlerts.__baluLastCronAlertAt = iso;
}
