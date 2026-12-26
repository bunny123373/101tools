import { z } from "zod";
import type { NormalizedToolDefinition } from "@/lib/ai-platform/types";

export const PLUGIN_HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type PluginHttpMethod = (typeof PLUGIN_HTTP_METHODS)[number];

export const PLUGIN_TYPES = ["rest-api", "builtin", "sdk-future"] as const;
export type PluginKind = (typeof PLUGIN_TYPES)[number];

export const PLUGIN_CATEGORIES = ["developer", "document", "utility", "web", "ai", "custom"] as const;
export type EcosystemPluginCategory = (typeof PLUGIN_CATEGORIES)[number];

export const PLUGIN_AUTH_TYPES = ["none", "bearer", "api_key_header", "basic"] as const;
export type PluginAuthType = (typeof PLUGIN_AUTH_TYPES)[number];

export const PLUGIN_PERMISSIONS = [
  "network:read",
  "network:write",
  "ai:tool-call",
  "local:compute",
] as const;
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number];

export const jsonSchemaPropertySchema = z.object({
  type: z.enum(["string", "number", "boolean", "array", "object"]),
  description: z.string().max(240).optional(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
  enum: z.array(z.union([z.string(), z.number()])).max(20).optional(),
});

export const pluginInputSchemaValidator = z.object({
  type: z.literal("object"),
  properties: z.record(z.string().regex(/^[a-zA-Z0-9_]{1,40}$/), jsonSchemaPropertySchema).default({}),
  required: z.array(z.string().regex(/^[a-zA-Z0-9_]{1,40}$/)).max(20).optional(),
});

export const pluginResponseMappingSchema = z.record(
  z.string().regex(/^[a-zA-Z0-9_]{1,40}$/),
  z.string().regex(/^[a-zA-Z0-9_.[\]-]{1,120}$/),
);

export const pluginActionSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,48}$/),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(320).default(""),
  method: z.enum(PLUGIN_HTTP_METHODS).default("GET"),
  endpoint: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine((val) => val.startsWith("/") && !val.startsWith("//"), {
      message: "Endpoint must be a relative path starting with '/'.",
    }),
  queryParams: z.record(z.string().max(60), z.string().max(200)).optional(),
  bodyTemplate: z.string().max(4000).optional(),
  headers: z.record(z.string().regex(/^[a-zA-Z0-9-]+$/), z.string().max(300)).optional(),
  inputSchema: pluginInputSchemaValidator.default({ type: "object", properties: {} }),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  responseMapping: pluginResponseMappingSchema.optional(),
  sensitive: z.boolean().optional(),
});

export const pluginAuthConfigSchema = z.object({
  type: z.enum(PLUGIN_AUTH_TYPES).default("none"),
  headerName: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9-]+$/)
    .max(60)
    .optional(),
  // Secret values are never stored in manifests; only a human label/hint.
  credentialHint: z.string().max(80).optional(),
});

export const pluginManifestSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{1,63}$/, "ID must use lowercase letters, digits, hyphens, or underscores."),
  name: z.string().trim().min(2).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, "Version must use semver (e.g. 1.0.0).").default("1.0.0"),
  description: z.string().trim().min(2).max(400),
  type: z.enum(PLUGIN_TYPES).default("rest-api"),
  category: z.enum(PLUGIN_CATEGORIES).default("custom"),
  enabled: z.boolean().default(true),
  baseUrl: z
    .string()
    .trim()
    .url("Base URL must be a valid https:// URL.")
    .refine((val) => val.startsWith("https://"), {
      message: "Only secure https:// base URLs are permitted.",
    })
    .optional(),
  authentication: pluginAuthConfigSchema.default({ type: "none" }),
  headers: z.record(z.string().regex(/^[a-zA-Z0-9-]+$/), z.string().max(300)).optional(),
  permissions: z.array(z.enum(PLUGIN_PERMISSIONS)).max(4).default(["network:read", "ai:tool-call"]),
  actions: z.array(pluginActionSchema).min(1, "Add at least one plugin action.").max(12),
  author: z.string().max(80).optional(),
  verified: z.boolean().optional(),
  createdAt: z.string().max(40).optional(),
  updatedAt: z.string().max(40).optional(),
});

export type PluginInputSchema = z.infer<typeof pluginInputSchemaValidator>;
export type PluginAction = z.infer<typeof pluginActionSchema>;
export type PluginAuthConfig = z.infer<typeof pluginAuthConfigSchema>;
export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export interface PluginExecutionLogEntry {
  id: string;
  pluginId: string;
  pluginName: string;
  actionId: string;
  method: string;
  status: "success" | "blocked" | "error" | "approval_required";
  httpStatus?: number;
  durationMs: number;
  sanitizedError?: string;
  executedAt: string;
}

export function isSensitiveHttpMethod(method: PluginHttpMethod): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

export function isActionSensitive(action: Pick<PluginAction, "method" | "sensitive">): boolean {
  return Boolean(action.sensitive) || isSensitiveHttpMethod(action.method);
}

/**
 * Validates and normalizes an untrusted plugin manifest object before saving or executing.
 */
