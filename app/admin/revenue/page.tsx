import type { Metadata } from "next";
import { AdminRevenueClient } from "@/components/admin/AdminRevenueClient";
import { getAdsConfig } from "@/lib/billing/ads";
import { getRewardedAdsConfig } from "@/lib/billing/ad-rewards";
import { isPaymentGatewaysPaused } from "@/lib/billing/provider";

export const metadata: Metadata = {
  title: "Revenue & Usage",
};

export const dynamic = "force-dynamic";

export default function AdminRevenuePage() {
  const adsConfig = getAdsConfig();
  const rewardedConfig = getRewardedAdsConfig();
  const gatewaysPaused = isPaymentGatewaysPaused();

  return (
    <AdminRevenueClient
      adsStatus={{
        enabled: adsConfig.enabled,
        client: adsConfig.client,
        homeSlot: Boolean(adsConfig.slots.home),
        toolSlot: Boolean(adsConfig.slots.tool),
        sidebarSlot: Boolean(adsConfig.slots.sidebar),
        rewardedGptUnit: rewardedConfig.liveGptEnabled,
        gatewaysPaused,
      }}
    />
  );
}
