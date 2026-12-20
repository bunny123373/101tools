import { apiError, apiOk, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { CATEGORIES, TOOLS } from "@/lib/tools/registry";
import { resolveToolStatus } from "@/lib/tools/runtime";

export const runtime = "nodejs";

/**
 * GET /api/categories — full list of tool categories with live counts and
 * processing breakdown (local vs server vs AI).
 */
export const GET = withErrorHandling(async (request: Request) => {
  const limit = rateLimit(request, { bucket: "categories", ...LIMITS.read });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many requests. Please wait a moment.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const categories = CATEGORIES.map((category) => {
    const items = TOOLS.filter((tool) => tool.category === category.slug);
    const breakdown = { local: 0, server: 0, ai: 0 };
    let readyCount = 0;

    for (const tool of items) {
      if (tool.processing === "local") breakdown.local += 1;
      else if (tool.processing === "server") breakdown.server += 1;
      else if (tool.processing === "ai") breakdown.ai += 1;
      if (resolveToolStatus(tool) === "stable" || resolveToolStatus(tool) === "beta") {
        readyCount += 1;
      }
    }

    const featured = items
      .filter((tool) => tool.popular)
      .slice(0, 3)
      .map((tool) => ({ id: tool.id, name: tool.name, route: tool.route }));

    return {
      slug: category.slug,
      name: category.name,
      route: category.route,
      description: category.description,
      toolCount: items.length,
      readyCount,
      processing: breakdown,
      featured,
    };
  });

  return apiOk(
    {
      count: categories.length,
      totalTools: TOOLS.length,
      categories,
    },
    {
      headers: {
        ...rateLimitHeaders(limit),
        "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      },
    },
  );
});
