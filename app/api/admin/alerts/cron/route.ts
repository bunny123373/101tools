import { NextResponse } from "next/server";
import { getAdminMode, isAdminRequest, isSameOriginRequest } from "@/lib/admin/auth";
import {
  cronAlertBodySchema,
  evaluateCreditThresholds,
  getLastCronAlertAt,
  isCooldownActive,
  isCronSecretConfigured,
  readAlertConfigFromEnv,
  recordCronAlertSent,
  verifyCronSecretHeader,
} from "@/lib/admin/credit-alerts";
import { rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { getMonthlyPlatformUsageSummary } from "@/lib/billing/usage";
import {
  creditAlertMessage,
  getDefaultMailRecipient,
  isMailConfigured,
  sendMail,
} from "@/lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;
const MAX_BODY_BYTES = 16 * 1024;

function isDryRunQuery(request: Request): boolean {
  try {
    const val = new URL(request.url).searchParams.get("dryRun");
    return val === "1" || val === "true";
  } catch {
    return false;
  }
}

async function runScheduledEvaluation(
  request: Request,
  rawBody: unknown,
  dryRunFlag: boolean,
): Promise<NextResponse> {
  const parsed = cronAlertBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: "Invalid alert check payload." } },
      { status: 400, headers: NO_STORE },
    );
  }

  const payload = parsed.data;
  const dryRun = dryRunFlag || payload?.dryRun === true;
  const mailConfigured = isMailConfigured();
  const cronConfigured = isCronSecretConfigured();
  const checkedAt = new Date().toISOString();

  const summary = getMonthlyPlatformUsageSummary();
  const hasSnapshot =
    typeof payload?.totalTokens === "number" || typeof payload?.totalAiRuns === "number";

  const source: "payload" | "server-memory" = hasSnapshot ? "payload" : "server-memory";
  const monthKey = payload?.monthKey ?? summary.monthKey;
  const totalTokens = payload?.totalTokens ?? summary.totalTokens;
  const totalAiRuns = payload?.totalAiRuns ?? summary.totalAiRuns;
  const tiers = payload?.tiers ?? [];

  const config = payload?.config ?? readAlertConfigFromEnv(getDefaultMailRecipient());
  const effectiveLastTriggeredAt = payload?.config?.lastTriggeredAt ?? getLastCronAlertAt();

  const { reasons, breached } = evaluateCreditThresholds({
    config,
    totalTokens,
    totalAiRuns,
    tiers,
  });

  const base = {
    ok: true,
    mailConfigured,
    cronConfigured,
    source,
    dryRun,
    monthKey,
    totalTokens,
    totalAiRuns,
    activeUsers: summary.activeUsers,
    checkedAt,
  };

  if (!config.enabled) {
    return NextResponse.json(
      { ...base, triggered: false, skipped: "disabled", outcome: "not-sent", reasons },
      { headers: NO_STORE },
    );
  }

  if (!breached) {
    return NextResponse.json(
      { ...base, triggered: false, skipped: "below-threshold", outcome: "not-sent", reasons: [] },
      { headers: NO_STORE },
    );
  }

  if (isCooldownActive(effectiveLastTriggeredAt, config.cooldownHours)) {
    return NextResponse.json(
      { ...base, triggered: true, skipped: "cooldown", outcome: "not-sent", reasons },
      { headers: NO_STORE },
    );
  }

  if (dryRun) {
    return NextResponse.json(
      { ...base, triggered: true, skipped: "dry-run", outcome: "not-sent", reasons },
      { headers: NO_STORE },
    );
  }

  const message = creditAlertMessage({
    kind: "threshold",
    monthKey,
    reasons,
    totalTokens,
    monthlyTokenThreshold: config.monthlyTokenThreshold,
    totalAiRuns,
    monthlyAiRunThreshold: config.monthlyAiRunThreshold,
    quotaUtilizationPct: config.quotaUtilizationPct,
    tiers,
  });

  const outcome = await sendMail({ ...message, to: config.recipientEmail });
  if (outcome === "sent") {
    recordCronAlertSent(checkedAt);
  }

  return NextResponse.json(
    { ...base, triggered: true, outcome, reasons },
    { headers: NO_STORE },
  );
}

/**
 * GET /api/admin/alerts/cron — scheduler entry point (Vercel Cron, GitHub Actions, etc.).
 * Requires `Authorization: Bearer $CRON_SECRET` or `x-cron-secret: $CRON_SECRET`.
 * Cookie auth is intentionally not accepted on GET to prevent cross-site triggers.
 */
export async function GET(request: Request) {
  if (!isCronSecretConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "not_configured",
          message: "Set CRON_SECRET (at least 16 characters) to enable automated alert checks.",
        },
      },
      { status: 503, headers: NO_STORE },
    );
  }

  const limit = rateLimit(request, { bucket: "admin-alerts-cron", limit: 12, windowMs: 60_000 });
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: { code: "rate_limited", message: "Too many scheduled checks." } },
      { status: 429, headers: { ...NO_STORE, ...rateLimitHeaders(limit) } },
    );
  }

  if (!verifyCronSecretHeader(request)) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthorized", message: "Invalid or missing cron secret." } },
      { status: 401, headers: NO_STORE },
    );
  }

  return runScheduledEvaluation(request, undefined, isDryRunQuery(request));
}

/**
 * POST /api/admin/alerts/cron — automated or manual scheduled alert evaluation.
 * Accepts either `CRON_SECRET` header (`Authorization: Bearer` / `x-cron-secret`)
 * for external schedulers, or a same-origin admin session for dashboard dry-runs.
 */
export async function POST(request: Request) {
  const cronConfigured = isCronSecretConfigured();
  const adminConfigured = getAdminMode() !== "disabled";

  if (!cronConfigured && !adminConfigured) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "not_configured",
          message: "Set CRON_SECRET (min 16 chars) or ADMIN_PASSWORD to enable scheduled checks.",
        },
      },
      { status: 503, headers: NO_STORE },
    );
  }

  const limit = rateLimit(request, { bucket: "admin-alerts-cron", limit: 12, windowMs: 60_000 });
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: { code: "rate_limited", message: "Too many scheduled checks." } },
      { status: 429, headers: { ...NO_STORE, ...rateLimitHeaders(limit) } },
    );
  }

  const hasValidCron = verifyCronSecretHeader(request);
  if (!hasValidCron) {
    if (!isSameOriginRequest(request)) {
      return NextResponse.json(
        { ok: false, error: { code: "forbidden", message: "Cross-origin requests are not allowed." } },
        { status: 403, headers: NO_STORE },
      );
    }
    if (!(await isAdminRequest(request))) {
      return NextResponse.json(
        { ok: false, error: { code: "unauthorized", message: "Invalid or missing cron secret." } },
        { status: 401, headers: NO_STORE },
      );
    }
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, error: { code: "payload_too_large", message: "Request body is too large." } },
      { status: 413, headers: NO_STORE },
    );
  }

  let rawBody: unknown = undefined;
  const rawText = await request.text();
  if (rawText.length > MAX_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, error: { code: "payload_too_large", message: "Request body is too large." } },
      { status: 413, headers: NO_STORE },
    );
  }
  if (rawText.trim().length > 0) {
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { ok: false, error: { code: "bad_request", message: "Body must be valid JSON." } },
        { status: 400, headers: NO_STORE },
      );
    }
  }

  return runScheduledEvaluation(request, rawBody, isDryRunQuery(request));
}
