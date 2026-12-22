import { getAdsConfig } from "@/lib/billing/ads";

export const dynamic = "force-dynamic";

/**
 * Serves Google AdSense /ads.txt dynamically from NEXT_PUBLIC_ADSENSE_CLIENT.
 *
 * Google expects:
 *   google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0
 */
export function GET(): Response {
  const { enabled, client } = getAdsConfig();
  if (!enabled || !client) {
    return new Response(
      "# Google AdSense is not configured yet. Set NEXT_PUBLIC_ADSENSE_CLIENT to publish ads.txt.\n",
      {
        status: 404,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        },
      },
    );
  }

  const publisherId = client.replace(/^ca-/, "");
  return new Response(`google.com, ${publisherId}, DIRECT, f08c47fec0942fa0\n`, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
