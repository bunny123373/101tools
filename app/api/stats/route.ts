import { apiError, apiOk, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { getAnonymousUsageSnapshot } from "@/lib/api/usage-counters";
import { CATEGORIES, TOOLS, TOOL_COUNT } from "@/lib/tools/registry";
import { getAiPublicStatus } from "@/lib/ai/config";
import { resolveToolStatus } from "@/lib/tools/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/stats — public summary of the Balu Tools catalogue, capability
 * flags (presence only, never secrets), and opt-in anonymous open counts.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const limit = rateLimit(request, { bucket: "stats", ...LIMITS.read });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many requests. Please wait a moment.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const byProcessing = { local: 0, server: 0, ai: 0 };
  const byStatus: Record<string, number> = {};

  for (const tool of TOOLS) {
    if (tool.processing === "local") byProcessing.local += 1;
    else if (tool.processing === "server") byProcessing.server += 1;
    else if (tool.processing === "ai") byProcessing.ai += 1;
    const status = resolveToolStatus(tool);
    byStatus[status] = (byStatus[status] ?? 0) + 1;
  }

  const newest = [...TOOLS]
    .sort((a, b) => (b.addedOn ?? "").localeCompare(a.addedOn ?? ""))
    .slice(0, 6)
    .map((tool) => ({
      id: tool.id,
      name: tool.name,
      category: tool.category,
      route: tool.route,
      addedOn: tool.addedOn,
    }));

  const ai = getAiPublicStatus();
  const usage = getAnonymousUsageSnapshot();

  return apiOk(
    {
      totalTools: TOOL_COUNT,
      totalCategories: CATEGORIES.length,
      byProcessing,
      byStatus,
      ai: {
        configured: ai.configured,
        provider: ai.configured ? ai.provider : null,
      },
      newest,
      usage,
      generatedAt: new Date().toISOString(),
    },
    {
      headers: {
        ...rateLimitHeaders(limit),
        "cache-control": "no-store",
      },
    },
  );
});
