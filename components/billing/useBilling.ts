"use client";

import * as React from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  CURRENCY_STORAGE_KEY,
  detectDefaultCurrency,
  type BillingCurrency,
  type BillingSnapshot,
} from "@/lib/billing/catalog";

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

export function useBilling(): UseBillingResult {
  const { user, authReady } = useAuth();
  const [snapshot, setSnapshot] = React.useState<BillingSnapshot | null>(null);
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

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = new Headers();
      if (user) {
        const token = await user.getIdToken().catch(() => null);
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
        const message =
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not load billing status (HTTP ${response.status}).`;
        setError(message);
        return;
      }

      setSnapshot({
        configured: data.configured,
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
      });
    } catch {
      setError("Could not reach the billing service right now.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  React.useEffect(() => {
    if (!authReady) return;
    void refresh();
  }, [authReady, refresh]);

  return { snapshot, loading, error, currency, setCurrency, refresh, getIdToken };
}
