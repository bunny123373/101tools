"use client";

/**
 * The browser half of the AI integration.
 *
 * Everything the workspaces need to talk to `app/api/ai/**`:
 *
 *  - `fetchAiStatus()` — one `GET` on mount to decide between the real
 *    interface and the setup panel.
 *  - `runChat` / `runImage` / `runVision` / `runPdf` — the four POST helpers.
 *  - `AiRequestError` — the single failure type a workspace has to handle, so
 *    no component ever renders a raw `Error.message` from the network stack.
 *
 * Responses are validated with the same Zod schemas the routes are written
 * against. A server that answers with an unexpected shape produces a clean
 * "we could not understand the response" error instead of `undefined` flowing
 * into the UI.
 *
 * There is no API key here, and there never will be: the browser only ever
 * knows a route path.
 */

import * as React from "react";
import { z, type ZodType } from "zod";
import { auth } from "@/lib/firebase/client";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import type { Tool, ToolStatus } from "@/lib/tools/types";
import {
  AI_ALLOWED_IMAGE_MIME,
  AI_ERROR_CODES,
  AI_ERROR_MESSAGES,
  AI_MAX_CHAT_IMAGE_BYTES,
  AI_PDF_CONTEXT_CHARS,
  AI_PDF_HISTORY_TURNS,
  AI_PDF_TRANSPORT_CHARS,
  aiErrorResponseSchema,
  chatResponseSchema,
  groundingSourceSchema,
  imageResponseSchema,
  pdfResponseSchema,
  statusResponseSchema,
  visionResponseSchema,
  base64ByteLength,
  parseDataUrl,
  type AiAllowedImageMime,
  type AiErrorCode,
  type AiImageTask,
  type AiOptions,
  type AiStatusResponse,
  type AiTextTask,
  type AiVisionTask,
  type ChatResponse,
  type GroundingSource,
  type ImageResponse,
  type PdfResponse,
  type StreamPlugins,
  type VisionResponse,
} from "@/lib/ai/schemas";

export interface QuotaExceededMeta {
  used?: number;
  limit?: number;
  creditBalance?: number;
}

/**
 * Returns request headers including the signed-in user's Firebase ID token
 * when available, so server routes apply the user's Pro/Business plan or
 * non-expiring AI credits instead of the anonymous IP free tier.
 */
export async function getOptionalAuthHeaders(
  extra: Record<string, string> = {},
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  if (typeof window === "undefined") return headers;
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Proceed unauthenticated so the request still runs against free-tier quota.
  }
  return headers;
}

/** A failure the UI can render without leaking anything internal. */
export class AiRequestError extends Error {
  readonly code: AiErrorCode;
  readonly quota?: QuotaExceededMeta;

  constructor(code: AiErrorCode, message: string, quota?: QuotaExceededMeta) {
    super(message);
    this.name = "AiRequestError";
    this.code = code;
    if (quota) this.quota = quota;
  }
}

/** Reads the `{ ok: false, error }` envelope, whatever went wrong. */
async function toError(response: Response): Promise<AiRequestError> {
  try {
    const parsed = aiErrorResponseSchema.safeParse((await response.json()) as unknown);
    if (parsed.success) {
      const { code, message, used, limit, creditBalance } = parsed.data.error;
      const quota: QuotaExceededMeta | undefined =
        typeof used === "number" || typeof limit === "number" || typeof creditBalance === "number"
          ? { used, limit, creditBalance }
          : undefined;
      return new AiRequestError(code, message, quota);
    }
  } catch {
    // A proxy or a crashed route can answer with HTML. That is not the user's
    // fault and must not be shown to them.
  }

  if (response.status === 401) {
    return new AiRequestError("unauthorized", AI_ERROR_MESSAGES.unauthorized);
  }
  if (response.status === 402) {
    return new AiRequestError("quota_exceeded", AI_ERROR_MESSAGES.quota_exceeded);
  }
  if (response.status === 429) return new AiRequestError("rate_limited", AI_ERROR_MESSAGES.rate_limited);
  return new AiRequestError(
    "upstream",
    "The server sent a response we could not understand. Try again in a moment.",
  );
}

