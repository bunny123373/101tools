import "server-only";

import {
  getProviderDefinition,
  redactSecrets,
  statusFromHttpCode,
} from "./providers";
import type {
  AiProviderId,
  NormalizedChatResponse,
  NormalizedToolCall,
  NormalizedToolDefinition,
  PlatformChatMessage,
  ProviderConnectionStatus,
  ProviderTestResult,
} from "./types";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 25_000;
const TEST_TIMEOUT_MS = 12_000;

export class PlatformProviderError extends Error {
  readonly status: ProviderConnectionStatus;
  readonly httpStatus: number;
  readonly providerId: AiProviderId;

  constructor(
    providerId: AiProviderId,
    status: ProviderConnectionStatus,
    message: string,
    httpStatus = 502,
  ) {
    super(message);
    this.name = "PlatformProviderError";
    this.providerId = providerId;
    this.status = status;
    this.httpStatus = httpStatus;
  }
}

export interface AdapterCredentials {
  providerId: AiProviderId;
  apiKey: string;
  accountId?: string;
  model?: string;
}

export interface AdapterChatInput {
  credentials: AdapterCredentials;
  messages: PlatformChatMessage[];
  tools?: NormalizedToolDefinition[];
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

function assertAllowlistedUrl(urlString: string, providerId: AiProviderId): URL {
  const def = getProviderDefinition(providerId);
  const parsed = new URL(urlString);
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== def.allowedHost) {
    throw new PlatformProviderError(
      providerId,
      "connection_error",
      `Blocked non-allowlisted host for ${def.name}.`,
      400,
    );
  }
  return parsed;
}

async function readBoundedText(response: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (remaining <= 0) break;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

function extractErrorMessage(raw: string, apiKey: string): string {
  let msg = raw;
  try {
    const json = JSON.parse(raw) as Record<string, unknown>;
    const err = json.error;
    if (typeof err === "string") msg = err;
    else if (err && typeof err === "object" && typeof (err as Record<string, unknown>).message === "string") {
      msg = String((err as Record<string, unknown>).message);
    } else if (Array.isArray(json.errors) && json.errors[0] && typeof json.errors[0] === "object") {
      const first = json.errors[0] as Record<string, unknown>;
      if (typeof first.message === "string") msg = first.message;
    } else if (typeof json.message === "string") {
      msg = json.message;
    }
  } catch {
    // Keep truncated text body
  }
  return redactSecrets(msg.replace(/\s+/g, " ").trim(), [apiKey]).slice(0, 220) || "Upstream request failed.";
}

function withTimeout(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onAbort);
    },
  };
}

function openAiHeaders(creds: AdapterCredentials): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${creds.apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (creds.providerId === "openrouter") {
    headers["HTTP-Referer"] = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://balutools.app";
    headers["X-Title"] = "Balu Tools AI Platform";
  }
  return headers;
}

function normalizeModel(creds: AdapterCredentials): string {
  const def = getProviderDefinition(creds.providerId);
  return creds.model?.trim() || def.defaultModels[0]!.id;
}

function buildToolMap(tools: NormalizedToolDefinition[] | undefined): Map<string, NormalizedToolDefinition> {
  const map = new Map<string, NormalizedToolDefinition>();
  for (const t of tools ?? []) {
    map.set(t.name, t);
  }
  return map;
}

/* ------------------------------------------------------------------ */
/*  Real Model Discovery & Connection Testing                          */
/* ------------------------------------------------------------------ */

