import { checkPlatformRateLimit } from "@/lib/ai-platform/rate-limit";
import {
  BUILTIN_ECOSYSTEM_PLUGINS,
  MARKETPLACE_PREVIEWS,
  PLUGIN_COLLECTION_INDEX,
  VERIFIED_REST_PLUGIN_TEMPLATES,
} from "@/lib/plugins/catalog";
import {
  buildToolDefinitionsFromManifests,
  validatePluginManifest,
} from "@/lib/plugins/manifest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const MAX_BODY_BYTES = 32 * 1024;

export async function GET() {
  return Response.json(
    {
      ok: true,
      builtins: BUILTIN_ECOSYSTEM_PLUGINS,
      templates: VERIFIED_REST_PLUGIN_TEMPLATES,
      marketplace: MARKETPLACE_PREVIEWS,
      collectionIndex: PLUGIN_COLLECTION_INDEX,
    },
    { headers: NO_STORE },
  );
}

/**
 * Validates and normalizes an untrusted custom plugin manifest before the client
 * stores its non-secret metadata in Firestore/session state.
 */
export async function POST(request: Request) {
  const limited = checkPlatformRateLimit(request, "plugins-write");
  if (limited) return limited;

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return Response.json(
        { ok: false, error: "Plugin manifest exceeds 32 KB limit." },
        { status: 413, headers: NO_STORE },
      );
    }

    const parsed = JSON.parse(raw) as unknown;
    const result = validatePluginManifest(parsed);
    if (!result.ok) {
      return Response.json(
        { ok: false, error: result.error },
        { status: 400, headers: NO_STORE },
      );
    }

    const now = new Date().toISOString();
    const normalized = {
      ...result.manifest,
      createdAt: result.manifest.createdAt ?? now,
      updatedAt: now,
    };

    return Response.json(
      {
        ok: true,
        plugin: normalized,
        tools: buildToolDefinitionsFromManifests([normalized]),
      },
      { status: 201, headers: NO_STORE },
    );
  } catch (err) {
    if (err instanceof SyntaxError) {
      return Response.json(
        { ok: false, error: "Manifest body must be valid JSON." },
        { status: 400, headers: NO_STORE },
      );
    }
    return Response.json(
      { ok: false, error: "Could not validate plugin manifest." },
      { status: 500, headers: NO_STORE },
    );
  }
}
