import { apiError, apiOk, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { CATEGORIES, TOOLS, getTool } from "@/lib/tools/registry";
import { resolveToolStatus } from "@/lib/tools/runtime";

export const runtime = "nodejs";

/**
 * GET /api/tools/[id] — full machine-readable metadata for a single tool.
 * Looks up by tool `id` or `slug` from the canonical registry.
 */
export const GET = withErrorHandling(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const limit = rateLimit(request, { bucket: "tool-detail", ...LIMITS.read });
    if (!limit.allowed) {
      return apiError("rate_limited", "Too many requests. Please wait a moment.", {
        headers: rateLimitHeaders(limit),
      });
    }

    const { id } = await context.params;
    const rawId = typeof id === "string" ? id.trim().toLowerCase() : "";
    if (!rawId || rawId.length > 120 || !/^[a-z0-9-]+$/.test(rawId)) {
      return apiError("bad_request", "Invalid tool identifier.", {
        headers: rateLimitHeaders(limit),
      });
    }

    const tool =
      getTool(rawId) ?? TOOLS.find((entry) => entry.slug.toLowerCase() === rawId);

    if (!tool) {
      return apiError("not_found", `No tool found with id "${rawId}".`, {
        headers: rateLimitHeaders(limit),
      });
    }

    const category = CATEGORIES.find((entry) => entry.slug === tool.category);
    const related = TOOLS.filter(
      (entry) => entry.category === tool.category && entry.id !== tool.id,
    )
      .slice(0, 6)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        route: entry.route,
        processing: entry.processing,
      }));

    return apiOk(
      {
        tool: {
          id: tool.id,
          slug: tool.slug,
          name: tool.name,
          route: tool.route,
          category: tool.category,
          categoryName: category?.name ?? tool.category,
          description: tool.description,
          intro: tool.intro,
          keywords: tool.keywords,
          processing: tool.processing,
          status: resolveToolStatus(tool),
          popular: tool.popular ?? false,
          addedOn: tool.addedOn,
          ...(tool.status === "setup-required" && tool.setupNote
            ? { setupNote: tool.setupNote }
            : {}),
          related,
        },
      },
      {
        headers: {
          ...rateLimitHeaders(limit),
          "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
        },
      },
    );
  },
);