async function postJson(path: string, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    const headers = await getOptionalAuthHeaders({ "Content-Type": "application/json" });
    response = await fetch(path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiRequestError(
      "network",
      "We could not reach the server. Check your connection and try again.",
    );
  }

  if (!response.ok) throw await toError(response);

  try {
    const json = (await response.json()) as unknown;
    emitBillingRefresh();
    return json;
  } catch {
    throw new AiRequestError("upstream", "The server sent a response we could not understand.");
  }
}

function parseOrFail<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AiRequestError("upstream", "The server sent a response we could not understand.");
  }
  return result.data;
}

/* ------------------------------------------------------------------ */
/*  Status                                                             */
/* ------------------------------------------------------------------ */

export type AiAvailability =
  | { state: "checking" }
  | {
      state: "ready";
      provider: string;
      model: string;
      imageModel: string | null;
      editModel?: string | null;
      openAiImageBilling?: boolean;
      allowMonthlyAllowanceForOpenAi?: boolean;
      features: AiStatusResponse["features"];
    }
  | { state: "unavailable"; reason: string };

/**
 * Asks the server whether an AI provider is configured. A network failure is
 * reported as `unavailable` rather than thrown: the workspace then shows the
 * setup panel with an honest explanation instead of a crash.
 */
export async function fetchAiStatus(signal?: AbortSignal): Promise<AiAvailability> {
  let response: Response;
  try {
    response = await fetch("/api/ai/status", {
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
  } catch {
    return {
      state: "unavailable",
      reason:
        "We could not reach the server to check whether an AI provider is configured. This is usually a connection problem — reload once you are back online.",
    };
  }

  if (!response.ok) {
    return {
      state: "unavailable",
      reason: "The server could not tell us whether an AI provider is configured.",
    };
  }

  let body: unknown;
  try {
    body = (await response.json()) as unknown;
  } catch {
    return { state: "unavailable", reason: "The server sent a response we could not understand." };
  }

  const status = parseOrFail(statusResponseSchema, body);

  if (!status.configured) {
    return {
      state: "unavailable",
      reason:
        "No AI provider is configured on this deployment, so this tool cannot run yet.",
    };
  }

  return {
    state: "ready",
    provider: status.provider ?? "AI provider",
    model: status.model ?? "the configured model",
    imageModel: status.imageModel,
    editModel: status.editModel ?? null,
    openAiImageBilling: Boolean(status.openAiImageBilling),
    allowMonthlyAllowanceForOpenAi: Boolean(status.allowMonthlyAllowanceForOpenAi),
    features: status.features,
  };
}

let cachedCapabilitiesPromise: Promise<{ aiReady: boolean; audioTranscribeReady: boolean }> | null =
  null;

/**
 * Shared cached capability check for client-rendered ToolCards (recent, favourites,
 * trending rails) so multiple rails trigger at most one lightweight fetch.
 */
export function getClientLiveCapabilities(): Promise<{
  aiReady: boolean;
  audioTranscribeReady: boolean;
}> {
  if (!cachedCapabilitiesPromise) {
    cachedCapabilitiesPromise = fetch("/api/ai/status", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return { aiReady: false, audioTranscribeReady: false };
        const body = (await res.json().catch(() => null)) as unknown;
        const parsed = statusResponseSchema.safeParse(body);
        if (!parsed.success) return { aiReady: false, audioTranscribeReady: false };
        return {
          aiReady: parsed.data.configured,
          audioTranscribeReady: Boolean(parsed.data.transcription || parsed.data.configured),
        };
      })
      .catch(() => ({ aiReady: false, audioTranscribeReady: false }));
  }
  return cachedCapabilitiesPromise;
}

export function useClientLiveCapabilities(): {
  aiReady: boolean;
  audioTranscribeReady: boolean;
} {
  const [caps, setCaps] = React.useState({ aiReady: false, audioTranscribeReady: false });

  React.useEffect(() => {
    let active = true;
    void getClientLiveCapabilities().then((next) => {
      if (active) setCaps(next);
    });
    return () => {
      active = false;
    };
  }, []);

  return caps;
}

export function resolveClientToolStatus(
  tool: Tool,
  caps: { aiReady: boolean; audioTranscribeReady: boolean },
): ToolStatus {
  if (tool.status === "setup-required") {
    if (tool.processing === "ai" && caps.aiReady) return "stable";
    if (tool.id === "audio-to-text" && caps.audioTranscribeReady) return "stable";
  }
  return tool.status;
}

/* ------------------------------------------------------------------ */
/*  Requests                                                           */
/* ------------------------------------------------------------------ */

export interface ChatRequestInput {
  task: AiTextTask;
  prompt: string;
  options: AiOptions;
  extraInstructions?: string;
}

export async function runChat(input: ChatRequestInput): Promise<ChatResponse> {
  const payload = await postJson("/api/ai/chat", {
    task: input.task,
    prompt: input.prompt,
    options: input.options,
    ...(input.extraInstructions ? { system: input.extraInstructions } : {}),
  });
  return parseOrFail(chatResponseSchema, payload);
}

export interface ImageRequestInput {
  task: AiImageTask;
  prompt: string;
  options: AiOptions;
  file?: File;
}

/**
 * Runs an image request without asking for progress.
 *
 * Kept as the simple path and as the fallback: `runImageStreaming` drops to this
 * shape whenever the server does not answer with a stream, so a proxy that
 * strips `Accept` still gets a working tool.
 */
export async function runImage(input: ImageRequestInput): Promise<ImageResponse> {
  const image = input.file ? await encodeImage(input.file) : undefined;
  const payload = await postJson("/api/ai/image", {
    task: input.task,
    prompt: input.prompt,
    options: input.options,
    ...(image ? { image } : {}),
  });
  return parseOrFail(imageResponseSchema, payload);
}

/**
 * A real point in a queued image job, as reported by the provider's poll loop.
 * `polls` and `elapsedMs` are measured, so a workspace may display them
 * verbatim. There is no percentage, because nobody knows one.
 */
export type ImageStage =
  | { phase: "submitting" }
  | { phase: "generating"; polls: number; elapsedMs: number }
  | { phase: "fetching"; polls: number; elapsedMs: number };

const imageStageSchema: ZodType<ImageStage> = z.union([
  z.object({ phase: z.literal("submitting") }),
  z.object({ phase: z.literal("generating"), polls: z.number(), elapsedMs: z.number() }),
  z.object({ phase: z.literal("fetching"), polls: z.number(), elapsedMs: z.number() }),
]);

/**
 * Runs an image request and reports real stages as they arrive.
 *
 * Falls back to the plain JSON call if the server does not answer with a
 * stream, so a deployment behind a proxy that strips `Accept` still works —
 * it just gets no progress, which is honest.
 */
export async function runImageStreaming(
  input: ImageRequestInput,
  onStage: (stage: ImageStage) => void,
): Promise<ImageResponse> {
  const image = input.file ? await encodeImage(input.file) : undefined;
  const body = JSON.stringify({
    task: input.task,
    prompt: input.prompt,
    options: input.options,
    ...(image ? { image } : {}),
  });

  let response: Response;
  try {
    const headers = await getOptionalAuthHeaders({
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    });
    response = await fetch("/api/ai/image", {
      method: "POST",
      headers,
      body,
    });
  } catch {
    throw new AiRequestError(
      "network",
      "We could not reach the server. Check your connection and try again.",
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    // A proxy may strip Accept: text/event-stream and receive the non-streaming
    // JSON response instead. Accept a valid 200 image envelope; otherwise surface
    // the usual error envelope.
    if (response.ok && contentType.includes("application/json")) {
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new AiRequestError("upstream", "The server sent a response we could not understand.");
      }
      const parsedImage = parseOrFail(imageResponseSchema, data);
      emitBillingRefresh();
      return parsedImage;
    }
    throw await toError(response);
  }
  if (!response.body) throw await toError(response);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let imageResult: ImageResponse | null = null;
  let failure: AiRequestError | null = null;

  const processFrame = (frame: string) => {
    for (const line of frame.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;

      let event: { type?: string };
      try {
        event = JSON.parse(raw) as { type?: string };
      } catch {
        continue;
      }

      if (event.type === "stage") {
        const parsed = imageStageSchema.safeParse(
          (event as { stage?: unknown }).stage,
        );
        if (parsed.success) onStage(parsed.data);
      } else if (event.type === "image") {
        const { type: _type, ...rest } = event as { type: string; [key: string]: unknown };
        void _type;
        const parsed = imageResponseSchema.safeParse({ ok: true, ...rest });
        if (parsed.success) imageResult = parsed.data;
      } else if (event.type === "error") {
        const record = event as { code?: unknown; message?: unknown };
        const code = AI_ERROR_CODES.includes(record.code as never)
          ? (record.code as AiErrorCode)
          : "upstream";
        failure = new AiRequestError(
          code,
          typeof record.message === "string" ? record.message : "The image could not be generated.",
        );
      }
    }
  };

  const drain = (flush: boolean) => {
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
      processFrame(frame);
    }
    if (flush) {
      if (buffer.trim().length > 0) {
        processFrame(buffer);
      }
      buffer = "";
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    buffer += decoder.decode(value, { stream: true });
    drain(false);
  }
  drain(true);

  if (failure) throw failure;
  if (!imageResult) {
    throw new AiRequestError(
      "upstream",
      "The server sent a response we could not understand.",
    );
  }
  emitBillingRefresh();
  return imageResult;
}

export interface VisionRequestInput {
  task: AiVisionTask;
  prompt?: string;
  options: AiOptions;
  file: File;
}

export async function runVision(input: VisionRequestInput): Promise<VisionResponse> {
  const image = await encodeImage(input.file);
  const payload = await postJson("/api/ai/vision", {
    task: input.task,
    prompt: input.prompt ?? "",
    options: input.options,
    image,
  });
  return parseOrFail(visionResponseSchema, payload);
}

export interface PdfRequestInput {
  fileName?: string;
  /** Text extracted in the browser — the PDF never leaves the device. */
  text?: string;
  /** The PDF itself, for the server-side extraction fallback. */
  file?: File;
  question: string;
  history: { role: "user" | "assistant"; content: string }[];
}

export async function runPdf(input: PdfRequestInput): Promise<PdfResponse> {
  let fileBase64: string | undefined;
  if (input.file) {
    const rawDataUrl = await readBlobAsDataUrl(input.file);
    const parsed = parseDataUrl(rawDataUrl);
    if (!parsed) {
      throw new AiRequestError("bad_request", "That PDF could not be read. Try picking the file again.");
    }
    // Always normalize to `application/pdf` so mobile browsers with empty
    // `file.type` (producing `application/octet-stream`) pass cleanly.
    fileBase64 = `data:application/pdf;base64,${parsed.base64}`;
  }

  const normalizedHistory = input.history
    .slice(-(AI_PDF_HISTORY_TURNS * 2))
    .map((turn) => ({
      role: turn.role,
      content: turn.content.trim().slice(0, AI_PDF_CONTEXT_CHARS),
    }))
    .filter((turn) => turn.content.length > 0);

  const payload = await postJson("/api/ai/pdf", {
    question: input.question,
    history: normalizedHistory,
    ...(input.fileName ? { fileName: input.fileName } : {}),
    // Mutually exclusive: either upload the PDF or send browser-extracted text.
    ...(fileBase64
      ? { fileBase64 }
      : input.text
        ? { text: input.text.slice(0, AI_PDF_TRANSPORT_CHARS) }
        : {}),
  });
  return parseOrFail(pdfResponseSchema, payload);
}

/* ------------------------------------------------------------------ */
/*  Streaming chat                                                     */
/* ------------------------------------------------------------------ */

export interface StreamChatImageInput {
  mime: AiAllowedImageMime;
  base64: string;
  name?: string;
}

export interface StreamChatInput {
  /** The transcript so far, oldest first, starting with a user turn. */
  messages: {
    role: "user" | "assistant";
    content: string;
    images?: StreamChatImageInput[];
  }[];
  system?: string;
  temperature?: number;
  /**
   * Append the site's tool inventory to the system prompt. The route builds it
   * server-side; opt-in because it costs tokens on every turn.
   */
  withSiteContext?: boolean;
  /** Optional active AI Chat plugin capabilities (live search & URL context). */
  plugins?: StreamPlugins;
  signal: AbortSignal;
}

/** One frame off the stream. A closed set, validated before it reaches the UI. */
export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "sources"; sources: GroundingSource[] }
  | { type: "done" }
  | { type: "error"; code: AiErrorCode; message: string };

