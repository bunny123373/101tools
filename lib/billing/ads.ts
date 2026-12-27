import type { BillingSnapshot } from "./catalog";

export type AdPlacement = "home" | "tool" | "sidebar";

export interface AdsConfig {
  /** True only when a valid Google AdSense publisher ID is configured. */
  enabled: boolean;
  client: string | null;
  slots: Readonly<Record<AdPlacement, string | null>>;
}

const DEFAULT_ADSENSE_CLIENT = "ca-pub-8628683007968578";
const DEFAULT_ADSENSE_SLOT = "4249873099";
const ADSENSE_CLIENT_PATTERN = /^ca-pub-\d{10,20}$/;
const ADSENSE_SLOT_PATTERN = /^\d{6,20}$/;

function sanitizeClientId(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  return ADSENSE_CLIENT_PATTERN.test(value) ? value : null;
}

function sanitizeSlotId(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  return ADSENSE_SLOT_PATTERN.test(value) ? value : null;
}

/**
 * Reads optional public Google AdSense configuration.
 *
 * All values are public identifiers (never secrets). Uses the configured
 * `NEXT_PUBLIC_ADSENSE_*` overrides or the site's default publisher/slot IDs.
 */
export function getAdsConfig(): AdsConfig {
  const client =
    sanitizeClientId(process.env.NEXT_PUBLIC_ADSENSE_CLIENT) ?? DEFAULT_ADSENSE_CLIENT;
  const home = sanitizeSlotId(process.env.NEXT_PUBLIC_ADSENSE_SLOT_HOME) ?? DEFAULT_ADSENSE_SLOT;
  const tool = sanitizeSlotId(process.env.NEXT_PUBLIC_ADSENSE_SLOT_TOOL) ?? DEFAULT_ADSENSE_SLOT;
  const sidebar =
    sanitizeSlotId(process.env.NEXT_PUBLIC_ADSENSE_SLOT_SIDEBAR) ?? DEFAULT_ADSENSE_SLOT;

  return {
    enabled: Boolean(client),
    client,
    slots: {
      home,
      tool,
      sidebar,
    },
  };
}

/**
 * Active or trialing Pro and Business subscribers get a guaranteed ad-free
 * workspace. Guests and Free-tier accounts see non-intrusive ad/support slots.
 */
export function isAdFreePlan(snapshot: BillingSnapshot | null): boolean {
  if (!snapshot) return false;
  const isPaidPlan = snapshot.plan === "pro" || snapshot.plan === "business";
  const isActiveStatus = snapshot.status === "active" || snapshot.status === "trialing";
  return isPaidPlan && isActiveStatus;
}

export function shouldShowAds(snapshot: BillingSnapshot | null): boolean {
  return !isAdFreePlan(snapshot);
}
