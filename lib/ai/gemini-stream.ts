import "server-only";

import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AiError, redactCredentials } from "./provider";
import type { AiErrorCode, AiUsage } from "./schemas";
import type { StreamChatMessage } from "./stream";

export const GEMINI_ASSISTANT_MODEL = "gemini-4-hydrogen";
export const GEMINI_FAST_CHAT_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_FALLBACK_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_IMAGE_MODEL = "gemini-3.1-flash-lite-image";
export const GEMINI_PRO_IMAGE_MODEL = "gemini-nano-banana-3";
export const GEMINI_TRANSCRIBE_MODEL = "gemini-3.5-transcribe";
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";

/** First-token deadline per model attempt so hung upstream calls fail over quickly. */
const CHAT_FIRST_TOKEN_TIMEOUT_MS = 4_500;
const CHAT_SEARCH_FIRST_TOKEN_TIMEOUT_MS = 8_500;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return typeof key === "string" && key.trim().length > 0;
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiClientKey = "";

function getGeminiClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY ?? "";
  if (cachedGeminiClient && cachedGeminiClientKey === key) {
    return cachedGeminiClient;
  }
  cachedGeminiClientKey = key;
  cachedGeminiClient = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      // Fail fast so our explicit model/grounding fallback chain runs immediately
      // instead of stalling ~30s inside the SDK's hidden 429 retry backoff.
      retryOptions: { attempts: 1 },
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return cachedGeminiClient;
}

let cachedGeminiV1BetaClient: GoogleGenAI | null = null;
let cachedGeminiV1BetaClientKey = "";

function getGeminiV1BetaClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY ?? "";
  if (cachedGeminiV1BetaClient && cachedGeminiV1BetaClientKey === key) {
    return cachedGeminiV1BetaClient;
  }
  cachedGeminiV1BetaClientKey = key;
  cachedGeminiV1BetaClient = new GoogleGenAI({
    apiKey: key,
    apiVersion: "v1beta",
    httpOptions: {
      // Fail fast on 429/503 instead of stalling ~30s inside SDK retry loops.
      retryOptions: { attempts: 1 },
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return cachedGeminiV1BetaClient;
}

let cachedGeminiImageClient: GoogleGenAI | null = null;
let cachedGeminiImageClientKey = "";

function getGeminiImageClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY ?? "";
  if (cachedGeminiImageClient && cachedGeminiImageClientKey === key) {
    return cachedGeminiImageClient;
  }
  cachedGeminiImageClientKey = key;
  cachedGeminiImageClient = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      timeout: 120_000,
      // Fail fast on permanent quota/billing/free-tier blocks instead of spending
      // ~33s per model in SDK exponential backoff loops.
      retryOptions: { attempts: 1 },
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return cachedGeminiImageClient;
}

function extractStatus(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && Number.isFinite(status)) return status;
  }
  return null;
}

