import { NextResponse } from "next/server";
import { isGeminiConfigured, runGeminiAudioTranscribe } from "@/lib/ai/gemini-stream";
import {
  ALLOWED_AUDIO_EXT,
  CaptionProviderError,
  LANGUAGE_CODE_RE,
  MAX_EXTERNAL_CAPTION_BYTES,
  MAX_GEMINI_CAPTION_BYTES,
  getFileExtension,
  getGroqQuotaSnapshot,
  isExternalCaptionProviderConfigured,
  listCaptionProviders,
  pickAutoCaptionProvider,
  transcribeWithExternalProvider,
  type CaptionProviderId,
} from "@/lib/ai/transcribe-providers";
import { guardAiQuota, guardRateLimit, NO_STORE } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const VALID_PROVIDER_IDS = new Set<string>([
  "auto",
  "gemini",
  "openai",
  "groq",
  "deepgram",
  "elevenlabs",
  "custom",
  "whisper",
]);

function normalizeGeminiAudioMime(mime: string, ext: string): string {
  const clean = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean === "audio/mp3") return "audio/mpeg";
  if (clean === "audio/x-wav" || clean === "audio/wave") return "audio/wav";
  if (clean === "audio/x-m4a" || clean === "audio/m4a") return "audio/mp4";
  if (clean.startsWith("audio/")) return clean;
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".m4a" || ext === ".mp4") return "audio/mp4";
  if (ext === ".ogg" || ext === ".oga" || ext === ".opus") return "audio/ogg";
  if (ext === ".flac") return "audio/flac";
  if (ext === ".aac") return "audio/aac";
  return "audio/webm";
}

function encodeSse(event: string, data: Record<string, unknown>): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function GET(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "status");
  if (limited) return limited;

  const geminiConfigured = isGeminiConfigured();
  const providers = listCaptionProviders(geminiConfigured);
  const autoProvider = pickAutoCaptionProvider(geminiConfigured);

  return NextResponse.json(
    {
      ok: true,
      anyConfigured: autoProvider !== null,
      autoProvider,
      providers,
      groqQuota: getGroqQuotaSnapshot(),
    },
    { status: 200, headers: NO_STORE },
  );
}

