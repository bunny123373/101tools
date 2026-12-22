import "server-only";

import firebaseConfig from "@/firebase-applet-config.json";
import {
  isBillingCurrency,
  isBillingInterval,
  type BillingCurrency,
  type BillingInterval,
  type BillingSnapshot,
} from "./catalog";
import { isPlanId, type PlanId } from "./plans";
import { isValidUpiQrDataUrl, isValidUpiVpa } from "./upi-direct";
import type { VerifiedFirebaseUser } from "./auth";

const REQUEST_TIMEOUT_MS = 4_500;
const UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirestoreTarget {
  projectId: string;
  databaseId: string;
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

export interface EnvDirectUpiConfig {
  enabled: boolean;
  vpa: string;
  payeeName: string;
}

/** Optional environment-variable fallback when adminSettings/upiConfig is unset. */
export function getEnvDirectUpiConfig(): EnvDirectUpiConfig | null {
  const vpa = process.env.UPI_VPA?.trim() ?? "";
  if (!isValidUpiVpa(vpa)) return null;
  const payeeName = process.env.UPI_PAYEE_NAME?.trim() || "Balu Tools";
  return { enabled: true, vpa, payeeName };
}

export interface PersistedUpiOverlay {
  directUpiConfigured: boolean;
  plan: PlanId;
  status: BillingSnapshot["status"];
  interval: BillingInterval | null;
  currency: BillingCurrency | null;
  currentPeriodEnd: string | null;
  approvedCredits: number;
}

const EMPTY_OVERLAY: PersistedUpiOverlay = {
  directUpiConfigured: false,
  plan: "free",
  status: "none",
  interval: null,
  currency: null,
  currentPeriodEnd: null,
  approvedCredits: 0,
};

interface EntitlementRestDoc {
  fields?: {
    ownerId?: { stringValue?: string };
    plan?: { stringValue?: string };
    status?: { stringValue?: string };
    interval?: { stringValue?: string };
    currency?: { stringValue?: string };
    currentPeriodEnd?: { stringValue?: string };
  };
}

interface RunQueryRow {
  document?: {
    fields?: {
      kind?: { stringValue?: string };
      status?: { stringValue?: string };
      credits?: { integerValue?: string; doubleValue?: number };
    };
  };
}

interface UpiConfigRestDoc {
  fields?: {
    enabled?: { booleanValue?: boolean };
    vpa?: { stringValue?: string };
    qrImageDataUrl?: { stringValue?: string };
  };
}

/**
 * Reads persisted admin-approved entitlements and approved Direct UPI credit
 * packs from Firestore using the caller's own Firebase ID token (enforced
 * strictly by `firestore.rules`, zero IAM or Admin SDK required).
 */
export async function getPersistedUpiOverlay(
  user: VerifiedFirebaseUser | null,
  idToken?: string | null,
): Promise<PersistedUpiOverlay> {
  const envConfigured = Boolean(getEnvDirectUpiConfig());
  const target = getFirestoreTarget();
  if (!user || !user.emailVerified || !idToken || !target || !UID_RE.test(user.uid)) {
    return { ...EMPTY_OVERLAY, directUpiConfigured: envConfigured };
  }

  const baseDocs =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}` +
    `/databases/${encodeURIComponent(target.databaseId)}/documents`;
  const authHeaders = { Authorization: `Bearer ${idToken}` };

  const [entResult, creditsResult, configResult] = await Promise.allSettled([
    fetchWithTimeout(`${baseDocs}/users/${encodeURIComponent(user.uid)}/entitlements/current`, {
      method: "GET",
      headers: authHeaders,
    }),
    fetchWithTimeout(`${baseDocs}:runQuery`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "upiPayments" }],
          where: {
            compositeFilter: {
              op: "AND",
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: "ownerId" },
                    op: "EQUAL",
                    value: { stringValue: user.uid },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: "status" },
                    op: "EQUAL",
                    value: { stringValue: "approved" },
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: "kind" },
                    op: "EQUAL",
                    value: { stringValue: "credits" },
                  },
                },
              ],
            },
          },
          limit: 100,
        },
      }),
    }),
    fetchWithTimeout(`${baseDocs}/adminSettings/upiConfig`, {
      method: "GET",
      headers: authHeaders,
    }),
  ]);

  let directUpiConfigured = envConfigured;
  if (configResult.status === "fulfilled" && configResult.value.ok) {
    const cfg = (await configResult.value.json().catch(() => null)) as UpiConfigRestDoc | null;
    const enabled = cfg?.fields?.enabled?.booleanValue === true;
    const vpa = cfg?.fields?.vpa?.stringValue ?? "";
    const qr = cfg?.fields?.qrImageDataUrl?.stringValue ?? "";
    if (enabled && (isValidUpiVpa(vpa) || isValidUpiQrDataUrl(qr))) {
      directUpiConfigured = true;
    }
  }

  let plan: PlanId = "free";
  let status: BillingSnapshot["status"] = "none";
  let interval: BillingInterval | null = null;
  let currency: BillingCurrency | null = null;
  let currentPeriodEnd: string | null = null;

  if (entResult.status === "fulfilled" && entResult.value.ok) {
    const ent = (await entResult.value.json().catch(() => null)) as EntitlementRestDoc | null;
    const rawPlan = ent?.fields?.plan?.stringValue;
    const rawStatus = ent?.fields?.status?.stringValue;
    const rawPeriodEnd = ent?.fields?.currentPeriodEnd?.stringValue ?? null;
    const notExpired = !rawPeriodEnd || Number.isNaN(Date.parse(rawPeriodEnd)) || Date.parse(rawPeriodEnd) > Date.now();
    const rawInterval = ent?.fields?.interval?.stringValue;
    const rawCurrency = ent?.fields?.currency?.stringValue;
    if (
      ent?.fields?.ownerId?.stringValue === user.uid &&
      typeof rawPlan === "string" &&
      isPlanId(rawPlan) &&
      (rawStatus === "active" || rawStatus === "trialing") &&
      notExpired
    ) {
      plan = rawPlan;
      status = rawStatus;
      interval = isBillingInterval(rawInterval) ? rawInterval : null;
      currency = isBillingCurrency(rawCurrency) ? rawCurrency : null;
      currentPeriodEnd = rawPeriodEnd;
    }
  }

  let approvedCredits = 0;
  if (creditsResult.status === "fulfilled" && creditsResult.value.ok) {
    const rows = (await creditsResult.value.json().catch(() => null)) as RunQueryRow[] | null;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row.document?.fields?.status?.stringValue === "approved" && row.document.fields.kind?.stringValue === "credits") {
          approvedCredits += parseIntField(row.document.fields.credits);
        }
      }
    }
  }

  return {
    directUpiConfigured,
    plan,
    status,
    interval,
    currency,
    currentPeriodEnd,
    approvedCredits,
  };
}
