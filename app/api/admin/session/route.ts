import { z } from "zod";
import { NextResponse } from "next/server";
import { apiError, parseJson, withErrorHandling } from "@/lib/api/respond";
import { rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import {
  buildAdminSessionCookieHeader,
  buildClearAdminSessionCookieHeader,
  getAdminMode,
  isSameOriginRequest,
  verifyAdminSecret,
} from "@/lib/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" } as const;

const signInSchema = z
  .object({
    password: z.string().min(1).max(512).optional(),
    secret: z.string().min(1).max(512).optional(),
  })
  .refine((data) => Boolean(data.password || data.secret), {
    message: "Enter the admin password.",
  });

/**
 * POST /api/admin/session — exchange ADMIN_PASSWORD (or ADMIN_SECRET / AUTH_SECRET)
 * for a signed httpOnly session cookie.
 *
 * Rate limited to 5 attempts per minute per IP with constant-time comparison and
 * same-origin validation.
 */
export const POST = withErrorHandling(async (request: Request) => {
  if (getAdminMode() === "disabled") {
    return apiError(
      "not_configured",
      "Admin access is not configured. Set ADMIN_PASSWORD (or ADMIN_SECRET / AUTH_SECRET) in your .env file.",
      { headers: NO_STORE },
    );
  }

  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Cross-origin sign-in requests are not allowed." } },
      { status: 403, headers: NO_STORE },
    );
  }

  const limit = rateLimit(request, { bucket: "admin-signin", limit: 5, windowMs: 60_000 });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many attempts. Wait a minute and try again.", {
      headers: { ...NO_STORE, ...rateLimitHeaders(limit) },
    });
  }

  const parsed = await parseJson(request, signInSchema, { maxBytes: 1024 });
  if (!parsed.ok) return parsed.response;

  const candidate = parsed.data.password ?? parsed.data.secret ?? "";
  if (!verifyAdminSecret(candidate)) {
    return apiError("unauthorized", "That password was not accepted.", { headers: NO_STORE });
  }

  const response = NextResponse.json({ ok: true, signedIn: true }, { headers: NO_STORE });
  response.headers.append("set-cookie", buildAdminSessionCookieHeader(request));
  return response;
});

/** DELETE /api/admin/session — sign out and clear the session cookie. */
export const DELETE = withErrorHandling(async (request: Request) => {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Cross-origin sign-out requests are not allowed." } },
      { status: 403, headers: NO_STORE },
    );
  }

  const limit = rateLimit(request, { bucket: "admin-signin", limit: 20, windowMs: 60_000 });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many requests.", {
      headers: { ...NO_STORE, ...rateLimitHeaders(limit) },
    });
  }

  const response = NextResponse.json({ ok: true, signedIn: false }, { headers: NO_STORE });
  response.headers.append("set-cookie", buildClearAdminSessionCookieHeader(request));
  return response;
});
