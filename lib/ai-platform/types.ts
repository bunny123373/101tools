export type AiProviderId = "gemini" | "groq" | "openrouter" | "huggingface" | "cloudflare";

export type ProviderConnectionStatus =
  | "connected"
  | "not_connected"
  | "invalid_key"
  | "rate_limited"
  | "quota_exceeded"
  | "unavailable"
  | "connection_error";

export type KeyStorageMode = "memory" | "encrypted_idb";

export interface ProviderModelInfo {
  id: string;
  label: string;
  contextWindow?: number;
  supportsStreaming?: boolean;
  supportsTools?: boolean;
  tier?: "free" | "paid" | "standard";
}

export interface ProviderDefinition {
  id: AiProviderId;
  name: string;
  shortName: string;
  description: string;
  docsUrl: string;
  keyPrefixHint: string;
  baseUrl: string;
  allowedHost: string;
  supportsStreaming: boolean;
  supportsModelDiscovery: boolean;
  supportsToolCalling: boolean;
  requiresAccountId: boolean;
  accountIdPlaceholder?: string;
  defaultModels: readonly ProviderModelInfo[];
  status: "active";
}

/**
 * Non-secret provider connection metadata persisted in Firestore / local UI state.
 * Plaintext API keys are NEVER stored in this shape.
 */
export interface ProviderConnectionMeta {
  id: string;
  providerId: AiProviderId;
  connectionName: string;
  maskedKey: string;
  storageMode: KeyStorageMode;
  defaultModel: string;
  accountId?: string;
  isDefault: boolean;
  priority: number;
  fallbackEnabled: boolean;
  status: ProviderConnectionStatus;
  lastTestedAt?: string;
  lastLatencyMs?: number;
  lastError?: string;
  discoveredModels?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AiUsageLogEntry {
  id: string;
  providerId: AiProviderId;
  model: string;
  requestType: "chat" | "test" | "model_discovery";
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
  status: "success" | "error";
  fallbackUsed: boolean;
  timestamp: string;
}

export interface NormalizedToolDefinition {
  name: string;
  description: string;
  pluginId: string;
  actionId: string;
  sensitive: boolean;
  parameters: {
    type: "object";
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
}

export interface NormalizedToolCall {
  id: string;
  name: string;
  pluginId: string;
  actionId: string;
  arguments: Record<string, unknown>;
  sensitive: boolean;
}

export interface PlatformChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolName?: string;
  toolCallId?: string;
}

export interface NormalizedChatResponse {
  providerId: AiProviderId;
  model: string;
  text: string;
  toolCalls: NormalizedToolCall[];
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
  };
  finishReason: string | null;
  latencyMs: number;
  fallbackUsed: boolean;
}

export interface ProviderTestResult {
  ok: boolean;
  providerId: AiProviderId;
  status: ProviderConnectionStatus;
  latencyMs: number;
  models: string[];
  message: string;
  testedAt: string;
}
