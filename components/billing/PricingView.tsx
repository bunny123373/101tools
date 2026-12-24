"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Check,
  Clock,
  Coins,
  ExternalLink,
  Gift,
  Heart,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Callout, PageCta, Prose } from "@/components/layout/PageShell";
import { Button } from "@/components/ui/button";
import { PLANS, getEntitlements, type Plan } from "@/lib/billing/plans";
import {
  COMPARISON_ROWS,
  CREDIT_PACKS,
  PLAN_PRICING,
  formatMoney,
  type BillingCurrency,
  type BillingInterval,
  type CreditPackId,
  type PaidPlanId,
} from "@/lib/billing/catalog";
import { PLATFORM_STATS, TOOL_COUNT } from "@/lib/tools/registry";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { isTrustedStripeRedirect, useBilling } from "./useBilling";
import { DirectUpiDialog, type DirectUpiSelection } from "./DirectUpiDialog";
import { WatchAdCreditsButton } from "./WatchAdCreditsButton";
import {
  formatUpiItemLabel,
  hasDirectUpiMethod,
  type DirectUpiConfig,
  type UpiPaymentRecord,
} from "@/lib/billing/upi-direct";
import { getDirectUpiConfig, listUserUpiPayments } from "@/lib/firebase/upi";

interface RazorpaySuccessPayload {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayFailurePayload {
  error?: {
    description?: string;
    reason?: string;
  };
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    email?: string;
    name?: string;
  };
  theme?: {
    color?: string;
  };
  handler: (response: RazorpaySuccessPayload) => void | Promise<void>;
  modal?: {
    ondismiss?: () => void;
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", listener: (payload: RazorpayFailurePayload) => void) => void;
}

interface RazorpayConstructor {
  new (options: RazorpayCheckoutOptions): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

const RAZORPAY_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
let razorpayScriptPromise: Promise<void> | null = null;

function loadRazorpayScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Razorpay Checkout can only open in a browser."));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }
  razorpayScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_SCRIPT_SRC}"]`,
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => {
          razorpayScriptPromise = null;
          reject(new Error("Could not load Razorpay Checkout."));
        },
        { once: true },
      );
      return;
    }
    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      razorpayScriptPromise = null;
      reject(new Error("Could not load Razorpay Checkout."));
    };
    document.head.appendChild(script);
  });
  return razorpayScriptPromise;
}

export interface PricingViewProps {
  initialConfigured: boolean;
  initialGatewaysPaused?: boolean;
  initialStripeConfigured?: boolean;
  initialRazorpayConfigured?: boolean;
  initialDirectUpiConfig?: DirectUpiConfig | null;
}

