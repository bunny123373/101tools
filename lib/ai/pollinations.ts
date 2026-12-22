/**
 * Server-side Pollinations.ai image generation adapter (`gen.pollinations.ai`).
 *
 * Keeps `POLLINATIONS_API_KEY` strictly on the server. When configured, powers
 * text-to-image tasks (`image-generator`, `background-generator`) using
 * `flux` (`black-forest-labs/flux.1-schnell`) by default or any model id set
 * via `POLLINATIONS_IMAGE_MODEL`.
 */

import "server-only";

import { AiError, type AiImageResult, type AiImageStage } from "./provider";

const POLLINATIONS_IMAGE_BASE = "https://gen.pollinations.ai/image";
const DEFAULT_POLLINATIONS_IMAGE_MODEL = "flux";
const DEFAULT_TIMEOUT_MS = 60_000;

export function getPollinationsApiKey(): string | null {
  const key = process.env.POLLINATIONS_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function isPollinationsConfigured(): boolean {
  return getPollinationsApiKey() !== null;
}

export function getPollinationsImageModel(): string {
  return process.env.POLLINATIONS_IMAGE_MODEL?.trim() || DEFAULT_POLLINATIONS_IMAGE_MODEL;
}

export function shouldPreferPollinationsForImage(): boolean {
  return (
    isPollinationsConfigured() &&
    process.env.AI_IMAGE_PROVIDER?.trim().toLowerCase() === "pollinations"
  );
}

function parseDimensions(size?: string): { width: number; height: number } {
  if (size) {
    const match = size.trim().match(/^(\d{2,4})x(\d{2,4})$/i);
    if (match) {
      const w = Math.min(1536, Math.max(256, Number.parseInt(match[1], 10)));
      const h = Math.min(1536, Math.max(256, Number.parseInt(match[2], 10)));
      if (Number.isFinite(w) && Number.isFinite(h)) {
        return { width: w, height: h };
      }
    }
  }
  return { width: 1024, height: 1024 };
}

export interface PollinationsImageOptions {
  prompt: string;
  size?: string;
  model?: string;
  onStage?: (stage: AiImageStage) => void;
}

export async function runPollinationsImage(
  options: PollinationsImageOptions,
): Promise<AiImageResult> {
  const apiKey = getPollinationsApiKey();
  if (!apiKey) {
    throw new AiError("not_configured", {
      detail: "POLLINATIONS_API_KEY is not set on the server.",
    });
  }

  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new AiError("bad_request", { detail: "Prompt is empty." });
  }

  const model = options.model?.trim() || getPollinationsImageModel();
  const { width, height } = parseDimensions(options.size);
  const startedAt = Date.now();

  options.onStage?.({ phase: "submitting" });

  const url = new URL(`${POLLINATIONS_IMAGE_BASE}/${encodeURIComponent(prompt)}`);
  url.searchParams.set("model", model);
  url.searchParams.set("width", String(width));
  url.searchParams.set("height", String(height));
  url.searchParams.set("nologo", "true");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    options.onStage?.({ phase: "generating", polls: 1, elapsedMs: Date.now() - startedAt });

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "image/*",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new AiError("auth", { detail: `Pollinations returned ${response.status}` });
      }
      if (response.status === 402) {
        throw new AiError("billing", { detail: "Pollinations pollen balance exhausted" });
      }
      if (response.status === 429) {
        const retryAfterRaw = response.headers.get("retry-after");
        const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;
        throw new AiError("rate_limited", {
          detail: "Pollinations rate limit reached",
          ...(Number.isFinite(retryAfterSeconds) ? { retryAfterSeconds } : {}),
        });
      }
      if (response.status === 400 || response.status === 422) {
        throw new AiError("bad_request", { detail: `Pollinations rejected request (${response.status})` });
      }
      throw new AiError("upstream", { detail: `Pollinations returned ${response.status}` });
    }

    options.onStage?.({ phase: "fetching", polls: 1, elapsedMs: Date.now() - startedAt });

    const rawMime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    const mime =
      rawMime === "image/png" || rawMime === "image/webp" || rawMime === "image/jpeg"
        ? rawMime
        : "image/jpeg";

    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new AiError("upstream", { detail: "Pollinations returned an empty image." });
    }

    return {
      mime,
      base64: bytes.toString("base64"),
      model: `pollinations/${model}`,
    };
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new AiError("timeout", { detail: "Pollinations image request timed out." });
    }
    throw new AiError("network", {
      detail: "Failed to reach Pollinations API.",
      cause: error,
    });
  } finally {
    clearTimeout(timeout);
  }
}

/* ------------------------------------------------------------------ */
/*  Video generation (`gen.pollinations.ai/video/{prompt}`)             */
/* ------------------------------------------------------------------ */