export async function discoverProviderModels(creds: AdapterCredentials): Promise<string[]> {
  const def = getProviderDefinition(creds.providerId);
  const { signal, cleanup } = withTimeout(TEST_TIMEOUT_MS);

  try {
    if (creds.providerId === "cloudflare") {
      if (!creds.accountId) {
        throw new PlatformProviderError(
          "cloudflare",
          "connection_error",
          "Cloudflare Account ID is required to test Workers AI.",
          400,
        );
      }
      const url = assertAllowlistedUrl(
        `${def.baseUrl}/accounts/${encodeURIComponent(creds.accountId)}/ai/models/search?per_page=25`,
        "cloudflare",
      );
      const res = await fetch(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${creds.apiKey}`, Accept: "application/json" },
        signal,
        redirect: "error",
      });
      const text = await readBoundedText(res);
      if (!res.ok) {
        const hint = extractErrorMessage(text, creds.apiKey);
        throw new PlatformProviderError("cloudflare", statusFromHttpCode(res.status, hint), hint, res.status);
      }
      const data = JSON.parse(text) as { result?: { name?: string }[] };
      const models = (data.result ?? [])
        .map((m) => m.name)
        .filter((n): n is string => typeof n === "string" && n.length > 0)
        .slice(0, 60);
      return models.length > 0 ? models : def.defaultModels.map((m) => m.id);
    }

    if (creds.providerId === "gemini") {
      const url = assertAllowlistedUrl(`${def.baseUrl}/models?pageSize=60`, "gemini");
      const res = await fetch(url, {
        method: "GET",
        headers: { "x-goog-api-key": creds.apiKey, Accept: "application/json" },
        signal,
        redirect: "error",
      });
      const text = await readBoundedText(res);
      if (!res.ok) {
        const hint = extractErrorMessage(text, creds.apiKey);
        throw new PlatformProviderError("gemini", statusFromHttpCode(res.status, hint), hint, res.status);
      }
      const data = JSON.parse(text) as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const models = (data.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => (m.name ?? "").replace(/^models\//, ""))
        .filter((id) => id.length > 0)
        .slice(0, 60);
      return models.length > 0 ? models : def.defaultModels.map((m) => m.id);
    }

    // OpenAI-compatible /models: Groq, OpenRouter, Hugging Face
    const url = assertAllowlistedUrl(`${def.baseUrl}/models`, creds.providerId);
    const res = await fetch(url, {
      method: "GET",
      headers: openAiHeaders(creds),
      signal,
      redirect: "error",
    });
    const text = await readBoundedText(res);
    if (!res.ok) {
      const hint = extractErrorMessage(text, creds.apiKey);
      throw new PlatformProviderError(creds.providerId, statusFromHttpCode(res.status, hint), hint, res.status);
    }
    const data = JSON.parse(text) as { data?: { id?: string }[] };
    const models = (data.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
      .slice(0, 80);
    return models.length > 0 ? models : def.defaultModels.map((m) => m.id);
  } catch (err) {
    if (err instanceof PlatformProviderError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new PlatformProviderError(creds.providerId, "connection_error", `${def.name} timed out while testing.`, 504);
    }
    throw new PlatformProviderError(
      creds.providerId,
      "connection_error",
      redactSecrets(`Could not reach ${def.name}. Check your network and API key.`, [creds.apiKey]),
      502,
    );
  } finally {
    cleanup();
  }
}

export async function testProviderConnection(creds: AdapterCredentials): Promise<ProviderTestResult> {
  const def = getProviderDefinition(creds.providerId);
  const startedAt = Date.now();
  const testedAt = new Date().toISOString();

  try {
    const models = await discoverProviderModels(creds);
    return {
      ok: true,
      providerId: creds.providerId,
      status: "connected",
      latencyMs: Date.now() - startedAt,
      models,
      message: `Verified with ${def.name}. ${models.length} model(s) available.`,
      testedAt,
    };
  } catch (err) {
    if (err instanceof PlatformProviderError) {
      return {
        ok: false,
        providerId: creds.providerId,
        status: err.status,
        latencyMs: Date.now() - startedAt,
        models: [],
        message: err.message,
        testedAt,
      };
    }
    return {
      ok: false,
      providerId: creds.providerId,
      status: "connection_error",
      latencyMs: Date.now() - startedAt,
      models: [],
      message: `Could not verify ${def.name} connection.`,
      testedAt,
    };
  }
}

/* ------------------------------------------------------------------ */
/*  Normalized Non-Streaming Chat Across All 5 Providers               */
/* ------------------------------------------------------------------ */

export async function runProviderChat(input: AdapterChatInput): Promise<NormalizedChatResponse> {
  const { credentials } = input;
  const startedAt = Date.now();
  const model = normalizeModel(credentials);
  const toolMap = buildToolMap(input.tools);
  const { signal, cleanup } = withTimeout(DEFAULT_TIMEOUT_MS, input.signal);

  try {
    if (credentials.providerId === "gemini") {
      return await runGeminiAdapter(credentials, model, input, toolMap, startedAt, signal);
    }
    if (credentials.providerId === "cloudflare") {
      return await runCloudflareAdapter(credentials, model, input, toolMap, startedAt, signal);
    }
    return await runOpenAiAdapter(credentials, model, input, toolMap, startedAt, signal);
  } catch (err) {
    if (err instanceof PlatformProviderError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new PlatformProviderError(credentials.providerId, "connection_error", "Provider request timed out.", 504);
    }
    throw new PlatformProviderError(
      credentials.providerId,
      "connection_error",
      redactSecrets("Could not complete request with the selected AI provider.", [credentials.apiKey]),
      502,
    );
  } finally {
    cleanup();
  }
}

async function runGeminiAdapter(
  creds: AdapterCredentials,
  model: string,
  input: AdapterChatInput,
  toolMap: Map<string, NormalizedToolDefinition>,
  startedAt: number,
  signal: AbortSignal,
): Promise<NormalizedChatResponse> {
  const def = getProviderDefinition("gemini");
  const url = assertAllowlistedUrl(
    `${def.baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
    "gemini",
  );

  const systemTexts = input.messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const contents = input.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.role === "tool" ? `[Tool ${m.toolName ?? "result"}]: ${m.content}` : m.content }],
    }));

  const body: Record<string, unknown> = {
    contents,
    ...(systemTexts ? { systemInstruction: { parts: [{ text: systemTexts }] } } : {}),
    generationConfig: {
      ...(typeof input.temperature === "number" ? { temperature: input.temperature } : {}),
      ...(typeof input.maxOutputTokens === "number" ? { maxOutputTokens: input.maxOutputTokens } : {}),
    },
  };

  if (input.tools && input.tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: input.tools.map((t) => ({
          name: t.name,
          description: t.description.slice(0, 500),
          parameters: t.parameters,
        })),
      },
    ];
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "x-goog-api-key": creds.apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  });
  const text = await readBoundedText(res);
  if (!res.ok) {
    const hint = extractErrorMessage(text, creds.apiKey);
    throw new PlatformProviderError("gemini", statusFromHttpCode(res.status, hint), hint, res.status);
  }

  const payload = JSON.parse(text) as {
    candidates?: {
      content?: {
        parts?: {
          text?: string;
          functionCall?: { name?: string; args?: Record<string, unknown> };
        }[];
      };
      finishReason?: string;
    }[];
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };

  const parts = payload.candidates?.[0]?.content?.parts ?? [];
  const replyText = parts
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  const toolCalls: NormalizedToolCall[] = [];
  for (const part of parts) {
    if (part.functionCall?.name) {
      const defMatch = toolMap.get(part.functionCall.name);
      if (defMatch) {
        toolCalls.push({
          id: `tc_${crypto.randomUUID().slice(0, 12)}`,
          name: defMatch.name,
          pluginId: defMatch.pluginId,
          actionId: defMatch.actionId,
          arguments:
            part.functionCall.args && typeof part.functionCall.args === "object"
              ? part.functionCall.args
              : {},
          sensitive: defMatch.sensitive,
        });
      }
    }
  }

  return {
    providerId: "gemini",
    model,
    text: replyText,
    toolCalls,
    usage: {
      inputTokens: payload.usageMetadata?.promptTokenCount ?? null,
      outputTokens: payload.usageMetadata?.candidatesTokenCount ?? null,
      totalTokens: payload.usageMetadata?.totalTokenCount ?? null,
    },
    finishReason: payload.candidates?.[0]?.finishReason ?? null,
    latencyMs: Date.now() - startedAt,
    fallbackUsed: false,
  };
}

