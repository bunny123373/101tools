"use client";

import * as React from "react";

const CHUNK_RELOAD_KEY = "balu-tools:chunk-reload-attempted";

function isChunkLoadFailure(reason: unknown): boolean {
  if (!reason) return false;
  const name = typeof reason === "object" && "name" in reason ? String((reason as { name?: unknown }).name) : "";
  const message =
    typeof reason === "string"
      ? reason
      : typeof reason === "object" && "message" in reason
        ? String((reason as { message?: unknown }).message)
        : "";
  return (
    name === "ChunkLoadError" ||
    message.includes("ChunkLoadError") ||
    message.includes("Failed to load chunk") ||
    message.includes("Loading chunk")
  );
}

/**
 * Registers the service worker for the offline *shell* only and recovers cleanly
 * from stale chunk hashes after a server restart or fresh deployment.
 */
export function ServiceWorker() {
  React.useEffect(() => {
    const attemptChunkRecovery = (reason: unknown) => {
      if (!isChunkLoadFailure(reason)) return;
      try {
        if (window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === "1") return;
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
      } catch {
        return;
      }
      if (typeof caches !== "undefined") {
        caches
          .keys()
          .then((keys) =>
            Promise.all(keys.filter((k) => k.startsWith("balu-")).map((k) => caches.delete(k))),
          )
          .catch(() => {})
          .finally(() => {
            window.location.reload();
          });
        return;
      }
      window.location.reload();
    };

    const onError = (event: ErrorEvent) => attemptChunkRecovery(event.error ?? event.message);
    const onUnhandledRejection = (event: PromiseRejectionEvent) => attemptChunkRecovery(event.reason);

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    // Clear the single-shot guard once the page finishes loading cleanly.
    const clearGuard = window.setTimeout(() => {
      try {
        window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // Ignore restricted storage contexts.
      }
    }, 10_000);

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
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
      } else {
        const register = () => {
          navigator.serviceWorker
            .register("/sw.js", { scope: "/", updateViaCache: "none" })
            .catch(() => {
              // Offline support is a progressive enhancement; a failure is silent by design.
            });
        };
        if (document.readyState === "complete") register();
        else window.addEventListener("load", register, { once: true });
      }
    }

    return () => {
      window.clearTimeout(clearGuard);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  return null;
}