const streamEventSchema: ZodType<StreamEvent> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("sources"), sources: z.array(groundingSourceSchema) }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), code: z.enum(AI_ERROR_CODES), message: z.string() }),
]);

/**
 * Streams one assistant turn, invoking `onDelta` for each piece as it lands.
 *
 * Returns the full reply so the caller can commit it. Throws `AiRequestError`
 * for a failure that happened before or instead of the stream, matching
 * `postJson`: a 429 or a validation failure arrives as the usual JSON envelope,
 * not as a stream.
 */
export async function streamChatTurn(
  input: StreamChatInput,
  onDelta: (text: string) => void,
  onSources?: (sources: GroundingSource[]) => void,
): Promise<string> {
  let response: Response;
  try {
    const headers = await getOptionalAuthHeaders({ "Content-Type": "application/json" });
    response = await fetch("/api/ai/chat/stream", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: input.messages,
        ...(input.system ? { system: input.system } : {}),
        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
        ...(input.withSiteContext ? { withSiteContext: true } : {}),
        ...(input.plugins && (input.plugins.webSearch || input.plugins.urlContext)
          ? { plugins: input.plugins }
          : {}),
      }),
      signal: input.signal,
    });
  } catch (caught) {
    if (input.signal.aborted) throw caught;
    throw new AiRequestError(
      "network",
      "We could not reach the server. Check your connection and try again.",
    );
  }

  // A failure before the stream opens uses the shared JSON error envelope.
  if (!response.ok || !response.body) throw await toError(response);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let reply = "";
  let sawDone = false;

  // Frames are separated by a blank line; a frame split across two reads is
  // normal, so the tail is always kept rather than parsed eagerly.
  const drain = (flush: boolean) => {
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");

      for (const line of frame.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;

        const parsed = streamEventSchema.safeParse(safeJson(raw));
        // An unrecognised frame is skipped, not fatal: one bad frame should not
        // discard a reply that is otherwise arriving fine.
        if (!parsed.success) continue;

        const event = parsed.data;
        if (event.type === "delta") {
          reply += event.text;
          onDelta(event.text);
        } else if (event.type === "sources") {
          onSources?.(event.sources);
        } else if (event.type === "done") {
          sawDone = true;
        } else {
          throw new AiRequestError(event.code, event.message);
        }
      }
    }
    if (flush && buffer.trim().length > 0) {
      // A provider that closes without a trailing blank line still sent us a
      // usable final frame; do not throw the text away.
      for (const line of buffer.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const parsed = streamEventSchema.safeParse(safeJson(line.slice(5).trim()));
        if (parsed.success && parsed.data.type === "delta") {
          reply += parsed.data.text;
          onDelta(parsed.data.text);
        } else if (parsed.success && parsed.data.type === "sources") {
          onSources?.(parsed.data.sources);
        }
      }
      buffer = "";
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    buffer += decoder.decode(value, { stream: true });
    drain(false);
  }
  drain(true);

  if (!sawDone && reply.length === 0) {
    throw new AiRequestError(
      "upstream",
      "The reply ended without any text. Try again in a moment.",
    );
  }

  emitBillingRefresh();
  return reply;
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

