import { NextResponse } from "next/server";
import { z } from "zod";
import { guardAiQuota, guardRateLimit, NO_STORE, readJsonBody } from "../../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const FREEMUSIC_BASE_URL = "https://openapi.freemusic.ai/openapi/v1";

const REPLACE_MODELS = ["V3", "V3_CREATIVE", "V1_PLUS", "V2_5", "V2"] as const;

const replaceSchema = z
  .object({
    songId: z.string().regex(/^[1-9]\d*$/, "Invalid song ID."),
    model: z.enum(REPLACE_MODELS).default("V2_5"),
    fullLyrics: z.string().trim().min(1, "Enter full edited lyrics.").max(5000),
    style: z.string().trim().min(1, "Enter a music style.").max(1000),
    title: z.string().trim().min(1, "Enter a song title.").max(255),
    infillStartS: z.number().min(0),
    infillEndS: z.number().positive(),
    negativeTags: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.infillEndS > v.infillStartS, {
    message: "End time must be after start time.",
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

  let body: z.infer<typeof replaceSchema>;
  try {
    body = await readJsonBody(request, replaceSchema);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid replace request." },
      { status: 400, headers: NO_STORE },
    );
  }

  const quota = await guardAiQuota(request, "AI Music Replace");
  if (!quota.allowed) return quota.response;

  const upstreamPayload: Record<string, unknown> = {
    model: body.model,
    source_song_id: body.songId,
    full_lyrics: body.fullLyrics,
    style: body.style,
    title: body.title,
    infill_start_s: body.infillStartS,
    infill_end_s: body.infillEndS,
  };
  if (body.negativeTags) upstreamPayload.negative_tags = body.negativeTags;

  try {
    const upstream = await fetch(`${FREEMUSIC_BASE_URL}/music/replace`, {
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
          error: json?.message || `FreeMusic replace returned HTTP ${upstream.status}.`,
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
      { ok: false, error: err instanceof Error ? err.message : "Could not reach FreeMusic replace API." },
      { status: 502, headers: NO_STORE },
    );
  }
}
