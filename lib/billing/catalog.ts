import type { PlanId } from "./plans";

export type BillingCurrency = "USD" | "INR";
export type BillingInterval = "monthly" | "yearly";
export type PaidPlanId = Exclude<PlanId, "free">;
export type CreditPackId = "starter" | "creator" | "studio";

export const CURRENCY_STORAGE_KEY = "balu-tools:billing-currency:v1";

/**
 * Authoritative pricing table in smallest currency units:
 * - USD: cents ($9.00 = 900)
 * - INR: paise (₹499.00 = 49900)
 *
 * The server always computes Stripe unit amounts from this catalog;
 * clients only send identifiers (`plan`, `interval`, `packId`, `currency`).
 */
export interface PlanPriceEntry {
  monthlyMinor: number;
  yearlyMinor: number;
  yearlyMonthlyEquivalentMinor: number;
  yearlySavingsPercent: number;
}

export const PLAN_PRICING: Readonly<Record<PaidPlanId, Readonly<Record<BillingCurrency, PlanPriceEntry>>>> = {
  pro: {
    USD: {
      monthlyMinor: 900,
      yearlyMinor: 8400,
      yearlyMonthlyEquivalentMinor: 700,
      yearlySavingsPercent: 22,
    },
    INR: {
      monthlyMinor: 69900,
      yearlyMinor: 649900,
      yearlyMonthlyEquivalentMinor: 54200,
      yearlySavingsPercent: 22,
    },
  },
  business: {
    USD: {
      monthlyMinor: 2900,
      yearlyMinor: 28800,
      yearlyMonthlyEquivalentMinor: 2400,
      yearlySavingsPercent: 17,
    },
    INR: {
      monthlyMinor: 219900,
      yearlyMinor: 2149900,
      yearlyMonthlyEquivalentMinor: 179200,
      yearlySavingsPercent: 19,
    },
  },
} as const;

export interface CreditPack {
  id: CreditPackId;
  name: string;
  credits: number;
  description: string;
  popular?: boolean;
  priceMinor: Readonly<Record<BillingCurrency, number>>;
}

export const CREDIT_PACKS: readonly CreditPack[] = [
  {
    id: "starter",
    name: "Starter pack",
    credits: 100,
    description: "Good for extra AI website builds, images, or short creative runs.",
    priceMinor: { USD: 500, INR: 39900 },
  },
  {
    id: "creator",
    name: "Creator pack",
    credits: 500,
    description: "Best balance for regular AI music, image, and website generation.",
    popular: true,
    priceMinor: { USD: 1900, INR: 149900 },
  },
  {
    id: "studio",
    name: "Studio pack",
    credits: 1500,
    description: "High-volume non-expiring credits for agencies and frequent projects.",
    priceMinor: { USD: 4900, INR: 399900 },
  },
] as const;

export const CREDIT_PACK_MAP: Readonly<Record<CreditPackId, CreditPack>> = Object.freeze(
  Object.fromEntries(CREDIT_PACKS.map((pack) => [pack.id, pack])) as Record<CreditPackId, CreditPack>,
);

export function isBillingCurrency(value: unknown): value is BillingCurrency {
  return value === "USD" || value === "INR";
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === "monthly" || value === "yearly";
}

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return value === "pro" || value === "business";
}

export function isCreditPackId(value: unknown): value is CreditPackId {
  return value === "starter" || value === "creator" || value === "studio";
}

export function formatMoney(minorAmount: number, currency: BillingCurrency): string {
  const major = minorAmount / 100;
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const hasFraction = minorAmount % 100 !== 0;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(major);
}

export function detectDefaultCurrency(): BillingCurrency {
  if (typeof window === "undefined") return "USD";
  try {
    const saved = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (isBillingCurrency(saved)) return saved;
  } catch {
    // Ignore storage read failures in restricted contexts.
  }
  const lang = (navigator.language || "").toLowerCase();
  if (lang.endsWith("-in") || lang.startsWith("hi")) {
    return "INR";
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (tz === "Asia/Kolkata" || tz === "Asia/Calcutta") {
      return "INR";
    }
  } catch {
    // Ignore Intl errors.
  }
  return "USD";
}

export interface BillingComparisonRow {
  label: string;
  free: string;
  pro: string;
  business: string;
  note?: string;
}

export const COMPARISON_ROWS: readonly BillingComparisonRow[] = [
  { label: "Browser-local tools", free: "All included", pro: "All included", business: "All included" },
  { label: "Max file size (server jobs)", free: "100 MB", pro: "1,000 MB", business: "5,000 MB" },
  { label: "Batch processing limit", free: "20 files", pro: "200 files", business: "1,000 files" },
  { label: "Heavy operations per day", free: "10 / day", pro: "500 / day", business: "5,000 / day" },
  { label: "AI operations per month", free: "50 / mo", pro: "2,000 / mo", business: "20,000 / mo" },
  { label: "Non-expiring credit packs", free: "Optional", pro: "Optional", business: "Optional" },
  { label: "History storage", free: "Local browser", pro: "Cloud sync", business: "Cloud sync" },
  { label: "Ads & workspace", free: "Ad-supported (non-intrusive)", pro: "100% ad-free", business: "100% ad-free" },
  { label: "API access (BYO key)", free: "—", pro: "—", business: "Planned" },
  { label: "Shared team seats", free: "—", pro: "—", business: "10 seats (planned)" },
  { label: "Priority processing queue", free: "—", pro: "—", business: "Planned" },
] as const;

export interface BillingUsageSnapshot {
  dailyOpsUsed: number;
  dailyOpsLimit: number;
  aiUsedThisMonth: number;
  aiLimit: number;
  dayResetAt: string;
  monthResetAt: string;
}

export interface BillingSnapshot {
  configured: boolean;
  stripeConfigured?: boolean;
  razorpayConfigured?: boolean;
  directUpiConfigured?: boolean;
  walletConfigured?: boolean;
  paymentsPaused?: boolean;
  authenticated: boolean;
  plan: PlanId;
  status: "none" | "active" | "trialing" | "past_due" | "canceled" | "incomplete";
  interval: BillingInterval | null;
  currency: BillingCurrency | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  creditBalance: number;
  paidCredits?: number;
  rewardCredits?: number;
  referralCredits?: number;
  upiCredits?: number;
  totalAvailableCredits?: number;
  hasPortalAccess: boolean;
  usage: BillingUsageSnapshot;
}
