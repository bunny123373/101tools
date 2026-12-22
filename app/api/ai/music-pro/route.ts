import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { formatZodError, guardAiQuota, guardRateLimit, NO_STORE, readJsonBody } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const FREEMUSIC_BASE_URL = "https://openapi.freemusic.ai/openapi/v1";

const FREEMUSIC_MODELS = [
  "V2_5",
  "V3",
  "V3_CREATIVE",
  "MurekaV8",
  "Lyria3Pro",
  "ElevenLabs",
  "V2",
  "V1_PLUS",
] as const;

const generateSchema = z
  .object({
    mode: z.enum(["simple", "custom"]).default("simple"),
    model: z.enum(FREEMUSIC_MODELS).default("V2_5"),
    prompt: z.string().trim().max(5000).default(""),
    instrumental: z.boolean().default(false),
    style: z.string().trim().max(1000).optional(),
    title: z.string().trim().max(100).optional(),
    vocal_gender: z.enum(["m", "f"]).optional(),
    style_weight: z.number().min(0).max(1).optional(),
    weirdness: z.number().min(0).max(1).optional(),
    negative_tags: z.string().trim().max(500).optional(),
    duration: z.number().int().min(10).max(360).optional(),
    duration_ms: z.number().int().min(3000).max(600000).optional(),
    n: z.number().int().min(1).max(3).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "custom") {
      if (!data.title) {
        ctx.addIssue({ code: "custom", path: ["title"], message: "Enter a song title for custom mode." });
      }
      if (!data.style) {
        ctx.addIssue({ code: "custom", path: ["style"], message: "Enter music style tags for custom mode." });
      }
      if (!data.instrumental && !data.prompt) {
        ctx.addIssue({ code: "custom", path: ["prompt"], message: "Enter lyrics for custom mode (or turn on Instrumental only)." });
      }
    } else if (!data.prompt) {
      ctx.addIssue({ code: "custom", path: ["prompt"], message: "Enter a song description." });
    }
  });

function getApiKey(): string {
  return process.env.FREEMUSIC_API_KEY?.trim() ?? "";
}

export async function GET(): Promise<Response> {
  return NextResponse.json(
    {
      ok: true,
      configured: getApiKey().length > 0,
      models: FREEMUSIC_MODELS,
    },
    { status: 200, headers: NO_STORE },
  );
}

export async function POST(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "chat");
  if (limited) return limited;

  const apiKey = getApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        error: "FREEMUSIC_API_KEY is not configured on the server.",
      },
      { status: 501, headers: NO_STORE },
    );
  }

  let body: z.infer<typeof generateSchema>;
  try {
    body = await readJsonBody(request, generateSchema);
  } catch (err) {
    const message =
      err instanceof ZodError
        ? formatZodError(err)
        : err instanceof Error
          ? err.message
          : "Invalid music generation request.";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 400, headers: NO_STORE },
    );
  }

  const quota = await guardAiQuota(request, "AI Music Generator");
  if (!quota.allowed) return quota.response;

  const upstreamPayload: Record<string, unknown> = {
    mode: body.mode,
    model: body.model,
    prompt: body.prompt || (body.mode === "custom" ? body.style || body.title || "Instrumental" : ""),
    instrumental: body.instrumental,
  };
  if (body.mode === "custom" && body.style) upstreamPayload.style = body.style;
  if (body.title) upstreamPayload.title = body.title;
  if (!body.instrumental && body.vocal_gender) upstreamPayload.vocal_gender = body.vocal_gender;
  if (typeof body.style_weight === "number") upstreamPayload.style_weight = body.style_weight;
  if (typeof body.weirdness === "number") upstreamPayload.weirdness = body.weirdness;
  if (body.negative_tags) upstreamPayload.negative_tags = body.negative_tags;
  if (body.duration && body.model !== "ElevenLabs") upstreamPayload.duration = body.duration;
  if (body.duration_ms && body.model === "ElevenLabs") upstreamPayload.duration_ms = body.duration_ms;
  if (body.n && body.model === "MurekaV8") upstreamPayload.n = body.n;

  try {
    const upstream = await fetch(`${FREEMUSIC_BASE_URL}/music/generate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(upstreamPayload),
      signal: AbortSignal.timeout(30_000),
    });

    const json = (await upstream.json().catch(() => null)) as {
      code?: number;
      message?: string;
      data?: {
        unique_id?: string;
        status?: string;
        cost?: number;
      } | null;
    } | null;

    if (!upstream.ok || !json || json.code !== 0 || !json.data?.unique_id) {
      const msg =
        json?.message ||
        (upstream.status === 401
          ? "FreeMusic API key was rejected."
          : upstream.status === 402
            ? "Insufficient FreeMusic API credit balance."
            : upstream.status === 429
              ? "FreeMusic API rate limit reached. Try again shortly."
              : `FreeMusic API returned HTTP ${upstream.status}.`);
      const status =
        upstream.status === 401 || upstream.status === 402 || upstream.status === 429
          ? upstream.status
          : upstream.status >= 400 && upstream.status < 500
            ? upstream.status
            : 502;
      return NextResponse.json(
        { ok: false, code: json?.code ?? upstream.status, error: msg },
        { status, headers: NO_STORE },
      );
    }

    await quota.commit();

    return NextResponse.json(
      {
        ok: true,
        uniqueId: String(json.data.unique_id),
        status: json.data.status ?? "pending",
        cost: typeof json.data.cost === "number" ? json.data.cost : null,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not reach FreeMusic API.",
      },
      { status: 502, headers: NO_STORE },
    );
  }
}
