import "server-only";

import { redactSecrets } from "@/lib/ai-platform/providers";
import {
  applyResponseMapping,
  isActionSensitive,
  type PluginAction,
  type PluginManifest,
  validateActionArgs,
  validatePluginManifest,
} from "./manifest";
import { runBuiltinPluginAction } from "./catalog";
import { SafeFetchError, safeFetchText, sanitizeOutboundHeaders } from "./safe-fetch";

export interface PluginAuthSecret {
  token?: string;
  username?: string;
  password?: string;
}

export interface ExecutePluginInput {
  manifest: unknown;
  actionId: string;
  args?: Record<string, unknown>;
  authSecret?: PluginAuthSecret;
  approved?: boolean;
}

export interface ExecutePluginOutput {
  ok: boolean;
  status: "success" | "blocked" | "error" | "approval_required";
  pluginId: string;
  actionId: string;
  method: string;
  httpStatus?: number;
  durationMs: number;
  data?: unknown;
  rawPreview?: string;
  error?: string;
}

function interpolateTemplate(
  template: string,
  args: Record<string, unknown>,
  urlEncodeValues: boolean,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = args[key];
    const str = val === undefined || val === null ? "" : String(val);
    return urlEncodeValues ? encodeURIComponent(str) : str;
  });
}

function buildAuthHeaders(
  manifest: PluginManifest,
  secret: PluginAuthSecret | undefined,
  knownSecrets: string[],
): Record<string, string> {
  const headers: Record<string, string> = {};
  const authType = manifest.authentication.type;
  if (authType === "none" || !secret) return headers;

  if (authType === "bearer" && secret.token) {
    knownSecrets.push(secret.token);
    headers.Authorization = `Bearer ${secret.token}`;
  } else if (authType === "api_key_header" && secret.token) {
    knownSecrets.push(secret.token);
    const headerName = manifest.authentication.headerName || "X-API-Key";
    headers[headerName] = secret.token;
  } else if (authType === "basic" && secret.username && secret.password) {
    knownSecrets.push(secret.password);
    const encoded = Buffer.from(`${secret.username}:${secret.password}`, "utf8").toString("base64");
    headers.Authorization = `Basic ${encoded}`;
  }
  return headers;
}

function buildTargetUrl(
  baseUrl: string,
  action: PluginAction,
  args: Record<string, unknown>,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const path = interpolateTemplate(action.endpoint, args, true);
  const url = new URL(`${cleanBase}${path.startsWith("/") ? path : `/${path}`}`);

  if (action.queryParams) {
    for (const [k, v] of Object.entries(action.queryParams)) {
      const rendered = interpolateTemplate(v, args, false);
      if (rendered) url.searchParams.set(k, rendered);
    }
  }
  return url.toString();
}

