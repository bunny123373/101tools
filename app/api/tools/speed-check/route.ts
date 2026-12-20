import { NextResponse } from "next/server";
import dns from "node:dns/promises";
import net from "node:net";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4) return true;
    const [a = 0, b = 0] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:")) {
      return true;
    }
    if (lower.startsWith("::ffff:")) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(raw: string): Promise<URL> {
  const trimmed = raw.trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(normalized);

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  const host = url.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Private or local addresses cannot be checked.");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error("Private IP addresses cannot be checked.");
    }
    return url;
  }
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0) {
    throw new Error("Could not resolve that domain name.");
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error("That domain resolves to a private network address.");
    }
  }
  return url;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
    if (!body || typeof body.url !== "string" || !body.url.trim()) {
      return NextResponse.json({ ok: false, error: "Enter a website URL to test." }, { status: 400 });
    }

    const targetUrl = await assertSafePublicUrl(body.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const startedAt = performance.now();

    let response: Response;
    try {
      response = await fetch(targetUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "BaluToolsSpeedChecker/1.0 (+https://balutools.app)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Encoding": "gzip, deflate, br",
        },
      });
    } finally {
      clearTimeout(timer);
    }

    const ttfbMs = Math.round(performance.now() - startedAt);
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let truncated = false;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes <= MAX_BODY_BYTES) {
            chunks.push(value);
          } else {
            truncated = true;
            await reader.cancel();
            break;
          }
        }
      }
    }

    const totalMs = Math.round(performance.now() - startedAt);
    const merged = new Uint8Array(chunks.reduce((sum, c) => sum + c.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const html = new TextDecoder("utf-8", { fatal: false }).decode(merged);
    const contentType = response.headers.get("content-type") ?? "";
    const isHtml = contentType.toLowerCase().includes("text/html") || html.trimStart().startsWith("<");

    const scriptCount = isHtml ? (html.match(/<script\b[^>]*\bsrc=/gi) ?? []).length : 0;
    const stylesheetCount = isHtml
      ? (html.match(/<link\b[^>]*rel=["']?stylesheet["']?/gi) ?? []).length
      : 0;
    const imageCount = isHtml ? (html.match(/<img\b/gi) ?? []).length : 0;
    const hasTitle = isHtml ? /<title\b[^>]*>[^<]+<\/title>/i.test(html) : false;
    const hasMetaDesc = isHtml ? /<meta\b[^>]*name=["']?description["']?/i.test(html) : false;
    const hasViewport = isHtml ? /<meta\b[^>]*name=["']?viewport["']?/i.test(html) : false;

    const headers = {
      contentEncoding: response.headers.get("content-encoding") ?? "none",
      cacheControl: response.headers.get("cache-control") ?? "not set",
      server: response.headers.get("server") ?? "not disclosed",
      hsts: Boolean(response.headers.get("strict-transport-security")),
      csp: Boolean(response.headers.get("content-security-policy")),
      xContentTypeOptions: response.headers.get("x-content-type-options") ?? "not set",
      location: response.headers.get("location") ?? null,
    };

    const recommendations: { severity: "good" | "warn" | "info"; title: string; detail: string }[] = [];
    if (ttfbMs <= 300) {
      recommendations.push({ severity: "good", title: "Fast server response (TTFB)", detail: `${ttfbMs} ms time to first byte is responsive.` });
    } else if (ttfbMs <= 800) {
      recommendations.push({ severity: "warn", title: "Moderate TTFB", detail: `${ttfbMs} ms time to first byte. Enable edge caching or optimize backend queries.` });
    } else {
      recommendations.push({ severity: "warn", title: "Slow TTFB", detail: `${ttfbMs} ms exceeds 800 ms. Consider CDN caching and faster server response.` });
    }

    if (headers.contentEncoding === "none" && totalBytes > 1024) {
      recommendations.push({ severity: "warn", title: "Compression not detected", detail: "Enable Brotli (br) or gzip on your server to cut HTML transfer size." });
    } else if (headers.contentEncoding !== "none") {
      recommendations.push({ severity: "good", title: `Compression active (${headers.contentEncoding})`, detail: "Transfer encoding reduces bytes sent over the network." });
    }

    if (targetUrl.protocol === "https:" && !headers.hsts) {
      recommendations.push({ severity: "info", title: "Add HSTS header", detail: "Strict-Transport-Security helps browsers enforce HTTPS directly." });
    }
    if (isHtml && !hasMetaDesc) {
      recommendations.push({ severity: "warn", title: "Missing meta description", detail: "Add a <meta name=\"description\"> tag for clearer search snippets." });
    }
    if (isHtml && !hasViewport) {
      recommendations.push({ severity: "warn", title: "Missing mobile viewport tag", detail: "Include <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">." });
    }
    if (scriptCount > 10) {
      recommendations.push({ severity: "warn", title: `${scriptCount} external scripts found`, detail: "Consider deferring or bundling non-critical JavaScript." });
    }

    // Score heuristic based strictly on measured response metrics.
    let score = 100;
    if (ttfbMs > 300) score -= Math.min(25, Math.round((ttfbMs - 300) / 40));
    if (totalMs > 900) score -= Math.min(15, Math.round((totalMs - 900) / 100));
    if (totalBytes > 250 * 1024) score -= 12;
    if (headers.contentEncoding === "none" && totalBytes > 1024) score -= 12;
    if (scriptCount > 10) score -= 8;
    if (response.status >= 400) score -= 25;
    if (isHtml && !hasMetaDesc) score -= 5;
    if (isHtml && !hasViewport) score -= 8;
    score = Math.max(0, Math.min(100, score));

    return NextResponse.json({
      ok: true,
      url: targetUrl.toString(),
      status: response.status,
      statusText: response.statusText,
      contentType,
      ttfbMs,
      totalMs,
      bytes: totalBytes,
      truncated,
      score,
      https: targetUrl.protocol === "https:",
      assets: {
        scripts: scriptCount,
        stylesheets: stylesheetCount,
        images: imageCount,
      },
      seo: {
        hasTitle,
        hasMetaDesc,
        hasViewport,
      },
      headers,
      recommendations,
    });
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    const message = isAbort
      ? "The target website took longer than 10 seconds to respond."
      : error instanceof Error
        ? error.message
        : "Could not check that URL.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
