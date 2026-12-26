/**
 * Lightweight per-IP sliding-window rate limiter for AI platform & custom
 * plugin API routes. Keys/secrets are never included in rate-limit keys.
 */

export type PlatformRateBucket =
  | "providers-test"
  | "models-discover"
  | "platform-stream"
  | "plugins-write"
  | "plugins-test"
  | "plugins-execute";

const BUCKET_LIMITS: Record<PlatformRateBucket, { max: number; windowMs: number }> = {
  "providers-test": { max: 20, windowMs: 60_000 },
  "models-discover": { max: 30, windowMs: 60_000 },
  "platform-stream": { max: 40, windowMs: 60_000 },
  "plugins-write": { max: 30, windowMs: 60_000 },
  "plugins-test": { max: 25, windowMs: 60_000 },
  "plugins-execute": { max: 40, windowMs: 60_000 },
};

const hitStore = new Map<string, number[]>();
const MAX_STORE_ENTRIES = 2000;

function extractClientKey(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

function pruneIfNeeded(now: number, maxWindow: number): void {
  if (hitStore.size < MAX_STORE_ENTRIES) return;
  for (const [k, hits] of hitStore.entries()) {
    const recent = hits.filter((ts) => now - ts < maxWindow);
    if (recent.length === 0) {
      hitStore.delete(k);
    } else {
      hitStore.set(k, recent);
    }
  }
}

export function checkPlatformRateLimit(
  request: Request,
  bucket: PlatformRateBucket,
): Response | null {
  const config = BUCKET_LIMITS[bucket];
  const now = Date.now();
  pruneIfNeeded(now, config.windowMs);

  const key = `${bucket}:${extractClientKey(request)}`;
  const existing = hitStore.get(key) ?? [];
  const recent = existing.filter((ts) => now - ts < config.windowMs);

  if (recent.length >= config.max) {
    const oldest = recent[0] ?? now;
    const retryAfter = Math.max(1, Math.ceil((config.windowMs - (now - oldest)) / 1000));
    return Response.json(
      {
        ok: false,
        error: `Too many requests. Please wait ${retryAfter}s and try again.`,
        code: "rate_limited",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retryAfter),
        },
      },
    );
  }

  recent.push(now);
  hitStore.set(key, recent);
  return null;
}
