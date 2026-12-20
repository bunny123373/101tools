import * as React from "react";
import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { PricingView } from "@/components/billing/PricingView";
import { isPaymentsConfigured } from "@/lib/billing/provider";
import { clampDescription } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing",
  description: clampDescription(
    "Keep using all browser-local Balu Tools free forever, or upgrade to Pro, Business, or non-expiring AI credit packs in USD ($) or INR (₹) via Stripe.",
  ),
  alternates: { canonical: "/pricing" },
};

export default function PricingPage() {
  const paymentsConfigured = isPaymentsConfigured();

  return (
    <PageShell
      title="Pricing"
      description="Start free forever on every browser-local tool. Upgrade for cloud history sync, higher batch and file limits, larger AI allowances, and an ad-free workspace — or top up with non-expiring credit packs."
      eyebrow="Plans & credits"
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
        <PricingView initialConfigured={paymentsConfigured} />
      </React.Suspense>
    </PageShell>
  );
}
