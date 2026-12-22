"use client";

import * as React from "react";
import {
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from "firebase/firestore";
import { BellRing, Check, CheckCircle2, Clock, Copy, LogIn, Mail, RefreshCw, Save, Send } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { db } from "@/lib/firebase/client";
import { getEntitlements, isPlanId, type PlanId } from "@/lib/billing/plans";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/tools/states";
import { formatDateTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

const ALERT_DOC_PATH = doc(db, "adminSettings", "creditAlerts");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AlertConfigState {
  enabled: boolean;
  recipientEmail: string;
  monthlyTokenThreshold: number;
  monthlyAiRunThreshold: number;
  quotaUtilizationPct: number;
  cooldownHours: number;
  notifyOnFreeTierSpike: boolean;
  notifyOnProTierSpike: boolean;
  notifyOnBusinessTierSpike: boolean;
  lastTriggeredAt: string | null;
  lastTriggeredReason: string | null;
  updatedAt: string | null;
}

interface LiveUsageEvaluation {
  monthKey: string;
  totalTokens: number;
  totalAiRuns: number;
  tiers: {
    plan: PlanId;
    tier: string;
    users: number;
    aiRuns: number;
    tokens: number;
    utilizationPct: number;
  }[];
  checkedAt: string;
}

const AUTO_CHECK_STORAGE_KEY = "balu.admin.alerts.autoCheck15m";
const AUTO_CHECK_INTERVAL_MS = 15 * 60 * 1000;

interface MailStatusResponse {
  ok: true;
  mailConfigured: boolean;
  cronConfigured?: boolean;
  lastCronAlertAt?: string | null;
  defaultRecipient: string;
}

const DEFAULT_CONFIG: AlertConfigState = {
  enabled: false,
  recipientEmail: "",
  monthlyTokenThreshold: 500_000,
  monthlyAiRunThreshold: 1_000,
  quotaUtilizationPct: 80,
  cooldownHours: 24,
  notifyOnFreeTierSpike: true,
  notifyOnProTierSpike: true,
  notifyOnBusinessTierSpike: true,
  lastTriggeredAt: null,
  lastTriggeredReason: null,
  updatedAt: null,
};

const TIER_META: Readonly<Record<PlanId, { label: string; color: string; field: keyof Pick<AlertConfigState, "notifyOnFreeTierSpike" | "notifyOnProTierSpike" | "notifyOnBusinessTierSpike"> }>> = {
  free: { label: "Free tier spikes", color: "#ef4444", field: "notifyOnFreeTierSpike" },
  pro: { label: "Pro tier spikes", color: "#3b82f6", field: "notifyOnProTierSpike" },
  business: { label: "Business tier spikes", color: "#10b981", field: "notifyOnBusinessTierSpike" },
};

function toIsoMaybe(value: unknown): string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as Timestamp).toDate === "function"
  ) {
    return (value as Timestamp).toDate().toISOString();
  }
  return null;
}