export async function executePluginAction(input: ExecutePluginInput): Promise<ExecutePluginOutput> {
  const startedAt = Date.now();
  const knownSecrets: string[] = [];

  const validated = validatePluginManifest(input.manifest);
  if (!validated.ok) {
    return {
      ok: false,
      status: "blocked",
      pluginId: "unknown",
      actionId: input.actionId,
      method: "GET",
      durationMs: Date.now() - startedAt,
      error: validated.error,
    };
  }

  const manifest = validated.manifest;
  if (!manifest.enabled) {
    return {
      ok: false,
      status: "blocked",
      pluginId: manifest.id,
      actionId: input.actionId,
      method: "GET",
      durationMs: Date.now() - startedAt,
      error: `Plugin "${manifest.name}" is currently disabled.`,
    };
  }

  const action = manifest.actions.find((a) => a.id === input.actionId);
  if (!action) {
    return {
      ok: false,
      status: "error",
      pluginId: manifest.id,
      actionId: input.actionId,
      method: "GET",
      durationMs: Date.now() - startedAt,
      error: `Action "${input.actionId}" was not found in "${manifest.name}".`,
    };
  }

  const argsCheck = validateActionArgs(action.inputSchema, input.args ?? {});
  if (!argsCheck.ok) {
    return {
      ok: false,
      status: "error",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      durationMs: Date.now() - startedAt,
      error: argsCheck.error,
    };
  }

  const sensitive = isActionSensitive(action);
  if (sensitive && !input.approved) {
    return {
      ok: false,
      status: "approval_required",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      durationMs: Date.now() - startedAt,
      error: `Explicit user approval is required before running ${action.method} action "${action.name}".`,
    };
  }

  if (manifest.type === "builtin") {
    const res = runBuiltinPluginAction(manifest.id, action.id, argsCheck.args);
    return {
      ok: res.ok,
      status: res.ok ? "success" : "error",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      durationMs: Date.now() - startedAt,
      ...(res.ok ? { data: res.data } : { error: res.error }),
    };
  }

  const requiredPerm = sensitive ? "network:write" : "network:read";
  if (!manifest.permissions.includes(requiredPerm) && !manifest.permissions.includes("network:write")) {
    return {
      ok: false,
      status: "blocked",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      durationMs: Date.now() - startedAt,
      error: `Plugin "${manifest.name}" lacks the "${requiredPerm}" permission.`,
    };
  }

  if (!manifest.baseUrl) {
    return {
      ok: false,
      status: "error",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      durationMs: Date.now() - startedAt,
      error: "REST API plugin is missing an https:// baseUrl.",
    };
  }

  try {
    const targetUrl = buildTargetUrl(manifest.baseUrl, action, argsCheck.args);
    const mergedHeaderLines: string[] = [];
    for (const [k, v] of Object.entries(manifest.headers ?? {})) {
      mergedHeaderLines.push(`${k}: ${v}`);
    }
    for (const [k, v] of Object.entries(action.headers ?? {})) {
      mergedHeaderLines.push(`${k}: ${v}`);
    }
    const headers = {
      ...sanitizeOutboundHeaders(mergedHeaderLines),
      ...buildAuthHeaders(manifest, input.authSecret, knownSecrets),
    };

    let body: string | undefined;
    if (sensitive && action.bodyTemplate) {
      body = interpolateTemplate(action.bodyTemplate, argsCheck.args, false);
      if (!headers["Content-Type"] && !headers["content-type"]) {
        headers["Content-Type"] = "application/json";
      }
    }

    const fetchResult = await safeFetchText(targetUrl, {
      allowHttp: false,
      method: action.method,
      headers,
      body,
      timeoutMs: 10_000,
      maxBytes: 256 * 1024,
      maxRedirects: 2,
    });

    if (!fetchResult.ok) {
      return {
        ok: false,
        status: "error",
        pluginId: manifest.id,
        actionId: action.id,
        method: action.method,
        httpStatus: fetchResult.status,
        durationMs: Date.now() - startedAt,
        error: redactSecrets(
          `Remote API returned HTTP ${fetchResult.status}.`,
          knownSecrets,
        ),
      };
    }

    let parsedData: unknown = fetchResult.body;
    const isJson = fetchResult.contentType.includes("json") || fetchResult.body.trim().startsWith("{") || fetchResult.body.trim().startsWith("[");
    if (isJson) {
      try {
        const json = JSON.parse(fetchResult.body) as unknown;
        parsedData = applyResponseMapping(json, action.responseMapping);
      } catch {
        parsedData = fetchResult.body.slice(0, 4000);
      }
    } else {
      parsedData = fetchResult.body.slice(0, 4000);
    }

    return {
      ok: true,
      status: "success",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      httpStatus: fetchResult.status,
      durationMs: Date.now() - startedAt,
      data: parsedData,
      rawPreview: redactSecrets(fetchResult.body.slice(0, 1200), knownSecrets),
    };
  } catch (err) {
    if (err instanceof SafeFetchError) {
      return {
        ok: false,
        status: "blocked",
        pluginId: manifest.id,
        actionId: action.id,
        method: action.method,
        httpStatus: err.status,
        durationMs: Date.now() - startedAt,
        error: redactSecrets(err.message, knownSecrets),
      };
    }
    return {
      ok: false,
      status: "error",
      pluginId: manifest.id,
      actionId: action.id,
      method: action.method,
      durationMs: Date.now() - startedAt,
      error: redactSecrets(
        err instanceof Error ? err.message : "Plugin execution failed.",
        knownSecrets,
      ),
    };
  }
}
