import { z } from "zod";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  url: z.string().trim().url().max(2_048),
  strategy: z.enum(["mobile", "desktop"]).default("mobile"),
});

function isPublicWebUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    if (url.username || url.password) return false;

    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80:")
    ) return false;

    // Reject IP literals. PSI is intended for public websites, not private
    // network diagnostics. This also avoids obvious loopback/private IPv4 use.
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":")) return false;
    return host.includes(".");
  } catch {
    return false;
  }
}

/**
 * POST /api/tools/developer/website-speed
 * Proxies Google PageSpeed Insights without exposing the optional API key.
 * Only public HTTP(S) hostnames are accepted.
 */
export const POST = withErrorHandling(async (request: Request) => {
  const limit = rateLimit(request, { bucket: "website-speed", ...LIMITS.heavy });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many speed checks. Please wait before trying again.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const parsed = await parseJson(request, requestSchema, { maxBytes: 4 * 1024 });
  if (!parsed.ok) return parsed.response;

  if (!isPublicWebUrl(parsed.data.url)) {
    return apiError("validation_failed", "Enter a public website URL using http or https.", {
      fields: { url: "Private, local, IP-literal and non-HTTP URLs are not supported." },
      headers: rateLimitHeaders(limit),
    });
  }

  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", parsed.data.url);
  endpoint.searchParams.set("strategy", parsed.data.strategy);
  endpoint.searchParams.append("category", "PERFORMANCE");
  endpoint.searchParams.append("category", "ACCESSIBILITY");
  endpoint.searchParams.append("category", "BEST_PRACTICES");
  endpoint.searchParams.append("category", "SEO");
  if (process.env.PAGESPEED_API_KEY) {
    endpoint.searchParams.set("key", process.env.PAGESPEED_API_KEY);
  }

  const upstream = await fetch(endpoint, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(45_000),
    cache: "no-store",
  });

  if (!upstream.ok) {
    if (upstream.status === 429) {
      return apiError("rate_limited", "Google PageSpeed quota is temporarily exhausted. Try again later.", {
        headers: rateLimitHeaders(limit),
      });
    }
    return apiError("upstream_error", "Google PageSpeed could not analyse that website right now.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const data = await upstream.json() as {
    lighthouseResult?: {
      categories?: Record<string, { score?: number | null; title?: string }>;
      audits?: Record<string, { id?: string; title?: string; score?: number | null; displayValue?: string; description?: string }>;
      fetchTime?: string;
      finalUrl?: string;
    };
    loadingExperience?: unknown;
    originLoadingExperience?: unknown;
  };

  const lighthouse = data.lighthouseResult;
  if (!lighthouse?.categories) {
    return apiError("upstream_error", "PageSpeed returned an incomplete report. Please try again.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const categories = Object.entries(lighthouse.categories).map(([id, category]) => ({
    id,
    title: category.title ?? id,
    score: category.score == null ? null : Math.round(category.score * 100),
  }));

  const opportunities = Object.values(lighthouse.audits ?? {})
    .filter((audit) => audit.score !== undefined && audit.score !== null && audit.score < 1)
    .slice(0, 20)
    .map((audit) => ({
      id: audit.id,
      title: audit.title,
      score: audit.score == null ? null : Math.round(audit.score * 100),
      displayValue: audit.displayValue,
      description: audit.description,
    }));

  return apiOk(
    {
      report: {
        requestedUrl: parsed.data.url,
        finalUrl: lighthouse.finalUrl ?? parsed.data.url,
        strategy: parsed.data.strategy,
        fetchTime: lighthouse.fetchTime ?? null,
        categories,
        opportunities,
      },
    },
    {
      headers: {
        ...rateLimitHeaders(limit),
        "cache-control": "no-store",
      },
    },
  );
});