export function validatePluginManifest(raw: unknown): {
  ok: true;
  manifest: PluginManifest;
} | {
  ok: false;
  error: string;
} {
  const result = pluginManifestSchema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    return {
      ok: false,
      error: first ? `${first.path.join(".") || "manifest"}: ${first.message}` : "Invalid plugin manifest.",
    };
  }
  const manifest = result.data;
  if (manifest.type === "rest-api" && !manifest.baseUrl) {
    return {
      ok: false,
      error: "REST API plugins require an https:// baseUrl.",
    };
  }
  if (manifest.type === "sdk-future") {
    return {
      ok: false,
      error: "Uploaded JavaScript/TypeScript SDK plugins are not executable in this phase.",
    };
  }
  return { ok: true, manifest };
}

/**
 * Validates AI/user arguments against an action's declared inputSchema.
 */
export function validateActionArgs(
  schema: PluginInputSchema,
  rawArgs: Record<string, unknown>,
): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  const cleaned: Record<string, unknown> = {};
  const properties = schema.properties ?? {};
  const required = schema.required ?? [];

  for (const key of required) {
    const val = rawArgs[key];
    if (val === undefined || val === null || val === "") {
      return { ok: false, error: `Missing required argument: ${key}` };
    }
  }

  for (const [key, prop] of Object.entries(properties)) {
    let val = rawArgs[key];
    if (val === undefined || val === null) {
      if (prop.default !== undefined) {
        val = prop.default;
      } else {
        continue;
      }
    }

    if (prop.type === "string") {
      if (typeof val !== "string" && typeof val !== "number" && typeof val !== "boolean") {
        return { ok: false, error: `Argument "${key}" must be a string.` };
      }
      const str = String(val).slice(0, 4000);
      if (prop.enum && !prop.enum.includes(str)) {
        return { ok: false, error: `Argument "${key}" must be one of: ${prop.enum.join(", ")}.` };
      }
      cleaned[key] = str;
    } else if (prop.type === "number") {
      const num = typeof val === "number" ? val : Number(val);
      if (!Number.isFinite(num)) {
        return { ok: false, error: `Argument "${key}" must be a valid number.` };
      }
      if (prop.enum && !prop.enum.includes(num)) {
        return { ok: false, error: `Argument "${key}" must be one of: ${prop.enum.join(", ")}.` };
      }
      cleaned[key] = num;
    } else if (prop.type === "boolean") {
      cleaned[key] = typeof val === "boolean" ? val : val === "true" || val === "1";
    } else {
      cleaned[key] = val;
    }
  }

  return { ok: true, args: cleaned };
}

/**
 * Safely reads a nested value via dot/bracket path (e.g. "current.temperature_2m" or "items[0].name").
 * Never uses eval or dynamic code execution.
 */
export function getValueByPath(root: unknown, path: string): unknown {
  if (!root || typeof root !== "object") return undefined;
  const tokens = path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .map((s) => s.trim())
    .filter(Boolean);

  let current: unknown = root;
  for (const token of tokens) {
    if (token === "__proto__" || token === "prototype" || token === "constructor") {
      return undefined;
    }
    if (Array.isArray(current)) {
      const idx = Number(token);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
      current = current[idx];
    } else if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[token];
    } else {
      return undefined;
    }
  }
  return current;
}

export function applyResponseMapping(
  data: unknown,
  mapping?: Record<string, string>,
): unknown {
  if (!mapping || Object.keys(mapping).length === 0) return data;
  const out: Record<string, unknown> = {};
  for (const [targetKey, path] of Object.entries(mapping)) {
    out[targetKey] = getValueByPath(data, path);
  }
  return out;
}

/**
 * Converts enabled plugin manifests into normalized function-calling tool definitions
 * safe to expose to Gemini / OpenAI-compatible / Cloudflare Workers AI adapters.
 */
export function buildToolDefinitionsFromManifests(
  manifests: readonly PluginManifest[],
): NormalizedToolDefinition[] {
  const tools: NormalizedToolDefinition[] = [];
  for (const plugin of manifests) {
    if (!plugin.enabled || plugin.type === "sdk-future") continue;
    if (!plugin.permissions.includes("ai:tool-call")) continue;
    for (const action of plugin.actions) {
      const rawName = `${plugin.id}__${action.id}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
      const props: Record<string, Record<string, unknown>> = {};
      for (const [k, v] of Object.entries(action.inputSchema.properties ?? {})) {
        props[k] = {
          type: v.type,
          ...(v.description ? { description: v.description } : {}),
          ...(v.enum ? { enum: v.enum } : {}),
        };
      }
      tools.push({
        name: rawName,
        description: `${plugin.name} — ${action.name}: ${action.description || plugin.description}`.slice(0, 480),
        pluginId: plugin.id,
        actionId: action.id,
        sensitive: isActionSensitive(action),
        parameters: {
          type: "object",
          properties: props,
          ...(action.inputSchema.required && action.inputSchema.required.length > 0
            ? { required: action.inputSchema.required }
            : {}),
        },
      });
    }
  }
  return tools;
}
