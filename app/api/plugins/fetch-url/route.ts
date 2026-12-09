import { NextResponse } from "next/server";
import { z } from "zod";
import { SafeFetchError, safeFetchText } from "@/lib/plugins/safe-fetch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const requestSchema = z.strictObject({
  url: z.string().trim().min(4).max(1000),
});

const MAX_OUTPUT_CHARS = 16_000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : " ";
    });
}

function extractReadableContent(raw: string, contentType: string, fallbackUrl: string): {
  title: string;
  text: string;
} {
  const lowerType = contentType.toLowerCase();
  if (!lowerType.includes("html") && !lowerType.includes("xml")) {
    const cleaned = raw.replace(/\r\n/g, "\n").trim();
    const hostTitle = (() => {
      try {
        return new URL(fallbackUrl).hostname;
      } catch {
        return "Webpage";
      }
    })();
    return {
      title: hostTitle,
      text: cleaned.slice(0, MAX_OUTPUT_CHARS),
    };
  }

  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
  const rawTitle = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";

  const withoutNoise = raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|nav|footer)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|main|li|h[1-6]|tr|blockquote|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const decoded = decodeHtmlEntities(withoutNoise);
  const lines = decoded
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
    .filter((line) => line.length > 0);

  const joined = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const fallbackTitle = (() => {
    try {
      return new URL(fallbackUrl).hostname;
    } catch {
      return "Webpage";
    }
  })();

  return {
    title: rawTitle.slice(0, 140) || fallbackTitle,
    text: joined.slice(0, MAX_OUTPUT_CHARS),
  };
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

    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Enter a valid public webpage URL starting with https:// or http://." },
        { status: 400 },
      );
    }

    const fetched = await safeFetchText(parsed.data.url, {
      allowHttp: true,
      method: "GET",
      maxBytes: 512 * 1024,
      timeoutMs: 10_000,
    });

    if (!fetched.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: `The webpage returned HTTP ${fetched.status}. Try another public page.`,
        },
        { status: 422 },
      );
    }

    const { title, text } = extractReadableContent(
      fetched.body,
      fetched.contentType,
      fetched.finalUrl,
    );

    if (!text) {
      return NextResponse.json(
        {
          ok: false,
          error: "No readable text was found on that webpage (it may require sign-in or client-side rendering).",
        },
        { status: 422 },
      );
    }

    const excerpt = text.replace(/\s+/g, " ").slice(0, 260);

    return NextResponse.json(
      {
        ok: true,
        url: fetched.finalUrl,
        title,
        excerpt,
        text,
        charCount: text.length,
        durationMs: fetched.durationMs,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof SafeFetchError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { ok: false, error: "Could not read that webpage right now." },
      { status: 502 },
    );
  }
}