export async function POST(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "vision");
  if (limited) return limited;

  const url = new URL(request.url);
  const wantsStream =
    url.searchParams.get("stream") === "1" ||
    (request.headers.get("accept") ?? "").includes("text/event-stream");

  const startedAt = Date.now();

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawProvider = String(formData.get("provider") ?? "auto").trim().toLowerCase();
    const rawLanguage = String(formData.get("language") ?? "").trim();
    const vadRaw = String(formData.get("vad_filter") ?? "true").trim().toLowerCase();
    const rawQuality = String(formData.get("quality") ?? "standard").trim().toLowerCase();
    const officialLyrics = String(formData.get("official_lyrics") ?? "").trim().slice(0, 12_000);

    if (!VALID_PROVIDER_IDS.has(rawProvider)) {
      return NextResponse.json(
        { ok: false, error: "Unsupported transcription provider selected." },
        { status: 400, headers: NO_STORE },
      );
    }

    const geminiConfigured = isGeminiConfigured();
    const resolvedProvider: CaptionProviderId | null =
      rawProvider === "auto"
        ? pickAutoCaptionProvider(geminiConfigured)
        : (rawProvider as CaptionProviderId);

    if (!resolvedProvider) {
      return NextResponse.json(
        {
          ok: false,
          code: "provider_unconfigured",
          error:
            "No transcription API is configured yet. Set GEMINI_API_KEY, OPENAI_API_KEY, GROQ_API_KEY, DEEPGRAM_API_KEY, ELEVENLABS_API_KEY, TRANSCRIPTION_API_URL, or WHISPER_API_URL on the server.",
        },
        { status: 501, headers: NO_STORE },
      );
    }

    const providerList = listCaptionProviders(geminiConfigured);
    const providerInfo = providerList.find((p) => p.id === resolvedProvider);
    const providerLabel = providerInfo?.label ?? resolvedProvider;
    const isConfigured =
      resolvedProvider === "gemini"
        ? geminiConfigured
        : isExternalCaptionProviderConfigured(resolvedProvider);

    if (!isConfigured) {
      return NextResponse.json(
        {
          ok: false,
          code: "provider_unconfigured",
          error: `${providerLabel} is not configured on the server. Set ${providerInfo?.envHint ?? "its server API key"}.`,
        },
        { status: 501, headers: NO_STORE },
      );
    }

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { ok: false, error: "Please attach a valid audio file." },
        { status: 400, headers: NO_STORE },
      );
    }

    const maxBytes =
      resolvedProvider === "gemini" ? MAX_GEMINI_CAPTION_BYTES : MAX_EXTERNAL_CAPTION_BYTES;
    if (file.size > maxBytes) {
      const mb = Math.round(maxBytes / (1024 * 1024));
      return NextResponse.json(
        {
          ok: false,
          error: `Audio file exceeds the ${mb} MB limit for this provider. Run Step 1 (FFmpeg prep) to compress it first.`,
        },
        { status: 413, headers: NO_STORE },
      );
    }

    const ext = getFileExtension(file.name);
    const mimeOk =
      file.type.startsWith("audio/") ||
      file.type.startsWith("video/") ||
      file.type === "application/octet-stream" ||
      file.type === "";
    if (!mimeOk || (ext && !ALLOWED_AUDIO_EXT.has(ext))) {
      return NextResponse.json(
        { ok: false, error: "Unsupported media format for caption generation." },
        { status: 400, headers: NO_STORE },
      );
    }

    let safeLanguage = "";
    if (rawLanguage && rawLanguage.toLowerCase() !== "auto") {
      if (!LANGUAGE_CODE_RE.test(rawLanguage)) {
        return NextResponse.json(
          { ok: false, error: "Language hint should be an ISO code like en, es, fr, ta, or hi." },
          { status: 400, headers: NO_STORE },
        );
      }
      safeLanguage = rawLanguage;
    }

    // Hosted cloud APIs require sign-in + quota; self-hosted Whisper stays exempt.
    const quota =
      resolvedProvider === "whisper"
        ? null
        : await guardAiQuota(request, "MP3 Caption Generator");
    if (quota && !quota.allowed) return quota.response;

    const buffer = await file.arrayBuffer();
    const safeExt = ext && ALLOWED_AUDIO_EXT.has(ext) ? ext : ".mp3";
    const vadFilter = vadRaw !== "false" && vadRaw !== "0";
    const qualityModel = rawQuality === "enhanced" ? "enhanced" : "standard";

    const runTranscription = async () => {
      if (resolvedProvider === "gemini") {
        const result = await runGeminiAudioTranscribe({
          mime: normalizeGeminiAudioMime(file.type, safeExt),
          base64: Buffer.from(buffer).toString("base64"),
          language: safeLanguage || "auto",
          qualityModel,
          officialLyrics: officialLyrics || undefined,
        });
        await quota?.commit();
        return {
          ok: true,
          provider: "gemini",
          model: result.model,
          text: result.text,
          language: result.language,
          duration: 0,
          segments: result.segments,
          elapsedMs: Date.now() - startedAt,
        };
      }

      const result = await transcribeWithExternalProvider({
        provider: resolvedProvider,
        buffer,
        filename: `upload${safeExt}`,
        mimeType: file.type || "audio/mpeg",
        language: safeLanguage,
        vadFilter,
        officialLyrics: officialLyrics || undefined,
      });
      await quota?.commit();
      return {
        ok: true,
        provider: result.provider,
        model: result.model,
        text: result.text,
        language: result.language,
        duration: result.duration,
        segments: result.segments,
        elapsedMs: Date.now() - startedAt,
        ...(result.groqQuota ? { groqQuota: result.groqQuota } : {}),
      };
    };

    if (!wantsStream) {
      const payload = await runTranscription();
      return NextResponse.json(payload, { status: 200, headers: NO_STORE });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let heartbeat: ReturnType<typeof setInterval> | null = null;

        const send = (event: string, data: Record<string, unknown>) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(encodeSse(event, data)));
          } catch {
            closed = true;
          }
        };

        const cleanup = () => {
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          closed = true;
        };

        request.signal.addEventListener("abort", cleanup, { once: true });

        try {
          send("stage", {
            stage: "connecting",
            provider: resolvedProvider,
            providerLabel,
            message: `Connecting to ${providerLabel}…`,
            elapsedMs: Date.now() - startedAt,
          });

          send("stage", {
            stage: "transcribing",
            provider: resolvedProvider,
            providerLabel,
            message:
              resolvedProvider === "whisper"
                ? `Transcribing with ${providerLabel} (CPU may take 30–50s on cold start)…`
                : `Transcribing audio with ${providerLabel}…`,
            elapsedMs: Date.now() - startedAt,
          });

          heartbeat = setInterval(() => {
            if (closed || request.signal.aborted) {
              cleanup();
              return;
            }
            const elapsedMs = Date.now() - startedAt;
            send("progress", {
              stage: "transcribing",
              provider: resolvedProvider,
              providerLabel,
              message:
                resolvedProvider === "whisper" && elapsedMs > 8000
                  ? `Processing speech on ${providerLabel}…`
                  : `Transcribing audio with ${providerLabel}…`,
              elapsedMs,
            });
          }, 1000);

          const payload = await runTranscription();

          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }

          send("stage", {
            stage: "normalizing",
            provider: resolvedProvider,
            providerLabel,
            message: "Syncing timestamps & building captions…",
            elapsedMs: Date.now() - startedAt,
          });

          send("result", payload);
        } catch (error) {
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          if (!request.signal.aborted) {
            if (error instanceof CaptionProviderError) {
              send("error", {
                ok: false,
                status: error.status,
                code: error.code,
                error: error.message,
                ...(error.groqQuota ? { groqQuota: error.groqQuota } : {}),
              });
            } else {
              const timedOut =
                error instanceof Error &&
                (error.name === "TimeoutError" || error.name === "AbortError");
              send("error", {
                ok: false,
                status: timedOut ? 504 : 502,
                error: timedOut
                  ? "Transcription request timed out. Try trimming a shorter clip in Step 1."
                  : "Could not complete transcription with the selected provider.",
              });
            }
          }
        } finally {
          cleanup();
          try {
            controller.close();
          } catch {
            // Stream already closed by client abort.
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    if (error instanceof CaptionProviderError) {
      return NextResponse.json(
        {
          ok: false,
          code: error.code,
          error: error.message,
          ...(error.groqQuota ? { groqQuota: error.groqQuota } : {}),
        },
        { status: error.status, headers: NO_STORE },
      );
    }
    const timedOut =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json(
      {
        ok: false,
        error: timedOut
          ? "Transcription request timed out. Try trimming a shorter clip in Step 1."
          : "Could not complete transcription with the selected provider.",
      },
      { status: timedOut ? 504 : 502, headers: NO_STORE },
    );
  }
}
