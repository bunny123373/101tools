import { checkPlatformRateLimit } from "@/lib/ai-platform/rate-limit";
import {
  BUILTIN_ECOSYSTEM_PLUGINS,
  VERIFIED_REST_PLUGIN_TEMPLATES,
} from "@/lib/plugins/catalog";
import { validatePluginManifest } from "@/lib/plugins/manifest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

function findCatalogPlugin(id: string) {
  return (
    BUILTIN_ECOSYSTEM_PLUGINS.find((p) => p.id === id) ??
    VERIFIED_REST_PLUGIN_TEMPLATES.find((p) => p.id === id) ??
    null
  );
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!ID_RE.test(id)) {
    return Response.json({ ok: false, error: "Invalid plugin ID." }, { status: 400, headers: NO_STORE });
  }
  const found = findCatalogPlugin(id);
  if (!found) {
    return Response.json(
      { ok: false, error: "Plugin not found in built-in catalog." },
      { status: 404, headers: NO_STORE },
    );
  }
  return Response.json({ ok: true, plugin: found }, { headers: NO_STORE });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const limited = checkPlatformRateLimit(request, "plugins-write");
  if (limited) return limited;

  const { id } = await context.params;
  if (!ID_RE.test(id)) {
    return Response.json({ ok: false, error: "Invalid plugin ID." }, { status: 400, headers: NO_STORE });
  }

  try {
    const raw = await request.text();
    if (raw.length > 32 * 1024) {
      return Response.json({ ok: false, error: "Manifest is too large." }, { status: 413, headers: NO_STORE });
    }
    const body = JSON.parse(raw) as Record<string, unknown>;
    const candidate = { ...body, id };
    const validated = validatePluginManifest(candidate);
    if (!validated.ok) {
      return Response.json({ ok: false, error: validated.error }, { status: 400, headers: NO_STORE });
    }
    return Response.json(
      {
        ok: true,
        plugin: { ...validated.manifest, updatedAt: new Date().toISOString() },
      },
      { headers: NO_STORE },
    );
  } catch {
    return Response.json({ ok: false, error: "Invalid plugin update payload." }, { status: 400, headers: NO_STORE });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const limited = checkPlatformRateLimit(request, "plugins-write");
  if (limited) return limited;

  const { id } = await context.params;
  if (!ID_RE.test(id)) {
    return Response.json({ ok: false, error: "Invalid plugin ID." }, { status: 400, headers: NO_STORE });
  }
  return Response.json(
    { ok: true, deletedId: id },
    { headers: NO_STORE },
  );
}