function classifyGeminiError(error: unknown): {
  code: AiErrorCode;
  message: string;
  retryable: boolean;
} {
  const status = extractStatus(error);
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const lower = raw.toLowerCase();

  if (
    status === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota")
  ) {
    if (isBillingOrFreeTierBlocked(status, lower)) {
      return {
        code: "billing",
        message:
          "This AI feature is blocked by the API key's Free Tier quota. Select a billing-enabled API key in Settings → Secrets.",
        retryable: false,
      };
    }
    return {
      code: "rate_limited",
      message: "The AI service is temporarily busy. Please try again in a moment.",
      retryable: true,
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes("403") ||
    lower.includes("permission_denied") ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("unauthenticated")
  ) {
    return {
      code: "auth",
      message: "The Gemini API key could not be verified. Check Settings → Secrets.",
      retryable: false,
    };
  }
  if (status === 404 || lower.includes("404") || lower.includes("not_found")) {
    return {
      code: "upstream",
      message: "The configured Gemini model could not be reached.",
      retryable: false,
    };
  }
  if (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    status === 500 ||
    (status !== null && status >= 520 && status <= 524) ||
    lower.includes("503") ||
    lower.includes("502") ||
    lower.includes("521") ||
    lower.includes("unavailable") ||
    lower.includes("overloaded") ||
    lower.includes("high demand") ||
    lower.includes("fetch failed") ||
    lower.includes("econnreset")
  ) {
    return {
      code: "upstream",
      message: "The AI service is temporarily unavailable. Please try again in a moment.",
      retryable: true,
    };
  }
  return {
    code: "upstream",
    message: "Could not complete the reply right now. Please try again.",
    retryable: false,
  };
}

/**
 * When an API key's Google Search grounding quota is exhausted (429), avoid
 * wasting a failed round-trip on every subsequent turn for a short window so
 * chat replies stay fast while automatically re-probing later.
 */
let searchGroundingCooldownUntil = 0;
const SEARCH_GROUNDING_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Streams a multi-turn chat reply from Gemini leading with the fast low-latency
 * model (`gemini-3.5-flash-lite`, minimal thinking) for ~500ms first-token
 * replies, with instant zero-delay failover to `gemini-4-hydrogen` on errors
 * or first-token stalls. Emits SSE frames matching `/api/ai/chat/stream`.
 */
export function streamGeminiChat(
  systemInstruction: string,
  turns: readonly StreamChatMessage[],
  options: {
    signal?: AbortSignal;
    plugins?: { webSearch?: boolean; urlContext?: boolean };
  } = {},
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const frame = (payload: Record<string, unknown>) =>
    encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const enqueue = (payload: Record<string, unknown>) => {
        if (closed) return;
        controller.enqueue(frame(payload));
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      const onAbort = () => finish();
      options.signal?.addEventListener("abort", onAbort, { once: true });

      try {
        const ai = getGeminiClient();
        const contents = turns
          .filter(
            (turn) =>
              turn.role !== "system" &&
              (turn.content.trim().length > 0 || (turn.images && turn.images.length > 0)),
          )
          .map((turn) => {
            const parts: Array<
              { text: string } | { inlineData: { mimeType: string; data: string } }
            > = [];
            if (turn.role === "user" && turn.images && turn.images.length > 0) {
              for (const image of turn.images) {
                parts.push({
                  inlineData: {
                    mimeType: image.mime,
                    data: image.base64,
                  },
                });
              }
            }
            if (turn.content.trim().length > 0) {
              parts.push({ text: turn.content });
            }
            return {
              role: turn.role === "assistant" ? "model" : "user",
              parts,
            };
          });

        const searchRequested = Boolean(options.plugins?.webSearch);
        const allowSearchFirst = searchRequested && Date.now() >= searchGroundingCooldownUntil;
        const hasUrlInTurns = turns.some((turn) => /https?:\/\/\S+/i.test(turn.content));
        const urlContextEnabled = Boolean(options.plugins?.urlContext) && hasUrlInTurns;

        const buildTools = (includeSearch: boolean) => {
          const list: Array<
            { googleSearch: Record<string, never> } | { urlContext: Record<string, never> }
          > = [];
          if (includeSearch) list.push({ googleSearch: {} });
          if (urlContextEnabled) list.push({ urlContext: {} });
          return list;
        };

        const modelAttempts: {
          model: string;
          thinkingLevel: ThinkingLevel | null;
          includeSearch: boolean;
        }[] = [];

        if (allowSearchFirst) {
          modelAttempts.push({
            model: GEMINI_FAST_CHAT_MODEL,
            thinkingLevel: ThinkingLevel.MINIMAL,
            includeSearch: true,
          });
        }
        // Lead with the lowest-latency model so replies arrive instantly without
        // waiting on high-demand 503 retries or slow reasoning overhead.
        modelAttempts.push({
          model: GEMINI_FAST_CHAT_MODEL,
          thinkingLevel: ThinkingLevel.MINIMAL,
          includeSearch: false,
        });
        modelAttempts.push({
          model: GEMINI_ASSISTANT_MODEL,
          thinkingLevel: ThinkingLevel.LOW,
          includeSearch: false,
        });

        let emitted = false;
        let lastError: unknown = null;
        let searchRateLimited = false;
        const sourceMap = new Map<string, { title: string; uri: string }>();

        for (let attempt = 0; attempt < modelAttempts.length; attempt += 1) {
          if (closed || options.signal?.aborted) break;
          const target = modelAttempts[attempt]!;
          const attemptTools = buildTools(target.includeSearch);
          const attemptAbort = new AbortController();
          const onExternalAbortForAttempt = () => attemptAbort.abort();
          options.signal?.addEventListener("abort", onExternalAbortForAttempt, { once: true });

          const firstTokenMs = target.includeSearch
            ? CHAT_SEARCH_FIRST_TOKEN_TIMEOUT_MS
            : CHAT_FIRST_TOKEN_TIMEOUT_MS;
          let timedOutBeforeFirstToken = false;
          const firstTokenTimer = setTimeout(() => {
            if (!emitted) {
              timedOutBeforeFirstToken = true;
              attemptAbort.abort();
            }
          }, firstTokenMs);

          try {
            const responseStream = await ai.models.generateContentStream({
              model: target.model,
              contents,
              config: {
                systemInstruction,
                ...(attemptTools.length > 0 ? { tools: attemptTools } : {}),
                ...(target.thinkingLevel !== null
                  ? { thinkingConfig: { thinkingLevel: target.thinkingLevel } }
                  : {}),
                abortSignal: attemptAbort.signal,
              },
            });

            let totalChars = 0;
            for await (const chunk of responseStream) {
              if (closed || options.signal?.aborted) break;
              const text = chunk.text;
              if (typeof text === "string" && text.length > 0) {
                if (!emitted) {
                  clearTimeout(firstTokenTimer);
                }
                emitted = true;
                totalChars += text.length;
                enqueue({ type: "delta", text });
                if (totalChars >= 100_000) break;
              }

              const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
              if (Array.isArray(groundingChunks)) {
                for (const item of groundingChunks) {
                  const uri = item?.web?.uri;
                  if (typeof uri === "string" && /^https?:\/\//i.test(uri) && !sourceMap.has(uri)) {
                    const rawTitle = typeof item?.web?.title === "string" ? item.web.title.trim() : "";
                    let fallbackTitle = uri;
                    try {
                      fallbackTitle = new URL(uri).hostname.replace(/^www\./, "");
                    } catch {
                      // Use raw uri
                    }
                    sourceMap.set(uri, {
                      title: (rawTitle || fallbackTitle).slice(0, 160),
                      uri: uri.slice(0, 1000),
                    });
                    if (sourceMap.size >= 10) break;
                  }
                }
              }
            }

            if (emitted) {
              if (searchRateLimited && !target.includeSearch) {
                searchGroundingCooldownUntil = Date.now() + SEARCH_GROUNDING_COOLDOWN_MS;
              }
              lastError = null;
              break;
            }
          } catch (error) {
            lastError = error;
            const classified = classifyGeminiError(error);
            const isSearchQuotaFallback =
              target.includeSearch &&
              (classified.code === "rate_limited" || classified.code === "billing");
            if (isSearchQuotaFallback) {
              searchRateLimited = true;
            }
            const canFailOver =
              !emitted &&
              !options.signal?.aborted &&
              attempt < modelAttempts.length - 1 &&
              (timedOutBeforeFirstToken || classified.retryable || isSearchQuotaFallback);
            if (!canFailOver) {
              throw error;
            }
            // Immediate zero-delay switch to the next healthy model in the chain.
          } finally {
            clearTimeout(firstTokenTimer);
            options.signal?.removeEventListener("abort", onExternalAbortForAttempt);
          }
        }

        if (lastError) {
          throw lastError;
        }

        if (!closed && !options.signal?.aborted) {
          if (sourceMap.size > 0) {
            enqueue({ type: "sources", sources: [...sourceMap.values()] });
          }
          enqueue({ type: "done" });
        }
      } catch (error) {
        if (!closed && !options.signal?.aborted) {
          const status = extractStatus(error);
          const raw = error instanceof Error ? error.message : String(error ?? "");
          console.error(
            "[gemini-stream]",
            status ?? "unknown",
            redactCredentials(raw).slice(0, 240),
          );
          const classified = classifyGeminiError(error);
          enqueue({ type: "error", code: classified.code, message: classified.message });
        }
      } finally {
        options.signal?.removeEventListener("abort", onAbort);
        finish();
      }
    },
  });
}

