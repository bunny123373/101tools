"use client";

import * as React from "react";
import { recordToolOpen, recordUsage } from "@/lib/user/store";
import { loadAppSettings } from "@/lib/user/settings";

/**
 * Mounted on every tool page. Records the open in the recents rail and bumps
 * the local usage counter that "Trending" is ranked from.
 *
 * When the visitor explicitly opts into anonymous usage counters in Settings,
 * also sends a best-effort `POST /api/analytics/ping` containing only the
 * registry `toolId` (never files, prompts, or identifiers).
 */
export function TrackToolView({ toolId }: { toolId: string }) {
  React.useEffect(() => {
    recordToolOpen(toolId);
    recordUsage(toolId);

    if (loadAppSettings().usageAnalytics) {
      void fetch("/api/analytics/ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toolId }),
        keepalive: true,
      }).catch(() => undefined);
    }
  }, [toolId]);
  return null;
}
