/**
 * Server-only adapter registry for audio caption transcription across multiple
 * AI providers (OpenAI Whisper, Groq Whisper, Deepgram, ElevenLabs Scribe,
 * custom OpenAI-compatible / Whisper REST endpoints, self-hosted FastAPI
 * Whisper, and Gemini Audio).
 *
 * Security boundaries:
 * - Every API key and upstream base URL is read strictly from `process.env`.
 *   Client requests never supply URLs, hostnames, or credentials.
 * - Outbound URLs must use `http:` or `https:`, contain no embedded credentials,
 *   and disable redirects (`redirect: "error"`).
 * - Public status metadata only exposes provider IDs, labels, model names,
 *   byte limits, and env-var hints — never keys, URLs, or upstream bodies.
 */

export type ExternalCaptionProviderId =
  | "openai"
  | "groq"
  | "deepgram"
  | "elevenlabs"
  | "custom"
  | "whisper";

export type CaptionProviderId = "gemini" | ExternalCaptionProviderId;

export interface CaptionProviderSegment {
  start: number;
  end: number;
  text: string;
}

export interface CaptionProviderInfo {
  id: CaptionProviderId;
  label: string;
  configured: boolean;
  maxBytes: number;
  model: string | null;
  envHint: string;
  requiresAuth: boolean;
}

export interface GroqQuotaSnapshot {
  dateKey: string;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  requestsReset: string | null;
  audioSecondsUsedEstimate: number;
  audioSecondsDailyLimit: number;
  lastRetryAfterSec: number | null;
  rateLimited: boolean;
  updatedAt: string | null;
  source: "headers" | "estimate";
}

export interface CaptionTranscribeResult {
  provider: ExternalCaptionProviderId;
  model: string;
  text: string;
  language: string;
  duration: number;
  segments: CaptionProviderSegment[];
  groqQuota?: GroqQuotaSnapshot;
}

export class CaptionProviderError extends Error {
  readonly status: number;
  readonly code: string;
  readonly groqQuota?: GroqQuotaSnapshot;

  constructor(
    message: string,
    status = 502,
    code = "upstream_error",
    groqQuota?: GroqQuotaSnapshot,
  ) {
    super(message);
    this.name = "CaptionProviderError";
    this.status = status;
    this.code = code;
    this.groqQuota = groqQuota;
  }
}

const GROQ_FREE_DAILY_AUDIO_SECONDS = 7200; // 2 hours/day baseline on Groq free tier

let groqDailyState: {
  dateKey: string;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  requestsReset: string | null;
  audioSecondsUsedEstimate: number;
  lastRetryAfterSec: number | null;
  rateLimited: boolean;
  updatedAt: string | null;
  source: "headers" | "estimate";
} | null = null;

function todayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function ensureGroqDailyState() {
  const key = todayUtcKey();
  if (!groqDailyState || groqDailyState.dateKey !== key) {
    groqDailyState = {
      dateKey: key,
      requestsLimit: null,
      requestsRemaining: null,
      requestsReset: null,
      audioSecondsUsedEstimate: 0,
      lastRetryAfterSec: null,
      rateLimited: false,
      updatedAt: null,
      source: "estimate",
    };
  }
  return groqDailyState;
}