/**
 * One-shot multimodal image analysis using Gemini (`gemini-3.5-flash-lite`
 * minimal thinking for fast replies, with zero-delay fallback to
 * `gemini-4-hydrogen`). Used by `/api/ai/vision`.
 */
export async function runGeminiVision(params: {
  systemInstruction: string;
  prompt: string;
  mime: string;
  base64: string;
  maxOutputTokens?: number;
}): Promise<{ text: string; model: string }> {
  const ai = getGeminiClient();
  const modelAttempts: { model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }[] = [
    { model: GEMINI_FAST_CHAT_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 12_000 },
    { model: GEMINI_ASSISTANT_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 20_000 },
  ];

  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelAttempts.length; attempt += 1) {
    const target = modelAttempts[attempt]!;
    try {
      const response = await ai.models.generateContent({
        model: target.model,
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: params.mime,
                  data: params.base64,
                },
              },
              { text: params.prompt },
            ],
          },
        ],
        config: {
          systemInstruction: params.systemInstruction,
          ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
          thinkingConfig: { thinkingLevel: target.thinkingLevel },
          abortSignal: AbortSignal.timeout(target.timeoutMs),
        },
      });

      const text = response.text?.trim() ?? "";
      if (text.length > 0) {
        return { text, model: target.model };
      }
      throw new AiError("upstream", { detail: "Gemini vision returned an empty response" });
    } catch (error) {
      lastError = error;
      if (error instanceof AiError) {
        if (attempt >= modelAttempts.length - 1) throw error;
        continue;
      }
      const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      const classified = classifyGeminiError(error);
      if ((!classified.retryable && !isTimeout) || attempt >= modelAttempts.length - 1) {
        const status = extractStatus(error);
        const raw = error instanceof Error ? error.message : String(error ?? "");
        console.error(
          "[gemini-vision]",
          status ?? (isTimeout ? "timeout" : "unknown"),
          redactCredentials(raw).slice(0, 240),
        );
        throw new AiError(
          isTimeout ? "timeout" : classified.code,
          { detail: isTimeout ? "The AI vision request timed out." : classified.message, cause: error },
        );
      }
      // Fail over immediately to the backup model with zero artificial sleep.
    }
  }

  throw lastError instanceof AiError
    ? lastError
    : new AiError("upstream", { detail: "Gemini vision failed", cause: lastError });
}