function clampInt(value: string, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function getPctTone(pct: number): { label: string; bar: string; badge: "success" | "warning" | "outline" } {
  if (pct >= 85) return { label: "Near cap", bar: "bg-red-500", badge: "warning" };
  if (pct >= 60) return { label: "Elevated", bar: "bg-amber-500", badge: "warning" };
  return { label: "Healthy", bar: "bg-emerald-500", badge: "success" };
}

export function CreditAlertsPanel() {
  const { user, authReady, signIn, signingIn } = useAuth();

  const [config, setConfig] = React.useState<AlertConfigState>(DEFAULT_CONFIG);
  const [hasSavedDoc, setHasSavedDoc] = React.useState(false);
  const [loadingConfig, setLoadingConfig] = React.useState(false);
  const [permissionDenied, setPermissionDenied] = React.useState(false);

  const [mailConfigured, setMailConfigured] = React.useState<boolean | null>(null);
  const [cronConfigured, setCronConfigured] = React.useState<boolean | null>(null);
  const [lastCronAlertAt, setLastCronAlertAt] = React.useState<string | null>(null);
  const [defaultRecipient, setDefaultRecipient] = React.useState("");
  const [autoCheckEnabled, setAutoCheckEnabled] = React.useState(false);
  const [copiedCurl, setCopiedCurl] = React.useState(false);

  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [checking, setChecking] = React.useState(false);

  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "warning" | "info";
    title: string;
    message: string;
  } | null>(null);
  const [liveSnapshot, setLiveSnapshot] = React.useState<LiveUsageEvaluation | null>(null);

  React.useEffect(() => {
    try {
      setAutoCheckEnabled(window.localStorage.getItem(AUTO_CHECK_STORAGE_KEY) === "1");
    } catch {
      // Ignore storage access errors in restricted browsers.
    }
  }, []);

  // Check Resend mail delivery and cron trigger readiness on mount (server env only).
  React.useEffect(() => {
    let active = true;
    fetch("/api/admin/alerts", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: MailStatusResponse | null) => {
        if (!active || !data?.ok) return;
        setMailConfigured(data.mailConfigured);
        setCronConfigured(typeof data.cronConfigured === "boolean" ? data.cronConfigured : false);
        setLastCronAlertAt(data.lastCronAlertAt ?? null);
        setDefaultRecipient(data.defaultRecipient);
        setConfig((prev) =>
          prev.recipientEmail ? prev : { ...prev, recipientEmail: data.defaultRecipient },
        );
      })
      .catch(() => {
        if (active) {
          setMailConfigured(false);
          setCronConfigured(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Load persisted threshold config from Firestore once admin signs in.
  const loadConfig = React.useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setPermissionDenied(false);
      return;
    }

    setLoadingConfig(true);
    setPermissionDenied(false);
    try {
      const snap = await getDoc(ALERT_DOC_PATH);
      if (snap.exists()) {
        const d = snap.data();
        setHasSavedDoc(true);
        setConfig({
          enabled: d.enabled === true,
          recipientEmail:
            typeof d.recipientEmail === "string"
              ? d.recipientEmail
              : user.email ?? defaultRecipient,
          monthlyTokenThreshold:
            typeof d.monthlyTokenThreshold === "number" ? d.monthlyTokenThreshold : 500_000,
          monthlyAiRunThreshold:
            typeof d.monthlyAiRunThreshold === "number" ? d.monthlyAiRunThreshold : 1_000,
          quotaUtilizationPct:
            typeof d.quotaUtilizationPct === "number" ? d.quotaUtilizationPct : 80,
          cooldownHours: typeof d.cooldownHours === "number" ? d.cooldownHours : 24,
          notifyOnFreeTierSpike: d.notifyOnFreeTierSpike !== false,
          notifyOnProTierSpike: d.notifyOnProTierSpike !== false,
          notifyOnBusinessTierSpike: d.notifyOnBusinessTierSpike !== false,
          lastTriggeredAt: toIsoMaybe(d.lastTriggeredAt),
          lastTriggeredReason:
            typeof d.lastTriggeredReason === "string" ? d.lastTriggeredReason : null,
          updatedAt: toIsoMaybe(d.updatedAt),
        });
      } else {
        setHasSavedDoc(false);
        setConfig((prev) => ({
          ...prev,
          recipientEmail: prev.recipientEmail || user.email || defaultRecipient,
        }));
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "permission-denied") {
        setPermissionDenied(true);
      } else {
        setFeedback({
          tone: "warning",
          title: "Could not load alert configuration",
          message: "Firestore did not return the saved alert settings. Try refreshing.",
        });
      }
    } finally {
      setLoadingConfig(false);
    }
  }, [authReady, user, defaultRecipient]);

  React.useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const validateEmail = (email: string): boolean => {
    const trimmed = email.trim();
    return trimmed.length >= 5 && trimmed.length <= 254 && EMAIL_RE.test(trimmed);
  };

  const buildPayload = (uid: string, extraReason?: string) => {
    const base: Record<string, unknown> = {
      enabled: config.enabled,
      recipientEmail: config.recipientEmail.trim(),
      monthlyTokenThreshold: clampInt(String(config.monthlyTokenThreshold), 1_000, 500_000_000, 500_000),
      monthlyAiRunThreshold: clampInt(String(config.monthlyAiRunThreshold), 10, 1_000_000, 1_000),
      quotaUtilizationPct: clampInt(String(config.quotaUtilizationPct), 10, 100, 80),
      cooldownHours: clampInt(String(config.cooldownHours), 1, 720, 24),
      notifyOnFreeTierSpike: config.notifyOnFreeTierSpike,
      notifyOnProTierSpike: config.notifyOnProTierSpike,
      notifyOnBusinessTierSpike: config.notifyOnBusinessTierSpike,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (extraReason) {
      base.lastTriggeredAt = serverTimestamp();
      base.lastTriggeredReason = extraReason.slice(0, 240);
    }
    return base;
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || !user.emailVerified || saving) return;

    if (!validateEmail(config.recipientEmail)) {
      setFeedback({
        tone: "warning",
        title: "Enter a valid recipient email",
        message: "Alert emails must be sent to a valid address such as admin@yourdomain.com.",
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload = buildPayload(user.uid);
      await setDoc(ALERT_DOC_PATH, payload, { merge: hasSavedDoc });
      setHasSavedDoc(true);
      setConfig((prev) => ({
        ...prev,
        recipientEmail: payload.recipientEmail as string,
        monthlyTokenThreshold: payload.monthlyTokenThreshold as number,
        monthlyAiRunThreshold: payload.monthlyAiRunThreshold as number,
        quotaUtilizationPct: payload.quotaUtilizationPct as number,
        cooldownHours: payload.cooldownHours as number,
        updatedAt: new Date().toISOString(),
      }));
      setFeedback({
        tone: "success",
        title: "Alert configuration saved",
        message: config.enabled
          ? `Thresholds saved to Firestore. Alerts will target ${payload.recipientEmail as string}.`
          : "Thresholds saved to Firestore (alerts are currently paused).",
      });
    } catch {
      setFeedback({
        tone: "warning",
        title: "Could not save configuration",
        message: "Verify you are signed in with your Firestore admin account and try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    if (testing) return;
    if (!validateEmail(config.recipientEmail)) {
      setFeedback({
        tone: "warning",
        title: "Enter a valid recipient email first",
        message: "Provide the destination email before sending a test alert.",
      });
      return;
    }

    setTesting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/alerts", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "fetch" },
        body: JSON.stringify({
          action: "test",
          config: {
            ...config,
            recipientEmail: config.recipientEmail.trim(),
          },
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mailConfigured?: boolean;
        outcome?: string;
        error?: { message?: string };
      } | null;

      if (!response.ok || !data?.ok) {
        setFeedback({
          tone: "warning",
          title: "Test alert failed",
          message: data?.error?.message ?? `Server returned HTTP ${response.status}.`,
        });
        return;
      }

      setMailConfigured(Boolean(data.mailConfigured));
      if (data.outcome === "sent") {
        setFeedback({
          tone: "success",
          title: "Test email sent",
          message: `Delivered via Resend to ${config.recipientEmail.trim()}.`,
        });
      } else if (data.outcome === "not-configured") {
        setFeedback({
          tone: "info",
          title: "Mail provider not configured yet",
          message:
            "Set RESEND_API_KEY and MAIL_FROM in your environment, then restart the server to send live alert emails.",
        });
      } else {
        setFeedback({
          tone: "warning",
          title: "Email provider rejected the test",
          message: "Check that RESEND_API_KEY is valid and MAIL_FROM is verified in Resend.",
        });
      }
    } catch {
      setFeedback({
        tone: "warning",
        title: "Could not reach alert service",
        message: "Check your connection and try again.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleCheckUsage = async () => {
    if (!user || !user.emailVerified || checking) return;
    if (!validateEmail(config.recipientEmail)) {
      setFeedback({
        tone: "warning",
        title: "Enter a valid recipient email first",
        message: "Provide a valid email before evaluating alert thresholds.",
      });
      return;
    }

    setChecking(true);
    setFeedback(null);
    try {
      const monthKey = new Date().toISOString().slice(0, 7);
      const [usageSnap, entSnap] = await Promise.all([
        getDocs(query(collectionGroup(db, "usage"), limit(100))),
        getDocs(query(collectionGroup(db, "entitlements"), limit(100))).catch(() => null),
      ]);

      const tierByOwner = new Map<string, PlanId>();
      if (entSnap) {
        for (const docSnap of entSnap.docs) {
          const d = docSnap.data();
          const ownerId = typeof d.ownerId === "string" ? d.ownerId : "";
          const rawPlan = typeof d.plan === "string" ? d.plan : "";
          const status = typeof d.status === "string" ? d.status : "";
          if (ownerId && isPlanId(rawPlan) && (status === "active" || status === "trialing")) {
            tierByOwner.set(ownerId, rawPlan);
          }
        }
      }

      const buckets: Record<PlanId, { plan: PlanId; tier: string; users: number; aiRuns: number; tokens: number; utilizationPct: number }> = {
        free: { plan: "free", tier: "Free", users: 0, aiRuns: 0, tokens: 0, utilizationPct: 0 },
        pro: { plan: "pro", tier: "Pro", users: 0, aiRuns: 0, tokens: 0, utilizationPct: 0 },
        business: { plan: "business", tier: "Business", users: 0, aiRuns: 0, tokens: 0, utilizationPct: 0 },
      };

      let totalTokens = 0;
      let totalAiRuns = 0;

      for (const docSnap of usageSnap.docs) {
        const d = docSnap.data();
        const ownerId = typeof d.ownerId === "string" ? d.ownerId : docSnap.id;
        const plan = tierByOwner.get(ownerId) ?? "free";
        buckets[plan].users += 1;
        if (d.monthKey === monthKey) {
          const runs = typeof d.aiMonthly === "number" ? d.aiMonthly : 0;
          const tokens = typeof d.tokensMonthly === "number" ? d.tokensMonthly : 0;
          buckets[plan].aiRuns += runs;
          buckets[plan].tokens += tokens;
          totalAiRuns += runs;
          totalTokens += tokens;
        }
      }

      const tiers = (["free", "pro", "business"] as PlanId[]).map((plan) => {
        const cap = buckets[plan].users * (getEntitlements(plan).limits.aiMonthly ?? 50);
        const utilizationPct =
          cap > 0 ? Math.min(100, Math.round((buckets[plan].aiRuns / cap) * 1000) / 10) : 0;
        return { ...buckets[plan], utilizationPct };
      });

      const snapshot: LiveUsageEvaluation = {
        monthKey,
        totalTokens,
        totalAiRuns,
        tiers,
        checkedAt: new Date().toISOString(),
      };
      setLiveSnapshot(snapshot);

      const response = await fetch("/api/admin/alerts", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "fetch" },
        body: JSON.stringify({
          action: "evaluate",
          config: { ...config, recipientEmail: config.recipientEmail.trim() },
          monthKey,
          totalTokens,
          totalAiRuns,
          tiers,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mailConfigured?: boolean;
        triggered?: boolean;
        skipped?: string;
        outcome?: string;
        reasons?: string[];
      } | null;

      if (!response.ok || !data?.ok) {
        setFeedback({
          tone: "warning",
          title: "Threshold evaluation failed",
          message: "Could not evaluate current consumption right now.",
        });
        return;
      }

      setMailConfigured(Boolean(data.mailConfigured));
      const reasons = data.reasons ?? [];

      if (data.triggered && data.outcome === "sent" && reasons.length > 0) {
        const reasonSummary = reasons.join(" | ").slice(0, 240);
        await setDoc(ALERT_DOC_PATH, buildPayload(user.uid, reasonSummary), { merge: true });
        setHasSavedDoc(true);
        setConfig((prev) => ({
          ...prev,
          lastTriggeredAt: new Date().toISOString(),
          lastTriggeredReason: reasonSummary,
        }));
        setFeedback({
          tone: "warning",
          title: "Threshold breached — alert email sent",
          message: reasons.join(" "),
        });
      } else if (data.skipped === "cooldown") {
        setFeedback({
          tone: "info",
          title: "Threshold breached (cooldown active)",
          message: `Suppressing duplicate emails for ${config.cooldownHours}h. ${reasons.join(" ")}`,
        });
      } else if (data.triggered && data.outcome === "not-configured") {
        setFeedback({
          tone: "warning",
          title: "Threshold breached — mail not configured",
          message: `${reasons.join(" ")} Add RESEND_API_KEY and MAIL_FROM to send alert emails.`,
        });
      } else if (data.skipped === "disabled") {
        setFeedback({
          tone: "info",
          title: "Alerts are currently paused",
          message:
            reasons.length > 0
              ? `Would trigger: ${reasons.join(" ")}`
              : "All current consumption totals are below your configured thresholds.",
        });
      } else {
        setFeedback({
          tone: "success",
          title: "All thresholds are within limits",
          message: `Checked ${usageSnap.size} user record(s) for ${monthKey}.`,
        });
      }
    } catch {
      setFeedback({
        tone: "warning",
        title: "Could not check Firestore usage",
        message: "Confirm your signed-in Google account has Firestore admin access.",
      });
    } finally {
      setChecking(false);
    }
  };

  const handleCheckUsageRef = React.useRef(handleCheckUsage);
  React.useEffect(() => {
    handleCheckUsageRef.current = handleCheckUsage;
  }, [handleCheckUsage]);

  const toggleAutoCheck = () => {
    setAutoCheckEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_CHECK_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  // Optional 15-minute live threshold auto-check while this admin tab is open and visible.
  React.useEffect(() => {
    if (!autoCheckEnabled || !user || !user.emailVerified || !config.enabled || permissionDenied) {
      return;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void handleCheckUsageRef.current();
    }, AUTO_CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoCheckEnabled, user, config.enabled, permissionDenied]);

  const cronCurlExample = React.useMemo(() => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://your-domain.example";
    return `curl -sS -X POST "${origin}/api/admin/alerts/cron" -H "Authorization: Bearer $CRON_SECRET"`;
  }, []);

  const handleCopyCron = async () => {
    try {
      await navigator.clipboard.writeText(cronCurlExample);
      setCopiedCurl(true);
      window.setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted iframe contexts.
    }
  };

  const tokenPct = liveSnapshot
    ? Math.min(100, Math.round((liveSnapshot.totalTokens / Math.max(1, config.monthlyTokenThreshold)) * 100))
    : 0;
  const runPct = liveSnapshot
    ? Math.min(100, Math.round((liveSnapshot.totalAiRuns / Math.max(1, config.monthlyAiRunThreshold)) * 100))
    : 0;

  return (
    <section id="credit-alerts" className="scroll-mt-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
            <BellRing className="size-4 text-brand-500" aria-hidden="true" />
            API credit &amp; token threshold alerts
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
            Receive an email when monthly token consumption, AI runs, or subscriber tier quotas
            cross your configured limits. Stored securely in Firestore for admins only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mailConfigured === null ? null : mailConfigured ? (
            <Badge tone="success">
              <Mail className="mr-1 size-3" aria-hidden="true" />
              Resend ready
            </Badge>
          ) : (
            <Badge tone="warning">Mail setup needed</Badge>
          )}
          <Badge tone={config.enabled ? "success" : "outline"}>
            {config.enabled ? "Alerts active" : "Paused"}
          </Badge>
        </div>
      </div>

      {!user ? (
        <div className="mt-4 flex flex-col gap-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-[var(--text-muted)]">
            Sign in with your verified Firebase admin Google account to edit and save threshold
            alert settings.
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={signingIn}
            onClick={() => void signIn()}
            className="shrink-0"
          >
            <LogIn className="size-3.5" aria-hidden="true" />
            Sign in with Google
          </Button>
        </div>
      ) : permissionDenied ? (
        <div className="mt-4">
          <Notice tone="warning" title="Admin account required">
            The signed-in account ({user.email ?? user.uid}) does not have admin permission in{" "}
            <code className="font-mono text-[12px]">firestore.rules</code> to manage{" "}
            <code className="font-mono text-[12px]">adminSettings/creditAlerts</code>.
          </Notice>
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="mt-4 space-y-5 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
        >
          {/* Master enable toggle */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--surface-line)] pb-4">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-[var(--text-ink)]">
                Enable email threshold alerts
              </p>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                When paused, thresholds stay saved without sending warning emails.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={config.enabled}
              aria-label="Enable email threshold alerts"
              onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
              disabled={loadingConfig}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                config.enabled
                  ? "border-brand-500 bg-brand-500"
                  : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]",
              )}
            >
              <span
                className={cn(
                  "pointer-events-none inline-block size-4 rounded-full bg-white shadow-sm transition-transform",
                  config.enabled ? "translate-x-6" : "translate-x-1",
                )}
              />
            </button>
          </div>

          {/* Recipient & thresholds */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field
                label="Alert recipient email"
                hint="Operator address that receives threshold breach warnings and test alerts."
              >
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    type="email"
                    required
                    value={config.recipientEmail}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, recipientEmail: e.target.value }))
                    }
                    placeholder="admin@yourdomain.com"
                    aria-describedby={describedBy}
                    disabled={loadingConfig}
                  />
                )}
              </Field>
            </div>

            <Field
              label="Monthly token threshold"
              hint="Alert when total UTC-month tokens reach this count (1,000 – 500M)."
            >
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  type="number"
                  min={1000}
                  max={500000000}
                  step={1000}
                  value={config.monthlyTokenThreshold}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      monthlyTokenThreshold: Number(e.target.value),
                    }))
                  }
                  aria-describedby={describedBy}
                  disabled={loadingConfig}
                  className="font-mono tabular-nums"
                />
              )}
            </Field>

            <Field
              label="Monthly AI run threshold"
              hint="Alert when total UTC-month AI calls reach this count (10 – 1M)."
            >
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  type="number"
                  min={10}
                  max={1000000}
                  step={10}
                  value={config.monthlyAiRunThreshold}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      monthlyAiRunThreshold: Number(e.target.value),
                    }))
                  }
                  aria-describedby={describedBy}
                  disabled={loadingConfig}
                  className="font-mono tabular-nums"
                />
              )}
            </Field>

            <Field
              label={`Tier quota alert (${config.quotaUtilizationPct}%)`}
              hint="Triggers when any watched tier reaches this share of its monthly AI quota."
            >
              {({ id, describedBy }) => (
                <div className="flex items-center gap-3 pt-1">
                  <input
                    id={id}
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={config.quotaUtilizationPct}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        quotaUtilizationPct: Number(e.target.value),
                      }))
                    }
                    aria-describedby={describedBy}
                    disabled={loadingConfig}
                    className="h-2 w-full cursor-pointer accent-brand-500"
                  />
                  <Badge tone={getPctTone(config.quotaUtilizationPct).badge} className="shrink-0 font-mono tabular-nums">
                    {config.quotaUtilizationPct}%
                  </Badge>
                </div>
              )}
            </Field>

            <Field
              label="Cooldown between emails (hours)"
              hint="Prevents duplicate alerts while usage remains above threshold (1 – 720h)."
            >
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  type="number"
                  min={1}
                  max={720}
                  step={1}
                  value={config.cooldownHours}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      cooldownHours: Number(e.target.value),
                    }))
                  }
                  aria-describedby={describedBy}
                  disabled={loadingConfig}
                  className="font-mono tabular-nums"
                />
              )}
            </Field>
          </div>

          {/* Watched subscriber tiers */}
          <div className="border-t border-[var(--surface-line)] pt-4">
            <p className="text-[12px] font-medium text-[var(--text-ink)]">
              Watched subscriber tiers
            </p>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Choose which tiers trigger quota utilization alerts when crossing{" "}
              {config.quotaUtilizationPct}%.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(["free", "pro", "business"] as PlanId[]).map((plan) => {
                const meta = TIER_META[plan];
                const checked = config[meta.field];
                return (
                  <button
                    key={plan}
                    type="button"
                    aria-pressed={checked}
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        [meta.field]: !prev[meta.field],
                      }))
                    }
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-[12px] font-medium transition-colors",
                      checked
                        ? "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] text-[var(--text-ink)]"
                        : "border-[var(--surface-line)] bg-transparent text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: meta.color,
                          opacity: checked ? 1 : 0.35,
                        }}
                      />
                      {meta.label}
                    </span>
                    <CheckCircle2
                      className={cn(
                        "size-3.5 shrink-0 transition-opacity",
                        checked ? "text-emerald-400 opacity-100" : "opacity-20",
                      )}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live evaluation progress bars */}
          {liveSnapshot ? (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 p-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--text-muted)]">Tokens ({liveSnapshot.monthKey})</span>
                  <span className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
                    {liveSnapshot.totalTokens.toLocaleString()} /{" "}
                    {config.monthlyTokenThreshold.toLocaleString()}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-line)]">
                  <div
                    className={cn("h-full rounded-full transition-all duration-300", getPctTone(tokenPct).bar)}
                    style={{ width: `${tokenPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--text-muted)]">AI runs ({liveSnapshot.monthKey})</span>
                  <span className="font-mono font-medium tabular-nums text-[var(--text-ink)]">
                    {liveSnapshot.totalAiRuns.toLocaleString()} /{" "}
                    {config.monthlyAiRunThreshold.toLocaleString()}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-line)]">
                  <div
                    className={cn("h-full rounded-full transition-all duration-300", getPctTone(runPct).bar)}
                    style={{ width: `${runPct}%` }}
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* Automated schedule */}
          <div className="space-y-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/45 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-ink)]">
                  <Clock className="size-3.5 text-brand-500" aria-hidden="true" />
                  Automated scheduled checks
                </p>
                <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                  Trigger threshold evaluation automatically from an external cron runner or while
                  this admin tab stays open.
                </p>
              </div>
              {cronConfigured === null ? null : cronConfigured ? (
                <Badge tone="success">CRON_SECRET ready</Badge>
              ) : (
                <Badge tone="outline">CRON_SECRET unset</Badge>
              )}
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[11px] text-[var(--text-ink)]">
                {cronCurlExample}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCron()}
                aria-label="Copy scheduled check curl command"
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--surface-line)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
              >
                {copiedCurl ? (
                  <>
                    <Check className="size-3 text-emerald-500" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex cursor-pointer items-center gap-2.5 text-[12px] text-[var(--text-ink)]">
                <input
                  type="checkbox"
                  checked={autoCheckEnabled}
                  onChange={toggleAutoCheck}
                  className="size-4 accent-brand-500"
                />
                <span>Auto-check Firestore usage every 15 min while this tab is open</span>
              </label>
              {lastCronAlertAt ? (
                <span className="text-[11px] text-[var(--text-muted)]">
                  Last scheduled email: {formatDateTime(new Date(lastCronAlertAt).getTime())}
                </span>
              ) : null}
            </div>
          </div>

          {feedback ? (
            <Notice tone={feedback.tone} title={feedback.title}>
              {feedback.message}
            </Notice>
          ) : null}

          {/* Action bar & metadata */}
          <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" size="sm" loading={saving} disabled={loadingConfig}>
                <Save className="size-3.5" aria-hidden="true" />
                Save settings
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={checking}
                onClick={() => void handleCheckUsage()}
              >
                <RefreshCw className={cn("size-3.5", checking && "animate-spin")} aria-hidden="true" />
                Check live usage
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={testing}
                onClick={() => void handleSendTest()}
              >
                <Send className="size-3.5" aria-hidden="true" />
                Send test email
              </Button>
            </div>

            <div className="text-[11px] text-[var(--text-muted)]">
              {config.lastTriggeredAt
                ? `Last alert: ${formatDateTime(new Date(config.lastTriggeredAt).getTime())}`
                : config.updatedAt
                  ? `Saved: ${formatDateTime(new Date(config.updatedAt).getTime())}`
                  : "Not saved yet"}
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
