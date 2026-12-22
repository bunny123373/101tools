import { z } from "zod";
import { AiError } from "@/lib/ai/provider";
import {
  GEMINI_TTS_VOICES,
  isGeminiConfigured,
  runGeminiVocalTts,
  type GeminiTtsVoice,
} from "@/lib/ai/gemini-stream";
import { NO_STORE, guardAiQuota, guardRateLimit, handleAiFailure, readJsonBody } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const musicVocalsRequestSchema = z.object({
  lyrics: z.string().trim().min(1, "Enter lyrics to generate vocal audio.").max(3200),
  voice: z.enum(GEMINI_TTS_VOICES).default("Kore"),
  style: z
    .string()
    .trim()
    .max(240)
    .default("Expressive, rhythmic musical vocal delivery with clear phrasing and natural pauses"),
  language: z.string().trim().max(24).optional(),
});

/** Strip bracketed section markers like [Verse 1] / [Chorus] so the voice performs lyrics cleanly. */
function cleanLyricsForTts(raw: string): string {
  return raw
    .replace(/\[[^\]]{1,40}\]/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "chat");
    if (limited) return limited;

    if (!isGeminiConfigured()) {
      throw new AiError("not_configured", { detail: "GEMINI_API_KEY is not configured" });
    }

    const body = await readJsonBody(request, musicVocalsRequestSchema);
    const cleanedText = cleanLyricsForTts(body.lyrics);
    if (!cleanedText) {
      throw new AiError("bad_request", { detail: "Add lyric lines before generating vocals." });
    }

    const quota = await guardAiQuota(request, "AI Music Vocals");
    if (!quota.allowed) return quota.response;

    const result = await runGeminiVocalTts({
      text: cleanedText,
      voice: body.voice as GeminiTtsVoice,
      style: body.style,
      ...(body.language ? { language: body.language } : {}),
    });
    await quota.commit();

    return new Response(new Uint8Array(result.wavBuffer), {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": result.mime || "audio/wav",
        "Content-Length": String(result.wavBuffer.byteLength),
        "X-Audio-Model": result.model,
      },
    });
  } catch (error) {
    return handleAiFailure(error, "chat");
  }
}