/**
 * Multi-turn PDF Q&A using Gemini (`gemini-3.5-flash-lite` minimal thinking
 * for fast replies, with zero-delay fallback to `gemini-4-hydrogen`). Supports
 * both extracted text prompts and native multimodal PDF uploads.
 */
export async function runGeminiPdfChat(params: {
  systemInstruction: string;
  prompt: string;
  history?: readonly { role: "user" | "assistant"; content: string }[];
  pdfBase64?: string;
}): Promise<{ text: string; model: string; usage?: AiUsage }> {
  const ai = getGeminiClient();
  const modelAttempts: { model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }[] = [
    { model: GEMINI_FAST_CHAT_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 15_000 },
    { model: GEMINI_ASSISTANT_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 25_000 },
  ];

  const contents: Array<{
    role: "user" | "model";
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  }> = [];

  if (params.history && params.history.length > 0) {
    for (const turn of params.history) {
      const content = turn.content.trim();
      if (!content) continue;
      contents.push({
        role: turn.role === "assistant" ? "model" : "user",
        parts: [{ text: content }],
      });
    }
  }

  const finalParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> =
    [];
  if (params.pdfBase64) {
    finalParts.push({
      inlineData: {
        mimeType: "application/pdf",
        data: params.pdfBase64,
      },
    });
  }
  finalParts.push({ text: params.prompt });
  contents.push({ role: "user", parts: finalParts });

  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelAttempts.length; attempt += 1) {
    const target = modelAttempts[attempt]!;
    try {
      const response = await ai.models.generateContent({
        model: target.model,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: { thinkingLevel: target.thinkingLevel },
          abortSignal: AbortSignal.timeout(target.timeoutMs),
        },
      });

      const text = response.text?.trim() ?? "";
      if (text.length > 0) {
        const meta = response.usageMetadata;
        const usage: AiUsage | undefined = meta
          ? {
              promptTokens: typeof meta.promptTokenCount === "number" ? meta.promptTokenCount : null,
              completionTokens:
                typeof meta.candidatesTokenCount === "number" ? meta.candidatesTokenCount : null,
              totalTokens: typeof meta.totalTokenCount === "number" ? meta.totalTokenCount : null,
            }
          : undefined;
        return { text, model: target.model, ...(usage ? { usage } : {}) };
      }
      throw new AiError("upstream", { detail: "Gemini PDF chat returned an empty response" });
    } catch (error) {
      lastError = error;
      if (error instanceof AiError) {
        if (attempt >= modelAttempts.length - 1) throw error;
        continue;
      }
      const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      const classified = classifyGeminiError(error);
      if ((!classified.retryable && !isTimeout) || attempt >= modelAttempts.length - 1) {
        const status = extractStatus(error);
        const raw = error instanceof Error ? error.message : String(error ?? "");
        console.error(
          "[gemini-pdf]",
          status ?? (isTimeout ? "timeout" : "unknown"),
          redactCredentials(raw).slice(0, 240),
        );
        throw new AiError(
          isTimeout ? "timeout" : classified.code,
          { detail: isTimeout ? "The PDF chat request timed out." : classified.message, cause: error },
        );
      }
      // Fail over immediately to the backup model with zero artificial sleep.
    }
  }

  throw lastError instanceof AiError
    ? lastError
    : new AiError("upstream", { detail: "Gemini PDF chat failed", cause: lastError });
}

