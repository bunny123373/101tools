"use client";

import * as React from "react";

/**
 * Registers the service worker for the offline *shell* only.
 *
 * What this does and does not do, stated plainly:
 *  - It precaches the app shell (HTML/CSS/JS) so the site opens offline and
 *    navigation between visited pages works.
 *  - It does NOT make tools work offline. Tools that need a server or an AI
 *    provider will fail offline, and each of those tools says so in its own UI.
 *
 * No tool UI ever claims offline capability.
 */
export function ServiceWorker() {
  React.useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    if (process.env.NODE_ENV !== "production") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .catch(() => {});
      if (typeof caches !== "undefined") {
        caches
          .keys()
          .then((keys) =>
            Promise.all(keys.filter((k) => k.startsWith("balu-")).map((k) => caches.delete(k))),
          )
          .catch(() => {});
      }
      return;
    }

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {
          // Offline support is a progressive enhancement; a failure is silent by design.
        });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  return null;
}
