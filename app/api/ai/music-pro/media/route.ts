import { NextResponse } from "next/server";
import dns from "node:dns/promises";
import net from "node:net";
import { NO_STORE } from "../../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PROXY_BYTES = 50 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function isPrivateIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    const [a = 0, b = 0] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")) {
      return true;
    }
    if (lower.startsWith("::ffff:")) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function validatePublicHttpsUrl(raw: string | null): Promise<URL | null> {
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    net.isIP(host)
  ) {
    return null;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
      return null;
    }
  } catch {
    return null;
  }

  return parsed;
}

function safeFilename(raw: string | null): string {
  const clean = (raw ?? "ai-song.mp3")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return clean || "ai-song.mp3";
}

async function fetchPublicAudio(startUrl: string): Promise<Response> {
  let currentUrl: string | null = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const safeUrl = await validatePublicHttpsUrl(currentUrl);
    if (!safeUrl) {
      throw new Error("Blocked unsafe or non-public media URL.");
    }
    const res = await fetch(safeUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(45_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new Error("Upstream redirect missing location.");
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects while fetching audio media.");
}

interface CachedMedia {
  buffer: Buffer;
  contentType: string;
  expiresAt: number;
}

const MEDIA_CACHE = new Map<string, CachedMedia>();
const MEDIA_CACHE_MAX_ENTRIES = 6;
const MEDIA_CACHE_MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MEDIA_CACHE_TTL_MS = 5 * 60_000;

function getCachedMedia(url: string): CachedMedia | null {
  const hit = MEDIA_CACHE.get(url);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    MEDIA_CACHE.delete(url);
    return null;
  }
  // Refresh LRU order
  MEDIA_CACHE.delete(url);
  MEDIA_CACHE.set(url, hit);
  return hit;
}

function setCachedMedia(url: string, contentType: string, buffer: Buffer): void {
  if (buffer.byteLength > MEDIA_CACHE_MAX_ENTRY_BYTES) return;
  const now = Date.now();
  for (const [k, v] of MEDIA_CACHE) {
    if (now > v.expiresAt) MEDIA_CACHE.delete(k);
  }
  while (MEDIA_CACHE.size >= MEDIA_CACHE_MAX_ENTRIES) {
    const oldest = MEDIA_CACHE.keys().next().value;
    if (oldest === undefined) break;
    MEDIA_CACHE.delete(oldest);
  }
  MEDIA_CACHE.set(url, { buffer, contentType, expiresAt: now + MEDIA_CACHE_TTL_MS });
}

function parseByteRange(header: string | null, totalLength: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";

  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, totalLength - suffix);
    return { start, end: totalLength - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : totalLength - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalLength || end < start) {
    return "invalid";
  }
  return { start, end: Math.min(end, totalLength - 1) };
}

function buildMediaResponse(
  request: Request,
  buffer: Buffer,
  contentType: string,
  download: boolean,
  filename: string,
): Response {
  const total = buffer.byteLength;
  const baseHeaders: Record<string, string> = {
    ...NO_STORE,
    "Content-Type": contentType || "audio/mpeg",
    "Accept-Ranges": "bytes",
  };
  if (download) {
    baseHeaders["Content-Disposition"] = `attachment; filename="${filename}"`;
  }

  const range = download ? null : parseByteRange(request.headers.get("range"), total);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes */${total}`,
      },
    });
  }

  if (range) {
    const slice = buffer.subarray(range.start, range.end + 1);
    return new Response(new Uint8Array(slice), {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${range.start}-${range.end}/${total}`,
        "Content-Length": String(slice.byteLength),
      },
    });
  }

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(total),
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const rawTarget = reqUrl.searchParams.get("url");
  const download = reqUrl.searchParams.get("download") === "1";
  const filename = safeFilename(reqUrl.searchParams.get("filename"));

  try {
    if (!rawTarget) {
      return NextResponse.json({ ok: false, error: "Missing media URL." }, { status: 400, headers: NO_STORE });
    }

    const cached = getCachedMedia(rawTarget);
    if (cached) {
      return buildMediaResponse(request, cached.buffer, cached.contentType, download, filename);
    }

    const upstream = await fetchPublicAudio(rawTarget);
    if (!upstream.ok) {
      return NextResponse.json(
        { ok: false, error: `Upstream media returned HTTP ${upstream.status}.` },
        { status: 502, headers: NO_STORE },
      );
    }

    const contentType = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    const isAudio =
      contentType.startsWith("audio/") ||
      contentType === "application/octet-stream" ||
      contentType === "video/mp4";
    const isImage =
      contentType === "image/jpeg" ||
      contentType === "image/png" ||
      contentType === "image/webp" ||
      contentType === "image/gif" ||
      contentType === "image/avif";
    const isAllowed = isAudio || isImage;

    if (!isAllowed) {
      return NextResponse.json(
        { ok: false, error: "Upstream response is not supported audio or image media." },
        { status: 415, headers: NO_STORE },
      );
    }

    const declaredLength = Number(upstream.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Audio file exceeds the proxy size limit." },
        { status: 413, headers: NO_STORE },
      );
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength > MAX_PROXY_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Audio file exceeds the proxy size limit." },
        { status: 413, headers: NO_STORE },
      );
    }

    setCachedMedia(rawTarget, contentType || "audio/mpeg", buffer);
    return buildMediaResponse(request, buffer, contentType || "audio/mpeg", download, filename);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not fetch audio media.";
    const status = message.includes("Blocked unsafe") ? 400 : 502;
    return NextResponse.json({ ok: false, error: message }, { status, headers: NO_STORE });
  }
}
