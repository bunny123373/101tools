import * as React from "react";
import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { PricingView } from "@/components/billing/PricingView";
import { isPaymentGatewaysPaused, isPaymentsConfigured } from "@/lib/billing/provider";
import { isStripeBillingConfigured } from "@/lib/billing/stripe-provider";
import { isRazorpayConfigured } from "@/lib/billing/razorpay-provider";
import { getEnvDirectUpiConfig } from "@/lib/billing/upi-server";
import { clampDescription } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing",
  description: clampDescription(
    "Keep using all browser-local Balu Tools free forever in ad-supported mode. Hosted payment gateways can be paused or enabled per deployment.",
  ),
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  const gatewaysPaused = isPaymentGatewaysPaused();
  const envUpi = getEnvDirectUpiConfig();
  const stripeConfigured = !gatewaysPaused && isStripeBillingConfigured();
  const razorpayConfigured = !gatewaysPaused && isRazorpayConfigured();
  const paymentsConfigured = isPaymentsConfigured() || Boolean(envUpi);

  return (
    <PageShell
      title="Pricing"
      description="Every browser-local tool is free forever, supported by quiet, non-intrusive ads. Payment gateways are currently paused."
      eyebrow="Plans & ads"
      className="max-w-[1400px]"
    >
      <React.Suspense
        fallback={
          <div className="grid gap-4 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-96 animate-pulse rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]"
              />
            ))}
          </div>
        }
      >
        <PricingView
          initialConfigured={paymentsConfigured}
          initialGatewaysPaused={gatewaysPaused}
          initialStripeConfigured={stripeConfigured}
          initialRazorpayConfigured={razorpayConfigured}
          initialDirectUpiConfig={envUpi}
        />
      </React.Suspense>
    </PageShell>
  );
}