function parseHeaderInt(headers: Headers, name: string): number | null {
  const raw = headers.get(name)?.trim();
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function captureGroqRateHeaders(response: Response, audioDurationSec: number): GroqQuotaSnapshot {
  const state = ensureGroqDailyState();
  const limitReq = parseHeaderInt(response.headers, "x-ratelimit-limit-requests");
  const remReq = parseHeaderInt(response.headers, "x-ratelimit-remaining-requests");
  const resetReq = response.headers.get("x-ratelimit-reset-requests")?.trim() || null;
  const retryAfter = parseHeaderInt(response.headers, "retry-after");

  if (limitReq !== null) state.requestsLimit = limitReq;
  if (remReq !== null) state.requestsRemaining = remReq;
  if (resetReq) state.requestsReset = resetReq;
  if (limitReq !== null || remReq !== null) {
    state.source = "headers";
  }

  if (response.status === 429) {
    state.rateLimited = true;
    state.lastRetryAfterSec = retryAfter;
  } else if (response.ok) {
    state.rateLimited = false;
    state.lastRetryAfterSec = null;
    if (Number.isFinite(audioDurationSec) && audioDurationSec > 0) {
      state.audioSecondsUsedEstimate = Math.round(
        state.audioSecondsUsedEstimate + audioDurationSec,
      );
    }
  }

  state.updatedAt = new Date().toISOString();
  return {
    ...state,
    audioSecondsDailyLimit: GROQ_FREE_DAILY_AUDIO_SECONDS,
  };
}

export function getGroqQuotaSnapshot(): GroqQuotaSnapshot | null {
  if (!isExternalCaptionProviderConfigured("groq")) return null;
  const state = ensureGroqDailyState();
  return {
    ...state,
    audioSecondsDailyLimit: GROQ_FREE_DAILY_AUDIO_SECONDS,
  };
}

export const MAX_GEMINI_CAPTION_BYTES = 18 * 1024 * 1024;
export const MAX_EXTERNAL_CAPTION_BYTES = 25 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 120_000;

export const ALLOWED_AUDIO_EXT = new Set([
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

export const LANGUAGE_CODE_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z]{2,4})?$/;
const SAFE_MODEL_RE = /^[a-zA-Z0-9._:/-]{1,80}$/;

function validateEndpointUrl(raw: string | undefined): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.username || parsed.password) return null;
    parsed.hash = "";
    return parsed;
  } catch {
    return null;
  }
}

function appendPath(base: URL, suffix: string): URL {
  const next = new URL(base.toString());
  const cleanBase = next.pathname.replace(/\/+$/, "");
  const cleanSuffix = suffix.startsWith("/") ? suffix : `/${suffix}`;
  if (cleanBase.toLowerCase().endsWith(cleanSuffix.toLowerCase())) {
    next.pathname = cleanBase;
  } else {
    next.pathname = `${cleanBase}${cleanSuffix}`;
  }
  next.search = "";
  return next;
}

const SECRET_PREFIX_RE = /^(?:gsk_|sk[-_]|AIza|ghp_|gho_|xai-|hf_|pk_|rk_|dg_|el_)/i;

function sanitizeModel(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed && SAFE_MODEL_RE.test(trimmed) && !SECRET_PREFIX_RE.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function normalizeSegments(raw: unknown): CaptionProviderSegment[] {
  if (!Array.isArray(raw)) return [];
  const out: CaptionProviderSegment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as { start?: unknown; end?: unknown; text?: unknown; transcript?: unknown };
    const textVal =
      typeof obj.text === "string"
        ? obj.text.trim()
        : typeof obj.transcript === "string"
          ? obj.transcript.trim()
          : "";
    if (!textVal) continue;
    const startNum = Number(obj.start ?? 0);
    const endNum = Number(obj.end ?? startNum + 2);
    const start = Number.isFinite(startNum) ? Math.max(0, startNum) : 0;
    const end = Number.isFinite(endNum) ? Math.max(start + 0.1, endNum) : start + 2;
    out.push({ start, end, text: textVal });
  }
  return out;
}

function groupWordsIntoSegments(
  words: Array<{ text?: string; word?: string; start?: number; end?: number; type?: string }>,
): CaptionProviderSegment[] {
  const segments: CaptionProviderSegment[] = [];
  let bucket: string[] = [];
  let segStart = 0;
  let segEnd = 0;

  const flush = () => {
    const joined = bucket.join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
    if (joined) {
      segments.push({
        start: Math.max(0, segStart),
        end: Math.max(segStart + 0.2, segEnd),
        text: joined,
      });
    }
    bucket = [];
  };

  for (const item of words) {
    if (item.type === "spacing") continue;
    const token = String(item.text ?? item.word ?? "").trim();
    if (!token) continue;
    const wStart = Number(item.start ?? segEnd);
    const wEnd = Number(item.end ?? wStart + 0.3);
    if (bucket.length === 0) {
      segStart = Number.isFinite(wStart) ? wStart : 0;
    }
    const gap = Number.isFinite(wStart) ? wStart - segEnd : 0;
    if (bucket.length > 0 && (gap > 1.2 || bucket.length >= 14)) {
      flush();
      segStart = Number.isFinite(wStart) ? wStart : segEnd;
    }
    bucket.push(token);
    segEnd = Number.isFinite(wEnd) ? Math.max(segStart + 0.1, wEnd) : segStart + 0.3;
    if (/[.!?]$/.test(token) && bucket.length >= 4) {
      flush();
    }
  }
  flush();
  return segments;
}

function extractSafeErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object") {
    const obj = data as {
      error?: unknown;
      detail?: unknown;
      message?: unknown;
      err_msg?: unknown;
    };
    if (typeof obj.detail === "string" && obj.detail.trim()) return obj.detail.trim().slice(0, 260);
    if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim().slice(0, 260);
    if (typeof obj.err_msg === "string" && obj.err_msg.trim()) return obj.err_msg.trim().slice(0, 260);
    if (typeof obj.error === "string" && obj.error.trim()) return obj.error.trim().slice(0, 260);
    if (obj.error && typeof obj.error === "object") {
      const nested = (obj.error as { message?: unknown }).message;
      if (typeof nested === "string" && nested.trim()) return nested.trim().slice(0, 260);
    }
  }
  return fallback;
}

function resolveOpenAiEndpoint(): { url: URL; apiKey: string; model: string } | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const base =
    validateEndpointUrl(process.env.OPENAI_BASE_URL) ??
    new URL("https://api.openai.com/v1");
  return {
    url: appendPath(base, "/audio/transcriptions"),
    apiKey,
    model: sanitizeModel(process.env.OPENAI_TRANSCRIBE_MODEL, "whisper-1"),
  };
}

function resolveGroqEndpoint(): { url: URL; apiKey: string; model: string } | null {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    url: new URL("https://api.groq.com/openai/v1/audio/transcriptions"),
    apiKey,
    model: sanitizeModel(process.env.GROQ_TRANSCRIBE_MODEL, "whisper-large-v3-turbo"),
  };
}

function resolveDeepgramEndpoint(): { url: URL; apiKey: string; model: string } | null {
  const apiKey = process.env.DEEPGRAM_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    url: new URL("https://api.deepgram.com/v1/listen"),
    apiKey,
    model: sanitizeModel(process.env.DEEPGRAM_MODEL, "nova-2"),
  };
}

function resolveElevenLabsEndpoint(): { url: URL; apiKey: string; model: string } | null {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    url: new URL("https://api.elevenlabs.io/v1/speech-to-text"),
    apiKey,
    model: sanitizeModel(process.env.ELEVENLABS_MODEL, "scribe_v1"),
  };
}

type CustomFormat = "openai" | "whisper" | "deepgram";

function resolveCustomEndpoint(): {
  url: URL;
  apiKey: string | null;
  model: string;
  format: CustomFormat;
} | null {
  const url = validateEndpointUrl(process.env.TRANSCRIPTION_API_URL);
  if (!url) return null;
  const rawFormat = (process.env.TRANSCRIPTION_FORMAT ?? "openai").trim().toLowerCase();
  const format: CustomFormat =
    rawFormat === "whisper" || rawFormat === "deepgram" ? rawFormat : "openai";
  return {
    url,
    apiKey: process.env.TRANSCRIPTION_API_KEY?.trim() || null,
    model: sanitizeModel(process.env.TRANSCRIPTION_MODEL, "whisper-1"),
    format,
  };
}

function resolveWhisperEndpoint(): { url: URL; apiKey: string | null } | null {
  const base = validateEndpointUrl(process.env.WHISPER_API_URL);
  if (!base) return null;
  return {
    url: appendPath(base, "/transcribe"),
    apiKey: process.env.WHISPER_API_KEY?.trim() || null,
  };
}

export function isExternalCaptionProviderConfigured(id: ExternalCaptionProviderId): boolean {
  switch (id) {
    case "openai":
      return resolveOpenAiEndpoint() !== null;
    case "groq":
      return resolveGroqEndpoint() !== null;
    case "deepgram":
      return resolveDeepgramEndpoint() !== null;
    case "elevenlabs":
      return resolveElevenLabsEndpoint() !== null;
    case "custom":
      return resolveCustomEndpoint() !== null;
    case "whisper":
      return resolveWhisperEndpoint() !== null;
  }
}

export function hasAnyExternalCaptionProvider(): boolean {
  return (
    isExternalCaptionProviderConfigured("openai") ||
    isExternalCaptionProviderConfigured("groq") ||
    isExternalCaptionProviderConfigured("deepgram") ||
    isExternalCaptionProviderConfigured("elevenlabs") ||
    isExternalCaptionProviderConfigured("custom") ||
    isExternalCaptionProviderConfigured("whisper")
  );
}