/**
 * One-shot text generation using Gemini (`gemini-3.5-flash-lite` minimal
 * thinking for fast replies, with zero-delay fallback to `gemini-4-hydrogen`).
 * Used by `/api/ai/chat` and `/api/ai/website`.
 */
export async function runGeminiText(params: {
  systemInstruction: string;
  prompt: string;
}): Promise<{ text: string; model: string; usage?: AiUsage }> {
  const ai = getGeminiClient();
  const modelAttempts: { model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }[] = [
    { model: GEMINI_FAST_CHAT_MODEL, thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 15_000 },
    { model: GEMINI_ASSISTANT_MODEL, thinkingLevel: ThinkingLevel.LOW, timeoutMs: 25_000 },
  ];

  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelAttempts.length; attempt += 1) {
    const target = modelAttempts[attempt]!;
    try {
      const response = await ai.models.generateContent({
        model: target.model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: { thinkingLevel: target.thinkingLevel },
          abortSignal: AbortSignal.timeout(target.timeoutMs),
        },
      });

      const text = response.text?.trim() ?? "";
      if (text.length > 0) {
        const meta = response.usageMetadata;
        const usage: AiUsage | undefined = meta
          ? {
              promptTokens: typeof meta.promptTokenCount === "number" ? meta.promptTokenCount : null,
              completionTokens:
                typeof meta.candidatesTokenCount === "number" ? meta.candidatesTokenCount : null,
              totalTokens: typeof meta.totalTokenCount === "number" ? meta.totalTokenCount : null,
            }
          : undefined;
        return { text, model: target.model, ...(usage ? { usage } : {}) };
      }
      throw new AiError("upstream", { detail: "Gemini text returned an empty response" });
    } catch (error) {
      lastError = error;
      if (error instanceof AiError) {
        if (attempt >= modelAttempts.length - 1) throw error;
        continue;
      }
      const isTimeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      const classified = classifyGeminiError(error);
      if ((!classified.retryable && !isTimeout) || attempt >= modelAttempts.length - 1) {
        const status = extractStatus(error);
        const raw = error instanceof Error ? error.message : String(error ?? "");
        console.error(
          "[gemini-text]",
          status ?? (isTimeout ? "timeout" : "unknown"),
          redactCredentials(raw).slice(0, 240),
        );
        throw new AiError(
          isTimeout ? "timeout" : classified.code,
          { detail: isTimeout ? "The AI text request timed out." : classified.message, cause: error },
        );
      }
      // Fail over immediately to the backup model with zero artificial sleep.
    }
  }

  throw lastError instanceof AiError
    ? lastError
    : new AiError("upstream", { detail: "Gemini text failed", cause: lastError });
}

type GeminiAspectRatio = "1:1" | "2:3" | "3:2" | "3:4" | "4:3" | "9:16" | "16:9";

function mapSizeToAspectRatio(size?: string): GeminiAspectRatio | undefined {
  switch (size) {
    case "256x256":
    case "512x512":
    case "1024x1024":
      return "1:1";
    case "1024x1365":
      return "3:4";
    case "1365x1024":
      return "4:3";
    case "1024x1536":
      return "2:3";
    case "1536x1024":
      return "3:2";
    case "1024x1792":
      return "9:16";
    case "1792x1024":
      return "16:9";
    default:
      return undefined;
  }
}

export interface GeminiImageStage {
  phase: "submitting" | "generating" | "fetching";
  polls?: number;
  elapsedMs?: number;
}

function extractGeminiImageOutput(interaction: {
  output_image?: { data?: string; uri?: string; mime_type?: string };
  output_text?: string;
  steps?: ReadonlyArray<{
    type?: string;
    content?: ReadonlyArray<{
      type?: string;
      data?: string;
      uri?: string;
      mime_type?: string;
      text?: string;
    }>;
  }>;
}): {
  data?: string;
  uri?: string;
  mimeType?: string;
  text?: string;
} {
  if (interaction.output_image?.data || interaction.output_image?.uri) {
    return {
      data: interaction.output_image.data,
      uri: interaction.output_image.uri,
      mimeType: interaction.output_image.mime_type,
      text: interaction.output_text?.trim() || undefined,
    };
  }

  let fallbackText = interaction.output_text?.trim() || "";
  for (const step of interaction.steps ?? []) {
    if (step?.type !== "model_output") continue;
    for (const block of step.content ?? []) {
      if (block?.type === "image" && (block.data || block.uri)) {
        return {
          data: block.data,
          uri: block.uri,
          mimeType: block.mime_type,
          text: fallbackText || undefined,
        };
      }
      if (block?.type === "text" && block.text && !fallbackText) {
        fallbackText = block.text.trim();
      }
    }
  }

  return { text: fallbackText || undefined };
}

