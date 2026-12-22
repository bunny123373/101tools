import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

/**
 * Admin access control.
 *
 * There is no default credential anywhere in this repository, and there is no
 * hardcoded password. Supported environment variables, in priority order:
 *
 *   1. `ADMIN_PASSWORD` set → password login form backed by an HMAC-signed
 *      `HttpOnly` session cookie (`balu_admin`).
 *   2. `AUTH_SECRET` set    → signed session cookies (compatible with auth flows).
 *   3. `ADMIN_SECRET` set   → signed session cookies from the sign-in form, or
 *      `Authorization: Bearer` / `x-admin-token` header matching it.
 *   4. None set             → /admin is completely disabled (503) so a fresh
 *      clone cannot be brute-forced into an admin panel.
 */

const SESSION_COOKIE = "balu_admin";
const SESSION_TTL_SECONDS = 60 * 60 * 8;

export type AdminMode = "password" | "session" | "token" | "disabled";

const globalForAdmin = globalThis as typeof globalThis & {
  __baluAdminSigningKey?: string;
};

function readEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function getAdminMode(): AdminMode {
  if (readEnv("ADMIN_PASSWORD")) return "password";
  if (readEnv("AUTH_SECRET")) return "session";
  if (readEnv("ADMIN_SECRET")) return "token";
  return "disabled";
}

function getPrimaryCredential(): string {
  return readEnv("ADMIN_PASSWORD") || readEnv("ADMIN_SECRET") || readEnv("AUTH_SECRET");
}

function getSessionSigningSecret(): string {
  const configured = readEnv("AUTH_SECRET") || readEnv("ADMIN_SECRET");
  if (configured) return configured;

  // Ephemeral process-local signing key when only ADMIN_PASSWORD is set.
  // Never persisted to disk or exposed to clients.
  if (!globalForAdmin.__baluAdminSigningKey) {
    globalForAdmin.__baluAdminSigningKey = randomBytes(32).toString("hex");
  }
  return globalForAdmin.__baluAdminSigningKey;
}

/** Short credential fingerprint embedded in sessions so rotating the password revokes old cookies. */
function getCredentialFingerprint(credential: string): string {
  return createHash("sha256").update(credential, "utf8").digest("base64url").slice(0, 12);
}

/** Constant-time string comparison. Length mismatch still burns a comparison safely. */
function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "utf8");
  const bufferB = Buffer.from(b, "utf8");
  if (bufferA.length !== bufferB.length) {
    timingSafeEqual(bufferA, bufferA);
    return false;
  }
  return timingSafeEqual(bufferA, bufferB);
}

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function isSecureRequest(request?: Request): boolean {
  const forwardedProto = request?.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;

  if (request?.url) {
    try {
      if (new URL(request.url).protocol === "https:") return true;
    } catch {
      // Ignore malformed URLs and fall through to origin/env checks.
    }
  }

  const origin = request?.headers.get("origin") ?? "";
  if (origin.startsWith("https://")) return true;

  if (!request) {
    if (readEnv("APP_URL").startsWith("https://")) return true;
    if (process.env.NODE_ENV === "production") return true;
  }

  return false;
}