async function runOpenAiAdapter(
  creds: AdapterCredentials,
  model: string,
  input: AdapterChatInput,
  toolMap: Map<string, NormalizedToolDefinition>,
  startedAt: number,
  signal: AbortSignal,
): Promise<NormalizedChatResponse> {
  const def = getProviderDefinition(creds.providerId);
  const url = assertAllowlistedUrl(`${def.baseUrl}/chat/completions`, creds.providerId);

  const messages = input.messages.map((m) => ({
    role: m.role === "tool" ? "user" : m.role,
    content: m.role === "tool" ? `[Tool ${m.toolName ?? "result"}]: ${m.content}` : m.content,
  }));

  const body: Record<string, unknown> = {
    model,
    messages,
    stream: false,
    ...(typeof input.temperature === "number" ? { temperature: input.temperature } : {}),
    ...(typeof input.maxOutputTokens === "number" ? { max_tokens: input.maxOutputTokens } : {}),
  };

  if (input.tools && input.tools.length > 0 && def.supportsToolCalling) {
    body.tools = input.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description.slice(0, 500),
        parameters: t.parameters,
      },
    }));
  }

  const res = await fetch(url, {
    method: "POST",
    headers: openAiHeaders(creds),
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  });
  const text = await readBoundedText(res);
  if (!res.ok) {
    const hint = extractErrorMessage(text, creds.apiKey);
    throw new PlatformProviderError(creds.providerId, statusFromHttpCode(res.status, hint), hint, res.status);
  }

  const payload = JSON.parse(text) as {
    model?: string;
    choices?: {
      message?: {
        content?: string | null;
        tool_calls?: {
          id?: string;
          function?: { name?: string; arguments?: string };
        }[];
      };
      finish_reason?: string;
    }[];
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const first = payload.choices?.[0];
  const toolCalls: NormalizedToolCall[] = [];

  for (const call of first?.message?.tool_calls ?? []) {
    const fnName = call.function?.name ?? "";
    const defMatch = toolMap.get(fnName);
    if (!defMatch) continue;
    let args: Record<string, unknown> = {};
    if (call.function?.arguments) {
      try {
        const parsed = JSON.parse(call.function.arguments) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          args = parsed as Record<string, unknown>;
        }
      } catch {
        args = {};
      }
    }
    toolCalls.push({
      id: call.id || `tc_${crypto.randomUUID().slice(0, 12)}`,
      name: defMatch.name,
      pluginId: defMatch.pluginId,
      actionId: defMatch.actionId,
      arguments: args,
      sensitive: defMatch.sensitive,
    });
  }

  return {
    providerId: creds.providerId,
    model: payload.model || model,
    text: (first?.message?.content ?? "").trim(),
    toolCalls,
    usage: {
      inputTokens: payload.usage?.prompt_tokens ?? null,
      outputTokens: payload.usage?.completion_tokens ?? null,
      totalTokens: payload.usage?.total_tokens ?? null,
    },
    finishReason: first?.finish_reason ?? null,
    latencyMs: Date.now() - startedAt,
    fallbackUsed: false,
  };
}

