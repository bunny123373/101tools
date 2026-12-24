import { NextResponse } from "next/server";
import { z } from "zod";
import { aiError, guardRateLimit, NO_STORE, readJsonBody } from "../../lib/http";
import { verifyRequestUser } from "@/lib/billing/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const FREEMUSIC_BASE_URL = "https://openapi.freemusic.ai/openapi/v1";

const statusSchema = z.object({
  uniqueId: z.string().regex(/^\d+$/, "Invalid task ID."),
});

interface FreeMusicSong {
  id: string;
  title: string | null;
  status: "failed" | "ready" | "generating";
  audio_url: string | null;
  cover_url: string | null;
  download_url: string | null;
  duration: number | null;
  lyrics: string | null;
  style: string | null;
}

interface FreeMusicTask {
  unique_id: string;
  status: "pending" | "running" | "partial" | "succeeded" | "failed";
  is_complete: boolean;
  created_at: number | null;
  completed_at: number | null;
  error_code: number | null;
  error_message: string | null;
  songs: FreeMusicSong[];
}

export async function POST(request: Request): Promise<Response> {
  const limited = guardRateLimit(request, "status");
  if (limited) return limited;

  const user = await verifyRequestUser(request);
  if (!user) {
    return aiError("unauthorized", "Please sign in with Google to check AI music status.");
  }

  const apiKey = process.env.FREEMUSIC_API_KEY?.trim() ?? "";
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: "FREEMUSIC_API_KEY is not configured on the server." },
      { status: 501, headers: NO_STORE },
    );
  }

  let body: z.infer<typeof statusSchema>;
  try {
    body = await readJsonBody(request, statusSchema);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid status request." },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    const upstream = await fetch(`${FREEMUSIC_BASE_URL}/music/tasks/status`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ unique_ids: [body.uniqueId] }),
      signal: AbortSignal.timeout(20_000),
    });

    const json = (await upstream.json().catch(() => null)) as {
      code?: number;
      message?: string;
      data?: { tasks?: FreeMusicTask[] } | null;
    } | null;

    if (!upstream.ok || !json || json.code !== 0) {
      return NextResponse.json(
        {
          ok: false,
          error: json?.message || `FreeMusic status API returned HTTP ${upstream.status}.`,
        },
        { status: upstream.ok ? 502 : upstream.status, headers: NO_STORE },
      );
    }

    const task = json.data?.tasks?.[0] ?? null;
    return NextResponse.json({ ok: true, task }, { status: 200, headers: NO_STORE });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Could not check task status.",
      },
      { status: 502, headers: NO_STORE },
    );
  }
}
