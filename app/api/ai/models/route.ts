import { ZodError } from "zod";
import {
  discoverProviderModels,
  PlatformProviderError,
} from "@/lib/ai-platform/adapters";
import {
  aiProviderIdSchema,
  getProviderDefinition,
  PROVIDER_CATALOG,
  providerCredentialsInputSchema,
  redactSecrets,
} from "@/lib/ai-platform/providers";
import { checkPlatformRateLimit } from "@/lib/ai-platform/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;
const NO_STORE = { "Cache-Control": "no-store" } as const;

/**
 * Returns curated catalog models for one provider (`?providerId=gemini`) or all providers.
 * Never accepts API keys in query strings.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const providerParam = url.searchParams.get("providerId");

  if (providerParam) {
    const parsed = aiProviderIdSchema.safeParse(providerParam);
    if (!parsed.success) {
      return Response.json(
        { ok: false, error: "Unknown provider ID." },
        { status: 400, headers: NO_STORE },
      );
    }
    const def = getProviderDefinition(parsed.data);
    return Response.json(
      {
        ok: true,
        providerId: def.id,
        models: def.defaultModels,
      },
      { headers: NO_STORE },
    );
  }

  return Response.json(
    {
      ok: true,
      providers: PROVIDER_CATALOG.map((def) => ({
        providerId: def.id,
        name: def.name,
        supportsModelDiscovery: def.supportsModelDiscovery,
        models: def.defaultModels,
      })),
    },
    { headers: NO_STORE },
  );
}

/**
 * Performs live model discovery using a BYOK key passed in the JSON request body.
 */
export async function POST(request: Request) {
  const limited = checkPlatformRateLimit(request, "models-discover");
  if (limited) return limited;

  let rawKey = "";
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, error: "Request body is too large." },
        { status: 413, headers: NO_STORE },
      );
    }
    const parsed = providerCredentialsInputSchema.parse(JSON.parse(text) as unknown);
    rawKey = parsed.apiKey;

    const models = await discoverProviderModels({
      providerId: parsed.providerId,
      apiKey: parsed.apiKey,
      accountId: parsed.accountId,
    });

    return Response.json(
      {
        ok: true,
        providerId: parsed.providerId,
        models: models.map((id) => ({
          id,
          label: id,
          supportsStreaming: getProviderDefinition(parsed.providerId).supportsStreaming,
          supportsTools: getProviderDefinition(parsed.providerId).supportsToolCalling,
        })),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof PlatformProviderError) {
      return Response.json(
        { ok: false, status: error.status, error: error.message },
        { status: error.httpStatus >= 400 && error.httpStatus < 600 ? error.httpStatus : 502, headers: NO_STORE },
      );
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return Response.json(
        { ok: false, error: issue ? `${issue.path.join(".") || "input"}: ${issue.message}` : "Invalid request." },
        { status: 400, headers: NO_STORE },
      );
    }
    return Response.json(
      {
        ok: false,
        error: redactSecrets(
          error instanceof Error ? error.message : "Model discovery failed.",
          rawKey ? [rawKey] : [],
        ),
      },
      { status: 500, headers: NO_STORE },
    );
  }
}