export interface PollinationsVideoModelInfo {
  id: string;
  label: string;
  audio: boolean;
  pollenPerSecond: number;
  note: string;
}

export const POLLINATIONS_VIDEO_MODELS: readonly PollinationsVideoModelInfo[] = [
  {
    id: "lightricks/ltx-2.5-fast",
    label: "LTX 2.5 Fast",
    audio: true,
    pollenPerSecond: 0.03,
    note: "Video + audio · fast default",
  },
  {
    id: "alibaba/wan-2.2-fast",
    label: "Wan 2.2 Fast",
    audio: false,
    pollenPerSecond: 0.01,
    note: "Lowest cost · video only",
  },
  {
    id: "prunaai/p-video",
    label: "P-Video",
    audio: false,
    pollenPerSecond: 0.02,
    note: "Balanced speed · video only",
  },
  {
    id: "heygen/heygen-video-1",
    label: "HeyGen Video 1",
    audio: true,
    pollenPerSecond: 0.02,
    note: "Video + audio · low cost",
  },
  {
    id: "lightricks/ltx-2.5-pro",
    label: "LTX 2.5 Pro",
    audio: true,
    pollenPerSecond: 0.12,
    note: "Video + audio · higher quality",
  },
];

export const DEFAULT_POLLINATIONS_VIDEO_MODEL = "lightricks/ltx-2.5-fast";
const VIDEO_TIMEOUT_MS = 120_000;

export function getPollinationsVideoModel(): string {
  const configured = process.env.POLLINATIONS_VIDEO_MODEL?.trim();
  if (configured && POLLINATIONS_VIDEO_MODELS.some((m) => m.id === configured)) {
    return configured;
  }
  return DEFAULT_POLLINATIONS_VIDEO_MODEL;
}

export interface PollinationsVideoOptions {
  prompt: string;
  model?: string;
  duration?: number;
  aspectRatio?: "16:9" | "9:16" | "1:1";
}

export interface PollinationsVideoResult {
  buffer: Buffer;
  mime: string;
  model: string;
  duration: number;
  aspectRatio: string;
}

export async function runPollinationsVideo(
  options: PollinationsVideoOptions,
): Promise<PollinationsVideoResult> {
  const apiKey = getPollinationsApiKey();
  if (!apiKey) {
    throw new AiError("not_configured", {
      detail: "POLLINATIONS_API_KEY is not set on the server.",
    });
  }

  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new AiError("bad_request", { detail: "Prompt is empty." });
  }

  const requestedModel = options.model?.trim() || getPollinationsVideoModel();
  const allowed = POLLINATIONS_VIDEO_MODELS.some((m) => m.id === requestedModel);
  const model = allowed ? requestedModel : DEFAULT_POLLINATIONS_VIDEO_MODEL;
  const duration = Math.min(10, Math.max(2, Math.round(options.duration ?? 4)));
  const aspectRatio = options.aspectRatio ?? "16:9";

  const url = new URL(`https://gen.pollinations.ai/video/${encodeURIComponent(prompt)}`);
  url.searchParams.set("model", model);
  url.searchParams.set("duration", String(duration));
  url.searchParams.set("aspectRatio", aspectRatio);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), VIDEO_TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "video/*",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new AiError("auth", { detail: `Pollinations video returned ${response.status}` });
      }
      if (response.status === 402) {
        throw new AiError("billing", { detail: "Pollinations pollen balance exhausted" });
      }
      if (response.status === 429) {
        const retryAfterRaw = response.headers.get("retry-after");
        const retryAfterSeconds = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : undefined;
        throw new AiError("rate_limited", {
          detail: "Pollinations video rate limit reached",
          ...(Number.isFinite(retryAfterSeconds) ? { retryAfterSeconds } : {}),
        });
      }
      if (response.status === 400 || response.status === 422) {
        throw new AiError("bad_request", { detail: `Pollinations rejected video request (${response.status})` });
      }
      throw new AiError("upstream", { detail: `Pollinations video returned ${response.status}` });
    }

    const rawMime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    const mime =
      rawMime === "video/webm" || rawMime === "video/mp4" || rawMime === "video/quicktime"
        ? rawMime
        : "video/mp4";

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength === 0) {
      throw new AiError("upstream", { detail: "Pollinations returned an empty video." });
    }

    return {
      buffer,
      mime,
      model: `pollinations/${model}`,
      duration,
      aspectRatio,
    };
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new AiError("timeout", { detail: "Pollinations video request timed out." });
    }
    throw new AiError("network", {
      detail: "Failed to reach Pollinations video API.",
      cause: error,
    });
  } finally {
    clearTimeout(timeout);
  }
}