function formatCookie(value: string, maxAge: number, secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=${value}`, "Path=/", `Max-Age=${maxAge}`, "HttpOnly"];
  if (secure) {
    // SameSite=None + Partitioned is required for cookies inside cross-site HTTPS iframes.
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
}

/**
 * Verifies that browser-originated mutations come from the same host.
 * Non-browser CLI requests without an Origin or cross-site Fetch Metadata header are allowed.
 */
export function isSameOriginRequest(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  const origin = request.headers.get("origin")?.trim();

  if (!origin) {
    return secFetchSite !== "cross-site";
  }

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const allowedHosts = new Set<string>();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = request.headers.get("host")?.trim();
  if (forwardedHost) allowedHosts.add(forwardedHost.toLowerCase());
  if (host) allowedHosts.add(host.toLowerCase());

  try {
    allowedHosts.add(new URL(request.url).host.toLowerCase());
  } catch {
    // Ignore malformed request URL.
  }

  for (const envUrl of [readEnv("APP_URL"), readEnv("NEXT_PUBLIC_SITE_URL")]) {
    if (!envUrl) continue;
    try {
      allowedHosts.add(new URL(envUrl).host.toLowerCase());
    } catch {
      // Ignore malformed env URL.
    }
  }

  return allowedHosts.has(originHost);
}

/**
 * Verifies a candidate password or secret in constant time.
 *
 * When `ADMIN_PASSWORD` is configured, only that password unlocks the login form.
 * Otherwise falls back to `ADMIN_SECRET`, then `AUTH_SECRET`.
 */
export function verifyAdminSecret(candidate: string): boolean {
  const expected = getPrimaryCredential();
  if (!expected || !candidate) return false;
  return safeEqual(candidate, expected);
}

/** Builds the `Set-Cookie` header for a new signed admin session. */
export function buildAdminSessionCookieHeader(request?: Request): string {
  const credential = getPrimaryCredential();
  if (!credential) {
    throw new Error("Cannot issue admin session cookie without a configured credential.");
  }

  const issued = String(Date.now());
  const fingerprint = getCredentialFingerprint(credential);
  const payload = `${issued}.${fingerprint}`;
  const signature = signPayload(payload, getSessionSigningSecret());
  const value = `${payload}.${signature}`;

  return formatCookie(value, SESSION_TTL_SECONDS, isSecureRequest(request));
}

/** Builds the `Set-Cookie` header that clears the admin session cookie. */
export function buildClearAdminSessionCookieHeader(request?: Request): string {
  return formatCookie("", 0, isSecureRequest(request));
}

export async function createAdminSession(request?: Request): Promise<void> {
  if (!getPrimaryCredential()) return;
  const store = await cookies();
  const issued = String(Date.now());
  const fingerprint = getCredentialFingerprint(getPrimaryCredential());
  const payload = `${issued}.${fingerprint}`;
  const signature = signPayload(payload, getSessionSigningSecret());
  const secure = isSecureRequest(request);

  store.set(SESSION_COOKIE, `${payload}.${signature}`, {
    httpOnly: true,
    sameSite: secure ? "none" : "lax",
    secure,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    ...(secure ? { partitioned: true } : {}),
  });
}

export async function clearAdminSession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

function verifySessionCookieValue(value: string): boolean {
  const credential = getPrimaryCredential();
  if (!credential || !value) return false;

  const parts = value.split(".");
  if (parts.length !== 3) return false;

  const [issued, fingerprint, signature] = parts;
  if (!issued || !fingerprint || !signature || !/^\d+$/.test(issued)) return false;

  const issuedMs = Number(issued);
  const ageMs = Date.now() - issuedMs;
  if (!Number.isFinite(issuedMs) || ageMs < -60_000 || ageMs > SESSION_TTL_SECONDS * 1000) {
    return false;
  }

  const expectedFingerprint = getCredentialFingerprint(credential);
  if (!safeEqual(fingerprint, expectedFingerprint)) return false;

  const expectedSignature = signPayload(`${issued}.${fingerprint}`, getSessionSigningSecret());
  return safeEqual(signature, expectedSignature);
}

async function hasValidSession(): Promise<boolean> {
  if (getAdminMode() === "disabled") return false;
  const store = await cookies();
  const value = store.get(SESSION_COOKIE)?.value;
  return value ? verifySessionCookieValue(value) : false;
}

/**
 * Checks admin access for a route handler. Accepts a valid signed session cookie
 * in all configured modes, or an `Authorization: Bearer` / `x-admin-token` header
 * matching `ADMIN_SECRET` or `ADMIN_PASSWORD`.
 */
export async function isAdminRequest(request: Request): Promise<boolean> {
  if (getAdminMode() === "disabled") return false;
  if (await hasValidSession()) return true;

  const tokenCredential = readEnv("ADMIN_SECRET") || readEnv("ADMIN_PASSWORD");
  if (!tokenCredential) return false;

  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  const header = request.headers.get("x-admin-token")?.trim() ?? "";

  return [bearer, header].some((candidate) => candidate && safeEqual(candidate, tokenCredential));
}

/** Middleware-style guard for the /admin pages. */
export async function requireAdmin(): Promise<
  { ok: true } | { ok: false; response: NextResponse }
> {
  const mode = getAdminMode();

  if (mode === "disabled") {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: {
            code: "not_configured",
            message:
              "Admin access is not configured. Set ADMIN_PASSWORD (or ADMIN_SECRET / AUTH_SECRET) " +
              "in your .env file, then restart the server.",
          },
        },
        { status: 503 },
      ),
    };
  }

  if (await hasValidSession()) return { ok: true };

  return {
    ok: false,
    response: NextResponse.json(
      { ok: false, error: { code: "unauthorized", message: "Sign in to continue." } },
      { status: 401 },
    ),
  };
}