async function runCloudflareAdapter(
  creds: AdapterCredentials,
  model: string,
  input: AdapterChatInput,
  toolMap: Map<string, NormalizedToolDefinition>,
  startedAt: number,
  signal: AbortSignal,
): Promise<NormalizedChatResponse> {
  if (!creds.accountId) {
    throw new PlatformProviderError(
      "cloudflare",
      "connection_error",
      "Cloudflare Account ID is required for Workers AI.",
      400,
    );
  }
  const def = getProviderDefinition("cloudflare");
  const safeModel = model.startsWith("@") ? model : `@cf/meta/llama-3.3-70b-instruct-fp8-fast`;
  const url = assertAllowlistedUrl(
    `${def.baseUrl}/accounts/${encodeURIComponent(creds.accountId)}/ai/run/${safeModel.split("/").map(encodeURIComponent).join("/")}`,
    "cloudflare",
  );

  const messages = input.messages.map((m) => ({
    role: m.role === "tool" ? "user" : m.role,
    content: m.role === "tool" ? `[Tool ${m.toolName ?? "result"}]: ${m.content}` : m.content,
  }));

  const body: Record<string, unknown> = { messages };
  if (input.tools && input.tools.length > 0 && def.supportsToolCalling) {
    body.tools = input.tools.map((t) => ({
      name: t.name,
      description: t.description.slice(0, 500),
      parameters: t.parameters,
    }));
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${creds.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  });
  const text = await readBoundedText(res);
  if (!res.ok) {
    const hint = extractErrorMessage(text, creds.apiKey);
    throw new PlatformProviderError("cloudflare", statusFromHttpCode(res.status, hint), hint, res.status);
  }

  const payload = JSON.parse(text) as {
    result?: {
      response?: string;
      tool_calls?: { name?: string; arguments?: Record<string, unknown> }[];
    };
  };

  const toolCalls: NormalizedToolCall[] = [];
  for (const call of payload.result?.tool_calls ?? []) {
    if (!call.name) continue;
    const defMatch = toolMap.get(call.name);
    if (!defMatch) continue;
    toolCalls.push({
      id: `tc_${crypto.randomUUID().slice(0, 12)}`,
      name: defMatch.name,
      pluginId: defMatch.pluginId,
      actionId: defMatch.actionId,
      arguments: call.arguments && typeof call.arguments === "object" ? call.arguments : {},
      sensitive: defMatch.sensitive,
    });
  }

  return {
    providerId: "cloudflare",
    model: safeModel,
    text: (payload.result?.response ?? "").trim(),
    toolCalls,
    usage: { inputTokens: null, outputTokens: null, totalTokens: null },
    finishReason: "stop",
    latencyMs: Date.now() - startedAt,
    fallbackUsed: false,
  };
}

