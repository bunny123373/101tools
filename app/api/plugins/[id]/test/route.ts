import { z, ZodError } from "zod";
import { checkPlatformRateLimit } from "@/lib/ai-platform/rate-limit";
import {
  BUILTIN_ECOSYSTEM_PLUGINS,
  VERIFIED_REST_PLUGIN_TEMPLATES,
} from "@/lib/plugins/catalog";
import { executePluginAction } from "@/lib/plugins/executor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const MAX_BODY_BYTES = 48 * 1024;

const testPayloadSchema = z.object({
  manifest: z.unknown().optional(),
  actionId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,48}$/),
  args: z.record(z.string(), z.unknown()).optional(),
  authSecret: z
    .object({
      token: z.string().max(512).optional(),
      username: z.string().max(120).optional(),
      password: z.string().max(512).optional(),
    })
    .optional(),
  approved: z.boolean().optional(),
});

function lookupCatalog(id: string) {
  return (
    BUILTIN_ECOSYSTEM_PLUGINS.find((p) => p.id === id) ??
    VERIFIED_REST_PLUGIN_TEMPLATES.find((p) => p.id === id) ??
    null
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const limited = checkPlatformRateLimit(request, "plugins-test");
  if (limited) return limited;

  try {
    const { id } = await context.params;
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return Response.json({ ok: false, error: "Request body is too large." }, { status: 413, headers: NO_STORE });
    }
    const parsed = testPayloadSchema.parse(JSON.parse(raw) as unknown);
    const catalog = lookupCatalog(id);
    const targetManifest = parsed.manifest ?? (catalog ? { ...catalog, enabled: true } : null);

    if (!targetManifest) {
      return Response.json(
        { ok: false, error: "Provide a plugin manifest to test." },
        { status: 400, headers: NO_STORE },
      );
    }

    const result = await executePluginAction({
      manifest: targetManifest,
      actionId: parsed.actionId,
      args: parsed.args,
      authSecret: parsed.authSecret,
      approved: parsed.approved ?? false,
    });

    const statusCode = result.status === "approval_required" ? 409 : result.ok ? 200 : 200;
    return Response.json(result, { status: statusCode, headers: NO_STORE });
  } catch (error) {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return Response.json(
        { ok: false, error: issue ? `${issue.path.join(".") || "input"}: ${issue.message}` : "Invalid test payload." },
        { status: 400, headers: NO_STORE },
      );
    }
    return Response.json({ ok: false, error: "Plugin test failed." }, { status: 500, headers: NO_STORE });
  }
}
