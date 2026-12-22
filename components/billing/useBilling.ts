"use client";

import * as React from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  CURRENCY_STORAGE_KEY,
  detectDefaultCurrency,
  type BillingCurrency,
  type BillingSnapshot,
} from "@/lib/billing/catalog";

const BILLING_REFRESH_EVENT = "balu:billing-refresh";
const SNAPSHOT_CACHE_TTL_MS = 4_000;

interface SharedCacheEntry {
  uid: string | null;
  snapshot: BillingSnapshot;
  fetchedAt: number;
}

let sharedCache: SharedCacheEntry | null = null;
let inFlightRequest: { uid: string | null; promise: Promise<BillingSnapshot | null> } | null = null;

/**
 * Notifies every mounted `useBilling` consumer (AI usage strips, Dashboard
 * Billing tab) to refetch `/api/billing/status` after an AI run or purchase.
 */
export function emitBillingRefresh(): void {
  sharedCache = null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(BILLING_REFRESH_EVENT));
  }
}

export interface UseBillingResult {
  snapshot: BillingSnapshot | null;
  loading: boolean;
  error: string | null;
  currency: BillingCurrency;
  setCurrency: (next: BillingCurrency) => void;
  refresh: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

export function isTrustedStripeRedirect(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin === window.location.origin) return true;
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname === "checkout.stripe.com" ||
        parsed.hostname === "billing.stripe.com" ||
        parsed.hostname.endsWith(".stripe.com"))
    );
  } catch {
    return false;
  }
}

async function fetchBillingSnapshotShared(
  uid: string | null,
  getToken: () => Promise<string | null>,
  force: boolean,
): Promise<{ snapshot: BillingSnapshot | null; error: string | null }> {
  const now = Date.now();
  if (
    !force &&
    sharedCache &&
    sharedCache.uid === uid &&
    now - sharedCache.fetchedAt < SNAPSHOT_CACHE_TTL_MS
  ) {
    return { snapshot: sharedCache.snapshot, error: null };
  }

  if (!force && inFlightRequest && inFlightRequest.uid === uid) {
    const snap = await inFlightRequest.promise;
    return { snapshot: snap, error: null };
  }

  let fetchError: string | null = null;
  const promise = (async (): Promise<BillingSnapshot | null> => {
    try {
      const headers = new Headers();
      if (uid) {
        const token = await getToken();
        if (token) {
          headers.set("Authorization", `Bearer ${token}`);
        }
      }
      const response = await fetch("/api/billing/status", {
        method: "GET",
        headers,
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | ({ ok: true } & BillingSnapshot)
        | { ok: false; error?: { message?: string } }
        | null;

      if (!response.ok || !data || !data.ok) {
        fetchError =
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not load billing status (HTTP ${response.status}).`;
        return null;
      }

      const next: BillingSnapshot = {
        configured: data.configured,
        stripeConfigured: data.stripeConfigured,
        razorpayConfigured: data.razorpayConfigured,
        directUpiConfigured: data.directUpiConfigured,
        authenticated: data.authenticated,
        plan: data.plan,
        status: data.status,
        interval: data.interval,
        currency: data.currency,
        currentPeriodEnd: data.currentPeriodEnd,
        cancelAtPeriodEnd: data.cancelAtPeriodEnd,
        creditBalance: data.creditBalance,
        hasPortalAccess: data.hasPortalAccess,
        usage: data.usage,
      };
      sharedCache = { uid, snapshot: next, fetchedAt: Date.now() };
      return next;
    } catch {
      fetchError = "Could not reach the billing service right now.";
      return null;
    } finally {
      if (inFlightRequest?.uid === uid) {
        inFlightRequest = null;
      }
    }
  })();

  inFlightRequest = { uid, promise };
  const snapshot = await promise;
  return { snapshot, error: fetchError };
}

export function useBilling(): UseBillingResult {
  const { user, authReady } = useAuth();
  const uid = user?.uid ?? null;
  const [snapshot, setSnapshot] = React.useState<BillingSnapshot | null>(
    () => (sharedCache && sharedCache.uid === uid ? sharedCache.snapshot : null),
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [currency, setCurrencyState] = React.useState<BillingCurrency>("USD");

  React.useEffect(() => {
    setCurrencyState(detectDefaultCurrency());
  }, []);

  const setCurrency = React.useCallback((next: BillingCurrency) => {
    setCurrencyState(next);
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors in restricted browsing modes.
    }
  }, []);

  const getIdToken = React.useCallback(async (): Promise<string | null> => {
    if (!user) return null;
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  }, [user]);

  const load = React.useCallback(
    async (force: boolean) => {
      setLoading(true);
      setError(null);
      const result = await fetchBillingSnapshotShared(uid, getIdToken, force);
      if (result.snapshot) {
        setSnapshot(result.snapshot);
      } else if (result.error) {
        setError(result.error);
      }
      setLoading(false);
    },
    [uid, getIdToken],
  );

  const refresh = React.useCallback(async () => {
    await load(true);
  }, [load]);

  React.useEffect(() => {
    if (!authReady) return;
    void load(false);
  }, [authReady, load]);

  React.useEffect(() => {
    if (!authReady) return;
    const handleRefreshEvent = () => {
      void load(true);
    };
    window.addEventListener(BILLING_REFRESH_EVENT, handleRefreshEvent);
    return () => {
      window.removeEventListener(BILLING_REFRESH_EVENT, handleRefreshEvent);
    };
  }, [authReady, load]);

  return { snapshot, loading, error, currency, setCurrency, refresh, getIdToken };
}