/** Reads any Blob/File into a genuine `data:<mime>;base64,...` string using FileReader. */
function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read file as a data URL."));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file."));
    reader.readAsDataURL(blob);
  });
}

/** Sniffs PNG, JPEG, GIF, or WebP from leading magic bytes when file.type is empty/generic. */
async function sniffImageMime(file: Blob): Promise<AiAllowedImageMime | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (
      head.length >= 8 &&
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47
    ) {
      return "image/png";
    }
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      head.length >= 6 &&
      head[0] === 0x47 &&
      head[1] === 0x49 &&
      head[2] === 0x46 &&
      head[3] === 0x38
    ) {
      return "image/gif";
    }
    if (
      head.length >= 12 &&
      head[0] === 0x52 &&
      head[1] === 0x49 &&
      head[2] === 0x46 &&
      head[3] === 0x46 &&
      head[8] === 0x57 &&
      head[9] === 0x45 &&
      head[10] === 0x42 &&
      head[11] === 0x50
    ) {
      return "image/webp";
    }
  } catch {
    // Fall back to declared MIME or canvas conversion.
  }
  return null;
}

/** Reads a picked image into the `{ mime, base64 }` shape the routes expect. */
async function encodeImage(file: File): Promise<{ mime: string; base64: string }> {
  const dataUrl = await readBlobAsDataUrl(file);
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    throw new AiRequestError(
      "bad_request",
      "That image could not be read. Try a different file.",
    );
  }
  const sniffed = await sniffImageMime(file);
  const mime = isAllowedChatMime(parsed.mime) ? parsed.mime : (sniffed ?? parsed.mime);
  return { mime, base64: parsed.base64 };
}

