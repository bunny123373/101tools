import {
  FUTURE_PROVIDER_ROADMAP,
  PROVIDER_CATALOG,
} from "@/lib/ai-platform/providers";
import type { AiProviderId } from "@/lib/ai-platform/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serverEnvConfigured(providerId: AiProviderId): boolean {
  switch (providerId) {
    case "gemini":
      return Boolean(process.env.GEMINI_API_KEY?.trim());
    case "groq":
      return Boolean(process.env.GROQ_API_KEY?.trim());
    case "openrouter":
      return Boolean(process.env.OPENROUTER_API_KEY?.trim());
    case "huggingface":
      return Boolean(process.env.HUGGINGFACE_API_KEY?.trim());
    case "cloudflare":
      return Boolean(
        process.env.CLOUDFLARE_API_TOKEN?.trim() &&
          process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),
      );
  }
}

export async function GET() {
  const providers = PROVIDER_CATALOG.map((def) => ({
    ...def,
    serverEnvConfigured: serverEnvConfigured(def.id),
  }));

  return Response.json(
    {
      ok: true,
      providers,
      roadmap: FUTURE_PROVIDER_ROADMAP,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
