"use client";

import * as React from "react";
import { WifiOff } from "lucide-react";
import { useMounted } from "@/lib/hooks";

/**
 * Non-intrusive offline badge that informs the visitor when connectivity drops
 * so server/AI tool errors never come as a surprise.
 */
export function OfflineIndicator() {
  const mounted = useMounted();
  const [online, setOnline] = React.useState(true);

  React.useEffect(() => {
    setOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (!mounted || online) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[max(16px,var(--safe-bottom))] left-[max(16px,var(--safe-left))] z-40 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-[var(--surface-card)] px-3 py-2 text-xs font-medium text-[var(--text-ink)] shadow-xl"
    >
      <WifiOff className="size-3.5 shrink-0 text-amber-400" aria-hidden="true" />
      <span>Offline — browser tools still work</span>
    </div>
  );
}
