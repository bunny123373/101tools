import { z, ZodError } from "zod";
import { createProviderStreamResponse } from "@/lib/ai-platform/adapters";
import {
  aiProviderIdSchema,
  providerCredentialsInputSchema,
  redactSecrets,
} from "@/lib/ai-platform/providers";
import { checkPlatformRateLimit } from "@/lib/ai-platform/rate-limit";
import type {
  NormalizedToolDefinition,
  PlatformChatMessage,
} from "@/lib/ai-platform/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 192 * 1024;
const NO_STORE = { "Cache-Control": "no-store" } as const;

const chatMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string().max(32_000),
  toolName: z.string().max(120).optional(),
});

const toolDefinitionSchema = z.object({
  name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  description: z.string().max(500),
  pluginId: z.string().min(1).max(80),
  actionId: z.string().min(1).max(80),
  sensitive: z.boolean(),
  parameters: z.object({
    type: z.literal("object"),
    properties: z.record(z.string(), z.record(z.string(), z.unknown())),
    required: z.array(z.string()).optional(),
  }),
});

const streamRequestSchema = z.object({
  primary: providerCredentialsInputSchema,
  fallbacks: z.array(providerCredentialsInputSchema).max(3).optional(),
  messages: z.array(chatMessageSchema).min(1).max(40),
  tools: z.array(toolDefinitionSchema).max(24).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().min(16).max(8192).optional(),
});

function hasServerEnvKey(providerId: z.infer<typeof aiProviderIdSchema>): {
  apiKey?: string;
  accountId?: string;
} {
  switch (providerId) {
    case "gemini":
      return { apiKey: process.env.GEMINI_API_KEY?.trim() };
    case "groq":
      return { apiKey: process.env.GROQ_API_KEY?.trim() };
    case "openrouter":
      return { apiKey: process.env.OPENROUTER_API_KEY?.trim() };
    case "huggingface":
      return { apiKey: process.env.HUGGINGFACE_API_KEY?.trim() };
    case "cloudflare":
      return {
        apiKey: process.env.CLOUDFLARE_API_TOKEN?.trim(),
        accountId: process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),
      };
  }
}

export async function POST(request: Request) {
  const limited = checkPlatformRateLimit(request, "platform-stream");
  if (limited) return limited;

  const knownKeys: string[] = [];
  try {
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, error: "Request body exceeds 192 KB limit." },
        { status: 413, headers: NO_STORE },
      );
    }

    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, error: "Request body exceeds 192 KB limit." },
        { status: 413, headers: NO_STORE },
      );
    }

    const json = JSON.parse(rawText) as Record<string, unknown>;

    // Allow optional server-env fallback when the caller omits apiKey and sends providerId.
    if (
      json.primary &&
      typeof json.primary === "object" &&
      !(json.primary as Record<string, unknown>).apiKey
    ) {
      const pId = aiProviderIdSchema.safeParse((json.primary as Record<string, unknown>).providerId);
      if (pId.success) {
        const envCreds = hasServerEnvKey(pId.data);
        if (envCreds.apiKey) {
          (json.primary as Record<string, unknown>).apiKey = envCreds.apiKey;
          if (envCreds.accountId) {
            (json.primary as Record<string, unknown>).accountId = envCreds.accountId;
          }
        }
      }
    }

    const parsed = streamRequestSchema.parse(json);
    knownKeys.push(parsed.primary.apiKey);
    for (const fb of parsed.fallbacks ?? []) {
      knownKeys.push(fb.apiKey);
    }

    return createProviderStreamResponse({
      primary: parsed.primary,
      fallbacks: parsed.fallbacks ?? [],
      messages: parsed.messages as PlatformChatMessage[],
      tools: parsed.tools as NormalizedToolDefinition[] | undefined,
      temperature: parsed.temperature,
      maxOutputTokens: parsed.maxOutputTokens,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return Response.json(
        {
          ok: false,
          error: issue ? `${issue.path.join(".") || "request"}: ${issue.message}` : "Invalid chat payload.",
        },
        { status: 400, headers: NO_STORE },
      );
    }
    if (error instanceof SyntaxError) {
      return Response.json(
        { ok: false, error: "Request body must be valid JSON." },
        { status: 400, headers: NO_STORE },
      );
    }
    return Response.json(
      {
        ok: false,
        error: redactSecrets(
          error instanceof Error ? error.message : "Could not start AI stream.",
          knownKeys,
        ),
      },
      { status: 500, headers: NO_STORE },
    );
  }
}