export function listCaptionProviders(geminiConfigured: boolean): CaptionProviderInfo[] {
  const openai = resolveOpenAiEndpoint();
  const groq = resolveGroqEndpoint();
  const deepgram = resolveDeepgramEndpoint();
  const elevenlabs = resolveElevenLabsEndpoint();
  const custom = resolveCustomEndpoint();
  const whisper = resolveWhisperEndpoint();

  return [
    {
      id: "gemini",
      label: "Gemini Audio",
      configured: geminiConfigured,
      maxBytes: MAX_GEMINI_CAPTION_BYTES,
      model: geminiConfigured ? "gemini-3.5-transcribe" : null,
      envHint: "GEMINI_API_KEY",
      requiresAuth: true,
    },
    {
      id: "openai",
      label: "OpenAI Whisper",
      configured: openai !== null,
      maxBytes: MAX_EXTERNAL_CAPTION_BYTES,
      model: openai?.model ?? "whisper-1",
      envHint: "OPENAI_API_KEY",
      requiresAuth: true,
    },
    {
      id: "groq",
      label: "Groq Whisper",
      configured: groq !== null,
      maxBytes: MAX_EXTERNAL_CAPTION_BYTES,
      model: groq?.model ?? "whisper-large-v3-turbo",
      envHint: "GROQ_API_KEY",
      requiresAuth: true,
    },
    {
      id: "deepgram",
      label: "Deepgram",
      configured: deepgram !== null,
      maxBytes: MAX_EXTERNAL_CAPTION_BYTES,
      model: deepgram?.model ?? "nova-2",
      envHint: "DEEPGRAM_API_KEY",
      requiresAuth: true,
    },
    {
      id: "elevenlabs",
      label: "ElevenLabs Scribe",
      configured: elevenlabs !== null,
      maxBytes: MAX_EXTERNAL_CAPTION_BYTES,
      model: elevenlabs?.model ?? "scribe_v1",
      envHint: "ELEVENLABS_API_KEY",
      requiresAuth: true,
    },
    {
      id: "custom",
      label: "Custom API",
      configured: custom !== null,
      maxBytes: MAX_EXTERNAL_CAPTION_BYTES,
      model: custom?.model ?? null,
      envHint: "TRANSCRIPTION_API_URL (+ optional TRANSCRIPTION_API_KEY, TRANSCRIPTION_MODEL)",
      requiresAuth: true,
    },
    {
      id: "whisper",
      label: "FastAPI Whisper",
      configured: whisper !== null,
      maxBytes: MAX_EXTERNAL_CAPTION_BYTES,
      model: "faster-whisper",
      envHint: "WHISPER_API_URL",
      requiresAuth: false,
    },
  ];
}

export function pickAutoCaptionProvider(geminiConfigured: boolean): CaptionProviderId | null {
  const order: CaptionProviderId[] = [
    "gemini",
    "groq",
    "openai",
    "deepgram",
    "elevenlabs",
    "custom",
    "whisper",
  ];
  for (const id of order) {
    if (id === "gemini" ? geminiConfigured : isExternalCaptionProviderConfigured(id)) {
      return id;
    }
  }
  return null;
}

export function getFileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

function normalizeIsoBaseLanguage(language: string): string {
  const trimmed = language.trim().toLowerCase();
  if (!trimmed || trimmed === "auto") return "";
  return trimmed.split("-")[0] ?? "";
}

function buildWhisperLyricsPrompt(officialLyrics: string | undefined): string {
  if (!officialLyrics) return "";
  const cleaned = officialLyrics
    .split(/\r?\n/)
    .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, "").trim())
    .filter((line) => line && !/^\[[^\]]{1,40}\]$/.test(line) && !/^\([^)]{1,40}\)$/.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  // Keep prompt compact so it fits within Whisper's ~224-token context window.
  return cleaned.slice(0, 600);
}