export function PricingView({
  initialConfigured,
  initialGatewaysPaused = true,
  initialStripeConfigured = false,
  initialRazorpayConfigured = false,
  initialDirectUpiConfig = null,
}: PricingViewProps) {
  const searchParams = useSearchParams();
  const { user, signIn, signingIn } = useAuth();
  const { snapshot, currency, setCurrency, refresh, getIdToken } = useBilling();

  const [interval, setInterval] = React.useState<BillingInterval>("yearly");
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [razorpayNotice, setRazorpayNotice] = React.useState<{
    title: string;
    body: string;
  } | null>(null);
  const [directUpiConfig, setDirectUpiConfig] = React.useState<DirectUpiConfig | null>(
    initialDirectUpiConfig,
  );
  const [upiDialogSelection, setUpiDialogSelection] = React.useState<DirectUpiSelection | null>(
    null,
  );
  const [upiClaims, setUpiClaims] = React.useState<UpiPaymentRecord[]>([]);

  React.useEffect(() => {
    if (!user?.emailVerified) {
      setDirectUpiConfig(initialDirectUpiConfig);
      setUpiClaims([]);
      return;
    }
    let cancelled = false;
    void Promise.all([getDirectUpiConfig(), listUserUpiPayments(user.uid)]).then(
      ([remoteConfig, claims]) => {
        if (cancelled) return;
        if (remoteConfig) {
          setDirectUpiConfig(remoteConfig);
        } else {
          setDirectUpiConfig(initialDirectUpiConfig);
        }
        setUpiClaims(claims);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [user?.uid, user?.emailVerified, initialDirectUpiConfig]);

  const gatewaysPaused = initialGatewaysPaused;
  const directUpiEnabled = hasDirectUpiMethod(directUpiConfig);
  const stripeConfigured = !gatewaysPaused && (snapshot?.stripeConfigured ?? initialStripeConfigured);
  const razorpayConfigured = !gatewaysPaused && (snapshot?.razorpayConfigured ?? initialRazorpayConfigured);
  const configured = Boolean(
    stripeConfigured || razorpayConfigured || directUpiEnabled || (!gatewaysPaused && (snapshot?.configured ?? initialConfigured)),
  );
  const useDirectUpi = Boolean(currency === "INR" && directUpiEnabled);
  const useRazorpay = Boolean(
    !useDirectUpi && razorpayConfigured && (currency === "INR" || !stripeConfigured),
  );
  const activeGatewayLabel = useDirectUpi
    ? "Direct UPI (zero gateway fees, admin-verified)"
    : useRazorpay
      ? "Razorpay (UPI, Cards & Netbanking)"
      : stripeConfigured
        ? "Stripe"
        : gatewaysPaused
          ? "Paused (ad-supported mode)"
          : "Direct UPI, Razorpay, or Stripe";

  const activePlan = snapshot?.plan ?? "free";
  const checkoutState = searchParams.get("checkout");
  const creditsState = searchParams.get("credits");
  const returnedPlan = searchParams.get("plan");
  const returnedPack = searchParams.get("pack");

  React.useEffect(() => {
    if (checkoutState === "success" || creditsState === "success") {
      void refresh();
    }
  }, [checkoutState, creditsState, refresh]);

  const ensureAuthToken = async (): Promise<string | null> => {
    let token = await getIdToken();
    if (!token) {
      const signed = await signIn();
      if (!signed) return null;
      token = await signed.user.getIdToken().catch(() => null);
      if (!token) {
        setActionError("Could not verify your sign-in session. Please try again.");
        return null;
      }
    }
    return token;
  };

  const startRazorpayCheckout = async (
    orderBody:
      | { kind: "plan"; plan: PaidPlanId; interval: BillingInterval; currency: BillingCurrency }
      | { kind: "credits"; packId: CreditPackId; currency: BillingCurrency },
    busyId: string,
  ) => {
    setActionError(null);
    setRazorpayNotice(null);

    const token = await ensureAuthToken();
    if (!token) return;

    setBusyKey(busyId);
    let modalOpened = false;
    try {
      const [orderRes] = await Promise.all([
        fetch("/api/billing/razorpay/order", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(orderBody),
        }),
        loadRazorpayScript(),
      ]);

      const orderData = (await orderRes.json().catch(() => null)) as
        | {
            ok: true;
            orderId: string;
            amount: number;
            currency: BillingCurrency;
            keyId: string;
            name: string;
            description: string;
          }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!orderRes.ok || !orderData || !orderData.ok || !orderData.orderId || !orderData.keyId) {
        setActionError(
          orderData && !orderData.ok && orderData.error?.message
            ? orderData.error.message
            : `Could not create Razorpay order (HTTP ${orderRes.status}).`,
        );
        return;
      }

      const RazorpayCtor = window.Razorpay;
      if (!RazorpayCtor) {
        setActionError("Razorpay Checkout script did not initialize. Please disable blockers and retry.");
        return;
      }

      const rzp = new RazorpayCtor({
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: orderData.name,
        description: orderData.description,
        order_id: orderData.orderId,
        prefill: {
          email: user?.email ?? undefined,
          name: user?.displayName ?? undefined,
        },
        theme: { color: "#ff3b30" },
        handler: async (payment) => {
          setBusyKey(busyId);
          setActionError(null);
          try {
            const verifyToken = (await getIdToken()) ?? token;
            const verifyRes = await fetch("/api/billing/razorpay/verify", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${verifyToken}`,
              },
              body: JSON.stringify({
                razorpay_order_id: payment.razorpay_order_id,
                razorpay_payment_id: payment.razorpay_payment_id,
                razorpay_signature: payment.razorpay_signature,
              }),
            });
            const verifyData = (await verifyRes.json().catch(() => null)) as
              | {
                  ok: true;
                  alreadyProcessed?: boolean;
                  kind: "plan" | "credits";
                  plan?: string;
                  creditsAdded?: number;
                  method?: string;
                }
              | { ok: false; error?: { message?: string } }
              | null;

            if (!verifyRes.ok || !verifyData || !verifyData.ok) {
              setActionError(
                verifyData && !verifyData.ok && verifyData.error?.message
                  ? verifyData.error.message
                  : `Payment verification failed (HTTP ${verifyRes.status}). Contact support with payment ID ${payment.razorpay_payment_id}.`,
              );
              return;
            }

            await refresh();
            const methodLabel = verifyData.method ? ` via ${verifyData.method.toUpperCase()}` : "";
            if (verifyData.kind === "credits") {
              const title = "AI credits added";
              const body = `Razorpay verified payment ${payment.razorpay_payment_id}${methodLabel}. ${
                verifyData.creditsAdded
                  ? `${verifyData.creditsAdded.toLocaleString()} credits are now available in your balance.`
                  : "Your credit balance has been updated."
              }`;
              setRazorpayNotice({ title, body });
              toast.success(title, body);
            } else {
              const title = "Payment verified";
              const body = `Razorpay verified payment ${payment.razorpay_payment_id}${methodLabel}. Your ${
                verifyData.plan ? verifyData.plan.toUpperCase() : "paid"
              } plan limits are active now.`;
              setRazorpayNotice({ title, body });
              toast.success(title, body);
            }
          } catch {
            setActionError(
              `Network error while verifying payment ${payment.razorpay_payment_id}. Please refresh your dashboard before retrying.`,
            );
          } finally {
            setBusyKey(null);
          }
        },
        modal: {
          ondismiss: () => {
            setBusyKey(null);
          },
        },
      });

      rzp.on("payment.failed", (failure) => {
        const message =
          failure.error?.description ?? "Razorpay could not complete the payment. No entitlement was changed.";
        setActionError(message);
        setBusyKey(null);
      });

      rzp.open();
      modalOpened = true;
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Network error while starting Razorpay Checkout.",
      );
    } finally {
      if (!modalOpened) {
        setBusyKey(null);
      }
    }
  };

  const openDirectUpiFor = async (selection: DirectUpiSelection) => {
    setActionError(null);
    setRazorpayNotice(null);
    let activeUser = user;
    if (!activeUser) {
      const signed = await signIn();
      if (!signed) return;
      activeUser = signed.user;
    }
    const cfg = directUpiConfig ?? (await getDirectUpiConfig());
    if (!cfg || !cfg.enabled) {
      setActionError("Direct UPI is not enabled yet. Set your UPI ID in Admin → Revenue first.");
      return;
    }
    setDirectUpiConfig(cfg);
    setUpiDialogSelection(selection);
  };

  const startSubscriptionCheckout = async (planId: PaidPlanId) => {
    setActionError(null);
    setRazorpayNotice(null);
    if (!configured) {
      toast.info(
        "Payments are not configured yet",
        "Add your own UPI ID in Admin → Revenue (no Razorpay needed), or connect Razorpay/Stripe keys.",
      );
      return;
    }

    if (useDirectUpi) {
      await openDirectUpiFor({ kind: "plan", plan: planId, interval });
      return;
    }

    if (useRazorpay) {
      await startRazorpayCheckout(
        { kind: "plan", plan: planId, interval, currency },
        `plan:${planId}`,
      );
      return;
    }

    const token = await ensureAuthToken();
    if (!token) return;

    setBusyKey(`plan:${planId}`);
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          plan: planId,
          interval,
          currency,
          successPath: "/pricing?checkout=success",
          cancelPath: "/pricing?checkout=cancelled",
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!response.ok || !data || !data.ok || !data.url) {
        setActionError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not start checkout (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setActionError("Checkout returned an unexpected redirect destination.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setActionError("Network error while creating Stripe Checkout session.");
    } finally {
      setBusyKey(null);
    }
  };

  const startCreditCheckout = async (packId: CreditPackId) => {
    setActionError(null);
    setRazorpayNotice(null);
    if (!configured) {
      toast.info(
        "Payments are not configured yet",
        "Add your own UPI ID in Admin → Revenue (no Razorpay needed), or connect Razorpay/Stripe keys.",
      );
      return;
    }

    if (useDirectUpi) {
      await openDirectUpiFor({ kind: "credits", packId });
      return;
    }

    if (useRazorpay) {
      await startRazorpayCheckout({ kind: "credits", packId, currency }, `pack:${packId}`);
      return;
    }

    const token = await ensureAuthToken();
    if (!token) return;

    setBusyKey(`pack:${packId}`);
    try {
      const response = await fetch("/api/billing/credits", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          packId,
          currency,
          successPath: "/pricing?credits=success",
          cancelPath: "/pricing?credits=cancelled",
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!response.ok || !data || !data.ok || !data.url) {
        setActionError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not start credit pack checkout (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setActionError("Checkout returned an unexpected redirect destination.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setActionError("Network error while creating credit pack checkout.");
    } finally {
      setBusyKey(null);
    }
  };

  const openBillingPortal = async () => {
    setActionError(null);
    const token = await getIdToken();
    if (!token) {
      await signIn();
      return;
    }
    setBusyKey("portal");
    try {
      const response = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ returnPath: "/pricing" }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok: true; url?: string }
        | { ok: false; error?: { message?: string } }
        | null;
      if (!response.ok || !data || !data.ok || !data.url) {
        setActionError(
          data && !data.ok && data.error?.message
            ? data.error.message
            : `Could not open billing portal (HTTP ${response.status}).`,
        );
        return;
      }
      if (!isTrustedStripeRedirect(data.url)) {
        setActionError("Billing portal returned an unexpected redirect destination.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setActionError("Network error while opening Stripe Billing Portal.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-12">
      {checkoutState === "success" ? (
        <Callout tone="success" title="Checkout completed">
          Thanks for upgrading{returnedPlan ? ` to ${returnedPlan}` : ""}. Stripe is syncing your
          subscription — your updated limits appear automatically in your{" "}
          <Link href="/dashboard" className="text-brand-500 underline underline-offset-2">
            Dashboard
          </Link>
          .
        </Callout>
      ) : null}

      {checkoutState === "cancelled" ? (
        <Callout tone="info" title="Checkout cancelled">
          No charge was made. You can keep using all browser-local tools and your free monthly AI
          allowance as normal.
        </Callout>
      ) : null}

      {creditsState === "success" ? (
        <Callout tone="success" title="Credit pack purchased">
          Payment succeeded{returnedPack ? ` (${returnedPack} pack)` : ""}. Your non-expiring AI
          credits are applied as soon as Stripe confirms the webhook event.
        </Callout>
      ) : null}

      {creditsState === "cancelled" ? (
        <Callout tone="info" title="Credit purchase cancelled">
          No charge was made. Your existing credits and monthly allowance are unchanged.
        </Callout>
      ) : null}

      {razorpayNotice ? (
        <Callout tone="success" title={razorpayNotice.title}>
          {razorpayNotice.body} Check your updated allowance in your{" "}
          <Link href="/dashboard" className="text-brand-500 underline underline-offset-2">
            Dashboard
          </Link>
          .
        </Callout>
      ) : null}

      <section
        aria-label="Earn free AI credits with rewarded ads"
        className="flex flex-col gap-4 rounded-2xl border border-brand-500/35 bg-brand-500/[0.06] p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.09em] text-brand-500">
            Free unlock · Rewarded ads
          </p>
          <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            Watch 1 ad, unlock 10 AI credits
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">
            Earn up to 50 bonus AI credits every day (5 ads/day UTC). Credits never expire and
            unlock AI Chat, Image, Website, Presentation, and Audio tools right away.
          </p>
        </div>
        <WatchAdCreditsButton label="Watch ad · +10 credits" variant="primary" className="shrink-0" />
      </section>

      {gatewaysPaused && !useDirectUpi ? (
        <Callout tone="info" title="Payment gateways paused — free ad-supported mode">
          Hosted payment gateways (Stripe and Razorpay) are currently paused while Balu Tools runs
          in free, ad-supported mode. All browser-local tools remain 100% free with zero watermarks.
          To resume gateways later, set <code>PAYMENT_GATEWAYS_PAUSED=false</code> in your server
          environment.
          {currency === "INR" ? (
            <>
              {" "}
              (Optional zero-gateway Direct UPI can still be enabled in{" "}
              <Link href="/admin/revenue" className="font-medium text-brand-500 underline underline-offset-2">
                Admin → Revenue
              </Link>
              .)
            </>
          ) : null}
        </Callout>
      ) : !configured ? (
        <Callout tone="warning" title="Set up your own UPI ID or connect a gateway">
          For <strong>Direct UPI with no Razorpay or fees</strong>, add your personal or merchant
          UPI ID in{" "}
          <Link href="/admin/revenue" className="font-medium text-brand-500 underline underline-offset-2">
            Admin → Revenue
          </Link>{" "}
          (accepts Google Pay, PhonePe, Paytm &amp; BHIM via QR + UTR verification). You can also
          connect Razorpay or Stripe keys later if you want automated webhooks. Nothing will ever
          simulate a fake charge.
        </Callout>
      ) : null}

      {upiClaims.length > 0 ? (
        <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Your Direct UPI submissions</h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              Updated when verified by admin
            </span>
          </div>
          <div className="mt-3 divide-y divide-[var(--surface-line)]">
            {upiClaims.slice(0, 5).map((claim) => (
              <div
                key={claim.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-ink)]">
                    {formatUpiItemLabel(claim)} ·{" "}
                    <span className="font-mono">{formatMoney(claim.amountMinor, "INR")}</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                    UTR: {claim.utr}
                    {claim.adminNote ? ` · ${claim.adminNote}` : ""}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.04em]",
                    claim.status === "approved"
                      ? "bg-emerald-500/15 text-emerald-500"
                      : claim.status === "rejected"
                        ? "bg-red-500/15 text-red-500"
                        : "bg-amber-500/15 text-amber-500",
                  )}
                >
                  {claim.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {actionError ? (
        <Callout tone="warning" title="Could not complete checkout">
          {actionError}
        </Callout>
      ) : null}

      <section aria-label="Pricing options" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1">
          {(
            [
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: "Yearly", badge: "Save 20%" },
            ] as const
          ).map((option) => {
            const active = interval === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setInterval(option.value)}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-brand-500 text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                )}
              >
                <span>{option.label}</span>
                {"badge" in option ? (
                  <span
                    className={cn(
                      "font-mono text-[10px] font-semibold uppercase tracking-[0.04em]",
                      active ? "text-white/90" : "text-emerald-500",
                    )}
                  >
                    {option.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {snapshot?.authenticated ? (
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>
                Plan:{" "}
                <strong className="font-semibold capitalize text-[var(--text-ink)]">
                  {activePlan}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[var(--text-ink)]">
                {snapshot.creditBalance.toLocaleString()} credits
              </span>
              {snapshot.hasPortalAccess && stripeConfigured ? (
                <button
                  type="button"
                  disabled={busyKey === "portal"}
                  onClick={() => void openBillingPortal()}
                  className="ml-1 inline-flex items-center gap-1 font-medium text-brand-500 hover:underline disabled:opacity-60"
                >
                  Manage billing
                  <ExternalLink className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            role="group"
            aria-label="Currency"
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1"
          >
            {(["USD", "INR"] as const).map((code) => {
              const active = currency === code;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCurrency(code)}
                  className={cn(
                    "h-9 rounded-lg px-3 font-mono text-xs font-semibold transition-colors",
                    active
                      ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] ring-1 ring-[var(--surface-line-strong)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {code === "USD" ? "$ USD" : "₹ INR"}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section aria-label="Subscription plans" className="grid gap-4 lg:grid-cols-3">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            currency={currency}
            interval={interval}
            highlighted={plan.id === "pro"}
            configured={configured}
            gatewaysPaused={gatewaysPaused}
            stripeConfigured={stripeConfigured}
            useDirectUpi={useDirectUpi}
            useRazorpay={useRazorpay}
            isCurrent={activePlan === plan.id}
            hasPortalAccess={Boolean(snapshot?.hasPortalAccess)}
            busy={busyKey === `plan:${plan.id}` || busyKey === "portal" || signingIn}
            signedIn={Boolean(user)}
            onSubscribe={(paidPlan) => void startSubscriptionCheckout(paidPlan)}
            onManage={() => void openBillingPortal()}
          />
        ))}
      </section>

      <section
        id="credit-packs"
        aria-labelledby="credit-packs-heading"
        className="scroll-mt-24 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:p-7"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.09em] text-brand-500">
              <Coins className="size-3.5" aria-hidden="true" />
              Pay as you go
            </p>
            <h2
              id="credit-packs-heading"
              className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-2xl"
            >
              Non-expiring AI credit packs
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--text-muted)]">
              Don&apos;t want a monthly subscription? Top up once. Credits never expire and kick in
              automatically only after your monthly AI allowance is used up.
            </p>
          </div>
          {snapshot?.authenticated ? (
            <p className="shrink-0 font-mono text-xs tabular-nums text-[var(--text-muted)]">
              Your balance:{" "}
              <span className="font-semibold text-[var(--text-ink)]">
                {snapshot.creditBalance.toLocaleString()} credits
              </span>
            </p>
          ) : null}
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-3">
          {CREDIT_PACKS.map((pack) => {
            const minor = pack.priceMinor[currency];
            const perCredit = minor / pack.credits;
            const busy = busyKey === `pack:${pack.id}`;

            return (
              <div
                key={pack.id}
                className={cn(
                  "flex flex-col rounded-xl border bg-[var(--surface-card-2)] p-5",
                  pack.popular ? "border-brand-500/45" : "border-[var(--surface-line)]",
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text-ink)]">{pack.name}</h3>
                  {pack.popular ? (
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-brand-500">
                      Best value
                    </span>
                  ) : null}
                </div>

                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)]">
                  {pack.credits.toLocaleString()}{" "}
                  <span className="text-sm font-normal text-[var(--text-muted)]">credits</span>
                </p>

                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  <span className="font-mono font-medium text-[var(--text-ink)]">
                    {formatMoney(minor, currency)}
                  </span>{" "}
                  one-time ·{" "}
                  <span className="font-mono tabular-nums">
                    {formatMoney(Math.max(1, Math.round(perCredit)), currency)}
                  </span>{" "}
                  / credit
                </p>

                <p className="mt-3 flex-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {pack.description}
                </p>

                <Button
                  type="button"
                  variant={pack.popular ? "primary" : "secondary"}
                  className="mt-5 w-full"
                  loading={busy}
                  disabled={!configured || busyKey !== null}
                  onClick={() => void startCreditCheckout(pack.id)}
                >
                  {configured
                    ? useDirectUpi
                      ? `Pay via Direct UPI (${formatMoney(minor, currency)})`
                      : useRazorpay
                        ? `Pay with UPI / Card (${formatMoney(minor, currency)})`
                        : `Buy ${pack.credits.toLocaleString()} credits`
                    : gatewaysPaused
                      ? "Payments paused"
                      : "Set up Direct UPI or Stripe"}
                </Button>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col gap-3 border-t border-[var(--surface-line)] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Gift className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[var(--text-ink)]">
                Earn +50 free credits per friend
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                Share your invite link and both of you receive 50 non-expiring AI credits.
              </p>
            </div>
          </div>
          <Link
            href="/dashboard?tab=referrals"
            className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-brand-500 transition-colors hover:underline"
          >
            Invite friends
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section aria-labelledby="compare-heading" className="space-y-4">
        <div className="flex flex-col gap-1">
          <h2
            id="compare-heading"
            className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)]"
          >
            Compare plans side by side
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Every browser-local tool stays free with zero watermarks. Free accounts see quiet,
            non-intrusive ads or a dismissible support note below tool workspaces — active Pro and
            Business subscribers never see ads anywhere.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]">
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Capability
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Free
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-brand-500">
                  Pro
                </th>
                <th scope="col" className="px-4 py-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Business
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-line)]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.label} className="hover:bg-[var(--surface-card-2)]/60">
                  <th scope="row" className="px-4 py-3 font-medium text-[var(--text-ink)]">
                    {row.label}
                  </th>
                  <td className="px-4 py-3 text-[var(--text-muted)]">{row.free}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text-ink)]">{row.pro}</td>
                  <td className="px-4 py-3 text-[var(--text-muted)]">{row.business}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Heart className="mt-0.5 size-5 shrink-0 text-brand-500" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Prefer a one-time thank-you instead?
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
              Voluntary donations help cover hosting and are completely separate from subscriptions
              and AI credit packs.
            </p>
          </div>
        </div>
        <Button variant="secondary" href="/support" className="shrink-0">
          Support Balu Tools
        </Button>
      </div>

      <Prose>
        <h2>How Balu Tools pricing stays fair</h2>
        <p>
          All {TOOL_COUNT} tools across {PLATFORM_STATS.categories} categories work immediately with
          no trial timer and no export watermark. {PLATFORM_STATS.browserBased} utilities run
          completely inside your browser, so your files never hit our servers and carry no paywall.
        </p>
        <p>
          Paid plans and optional credit packs only apply where real server resources are involved:
          AI website, music, and image generation, larger server file jobs, cloud-synced history,
          and a guaranteed ad-free workspace.
        </p>

        <h2>Security &amp; billing guarantees</h2>
        <ul>
          <li>
            <strong>No card data or UPI PIN touches this app.</strong> Direct UPI payments go
            straight to the receiver&apos;s UPI ID using your own GPay, PhonePe, Paytm, or BHIM app;
            optional Razorpay or Stripe checkouts remain hosted on their servers.
          </li>
          <li>
            <strong>Authoritative pricing &amp; unique UTRs.</strong> Amounts in USD ($) and INR (₹)
            come from the server catalog, and Direct UPI claims use the 12-digit UTR as a unique key
            so the same transfer can never be submitted or credited twice.
          </li>
          <li>
            <strong>Verified fulfillment.</strong> Direct UPI claims stay <em>pending</em> until an
            admin confirms the transfer in their bank/UPI app and clicks Approve; gateway payments
            verify via HMAC-SHA256 signatures.
          </li>
          <li>
            <strong>Cancel anytime.</strong> Stripe subscribers can manage or cancel directly inside
            the Customer Portal from the Dashboard.
          </li>
        </ul>

        <h2>Items still on the roadmap</h2>
        <p>
          Entries marked{" "}
          <span className="inline-flex items-center gap-1 font-mono text-[12px] text-amber-500">
            <Clock className="size-3" aria-hidden="true" /> planned
          </span>{" "}
          (API access, shared team seats, priority queue) are not sold yet and are enforced as off
          in the entitlement layer until shipped.
        </p>
      </Prose>

      <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
        <ShieldCheck className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
        <span>
          Prices are displayed in {currency === "INR" ? "Indian Rupees (INR)" : "US Dollars (USD)"} and
          processed securely by {activeGatewayLabel}.
        </span>
      </div>

      <PageCta
        title="Need custom volume or team billing?"
        body="Tell us what workflows you run most often and we will tailor the roadmap around real usage."
      />

      {user && directUpiConfig ? (
        <DirectUpiDialog
          open={upiDialogSelection !== null}
          onClose={() => setUpiDialogSelection(null)}
          user={user}
          config={directUpiConfig}
          selection={upiDialogSelection}
          onSubmitted={(record) => {
            setUpiClaims((prev) => [record, ...prev.filter((item) => item.id !== record.id)]);
          }}
        />
      ) : null}
    </div>
  );
}

interface PlanCardProps {
  plan: Plan;
  currency: BillingCurrency;
  interval: BillingInterval;
  highlighted: boolean;
  configured: boolean;
  gatewaysPaused: boolean;
  stripeConfigured: boolean;
  useDirectUpi: boolean;
  useRazorpay: boolean;
  isCurrent: boolean;
  hasPortalAccess: boolean;
  busy: boolean;
  signedIn: boolean;
  onSubscribe: (planId: PaidPlanId) => void;
  onManage: () => void;
}

function PlanCard({
  plan,
  currency,
  interval,
  highlighted,
  configured,
  gatewaysPaused,
  stripeConfigured,
  useDirectUpi,
  useRazorpay,
  isCurrent,
  hasPortalAccess,
  busy,
  signedIn,
  onSubscribe,
  onManage,
}: PlanCardProps) {
  const entitlements = getEntitlements(plan.id);
  const paidPlanId: PaidPlanId | null =
    plan.id === "pro" || plan.id === "business" ? plan.id : null;
  const priceEntry = paidPlanId ? PLAN_PRICING[paidPlanId][currency] : null;

  const displayMinor = priceEntry
    ? interval === "yearly"
      ? priceEntry.yearlyMonthlyEquivalentMinor
      : priceEntry.monthlyMinor
    : 0;

  return (
    <article
      className={cn(
        "flex flex-col rounded-2xl border p-6 transition-colors",
        highlighted
          ? "border-brand-500/50 bg-[var(--surface-card)] shadow-[0_0_0_1px_rgba(239,68,68,0.12)]"
          : "border-[var(--surface-line)] bg-[var(--surface-card)]",
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-[var(--text-ink)]">{plan.name}</h2>
        {isCurrent ? (
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-emerald-500">
            Current
          </span>
        ) : highlighted ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-brand-500">
            <Sparkles className="size-3" aria-hidden="true" />
            Most popular
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">{plan.tagline}</p>

      <div className="mt-5">
        <p className="flex items-baseline gap-1.5">
          <span className="font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)]">
            {priceEntry ? formatMoney(displayMinor, currency) : "Free"}
          </span>
          {priceEntry ? (
            <span className="text-[13px] text-[var(--text-muted)]">/month</span>
          ) : null}
        </p>
        <p className="mt-1 min-h-[1.25rem] text-xs text-[var(--text-muted)]">
          {priceEntry
            ? interval === "yearly"
              ? priceEntry.yearlySavingsPercent > 0
                ? `Billed ${formatMoney(priceEntry.yearlyMinor, currency)} yearly (save ~${priceEntry.yearlySavingsPercent}%)`
                : `Billed ${formatMoney(priceEntry.yearlyMinor, currency)} yearly`
              : "Billed monthly · cancel anytime"
            : "Forever free · no card needed"}
        </p>
      </div>

      <div className="mt-5">
        {paidPlanId === null ? (
          <Button variant="secondary" href="/tools" className="w-full">
            {isCurrent ? "Keep using Free" : "Explore free tools"}
          </Button>
        ) : isCurrent && hasPortalAccess && stripeConfigured ? (
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            loading={busy}
            onClick={onManage}
          >
            Manage in Stripe
          </Button>
        ) : (
          <Button
            type="button"
            variant={highlighted ? "primary" : "secondary"}
            className="w-full"
            loading={busy}
            disabled={!configured || busy}
            onClick={() => onSubscribe(paidPlanId)}
          >
            {!configured
              ? gatewaysPaused
                ? "Payments paused"
                : "Set up Direct UPI or Stripe"
              : useDirectUpi
                ? signedIn
                  ? "Pay via Direct UPI"
                  : "Sign in & pay via UPI"
                : useRazorpay
                  ? signedIn
                    ? "Pay with UPI / Card"
                    : "Sign in & pay via UPI"
                  : signedIn
                    ? `Upgrade to ${plan.name}`
                    : `Sign in & choose ${plan.name}`}
          </Button>
        )}
      </div>

      <ul className="mt-6 flex flex-1 flex-col gap-2.5">
        {plan.features.map((feature) => (
          <li key={feature.key} className="flex items-start gap-2.5 text-[13px] leading-relaxed">
            {feature.implemented ? (
              <Check
                aria-hidden="true"
                className={cn(
                  "mt-0.5 size-4 shrink-0",
                  highlighted ? "text-brand-500" : "text-emerald-500",
                )}
              />
            ) : (
              <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-500" />
            )}
            <span className="text-[var(--text-muted)]">
              {feature.label}
              {!feature.implemented ? (
                <span className="ml-1.5 font-mono text-[11px] text-amber-500">planned</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>

      {entitlements.pending.length > 0 ? (
        <p className="mt-4 border-t border-[var(--surface-line)] pt-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
          Includes {entitlements.pending.length} roadmap feature
          {entitlements.pending.length === 1 ? "" : "s"} not charged for until shipped.
        </p>
      ) : null}
    </article>
  );
}