export interface PreparedChatImage {
  mime: AiAllowedImageMime;
  base64: string;
  previewUrl: string;
  width?: number;
  height?: number;
  bytes: number;
}

const MAX_DIRECT_CHAT_IMAGE_BYTES = 2.5 * 1024 * 1024;
const MAX_CHAT_IMAGE_EDGE = 2048;

function isAllowedChatMime(mime: string): mime is AiAllowedImageMime {
  return (AI_ALLOWED_IMAGE_MIME as readonly string[]).includes(mime);
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Image could not be decoded in this browser."));
    };
    img.src = objectUrl;
  });
}

/**
 * Prepares a user-selected, dropped, or pasted image for multimodal AI Chat:
 * - Reads files with FileReader and sniffs magic bytes so Android/mobile picks
 *   with missing MIME types still work cleanly.
 * - Preserves PNG/JPEG/WEBP/GIF files under 2.5 MB directly (no re-encoding).
 * - Automatically converts oversized camera photos or unsupported browser-decodable
 *   formats (e.g. BMP/AVIF/SVG) onto a canvas up to 2048px so text stays crisp for
 *   OCR while remaining safely under the 4 MB API payload ceiling.
 */
export async function prepareChatImage(file: File): Promise<PreparedChatImage> {
  const [dataUrl, sniffedMime] = await Promise.all([
    readBlobAsDataUrl(file),
    sniffImageMime(file),
  ]);
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    throw new AiRequestError(
      "bad_request",
      "That image could not be read. Try a PNG, JPEG, WebP, or GIF image.",
    );
  }

  const resolvedMime = sniffedMime ?? (isAllowedChatMime(parsed.mime) ? parsed.mime : null);

  let width: number | undefined;
  let height: number | undefined;
  let decodedImg: HTMLImageElement | null = null;
  try {
    decodedImg = await loadImageFromBlob(file);
    width = decodedImg.naturalWidth || undefined;
    height = decodedImg.naturalHeight || undefined;
  } catch {
    decodedImg = null;
  }

  const rawBytes = base64ByteLength(parsed.base64);
  if (resolvedMime && rawBytes > 0 && rawBytes <= MAX_DIRECT_CHAT_IMAGE_BYTES) {
    return {
      mime: resolvedMime,
      base64: parsed.base64,
      previewUrl: `data:${resolvedMime};base64,${parsed.base64}`,
      width,
      height,
      bytes: rawBytes,
    };
  }

  if (!decodedImg || !decodedImg.naturalWidth || !decodedImg.naturalHeight) {
    if (resolvedMime && rawBytes > 0 && rawBytes <= AI_MAX_CHAT_IMAGE_BYTES) {
      return {
        mime: resolvedMime,
        base64: parsed.base64,
        previewUrl: `data:${resolvedMime};base64,${parsed.base64}`,
        bytes: rawBytes,
      };
    }
    throw new AiRequestError(
      "bad_request",
      "Could not process that image format. Try saving it as PNG or JPEG.",
    );
  }

  const longest = Math.max(decodedImg.naturalWidth, decodedImg.naturalHeight);
  const scale = longest > MAX_CHAT_IMAGE_EDGE ? MAX_CHAT_IMAGE_EDGE / longest : 1;
  const targetWidth = Math.max(1, Math.round(decodedImg.naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(decodedImg.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new AiRequestError("bad_request", "Could not prepare that image in this browser.");
  }

  // Fill with white before drawing so transparent PNG/WebP images convert cleanly to JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(decodedImg, 0, 0, targetWidth, targetHeight);

  const qualities = [0.88, 0.78, 0.65];
  for (const quality of qualities) {
    const encoded = canvas.toDataURL("image/jpeg", quality);
    const reparsed = parseDataUrl(encoded);
    if (!reparsed) continue;
    const bytes = base64ByteLength(reparsed.base64);
    if (bytes > 0 && bytes <= AI_MAX_CHAT_IMAGE_BYTES) {
      return {
        mime: "image/jpeg",
        base64: reparsed.base64,
        previewUrl: encoded,
        width: targetWidth,
        height: targetHeight,
        bytes,
      };
    }
  }

  throw new AiRequestError(
    "bad_request",
    `That image is still over ${Math.round(AI_MAX_CHAT_IMAGE_BYTES / (1024 * 1024))} MB after resizing. Try a smaller image.`,
  );
}