async function callOpenAiCompatible(params: {
  provider: "openai" | "groq" | "custom";
  label: string;
  url: URL;
  apiKey: string | null;
  model: string;
  buffer: ArrayBuffer;
  filename: string;
  mimeType: string;
  language: string;
  officialLyrics?: string;
}): Promise<CaptionTranscribeResult> {
  const form = new FormData();
  const whisperLang = normalizeIsoBaseLanguage(params.language);
  const lyricsPrompt = buildWhisperLyricsPrompt(params.officialLyrics);
  form.append("file", new File([params.buffer], params.filename, { type: params.mimeType }));
  form.append("model", params.model);
  if (whisperLang) form.append("language", whisperLang);
  if (lyricsPrompt) form.append("prompt", lyricsPrompt);
  // Deterministic decoding significantly reduces wrong words and hallucinations across languages.
  form.append("temperature", "0");

  const supportsVerbose = !params.model.toLowerCase().includes("gpt-4o-transcribe");
  form.append("response_format", supportsVerbose ? "verbose_json" : "json");
  if (supportsVerbose && params.provider === "openai") {
    form.append("timestamp_granularities[]", "segment");
  }

  const headers = new Headers();
  if (params.apiKey) headers.set("Authorization", `Bearer ${params.apiKey}`);

  const response = await fetch(params.url.toString(), {
    method: "POST",
    headers,
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as {
    text?: unknown;
    language?: unknown;
    duration?: unknown;
    segments?: unknown;
  } | null;

  const duration =
    typeof data?.duration === "number" && Number.isFinite(data.duration) ? data.duration : 0;

  if (!response.ok || !data) {
    const groqQuota =
      params.provider === "groq" ? captureGroqRateHeaders(response, 0) : undefined;
    const retrySec = groqQuota?.lastRetryAfterSec;
    const fallbackMsg =
      response.status === 429 && params.provider === "groq"
        ? retrySec
          ? `Groq free daily quota reached. Retry in about ${retrySec}s, or switch to Gemini Audio or FastAPI Whisper.`
          : "Groq free daily quota reached. Wait for reset or switch to Gemini Audio or FastAPI Whisper."
        : `${params.label} returned HTTP ${response.status}.`;
    throw new CaptionProviderError(
      extractSafeErrorMessage(data, fallbackMsg),
      response.status >= 400 && response.status < 600 ? response.status : 502,
      response.status === 429 ? "rate_limited" : "upstream_error",
      groqQuota,
    );
  }

  const groqQuota =
    params.provider === "groq" ? captureGroqRateHeaders(response, duration) : undefined;

  return {
    provider: params.provider,
    model: params.model,
    text: typeof data.text === "string" ? data.text.trim() : "",
    language: typeof data.language === "string" ? data.language : params.language,
    duration,
    segments: normalizeSegments(data.segments),
    groqQuota,
  };
}

async function callDeepgram(params: {
  provider: "deepgram" | "custom";
  url: URL;
  apiKey: string | null;
  model: string;
  buffer: ArrayBuffer;
  mimeType: string;
  language: string;
}): Promise<CaptionTranscribeResult> {
  const endpoint = new URL(params.url.toString());
  if (!endpoint.searchParams.has("smart_format")) endpoint.searchParams.set("smart_format", "true");
  if (!endpoint.searchParams.has("punctuate")) endpoint.searchParams.set("punctuate", "true");
  if (!endpoint.searchParams.has("utterances")) endpoint.searchParams.set("utterances", "true");
  if (params.model && !endpoint.searchParams.has("model")) endpoint.searchParams.set("model", params.model);
  const rawLang = params.language.trim();
  const deepgramLang = rawLang && rawLang.toLowerCase() !== "auto" ? rawLang : "";
  if (deepgramLang) {
    endpoint.searchParams.set("language", deepgramLang);
  } else if (!endpoint.searchParams.has("detect_language")) {
    endpoint.searchParams.set("detect_language", "true");
  }

  const headers = new Headers();
  headers.set("Content-Type", params.mimeType || "audio/mpeg");
  if (params.apiKey) headers.set("Authorization", `Token ${params.apiKey}`);

  const response = await fetch(endpoint.toString(), {
    method: "POST",
    headers,
    body: params.buffer,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as {
    metadata?: { duration?: unknown };
    results?: {
      utterances?: Array<{ start?: unknown; end?: unknown; transcript?: unknown }>;
      channels?: Array<{
        detected_language?: unknown;
        alternatives?: Array<{
          transcript?: unknown;
          paragraphs?: {
            paragraphs?: Array<{
              sentences?: Array<{ text?: unknown; start?: unknown; end?: unknown }>;
            }>;
          };
        }>;
      }>;
    };
  } | null;

  if (!response.ok || !data) {
    throw new CaptionProviderError(
      extractSafeErrorMessage(data, `Deepgram returned HTTP ${response.status}.`),
      response.status >= 400 && response.status < 600 ? response.status : 502,
    );
  }

  const channel = data.results?.channels?.[0];
  const alt = channel?.alternatives?.[0];
  let segments = normalizeSegments(data.results?.utterances);
  if (segments.length === 0 && alt?.paragraphs?.paragraphs) {
    const sentences = alt.paragraphs.paragraphs.flatMap((p) => p.sentences ?? []);
    segments = normalizeSegments(sentences);
  }

  return {
    provider: params.provider,
    model: params.model,
    text: typeof alt?.transcript === "string" ? alt.transcript.trim() : "",
    language:
      typeof channel?.detected_language === "string"
        ? channel.detected_language
        : params.language,
    duration:
      typeof data.metadata?.duration === "number" && Number.isFinite(data.metadata.duration)
        ? data.metadata.duration
        : 0,
    segments,
  };
}

async function callElevenLabs(params: {
  url: URL;
  apiKey: string;
  model: string;
  buffer: ArrayBuffer;
  filename: string;
  mimeType: string;
  language: string;
}): Promise<CaptionTranscribeResult> {
  const form = new FormData();
  form.append("file", new File([params.buffer], params.filename, { type: params.mimeType }));
  form.append("model_id", params.model);
  form.append("timestamps_granularity", "word");
  const scribeLang = normalizeIsoBaseLanguage(params.language);
  if (scribeLang) form.append("language_code", scribeLang);

  const response = await fetch(params.url.toString(), {
    method: "POST",
    headers: { "xi-api-key": params.apiKey },
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as {
    text?: unknown;
    language_code?: unknown;
    words?: Array<{ text?: string; start?: number; end?: number; type?: string }>;
  } | null;

  if (!response.ok || !data) {
    throw new CaptionProviderError(
      extractSafeErrorMessage(data, `ElevenLabs Scribe returned HTTP ${response.status}.`),
      response.status >= 400 && response.status < 600 ? response.status : 502,
    );
  }

  const segments = Array.isArray(data.words) ? groupWordsIntoSegments(data.words) : [];
  const lastEnd = segments.length > 0 ? segments[segments.length - 1]!.end : 0;

  return {
    provider: "elevenlabs",
    model: params.model,
    text: typeof data.text === "string" ? data.text.trim() : "",
    language: typeof data.language_code === "string" ? data.language_code : params.language,
    duration: lastEnd,
    segments,
  };
}

async function callWhisperService(params: {
  provider: "whisper" | "custom";
  url: URL;
  apiKey: string | null;
  buffer: ArrayBuffer;
  filename: string;
  mimeType: string;
  language: string;
  vadFilter: boolean;
}): Promise<CaptionTranscribeResult> {
  const form = new FormData();
  form.append("file", new File([params.buffer], params.filename, { type: params.mimeType }));
  const whisperLang = normalizeIsoBaseLanguage(params.language);
  if (whisperLang) form.append("language", whisperLang);
  form.append("vad_filter", params.vadFilter ? "true" : "false");

  const headers = new Headers();
  if (params.apiKey) headers.set("Authorization", `Bearer ${params.apiKey}`);

  const response = await fetch(params.url.toString(), {
    method: "POST",
    headers,
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as {
    ok?: boolean;
    text?: unknown;
    language?: unknown;
    duration?: unknown;
    model?: unknown;
    segments?: unknown;
  } | null;

  if (!response.ok || !data || data.ok === false) {
    throw new CaptionProviderError(
      extractSafeErrorMessage(data, `Whisper service returned HTTP ${response.status}.`),
      response.status >= 400 && response.status < 600 ? response.status : 502,
    );
  }

  return {
    provider: params.provider,
    model: typeof data.model === "string" ? data.model : "faster-whisper",
    text: typeof data.text === "string" ? data.text.trim() : "",
    language: typeof data.language === "string" ? data.language : params.language,
    duration: typeof data.duration === "number" && Number.isFinite(data.duration) ? data.duration : 0,
    segments: normalizeSegments(data.segments),
  };
}

export async function transcribeWithExternalProvider(params: {
  provider: ExternalCaptionProviderId;
  buffer: ArrayBuffer;
  filename: string;
  mimeType: string;
  language: string;
  vadFilter: boolean;
  officialLyrics?: string;
}): Promise<CaptionTranscribeResult> {
  switch (params.provider) {
    case "openai": {
      const cfg = resolveOpenAiEndpoint();
      if (!cfg) {
        throw new CaptionProviderError(
          "OpenAI Whisper is not configured. Set OPENAI_API_KEY on the server.",
          501,
          "provider_unconfigured",
        );
      }
      return callOpenAiCompatible({
        provider: "openai",
        label: "OpenAI Whisper",
        url: cfg.url,
        apiKey: cfg.apiKey,
        model: cfg.model,
        buffer: params.buffer,
        filename: params.filename,
        mimeType: params.mimeType,
        language: params.language,
        officialLyrics: params.officialLyrics,
      });
    }
    case "groq": {
      const cfg = resolveGroqEndpoint();
      if (!cfg) {
        throw new CaptionProviderError(
          "Groq Whisper is not configured. Set GROQ_API_KEY on the server.",
          501,
          "provider_unconfigured",
        );
      }
      return callOpenAiCompatible({
        provider: "groq",
        label: "Groq Whisper",
        url: cfg.url,
        apiKey: cfg.apiKey,
        model: cfg.model,
        buffer: params.buffer,
        filename: params.filename,
        mimeType: params.mimeType,
        language: params.language,
        officialLyrics: params.officialLyrics,
      });
    }
    case "deepgram": {
      const cfg = resolveDeepgramEndpoint();
      if (!cfg) {
        throw new CaptionProviderError(
          "Deepgram is not configured. Set DEEPGRAM_API_KEY on the server.",
          501,
          "provider_unconfigured",
        );
      }
      return callDeepgram({
        provider: "deepgram",
        url: cfg.url,
        apiKey: cfg.apiKey,
        model: cfg.model,
        buffer: params.buffer,
        mimeType: params.mimeType,
        language: params.language,
      });
    }
    case "elevenlabs": {
      const cfg = resolveElevenLabsEndpoint();
      if (!cfg) {
        throw new CaptionProviderError(
          "ElevenLabs Scribe is not configured. Set ELEVENLABS_API_KEY on the server.",
          501,
          "provider_unconfigured",
        );
      }
      return callElevenLabs({
        url: cfg.url,
        apiKey: cfg.apiKey,
        model: cfg.model,
        buffer: params.buffer,
        filename: params.filename,
        mimeType: params.mimeType,
        language: params.language,
      });
    }
    case "custom": {
      const cfg = resolveCustomEndpoint();
      if (!cfg) {
        throw new CaptionProviderError(
          "Custom transcription API is not configured. Set TRANSCRIPTION_API_URL (and optional TRANSCRIPTION_API_KEY, TRANSCRIPTION_MODEL, TRANSCRIPTION_FORMAT) on the server.",
          501,
          "provider_unconfigured",
        );
      }
      if (cfg.format === "deepgram") {
        return callDeepgram({
          provider: "custom",
          url: cfg.url,
          apiKey: cfg.apiKey,
          model: cfg.model,
          buffer: params.buffer,
          mimeType: params.mimeType,
          language: params.language,
        });
      }
      if (cfg.format === "whisper") {
        return callWhisperService({
          provider: "custom",
          url: cfg.url,
          apiKey: cfg.apiKey,
          buffer: params.buffer,
          filename: params.filename,
          mimeType: params.mimeType,
          language: params.language,
          vadFilter: params.vadFilter,
        });
      }
      return callOpenAiCompatible({
        provider: "custom",
        label: "Custom transcription API",
        url: cfg.url,
        apiKey: cfg.apiKey,
        model: cfg.model,
        buffer: params.buffer,
        filename: params.filename,
        mimeType: params.mimeType,
        language: params.language,
        officialLyrics: params.officialLyrics,
      });
    }
    case "whisper": {
      const cfg = resolveWhisperEndpoint();
      if (!cfg) {
        throw new CaptionProviderError(
          "FastAPI Whisper service is not configured. Set WHISPER_API_URL (and optional WHISPER_API_KEY) on the server.",
          501,
          "provider_unconfigured",
        );
      }
      return callWhisperService({
        provider: "whisper",
        url: cfg.url,
        apiKey: cfg.apiKey,
        buffer: params.buffer,
        filename: params.filename,
        mimeType: params.mimeType,
        language: params.language,
        vadFilter: params.vadFilter,
      });
    }
  }
}
