import { NextResponse } from "next/server";
import { guardRateLimit, NO_STORE } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_WHISPER_BYTES = 25 * 1024 * 1024;
const ALLOWED_EXT = new Set([
  ".mp3",
  ".wav",
  ".m4a",
  ".mp4",
  ".ogg",
  ".oga",
  ".opus",
  ".flac",
  ".aac",
  ".webm",
  ".mov",
  ".mkv",
  ".avi",
]);
const LANGUAGE_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?$/;

function resolveWhisperEndpoint(): URL | null {
  const raw = process.env.WHISPER_API_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    parsed.pathname = `${parsed.pathname.replace(/\/+$/, "")}/transcribe`;
    parsed.search = "";
    parsed.hash = "";
    return parsed;
  } catch {
    return null;
  }
}

function getFileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export async function GET(): Promise<Response> {
  const endpoint = resolveWhisperEndpoint();
  return NextResponse.json(
    {
      ok: true,
      configured: endpoint !== null,
    },
    { status: 200, headers: NO_STORE },
  );
}

export async function POST(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "vision");
  if (limited) return limited;

  const endpoint = resolveWhisperEndpoint();
  if (!endpoint) {
    return NextResponse.json(
      {
        ok: false,
        code: "whisper_unconfigured",
        error:
          "FastAPI Whisper service is not configured. Set WHISPER_API_URL (and optional WHISPER_API_KEY) on the server — see services/fastapi-captions/README.md.",
      },
      { status: 501, headers: NO_STORE },
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawLanguage = String(formData.get("language") ?? "").trim();
    const vadRaw = String(formData.get("vad_filter") ?? "true").trim().toLowerCase();

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { ok: false, error: "Please attach a valid audio file." },
        { status: 400, headers: NO_STORE },
      );
    }

    if (file.size > MAX_WHISPER_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          error: "Audio file exceeds the 25 MB proxy limit. Run Step 1 (FFmpeg prep) to compress it first.",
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
    if (!mimeOk || (ext && !ALLOWED_EXT.has(ext))) {
      return NextResponse.json(
        { ok: false, error: "Unsupported media format for Whisper captioning." },
        { status: 400, headers: NO_STORE },
      );
    }

    let safeLanguage = "";
    if (rawLanguage && rawLanguage.toLowerCase() !== "auto") {
      if (!LANGUAGE_RE.test(rawLanguage)) {
        return NextResponse.json(
          { ok: false, error: "Language hint should be an ISO code like en, es, fr, ta, or hi." },
          { status: 400, headers: NO_STORE },
        );
      }
      safeLanguage = rawLanguage;
    }

    const outboundForm = new FormData();
    const safeExt = ext && ALLOWED_EXT.has(ext) ? ext : ".mp3";
    const buffer = await file.arrayBuffer();
    outboundForm.append(
      "file",
      new File([buffer], `upload${safeExt}`, { type: file.type || "audio/mpeg" }),
    );
    if (safeLanguage) outboundForm.append("language", safeLanguage);
    outboundForm.append("vad_filter", vadRaw === "false" || vadRaw === "0" ? "false" : "true");

    const headers = new Headers();
    const apiKey = process.env.WHISPER_API_KEY?.trim();
    if (apiKey) {
      headers.set("Authorization", `Bearer ${apiKey}`);
    }

    const upstream = await fetch(endpoint.toString(), {
      method: "POST",
      headers,
      body: outboundForm,
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });

    const data = (await upstream.json().catch(() => null)) as {
      ok?: boolean;
      text?: string;
      language?: string;
      duration?: number;
      model?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
      detail?: string;
      error?: string;
    } | null;

    if (!upstream.ok || !data || data.ok === false) {
      const msg =
        (typeof data?.detail === "string" && data.detail) ||
        (typeof data?.error === "string" && data.error) ||
        `FastAPI Whisper service returned HTTP ${upstream.status}.`;
      return NextResponse.json(
        { ok: false, error: msg.slice(0, 280) },
        { status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502, headers: NO_STORE },
      );
    }

    const segments = Array.isArray(data.segments)
      ? data.segments
          .filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0)
          .map((s) => {
            const start = Number(s.start ?? 0);
            const end = Number(s.end ?? start + 2);
            return {
              start: Number.isFinite(start) ? Math.max(0, start) : 0,
              end: Number.isFinite(end) ? Math.max(0.1, end) : Math.max(0.1, start + 2),
              text: String(s.text).trim(),
            };
          })
      : [];

    return NextResponse.json(
      {
        ok: true,
        text: typeof data.text === "string" ? data.text : "",
        language: typeof data.language === "string" ? data.language : safeLanguage,
        duration: typeof data.duration === "number" ? data.duration : 0,
        segments,
        model: typeof data.model === "string" ? data.model : "faster-whisper",
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const timedOut =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return NextResponse.json(
      {
        ok: false,
        error: timedOut
          ? "FastAPI Whisper request timed out. Try trimming a shorter clip in Step 1."
          : "Could not reach the configured FastAPI Whisper server.",
      },
      { status: timedOut ? 504 : 502, headers: NO_STORE },
    );
  }
}
