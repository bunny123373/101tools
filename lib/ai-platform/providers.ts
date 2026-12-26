import { z } from "zod";
import type {
  AiProviderId,
  ProviderConnectionStatus,
  ProviderDefinition,
} from "./types";

export const AI_PROVIDER_IDS = [
  "gemini",
  "groq",
  "openrouter",
  "huggingface",
  "cloudflare",
] as const;

export const aiProviderIdSchema = z.enum(AI_PROVIDER_IDS);

export const keyStorageModeSchema = z.enum(["memory", "encrypted_idb"]);

export const providerCredentialsInputSchema = z.object({
  providerId: aiProviderIdSchema,
  apiKey: z.string().trim().min(6, "API key is too short.").max(512, "API key is too long."),
  accountId: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{16,64}$/, "Cloudflare Account ID must be a 32-character hex string.")
    .optional(),
  model: z.string().trim().min(1).max(160).optional(),
});

export const providerConnectionMetaSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{3,80}$/),
  providerId: aiProviderIdSchema,
  connectionName: z.string().trim().min(2).max(80),
  maskedKey: z.string().trim().min(3).max(40),
  storageMode: keyStorageModeSchema,
  defaultModel: z.string().trim().min(1).max(160),
  accountId: z.string().trim().regex(/^[a-fA-F0-9]{16,64}$/).optional(),
  isDefault: z.boolean(),
  priority: z.number().int().min(1).max(50),
  fallbackEnabled: z.boolean().default(true),
  status: z.enum([
    "connected",
    "not_connected",
    "invalid_key",
    "rate_limited",
    "quota_exceeded",
    "unavailable",
    "connection_error",
  ]),
  lastTestedAt: z.string().max(40).optional(),
  lastLatencyMs: z.number().int().min(0).max(120000).optional(),
  lastError: z.string().max(240).optional(),
  discoveredModels: z.array(z.string().max(160)).max(80).optional(),
});