function isBillingOrFreeTierBlocked(status: number | null, lowerMessage: string): boolean {
  return (
    status === 402 ||
    lowerMessage.includes("limit: 0") ||
    lowerMessage.includes("free tier") ||
    lowerMessage.includes("paid") ||
    lowerMessage.includes("billing") ||
    lowerMessage.includes("upgrade your tier")
  );
}

/**
 * Generates or edits an image using Gemini's Interactions API
 * (`gemini-3.1-flash-lite-image` default, `gemini-nano-banana-3` for upscaling
 * / high detail / transparent cutout with automatic fallback).
 */
export async function runGeminiImage(params: {
  task: string;
  prompt: string;
  image?: { mime: string; base64: string };
  size?: string;
  detail?: string;
  backgroundHandling?: string;
  onStage?: (stage: GeminiImageStage) => void;
}): Promise<{ mime: string; base64: string; model: string; revisedPrompt?: string }> {
  const ai = getGeminiImageClient();
  const aspectRatio = mapSizeToAspectRatio(params.size);
  const preferPro =
    params.task === "image-upscaler" ||
    params.detail === "high" ||
    params.backgroundHandling === "keep-transparent";
  const modelAttempts = preferPro
    ? [GEMINI_PRO_IMAGE_MODEL, GEMINI_IMAGE_MODEL]
    : [GEMINI_IMAGE_MODEL, GEMINI_PRO_IMAGE_MODEL];

  const startedAt = Date.now();
  params.onStage?.({ phase: "submitting" });

  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelAttempts.length; attempt += 1) {
    const model = modelAttempts[attempt]!;
    try {
      params.onStage?.({
        phase: "generating",
        polls: attempt + 1,
        elapsedMs: Date.now() - startedAt,
      });

      const interaction = await ai.interactions.create({
        model,
        input: params.image
          ? [
              {
                type: "image" as const,
                data: params.image.base64,
                mime_type: params.image.mime,
              },
              { type: "text" as const, text: params.prompt },
            ]
          : params.prompt,
        response_format: {
          type: "image",
          ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
        },
        store: false,
      });

      params.onStage?.({
        phase: "fetching",
        polls: attempt + 1,
        elapsedMs: Date.now() - startedAt,
      });

      const extracted = extractGeminiImageOutput(interaction as Parameters<typeof extractGeminiImageOutput>[0]);
      if (extracted.data) {
        return {
          mime: extracted.mimeType || "image/png",
          base64: extracted.data,
          model,
          ...(extracted.text ? { revisedPrompt: extracted.text.slice(0, 1800) } : {}),
        };
      }

      if (extracted.uri) {
        let parsedUri: URL;
        try {
          parsedUri = new URL(extracted.uri);
        } catch {
          throw new AiError("upstream", { detail: "Gemini returned an invalid image URI" });
        }
        if (
          parsedUri.protocol !== "https:" ||
          (parsedUri.hostname !== "generativelanguage.googleapis.com" &&
            !parsedUri.hostname.endsWith(".googleapis.com"))
        ) {
          throw new AiError("upstream", {
            detail: `Unexpected image output host: ${parsedUri.origin}`,
          });
        }
        const fetched = await fetch(parsedUri, {
          headers: {
            "x-goog-api-key": process.env.GEMINI_API_KEY ?? "",
            "User-Agent": "aistudio-build",
          },
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
        });
        if (fetched.ok) {
          const buf = Buffer.from(await fetched.arrayBuffer());
          if (buf.byteLength > 0) {
            return {
              mime:
                extracted.mimeType ||
                fetched.headers.get("content-type")?.split(";")[0]?.trim() ||
                "image/png",
              base64: buf.toString("base64"),
              model,
              ...(extracted.text ? { revisedPrompt: extracted.text.slice(0, 1800) } : {}),
            };
          }
        }
      }

      throw new AiError("upstream", {
        detail: extracted.text
          ? `Gemini returned text instead of an image: ${extracted.text.slice(0, 160)}`
          : `Gemini did not return image bytes (status: ${interaction.status ?? "unknown"})`,
      });
    } catch (error) {
      lastError = error;
      if (error instanceof AiError) {
        if (attempt >= modelAttempts.length - 1) throw error;
        continue;
      }

      const status = extractStatus(error);
      const raw = error instanceof Error ? error.message : String(error ?? "");
      const lower = raw.toLowerCase();

      // Paid-tier / billing / 0-quota gating applies to all Gemini image models — fail fast
      // instead of burning another 30s on the secondary paid image model.
      if (isBillingOrFreeTierBlocked(status, lower)) {
        console.error(
          "[gemini-image]",
          status ?? "billing",
          redactCredentials(raw).slice(0, 240),
        );
        throw new AiError("billing", {
          detail:
            "Gemini image generation requires an API key linked to a billing-enabled Google AI project.",
          cause: error,
        });
      }

      if (
        lower.includes("prohibited") ||
        lower.includes("safety") ||
        lower.includes("content_policy") ||
        lower.includes("moderation") ||
        lower.includes("blocked")
      ) {
        throw new AiError("content_filtered", {
          detail: "Gemini safety filters blocked this image request.",
          cause: error,
        });
      }

      const classified = classifyGeminiError(error);
      if (
        attempt < modelAttempts.length - 1 &&
        (classified.retryable || status === 404 || status === 400)
      ) {
        continue;
      }

      console.error(
        "[gemini-image]",
        status ?? "unknown",
        redactCredentials(raw).slice(0, 240),
      );
      throw new AiError(classified.code, { detail: classified.message, cause: error });
    }
  }

  throw lastError instanceof AiError
    ? lastError
    : new AiError("upstream", { detail: "Gemini image generation failed", cause: lastError });
}

