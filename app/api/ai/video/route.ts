/**
 * `POST /api/ai/video` — server-side AI text-to-video via Pollinations.ai
 * (`lightricks/ltx-2.5-fast`, `alibaba/wan-2.2-fast`, `prunaai/p-video`, etc.).
 *
 * Keeps `POLLINATIONS_API_KEY` strictly on the server and streams back the
 * real generated binary video (`video/mp4` or `video/webm`).
 */

import { z } from "zod";
import {
  POLLINATIONS_VIDEO_MODELS,
  isPollinationsConfigured,
  runPollinationsVideo,
} from "@/lib/ai/pollinations";
import {
  HttpError,
  NO_STORE,
  guardAiQuota,
  guardRateLimit,
  handleAiFailure,
  readJsonBody,
} from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const ALLOWED_VIDEO_MODEL_IDS = POLLINATIONS_VIDEO_MODELS.map((m) => m.id) as [
  string,
  ...string[],
];

const videoRequestSchema = z.strictObject({
  prompt: z.string().trim().min(3, "Describe the video scene you want.").max(1000),
  model: z.enum(ALLOWED_VIDEO_MODEL_IDS).optional(),
  duration: z.number().int().min(2).max(10).optional(),
  aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "image");
    if (limited) return limited;

    if (!isPollinationsConfigured()) {
      throw new HttpError(
        "not_configured",
        "AI video generation requires POLLINATIONS_API_KEY on the server. Add it to your environment variables and restart.",
      );
    }

    const body = await readJsonBody(request, videoRequestSchema, 16 * 1024);

    const quota = await guardAiQuota(request, "AI video generator");
    if (!quota.allowed) return quota.response;

    const result = await runPollinationsVideo({
      prompt: body.prompt,
      ...(body.model ? { model: body.model } : {}),
      ...(body.duration ? { duration: body.duration } : {}),
      ...(body.aspectRatio ? { aspectRatio: body.aspectRatio } : {}),
    });

    await quota.commit();

    return new Response(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": result.mime,
        "Content-Length": String(result.buffer.byteLength),
        "X-Ai-Model": result.model,
      },
    });
  } catch (error) {
    return handleAiFailure(error, "image");
  }
}
