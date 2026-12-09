import { NextResponse } from "next/server";
import { z } from "zod";
import { PLUGIN_LIMITS } from "@/lib/plugins/registry";
import {
  SafeFetchError,
  safeFetchText,
  sanitizeOutboundHeaders,
} from "@/lib/plugins/safe-fetch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const webhookRequestSchema = z.strictObject({
  url: z.string().trim().min(8).max(PLUGIN_LIMITS.webhookUrlMax),
  method: z.enum(["GET", "POST"]).default("POST"),
  headers: z.array(z.string().max(PLUGIN_LIMITS.webhookHeaderLineMax)).max(PLUGIN_LIMITS.webhookHeadersMax).optional(),
  bodyTemplate: z.string().max(PLUGIN_LIMITS.webhookBodyTemplateMax).optional(),
  input: z.string().max(4000).optional(),
});

const MAX_RESPONSE_CHARS = 16_000;

function interpolateBodyTemplate(template: string, input: string): string {
  const trimmed = template.trim();
  if (!trimmed) return "";

  const looksLikeJson =
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"));

  if (looksLikeJson) {
    // JSON-escape the substituted value when inside double quotes so user input cannot break JSON syntax.
    const escaped = JSON.stringify(input).slice(1, -1);
    return trimmed.replace(/\{\{\s*input\s*\}\}/g, escaped);
  }

  return trimmed.replace(/\{\{\s*input\s*\}\}/g, input);
}

export async function POST(request: Request): Promise<Response> {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid JSON request body." },
        { status: 400 },
      );
    }

    const parsed = webhookRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Check your webhook URL, method, headers, and body template." },
        { status: 400 },
      );
    }

    const { url, method, headers: rawHeaders, bodyTemplate, input } = parsed.data;
    const headers = sanitizeOutboundHeaders(rawHeaders);

    let requestBody: string | undefined;
    if (method === "POST" && bodyTemplate && bodyTemplate.trim().length > 0) {
      requestBody = interpolateBodyTemplate(bodyTemplate, input ?? "");
      const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
      if (!hasContentType) {
        const trimmed = requestBody.trim();
        const isJson =
          (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
          (trimmed.startsWith("[") && trimmed.endsWith("]"));
        headers["Content-Type"] = isJson ? "application/json" : "text/plain; charset=utf-8";
      }
    }

    // Substitute {{input}} in query string if present on GET requests.
    const resolvedUrl =
      method === "GET" && url.includes("{{input}}")
        ? url.replace(/\{\{\s*input\s*\}\}/g, encodeURIComponent(input ?? ""))
        : url;

    const result = await safeFetchText(resolvedUrl, {
      allowHttp: false,
      method,
      headers,
      ...(requestBody !== undefined ? { body: requestBody } : {}),
      maxBytes: 256 * 1024,
      timeoutMs: 10_000,
    });

    let formattedBody = result.body.slice(0, MAX_RESPONSE_CHARS);
    if (result.contentType.toLowerCase().includes("json")) {
      try {
        const parsedJson = JSON.parse(result.body) as unknown;
        formattedBody = JSON.stringify(parsedJson, null, 2).slice(0, MAX_RESPONSE_CHARS);
      } catch {
        // Keep raw body
      }
    }

    return NextResponse.json(
      {
        ok: true,
        status: result.status,
        okStatus: result.ok,
        durationMs: result.durationMs,
        contentType: result.contentType,
        body: formattedBody,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof SafeFetchError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { ok: false, error: "Could not execute the custom webhook right now." },
      { status: 502 },
    );
  }
}