export interface GeminiTranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface GeminiTranscriptResult {
  text: string;
  language: string;
  segments: GeminiTranscriptSegment[];
  model: string;
}

/**
 * Transcribes audio using `gemini-3.5-transcribe` over `v1beta`.
 */
export async function runGeminiAudioTranscribe(params: {
  mime: string;
  base64: string;
  language?: string;
  qualityModel?: string;
  officialLyrics?: string;
}): Promise<GeminiTranscriptResult> {
  const audioAi = getGeminiV1BetaClient();
  const lang = params.language && params.language !== "auto" ? params.language.trim() : "auto-detect";
  const officialLyrics = (params.officialLyrics ?? "").trim().slice(0, 12_000);
  const languageDirective =
    lang === "auto-detect"
      ? "Language: auto-detect every spoken language accurately."
      : `Primary language hint: ${lang}. Prioritize this language and its exact native script, while keeping genuinely spoken foreign loanwords or code-switched phrases accurate.`;
  const enhancedNote =
    params.qualityModel === "enhanced"
      ? "High-accuracy mode: carefully resolve fast speech, regional accents, overlapping speakers, sung lyrics, numbers, technical terms, and proper nouns."
      : "Produce a clean, faithful verbatim transcript with accurate punctuation.";

  const promptParts = [
    "Transcribe every spoken or sung word in the provided audio verbatim with maximum accuracy.",
    languageDirective,
    "Keep the exact spoken language(s) in their standard native script (for example: Tamil in தமிழ், Hindi in देवनागरी, Malayalam in മലയാളം, Telugu in తెలుగు, Kannada in ಕನ್ನಡ, Bengali in বাংলা, Marathi in मराठी, Gujarati in गुजराती, Punjabi in ਪੰਜਾਬੀ, Urdu in اردو, Arabic in العربية, Japanese in Japanese script, Korean in Hangul, Chinese in Han characters). Do NOT translate and do NOT romanize/transliterate words into Latin letters unless the speaker explicitly spells them that way.",
    "Preserve genuine mixed-language / code-switched speech naturally (for example Tanglish, Hinglish, Spanglish) with accurate spelling in both languages.",
    "Apply natural punctuation, spacing, and capitalization (for cased scripts) appropriate to the language, and verify spelling of names, numbers, dates, and idioms from audio context.",
    "Never invent, guess, or hallucinate words during silence, applause, instrumental music, or background noise, and never repeat a phrase in a loop.",
    enhancedNote,
  ];

  if (officialLyrics) {
    promptParts.push(
      "OFFICIAL LYRICS REFERENCE (use this to align sung words, spelling, and script accurately to the actual audio timestamps):",
      officialLyrics,
      "Strict alignment rules: match each sung phrase to the EXACT moment it is actually sung in the audio (keep accurate start/end timestamps). Use the official lyrics spelling and punctuation whenever the singer sings those words, repeat chorus lines ONLY when actually repeated in the audio, skip any lyric lines not sung in this clip, and do NOT emit captions during instrumental intros/breaks.",
    );
  }

  promptParts.push(
    "Split segments chronologically at natural pauses with accurate, non-overlapping timestamps sized for concise 1-2 line subtitle cues.",
    'Return ONLY valid JSON (no markdown fences) matching this exact shape: {"language": "<detected ISO code>", "text": "<full verbatim transcript>", "segments": [{"start": <seconds number>, "end": <seconds number>, "text": "<segment text>"}]}.',
  );

  const prompt = promptParts.join("\n");

  try {
    const interaction = await audioAi.interactions.create({
      model: GEMINI_TRANSCRIBE_MODEL,
      input: [
        {
          type: "audio" as const,
          data: params.base64,
          mime_type: params.mime,
        },
        {
          type: "text" as const,
          text: prompt,
        },
      ],
      store: false,
    });

    const raw = (interaction.output_text ?? "").trim();
    if (!raw) {
      throw new AiError("upstream", { detail: "Gemini transcription returned empty text" });
    }

    const stripped = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    try {
      const parsed = JSON.parse(stripped) as {
        text?: unknown;
        transcript?: unknown;
        language?: unknown;
        segments?: unknown;
      };
      const transcriptText =
        typeof parsed.text === "string"
          ? parsed.text.trim()
          : typeof parsed.transcript === "string"
            ? parsed.transcript.trim()
            : "";

      if (transcriptText) {
        const segments: GeminiTranscriptSegment[] = [];
        if (Array.isArray(parsed.segments)) {
          for (const item of parsed.segments) {
            if (!item || typeof item !== "object") continue;
            const rec = item as Record<string, unknown>;
            const segText = typeof rec["text"] === "string" ? rec["text"].trim() : "";
            if (!segText) continue;
            const start = Number(rec["start"] ?? 0);
            const end = Number(rec["end"] ?? start);
            const safeStart = Number.isFinite(start) ? Math.max(0, start) : 0;
            const safeEnd = Number.isFinite(end) ? Math.max(safeStart, end) : safeStart;
            segments.push({
              start: safeStart,
              end: safeEnd,
              text: segText,
            });
          }
        }
        return {
          text: transcriptText,
          language: typeof parsed.language === "string" ? parsed.language : params.language || "",
          segments,
          model: GEMINI_TRANSCRIBE_MODEL,
        };
      }
    } catch {
      // Fall back to plain output_text if the model returned non-JSON prose.
    }

    return {
      text: raw,
      language: params.language && params.language !== "auto" ? params.language : "",
      segments: [],
      model: GEMINI_TRANSCRIBE_MODEL,
    };
  } catch (error) {
    if (error instanceof AiError) throw error;
    const status = extractStatus(error);
    const raw = error instanceof Error ? error.message : String(error ?? "");
    console.error(
      "[gemini-transcribe]",
      status ?? "unknown",
      redactCredentials(raw).slice(0, 240),
    );
    const classified = classifyGeminiError(error);
    throw new AiError(classified.code, { detail: classified.message, cause: error });
  }
}

