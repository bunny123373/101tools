import { NextResponse } from "next/server";
import { isGeminiConfigured, runGeminiAudioTranscribe } from "@/lib/ai/gemini-stream";
import { guardAiQuota, guardRateLimit, NO_STORE } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_AUDIO_BYTES = 18 * 1024 * 1024;
const ALLOWED_AUDIO_MIME = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/ogg",
  "audio/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
]);

function normalizeAudioMime(mime: string, name: string): string {
  const clean = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean === "audio/mp3") return "audio/mpeg";
  if (clean === "audio/x-wav" || clean === "audio/wave") return "audio/wav";
  if (clean === "audio/x-m4a" || clean === "audio/m4a") return "audio/mp4";
  if (ALLOWED_AUDIO_MIME.has(clean)) return clean;

  const lower = name.toLowerCase();
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
  if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
  if (lower.endsWith(".flac")) return "audio/flac";
  if (lower.endsWith(".aac")) return "audio/aac";
  return "audio/webm";
}

export async function POST(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "vision");
  if (limited) return limited;

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { ok: false, error: "GEMINI_API_KEY is not configured on this deployment." },
      { status: 501, headers: NO_STORE },
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const language = String(formData.get("language") ?? "auto").slice(0, 24);
    const rawQuality = String(formData.get("quality") ?? "").trim().toLowerCase();
    const enhancedFlag = String(formData.get("enhanced") ?? "").trim().toLowerCase();
    const qualityModel = (
      rawQuality || (enhancedFlag === "true" || enhancedFlag === "1" ? "enhanced" : "standard")
    ).slice(0, 24);

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { ok: false, error: "Please attach a valid audio file." },
        { status: 400, headers: NO_STORE },
      );
    }

    if (file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Audio file exceeds the 18 MB limit. Trim it first and retry." },
        { status: 413, headers: NO_STORE },
      );
    }

    const quota = await guardAiQuota(request, "AI Speech to Text");
    if (!quota.allowed) return quota.response;

    const mime = normalizeAudioMime(file.type, file.name);
    const buffer = Buffer.from(await file.arrayBuffer());
    const base64 = buffer.toString("base64");

    const result = await runGeminiAudioTranscribe({
      mime,
      base64,
      language,
      qualityModel,
    });
    await quota.commit();

    return NextResponse.json(
      {
        ok: true,
        text: result.text,
        language: result.language,
        segments: result.segments,
        model: result.model,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Could not transcribe the audio file.";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 502, headers: NO_STORE },
    );
  }
}
