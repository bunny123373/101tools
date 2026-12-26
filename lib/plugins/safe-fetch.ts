import "server-only";

import dns from "node:dns/promises";
import net from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
]);

const FORBIDDEN_REQUEST_HEADERS = new Set([
  "host",
  "cookie",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-length",
  "upgrade",
  "te",
  "trailer",
  "proxy-authorization",
  "proxy-authenticate",
  "proxy-connection",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "forwarded",
]);

export class SafeFetchError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "SafeFetchError";
    this.status = status;
  }
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  // 0.0.0.0/8 (unspecified), 10.0.0.0/8 (RFC1918), 100.64.0.0/10 (CGNAT)
  if (a === 0 || a === 10 || (a === 100 && b >= 64 && b <= 127)) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24, 192.0.2.0/24, 192.168.0.0/16
  if (a === 192 && (b === 168 || b === 0)) return true;
  // 198.18.0.0/15 (benchmarking), 224.0.0.0/4 (multicast), 240.0.0.0/4 (reserved)
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().split("%")[0] ?? "";
  if (normalized === "::" || normalized === "::1") return true;
  // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:a9fe:a9fe)
  if (normalized.startsWith("::ffff:")) {
    const rest = normalized.slice(7);
    if (net.isIP(rest) === 4) {
      return isPrivateIpv4(rest);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1]!, 16);
      const lo = parseInt(hexMatch[2]!, 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIpv4(dotted);
    }
    return true;
  }
  // fc00::/7 (Unique Local Addresses), fe80::/10 (Link-Local), ff00::/8 (Multicast)
  const firstSegment = normalized.split(":")[0] ?? "";
  if (!firstSegment) return true;
  const firstWord = parseInt(firstSegment, 16);
  if (!Number.isFinite(firstWord)) return true;
  if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10
  if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8
  return false;
}

function isBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) return isPrivateIpv6(ip);
  return true;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  options: { allowHttp?: boolean } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SafeFetchError("Please enter a valid web address.", 400);
  }

  const allowedProtocols = options.allowHttp ? ["https:", "http:"] : ["https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new SafeFetchError(
      options.allowHttp
        ? "Only public http:// and https:// web addresses are supported."
        : "Only secure https:// endpoints are allowed for custom webhooks.",
      400,
    );
  }

  if (parsed.username || parsed.password) {
    throw new SafeFetchError("Web addresses with embedded credentials are not permitted.", 400);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new SafeFetchError("Local or private network addresses cannot be accessed.", 400);
  }

  // Strip brackets around IPv6 literals if present.
  const bareHost = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;

  if (net.isIP(bareHost) !== 0) {
    if (isBlockedIp(bareHost)) {
      throw new SafeFetchError("Local or private network addresses cannot be accessed.", 400);
    }
    return parsed;
  }

  let addresses: { address: string; family: number }[];
  try {
    addresses = await dns.lookup(bareHost, { all: true, verbatim: true });
  } catch {
    throw new SafeFetchError("Could not resolve that domain name. Check the URL and try again.", 400);
  }

  if (!addresses || addresses.length === 0) {
    throw new SafeFetchError("Could not resolve that domain name.", 400);
  }

  for (const record of addresses) {
    if (isBlockedIp(record.address)) {
      throw new SafeFetchError("That domain resolves to a private or restricted network address.", 400);
    }
  }

  return parsed;
}

export function sanitizeOutboundHeaders(rawLines: readonly string[] | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!rawLines) return headers;

  for (const line of rawLines.slice(0, 6)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();
    if (!key || !val) continue;
    if (!/^[a-zA-Z0-9-]+$/.test(key)) continue;
    if (/[\r\n]/.test(val)) continue;
    if (FORBIDDEN_REQUEST_HEADERS.has(key.toLowerCase())) continue;
    headers[key] = val.slice(0, 300);
  }

  return headers;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (remaining <= 0) break;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  ok: boolean;
  contentType: string;
  body: string;
  durationMs: number;
}

export async function safeFetchText(
  rawUrl: string,
  options: {
    allowHttp?: boolean;
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
  } = {},
): Promise<SafeFetchResult> {
  const method = options.method ?? "GET";
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 384 * 1024;
  const maxRedirects = options.maxRedirects ?? 3;
  const supportsBody = method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let currentUrl = await assertSafePublicUrl(rawUrl, { allowHttp: options.allowHttp });

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const response = await fetch(currentUrl.toString(), {
        method,
        headers: {
          "User-Agent": "BaluTools-PluginRunner/1.0 (+https://balutools.app)",
          Accept: "application/json, text/html, text/plain, */*;q=0.8",
          ...(options.headers ?? {}),
        },
        ...(supportsBody && options.body !== undefined ? { body: options.body } : {}),
        redirect: "manual",
        signal: controller.signal,
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get("location")
      ) {
        if (hop >= maxRedirects) {
          throw new SafeFetchError("Too many redirects while loading that URL.", 400);
        }
        const location = response.headers.get("location")!;
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = await assertSafePublicUrl(nextUrl, { allowHttp: options.allowHttp });
        continue;
      }

      const contentType = response.headers.get("content-type") ?? "text/plain";
      const body = await readBoundedText(response, maxBytes);
      return {
        finalUrl: currentUrl.toString(),
        status: response.status,
        ok: response.ok,
        contentType,
        body,
        durationMs: Date.now() - startedAt,
      };
    }

    throw new SafeFetchError("Could not complete request after redirects.", 400);
  } catch (error) {
    if (error instanceof SafeFetchError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new SafeFetchError("The remote server took too long to respond (10 s limit).", 504);
    }
    throw new SafeFetchError("Could not reach the remote server. Verify the URL and try again.", 502);
  } finally {
    clearTimeout(timer);
  }
}
