import { z } from "zod";
import { isGeminiConfigured, runGeminiAudioTranscribe } from "@/lib/ai/gemini-stream";
import { NO_STORE, guardAiQuota, guardRateLimit, handleAiFailure } from "@/app/api/ai/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB inline audio payload limit

const optionsSchema = z.object({
  language: z.string().trim().max(32).default("auto"),
  model: z.enum(["standard", "enhanced"]).default("standard"),
});

const EXT_TO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  mpeg: "audio/mpeg",
  mpga: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/m4a",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
  flac: "audio/flac",
  webm: "audio/webm",
  mp4: "audio/mp4",
  aiff: "audio/aiff",
  aif: "audio/aiff",
};

function resolveAudioMime(file: File): string | null {
  const rawType = (file.type || "").toLowerCase().split(";")[0]?.trim() || "";
  if (rawType.startsWith("audio/")) {
    if (rawType === "audio/x-m4a") return "audio/m4a";
    if (rawType === "audio/x-wav") return "audio/wav";
    return rawType;
  }
  if (rawType === "video/mp4") return "audio/mp4";
  if (rawType === "video/webm") return "audio/webm";

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? null;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "transcribe");
    if (limited) return limited;

    const customUrl = process.env.TRANSCRIPTION_API_URL?.trim();
    const customKey = process.env.TRANSCRIPTION_API_KEY?.trim();
    const hasGemini = isGeminiConfigured();

    if (!customUrl && !hasGemini) {
      return Response.json(
        { error: "No transcription provider is configured on this deployment." },
        { status: 501, headers: NO_STORE },
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return Response.json(
        { error: "Send audio as multipart form data." },
        { status: 400, headers: NO_STORE },
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return Response.json(
        { error: "Attach a non-empty audio file." },
        { status: 400, headers: NO_STORE },
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return Response.json(
        { error: "File exceeds the 20 MB transcription upload limit." },
        { status: 413, headers: NO_STORE },
      );
    }

    const parsedOptions = optionsSchema.safeParse({
      language: typeof formData.get("language") === "string" ? formData.get("language") : "auto",
      model: typeof formData.get("model") === "string" ? formData.get("model") : "standard",
    });

    if (!parsedOptions.success) {
      return Response.json(
        { error: "Invalid transcription options." },
        { status: 400, headers: NO_STORE },
      );
    }

    const quota = await guardAiQuota(request, "Audio Transcription");
    if (!quota.allowed) return quota.response;

    if (customUrl && customKey) {
      const upstreamForm = new FormData();
      upstreamForm.append("file", file, file.name);
      if (parsedOptions.data.language !== "auto") {
        upstreamForm.append("language", parsedOptions.data.language);
      }
      upstreamForm.append("model", parsedOptions.data.model);

      const upstream = await fetch(customUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${customKey}` },
        body: upstreamForm,
      });
      if (!upstream.ok) {
        return Response.json(
          { error: `Transcription provider returned HTTP ${upstream.status}.` },
          { status: upstream.status === 429 ? 429 : 502, headers: NO_STORE },
        );
      }
      const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
      if (!data) {
        return Response.json(
          { error: "Transcription provider returned invalid JSON." },
          { status: 502, headers: NO_STORE },
        );
      }
      await quota.commit();
      return Response.json(data, { status: 200, headers: NO_STORE });
    }

    const mime = resolveAudioMime(file);
    if (!mime) {
      return Response.json(
        {
          error:
            "Unsupported audio format. Use MP3, WAV, M4A, OGG, FLAC, AAC, or WebM.",
        },
        { status: 400, headers: NO_STORE },
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const base64 = buf.toString("base64");

    const result = await runGeminiAudioTranscribe({
      mime,
      base64,
      language: parsedOptions.data.language,
      qualityModel: parsedOptions.data.model,
    });

    await quota.commit();
    return Response.json(
      {
        text: result.text,
        language: result.language,
        segments: result.segments,
        model: result.model,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    return handleAiFailure(error, "transcribe");
  }
}
