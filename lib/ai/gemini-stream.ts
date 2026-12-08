import "server-only";

import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { redactCredentials } from "./provider";
import type { StreamChatMessage } from "./stream";

export const GEMINI_ASSISTANT_MODEL = "gemini-4-hydrogen";
export const GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return typeof key === "string" && key.trim().length > 0;
}

function getGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function extractStatus(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && Number.isFinite(status)) return status;
  }
  return null;
}

function classifyGeminiError(error: unknown): {
  code: string;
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
    status === 500 ||
    lower.includes("503") ||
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

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

/**
 * Streams a multi-turn chat reply from Gemini (`gemini-4-hydrogen`, with
 * automatic fallback to `gemini-3.1-flash-lite` on temporary 503/429 demand
 * spikes) as SSE frames matching the `/api/ai/chat/stream` wire format.
 */
export function streamGeminiChat(
  systemInstruction: string,
  turns: readonly StreamChatMessage[],
  options: { signal?: AbortSignal } = {},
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
          .filter((turn) => turn.role !== "system" && turn.content.trim().length > 0)
          .map((turn) => ({
            role: turn.role === "assistant" ? "model" : "user",
            parts: [{ text: turn.content }],
          }));

        const modelAttempts: { model: string; useLowThinking: boolean }[] = [
          { model: GEMINI_ASSISTANT_MODEL, useLowThinking: true },
          { model: "gemini-3.5-flash-lite", useLowThinking: false },
          { model: GEMINI_FALLBACK_MODEL, useLowThinking: false },
        ];

        let emitted = false;
        let lastError: unknown = null;

        for (let attempt = 0; attempt < modelAttempts.length; attempt += 1) {
          if (closed || options.signal?.aborted) break;
          const target = modelAttempts[attempt]!;
          try {
            const responseStream = await ai.models.generateContentStream({
              model: target.model,
              contents,
              config: {
                systemInstruction,
                ...(target.useLowThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                ...(options.signal ? { abortSignal: options.signal } : {}),
              },
            });

            let totalChars = 0;
            for await (const chunk of responseStream) {
              if (closed || options.signal?.aborted) break;
              const text = chunk.text;
              if (typeof text === "string" && text.length > 0) {
                emitted = true;
                totalChars += text.length;
                enqueue({ type: "delta", text });
                if (totalChars >= 100_000) break;
              }
            }

            if (emitted) {
              lastError = null;
              break;
            }
          } catch (error) {
            lastError = error;
            const classified = classifyGeminiError(error);
            if (
              emitted ||
              !classified.retryable ||
              attempt >= modelAttempts.length - 1 ||
              options.signal?.aborted
            ) {
              throw error;
            }
            const delayMs = attempt === 0 ? 150 : 500;
            await sleep(delayMs, options.signal);
          }
        }

        if (lastError) {
          throw lastError;
        }

        if (!closed && !options.signal?.aborted) {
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