export const PROVIDER_CATALOG: readonly ProviderDefinition[] = [
  {
    id: "gemini",
    name: "Google Gemini",
    shortName: "Gemini",
    description: "Fast multimodal reasoning, structured tool calling, and generous developer free tier.",
    docsUrl: "https://aistudio.google.com/apikey",
    keyPrefixHint: "AIza…",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    allowedHost: "generativelanguage.googleapis.com",
    supportsStreaming: true,
    supportsModelDiscovery: true,
    supportsToolCalling: true,
    requiresAccountId: false,
    defaultModels: [
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", contextWindow: 1000000, supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", contextWindow: 1000000, supportsStreaming: true, supportsTools: true, tier: "standard" },
      { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash", contextWindow: 1000000, supportsStreaming: true, supportsTools: true, tier: "free" },
    ],
    status: "active",
  },
  {
    id: "groq",
    name: "Groq",
    shortName: "Groq",
    description: "Ultra-low-latency open-weight LLM inference powered by Groq LPUs.",
    docsUrl: "https://console.groq.com/keys",
    keyPrefixHint: "gsk_…",
    baseUrl: "https://api.groq.com/openai/v1",
    allowedHost: "api.groq.com",
    supportsStreaming: true,
    supportsModelDiscovery: true,
    supportsToolCalling: true,
    requiresAccountId: false,
    defaultModels: [
      { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile", contextWindow: 128000, supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant", contextWindow: 128000, supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "mixtral-8x7b-32768", label: "Mixtral 8x7B", contextWindow: 32768, supportsStreaming: true, supportsTools: true, tier: "free" },
    ],
    status: "active",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    shortName: "OpenRouter",
    description: "Unified gateway to 200+ free and paid models through a single API key.",
    docsUrl: "https://openrouter.ai/keys",
    keyPrefixHint: "sk-or-v1-…",
    baseUrl: "https://openrouter.ai/api/v1",
    allowedHost: "openrouter.ai",
    supportsStreaming: true,
    supportsModelDiscovery: true,
    supportsToolCalling: true,
    requiresAccountId: false,
    defaultModels: [
      { id: "google/gemini-2.0-flash-exp:free", label: "Gemini 2.0 Flash (Free)", supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B Instruct (Free)", supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "openai/gpt-4o-mini", label: "GPT-4o Mini", supportsStreaming: true, supportsTools: true, tier: "paid" },
    ],
    status: "active",
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    shortName: "Hugging Face",
    description: "Open-source inference router supporting Llama, Qwen, Mistral, and community models.",
    docsUrl: "https://huggingface.co/settings/tokens",
    keyPrefixHint: "hf_…",
    baseUrl: "https://router.huggingface.co/v1",
    allowedHost: "router.huggingface.co",
    supportsStreaming: true,
    supportsModelDiscovery: true,
    supportsToolCalling: true,
    requiresAccountId: false,
    defaultModels: [
      { id: "meta-llama/Llama-3.3-70B-Instruct", label: "Llama 3.3 70B Instruct", supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "Qwen/Qwen2.5-72B-Instruct", label: "Qwen 2.5 72B Instruct", supportsStreaming: true, supportsTools: true, tier: "free" },
      { id: "mistralai/Mistral-7B-Instruct-v0.3", label: "Mistral 7B Instruct v0.3", supportsStreaming: true, supportsTools: false, tier: "free" },
    ],
    status: "active",
  },
  {
    id: "cloudflare",
    name: "Cloudflare Workers AI",
    shortName: "Cloudflare AI",
    description: "Edge-hosted open models billed via your Cloudflare account ID and API token.",
    docsUrl: "https://dash.cloudflare.com/profile/api-tokens",
    keyPrefixHint: "cf-token…",
    baseUrl: "https://api.cloudflare.com/client/v4",
    allowedHost: "api.cloudflare.com",
    supportsStreaming: false,
    supportsModelDiscovery: false,
    supportsToolCalling: true,
    requiresAccountId: true,
    accountIdPlaceholder: "32-character Cloudflare Account ID",
    defaultModels: [
      { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", label: "Llama 3.3 70B FP8 Fast", supportsStreaming: false, supportsTools: true, tier: "free" },
      { id: "@cf/meta/llama-3.1-8b-instruct", label: "Llama 3.1 8B Instruct", supportsStreaming: false, supportsTools: false, tier: "free" },
      { id: "@cf/qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B", supportsStreaming: false, supportsTools: false, tier: "free" },
    ],
    status: "active",
  },
] as const;

export const PROVIDER_MAP: Readonly<Record<AiProviderId, ProviderDefinition>> = Object.fromEntries(
  PROVIDER_CATALOG.map((p) => [p.id, p]),
) as Record<AiProviderId, ProviderDefinition>;

export function getProviderDefinition(id: AiProviderId): ProviderDefinition {
  return PROVIDER_MAP[id];
}

export const FUTURE_PROVIDER_ROADMAP = [
  { name: "Additional OpenAI-compatible endpoints", note: "Custom vLLM, Together, Fireworks, DeepSeek, Mistral" },
  { name: "Ollama (local models)", note: "Browser-to-local runner for offline desktop inference" },
  { name: "Custom SDK provider adapters", note: "Signed extension interface for third-party runtimes" },
] as const;

export const STATUS_LABELS: Readonly<Record<ProviderConnectionStatus, string>> = {
  connected: "Connected",
  not_connected: "Not connected",
  invalid_key: "Invalid API key",
  rate_limited: "Rate limited",
  quota_exceeded: "Quota exceeded",
  unavailable: "Provider unavailable",
  connection_error: "Connection error",
};

/**
 * Masks an API key for display and non-secret storage (e.g. "gsk_••••9a2f").
 * Never returns more than 4 leading and 4 trailing characters.
 */
export function maskApiKey(rawKey: string): string {
  const key = rawKey.trim();
  if (!key) return "••••";
  if (key.length <= 10) return `${key.slice(0, 2)}••••${key.slice(-2)}`;
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

/**
 * Scrubs API keys, bearer tokens, and common secret patterns from any string
 * before returning errors or recording sanitized execution logs.
 */
export function redactSecrets(input: string, knownSecrets: readonly string[] = []): string {
  let out = input;
  for (const secret of knownSecrets) {
    const trimmed = secret?.trim();
    if (trimmed && trimmed.length >= 4) {
      out = out.split(trimmed).join("[redacted]");
    }
  }
  return out
    .replace(/\bAIza[A-Za-z0-9_-]{12,}/g, "[redacted]")
    .replace(/\b(?:sk|rk|gsk|csk|xai|hf|pat|cf)[-_A-Za-z0-9]{10,}/g, "[redacted]")
    .replace(/\bBearer\s+\S{6,}/gi, "Bearer [redacted]")
    .replace(/\bx-goog-api-key\s*:\s*\S+/gi, "x-goog-api-key: [redacted]")
    .replace(/([?&](?:key|api_key|token|access_token)=)[^&\s]+/gi, "$1[redacted]")
    .replace(
      /("(?:api[-_]?key|authorization|access[_-]?token|secret|password)")\s*:\s*"[^"]*"/gi,
      '"$1":"[redacted]"',
    );
}

export function statusFromHttpCode(status: number, bodyHint = ""): ProviderConnectionStatus {
  const lower = bodyHint.toLowerCase();
  if (status === 401 || status === 403 || /invalid.*key|api.?key.*invalid|unauthorized/.test(lower)) {
    return "invalid_key";
  }
  if (status === 402 || /quota|insufficient.*credit|billing|exceeded your current quota/.test(lower)) {
    return "quota_exceeded";
  }
  if (status === 429 || /rate.?limit|too many requests/.test(lower)) {
    return "rate_limited";
  }
  if (status >= 500 || status === 503 || status === 502) {
    return "unavailable";
  }
  return "connection_error";
}
