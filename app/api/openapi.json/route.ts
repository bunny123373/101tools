import { NextResponse } from "next/server";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";
import { apiError, withErrorHandling } from "@/lib/api/respond";
import { SITE } from "@/lib/site";
import { TOOL_COUNT, CATEGORIES } from "@/lib/tools/registry";

export const runtime = "nodejs";

/**
 * GET /api/openapi.json — machine-readable OpenAPI 3.1.0 specification for
 * the public Balu Tools HTTP API.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const limit = rateLimit(request, { bucket: "openapi", ...LIMITS.read });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many requests. Please wait a moment.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const spec = {
    openapi: "3.1.0",
    info: {
      title: `${SITE.name} API`,
      version: "1.1.0",
      description: `Public HTTP API for the ${SITE.name} platform (${TOOL_COUNT} tools across ${CATEGORIES.length} categories). All responses use an { ok: boolean } envelope.`,
    },
    servers: [{ url: SITE.url, description: "Default server" }],
    paths: {
      "/api/health": {
        get: {
          summary: "Liveness and configuration summary",
          responses: {
            "200": {
              description: "Service health status (presence flags only, never secret values).",
            },
          },
        },
      },
      "/api/stats": {
        get: {
          summary: "Public catalogue statistics and anonymous usage summary",
          responses: {
            "200": {
              description: "Total counts, processing breakdown, newest tools, and opt-in open counts.",
            },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/categories": {
        get: {
          summary: "List all tool categories with counts and featured tools",
          responses: {
            "200": { description: "Category list with local/server/ai breakdowns." },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/tools": {
        get: {
          summary: "Search and filter the tool catalogue",
          parameters: [
            {
              name: "category",
              in: "query",
              schema: { type: "string", enum: CATEGORIES.map((c) => c.slug) },
              description: "Filter tools by category slug.",
            },
            {
              name: "q",
              in: "query",
              schema: { type: "string" },
              description: "Search across name, description, intro, and keywords.",
            },
            {
              name: "status",
              in: "query",
              schema: { type: "string", enum: ["stable", "beta", "setup-required"] },
              description: "Filter by resolved runtime status.",
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 200, default: 100 },
              description: "Maximum number of tools returned.",
            },
          ],
          responses: {
            "200": { description: "Filtered tool list and category counts." },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/tools/{id}": {
        get: {
          summary: "Get full metadata for a single tool",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string", pattern: "^[a-z0-9-]+$" },
              description: "Tool ID or slug (e.g. image-compressor or ai-chat).",
            },
          ],
          responses: {
            "200": { description: "Tool details and related tools." },
            "400": { description: "Invalid tool identifier." },
            "404": { description: "Tool not found." },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/tools/builder": {
        get: {
          summary: "List buildable tool templates",
          responses: {
            "200": { description: "Catalogue of experimental tool templates." },
            "429": { description: "Rate limited." },
          },
        },
        post: {
          summary: "Map a plain-language request onto an existing tool template",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["description"],
                  properties: {
                    description: { type: "string", minLength: 5, maxLength: 600 },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Matched template descriptor." },
            "422": { description: "Validation failed." },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/analytics/ping": {
        post: {
          summary: "Record an opt-in anonymous tool-open counter",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["toolId"],
                  properties: {
                    toolId: { type: "string", pattern: "^[a-z0-9-]+$", maxLength: 120 },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Anonymous count recorded." },
            "404": { description: "Unknown tool ID." },
            "422": { description: "Validation failed." },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/requests": {
        post: {
          summary: "Submit a new tool request",
          responses: {
            "200": { description: "Request accepted." },
            "422": { description: "Validation failed." },
            "429": { description: "Rate limited." },
          },
        },
      },
      "/api/contact": {
        post: {
          summary: "Submit a contact or feedback message",
          responses: {
            "200": { description: "Message delivered." },
            "422": { description: "Validation failed." },
            "429": { description: "Rate limited." },
          },
        },
      },
    },
  };

  return NextResponse.json(spec, {
    headers: {
      ...rateLimitHeaders(limit),
      "cache-control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
    },
  });
});
