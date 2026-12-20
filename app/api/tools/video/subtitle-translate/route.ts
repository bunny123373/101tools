import { z } from "zod";
import { runGeminiText, isGeminiConfigured } from "@/lib/ai/gemini-stream";
import { apiError, apiOk, parseJson, withErrorHandling } from "@/lib/api/respond";
import { LIMITS, rateLimit, rateLimitHeaders } from "@/lib/api/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requestSchema = z.object({
  subtitles: z.string().min(1).max(48_000),
  targetLanguage: z.string().trim().min(2).max(64),
  sourceLanguage: z.string().trim().max(64).default("auto"),
  format: z.enum(["srt", "vtt"]).default("srt"),
});

/**
 * POST /api/tools/video/subtitle-translate
 * Translates subtitle text while instructing Gemini to preserve all cue
 * numbers, timestamps, WEBVTT headers and blank-line boundaries.
 */
export const POST = withErrorHandling(async (request: Request) => {
  const limit = rateLimit(request, { bucket: "subtitle-translate", ...LIMITS.heavy });
  if (!limit.allowed) {
    return apiError("rate_limited", "Too many translation requests. Please wait a moment.", {
      headers: rateLimitHeaders(limit),
    });
  }

  if (!isGeminiConfigured()) {
    return apiError("not_configured", "Subtitle translation needs GEMINI_API_KEY on the Vercel deployment.", {
      headers: rateLimitHeaders(limit),
    });
  }

  const parsed = await parseJson(request, requestSchema, { maxBytes: 52 * 1024 });
  if (!parsed.ok) return parsed.response;

  const { subtitles, targetLanguage, sourceLanguage, format } = parsed.data;
  const result = await runGeminiText({
    systemInstruction:
      "You are a subtitle translator. Translate only spoken subtitle text. Preserve cue numbers, every timestamp, arrows, WEBVTT header and cue order exactly. Preserve blank lines and formatting tags. Do not add notes, explanations, markdown fences or any text outside the subtitle document. If a cue contains only a timestamp or markup, keep it unchanged.",
    prompt:
      `Translate this ${format.toUpperCase()} subtitle document from ${sourceLanguage} to ${targetLanguage}. Preserve all timing and structure exactly. Return only the translated subtitle document.\n\n${subtitles}`,
  });

  return apiOk(
    {
      translatedSubtitles: result.text,
      model: result.model,
      format,
    },
    {
      headers: {
        ...rateLimitHeaders(limit),
        "cache-control": "no-store",
      },
    },
  );
});
