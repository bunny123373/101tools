import { NextResponse } from "next/server";
import { z } from "zod";
import { guardAiQuota, guardRateLimit, NO_STORE, readJsonBody } from "../../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const FREEMUSIC_BASE_URL = "https://openapi.freemusic.ai/openapi/v1";

const EXTEND_MODELS = ["V3", "V3_CREATIVE", "V1_PLUS", "V2_5", "V2", "Extend Beta"] as const;

const extendSchema = z.object({
  songId: z.string().regex(/^[1-9]\d*$/, "Invalid song ID."),
  continueAt: z.number().positive("Continue timestamp must be greater than 0."),
  extendType: z.enum(["head", "tail"]).default("tail"),
  model: z.enum(EXTEND_MODELS).default("V2_5"),
  mode: z.enum(["simple", "custom"]).default("custom"),
  instrumental: z.boolean().optional(),
  prompt: z.string().trim().max(5000).optional(),
  style: z.string().trim().max(1000).optional(),
  title: z.string().trim().max(100).optional(),
  vocal_gender: z.enum(["m", "f"]).optional(),
  style_weight: z.number().min(0).max(1).optional(),
  weirdness: z.number().min(0).max(1).optional(),
  audio_weight: z.number().min(0).max(1).optional(),
});

export async function POST(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "chat");
  if (limited) return limited;

  const apiKey = process.env.FREEMUSIC_API_KEY?.trim() ?? "";
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "FREEMUSIC_API_KEY is not configured on the server." },
      { status: 501, headers: NO_STORE },
    );
  }

  let body: z.infer<typeof extendSchema>;
  try {
    body = await readJsonBody(request, extendSchema);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid extend request." },
      { status: 400, headers: NO_STORE },
    );
  }

  const quota = await guardAiQuota(request, "AI Music Extend");
  if (!quota.allowed) return quota.response;

  const upstreamPayload: Record<string, unknown> = {
    model: body.model,
    mode: body.mode,
    source: { type: "library", song_id: body.songId },
    continue_at: body.continueAt,
    extend_type: body.extendType,
  };
  if (typeof body.instrumental === "boolean") upstreamPayload.instrumental = body.instrumental;
  if (body.prompt) upstreamPayload.prompt = body.prompt;
  if (body.style) upstreamPayload.style = body.style;
  if (body.title) upstreamPayload.title = body.title;
  if (!body.instrumental && body.vocal_gender) upstreamPayload.vocal_gender = body.vocal_gender;
  if (typeof body.style_weight === "number") upstreamPayload.style_weight = body.style_weight;
  if (typeof body.weirdness === "number") upstreamPayload.weirdness = body.weirdness;
  if (typeof body.audio_weight === "number") upstreamPayload.audio_weight = body.audio_weight;

  try {
    const upstream = await fetch(`${FREEMUSIC_BASE_URL}/music/extend`, {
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
      data?: { unique_id?: string; status?: string; cost?: number } | null;
    } | null;

    if (!upstream.ok || !json || json.code !== 0 || !json.data?.unique_id) {
      return NextResponse.json(
        {
          ok: false,
          code: json?.code ?? upstream.status,
          error: json?.message || `FreeMusic extend returned HTTP ${upstream.status}.`,
        },
        { status: upstream.ok ? 502 : upstream.status, headers: NO_STORE },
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
      { ok: false, error: err instanceof Error ? err.message : "Could not reach FreeMusic extend API." },
      { status: 502, headers: NO_STORE },
    );
  }
}