/**
 * Tries the primary provider and optionally falls back down the prioritized list.
 */
export async function runProviderChatWithFallback(
  primary: AdapterCredentials,
  fallbacks: AdapterCredentials[],
  input: Omit<AdapterChatInput, "credentials">,
): Promise<NormalizedChatResponse> {
  const chain = [primary, ...fallbacks.slice(0, 3)];
  let lastError: unknown;

  for (let i = 0; i < chain.length; i += 1) {
    try {
      const result = await runProviderChat({ ...input, credentials: chain[i]! });
      return { ...result, fallbackUsed: i > 0 };
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError instanceof PlatformProviderError) throw lastError;
  throw new PlatformProviderError(primary.providerId, "connection_error", "All configured providers failed.", 502);
}

/**
 * Streams chat responses as normalized SSE events (`delta`, `tool_calls`, `done`, `error`).
 */
export function createProviderStreamResponse(input: {
  primary: AdapterCredentials;
  fallbacks: AdapterCredentials[];
  messages: PlatformChatMessage[];
  tools?: NormalizedToolDefinition[];
  temperature?: number;
  maxOutputTokens?: number;
}): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        // Use normalized execution with tool-calling support and optional fallback chain,
        // then emit incremental text chunks for snappy unified streaming UX across all 5 providers.
        const result = await runProviderChatWithFallback(input.primary, input.fallbacks, {
          messages: input.messages,
          tools: input.tools,
          temperature: input.temperature,
          maxOutputTokens: input.maxOutputTokens,
        });

        if (result.text) {
          const words = result.text.split(/(\s+)/);
          for (let i = 0; i < words.length; i += 3) {
            send("delta", { text: words.slice(i, i + 3).join("") });
          }
        }

        if (result.toolCalls.length > 0) {
          send("tool_calls", { toolCalls: result.toolCalls });
        }

        send("done", {
          providerId: result.providerId,
          model: result.model,
          usage: result.usage,
          latencyMs: result.latencyMs,
          fallbackUsed: result.fallbackUsed,
          finishReason: result.finishReason,
        });
      } catch (err) {
        if (err instanceof PlatformProviderError) {
          send("error", {
            providerId: err.providerId,
            status: err.status,
            message: err.message,
          });
        } else {
          send("error", {
            providerId: input.primary.providerId,
            status: "connection_error",
            message: "Stream failed before completion.",
          });
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