export const GEMINI_TTS_VOICES = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"] as const;
export type GeminiTtsVoice = (typeof GEMINI_TTS_VOICES)[number];

/**
 * Generates spoken/sung-style vocal audio from lyrics using `gemini-3.8-flash-lite-tts`
 * over `v1beta`. Unary mode returns a complete WAV file (24 kHz, mono, 16-bit PCM).
 */
export async function runGeminiVocalTts(params: {
  text: string;
  voice: GeminiTtsVoice;
  style: string;
  language?: string;
}): Promise<{ wavBuffer: Buffer; mime: string; model: string }> {
  const audioAi = getGeminiV1BetaClient();

  try {
    const interaction = await audioAi.interactions.create({
      model: GEMINI_TTS_MODEL,
      input: [
        {
          type: "text" as const,
          text: params.text,
          annotations: [
            {
              type: "speech_metadata" as const,
              style: params.style,
            },
          ],
        },
      ],
      response_format: { type: "audio" as const },
      generation_config: {
        speech_config: [
          {
            ...(params.language ? { language: params.language } : {}),
            voice: params.voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new AiError("upstream", {
        detail: `Gemini audio returned no waveform (${interaction.status ?? "unknown"})`,
      });
    }

    return {
      wavBuffer: Buffer.from(audio.data, "base64"),
      mime: audio.mime_type || "audio/wav",
      model: GEMINI_TTS_MODEL,
    };
  } catch (error) {
    if (error instanceof AiError) throw error;
    const status = extractStatus(error);
    const raw = error instanceof Error ? error.message : String(error ?? "");
    console.error(
      "[gemini-vocal-tts]",
      status ?? "unknown",
      redactCredentials(raw).slice(0, 240),
    );
    const classified = classifyGeminiError(error);
    throw new AiError(classified.code, { detail: classified.message, cause: error });
  }
}
