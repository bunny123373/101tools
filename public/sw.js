/* eslint-disable no-restricted-globals */
/**
 * Balu Tools service worker — OFFLINE SHELL ONLY.
 *
 * Honest scope, stated up front:
 *   ✔ Works offline: the app shell (HTML/CSS/JS/fonts/icons) and any tool page
 *     you have already visited, so you can browse and open tools with no network.
 *   ✘ Does NOT work offline: anything that needs a server or an AI provider.
 *     Those tools detect the failure and tell you. We never claim they work.
 *
 * Strategy:
 *   - Navigations: network-first with a cache fallback, so a fresh deploy is
 *     picked up immediately but the site still opens on a dead connection.
 *     When launched via start_url (`/?source=pwa`) offline, matches cached `/`.
 *     When an uncached route fails offline, serves precached `/offline`.
 *   - Static build assets (`/_next/static/...`, `/icons/...`): cache-first,
 *     immutable hashed assets and PWA icons.
 *   - Everything else (API calls, AI routes, uploads, RSC payloads, personal
 *     account/workspace pages): NEVER cached.
 */

const VERSION = "balu-v4";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const PAGE_CACHE = `${VERSION}-pages`;

const SHELL_URLS = [
  "/",
  "/tools",
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/apple-touch-icon.png",
];

const EXCLUDED_PATHS = new Set([
  "/dashboard",
  "/favorites",
  "/recent",
  "/gmail",
  "/drive",
  "/calendar",
  "/plugins",
]);

/** Same-origin requests we must never intercept or cache. */
function isExcluded(url) {
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith("/api/")) return true;
  if (url.pathname.startsWith("/admin")) return true;
  if (url.pathname.startsWith("/auth")) return true;
  if (url.pathname.startsWith("/_next/webpack-hmr")) return true;
  if (url.pathname.includes("turbopack") || url.pathname.includes("hmr-client")) return true;
  if (url.searchParams.has("_rsc")) return true;
  return EXCLUDED_PATHS.has(url.pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          SHELL_URLS.map(async (url) => {
            const response = await fetch(new Request(url, { cache: "reload" }));
            if (response.ok) {
              await cache.put(url, response);
            }
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("balu-") && ![SHELL_CACHE, ASSET_CACHE, PAGE_CACHE].includes(key),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  // The dashboard's "clear local data" action asks us to drop the caches.
  // localStorage is owned by the UI; we only clear what we control.
  if (event.data === "CLEAR_CACHES" || event.data?.type === "CLEAR_CACHES") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
    );
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  // Only GET is cacheable. POST/PUT/DELETE must always hit the network.
  if (request.method !== "GET") return;

  // Do not intercept or cache Next.js RSC flight/prefetch requests.
  if (request.headers.get("RSC") === "1" || request.headers.get("Next-Router-Prefetch") === "1") {
    return;
  }

  const url = new URL(request.url);
  if (isExcluded(url)) return;

  // Content-hashed Next.js build output & icons:
  // - Never cache HTML error pages or non-immutable (no-cache / no-store) dev chunks.
  // - Use cache-first only for immutable assets; network-first otherwise so restarts never poison chunks.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/opengraph-image.png"
  ) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          const cachedType = (cached.headers.get("content-type") || "").toLowerCase();
          const cachedCC = (cached.headers.get("cache-control") || "").toLowerCase();
          if (
            !cachedType.includes("text/html") &&
            (cachedCC.includes("immutable") || !url.pathname.startsWith("/_next/static/"))
          ) {
            return cached;
          }
          await cache.delete(request);
        }
        try {
          const response = await fetch(request);
          const contentType = (response.headers.get("content-type") || "").toLowerCase();
          const cacheControl = (response.headers.get("cache-control") || "").toLowerCase();
          const cacheable =
            response.ok &&
            response.type === "basic" &&
            !contentType.includes("text/html") &&
            !cacheControl.includes("no-store") &&
            !cacheControl.includes("no-cache");
          if (cacheable) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          return cached || Response.error();
        }
      }),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const contentType = (response.headers.get("content-type") || "").toLowerCase();
          if (
            response.ok &&
            response.type === "basic" &&
            !response.redirected &&
            contentType.includes("text/html")
          ) {
            const cache = await caches.open(PAGE_CACHE);
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cached = await caches.match(request);
          if (cached) return cached;

          // Match manifest start_url (`/?source=pwa`) against cached `/` shell offline.
          if (url.pathname === "/") {
            const rootShell = await caches.match("/");
            if (rootShell) return rootShell;
          }

          // Serve the dedicated precached offline shell for unvisited routes.
          const offlinePage = await caches.match("/offline");
          if (offlinePage) return offlinePage;

          const fallbackShell = await caches.match("/");
          if (fallbackShell) return fallbackShell;

          return new Response(
            "<!doctype html><meta charset=utf-8><title>Offline</title>" +
              "<body style='background:#050505;color:#fff;font-family:system-ui;padding:3rem'>" +
              "<h1>You are offline</h1>" +
              "<p style='color:#8a8a8a'>The Balu Tools shell is not cached yet. Reconnect once and it will work offline from then on.</p>",
            { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
          );
        }
      })(),
    );
  }
});
