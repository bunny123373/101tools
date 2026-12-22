/**
 * `POST /api/ai/vision` — image in, text out. Used by AI Image Analyzer.
 *
 * Body: `{ task, prompt?, image: { mime, base64 }, options? }`
 * Out: `{ ok: true, output, model, usage? }`.
 *
 * Why this route and `/api/ai/image` are separate: one returns text and one
 * returns pixels. The three tools that transform an image (enhance, upscale,
 * background-remover) all produce another image, so they go to `/api/ai/image`;
 * AI Image Analyzer produces words, so it comes here. Both routes share the
 * same MIME allow-list and the same decoded-size ceiling, so the distinction is
 * about output shape only.
 *
 * The image is forwarded to the provider as an OpenAI-style
 * `image_url` content part. Only the four types in `AI_ALLOWED_IMAGE_MIME` and
 * only up to `AI_MAX_IMAGE_BYTES` are ever sent, which keeps this endpoint from
 * becoming a general-purpose file uploader.
 */

import {
  AiError,
  isAiConfigured,
  resolveProvider,
  shouldPreferCustomProvider,
} from "@/lib/ai/provider";
import { isGeminiConfigured, runGeminiVision } from "@/lib/ai/gemini-stream";
import { HttpError, NO_STORE, guardAiQuota, guardRateLimit, handleAiFailure, readJsonBody } from "../lib/http";
import {
  IMAGE_SYSTEM_PROMPTS,
  IMAGE_TASK_DIRECTIVES,
  buildImageUserMessage,
} from "@/lib/ai/prompt";
import { visionRequestSchema, AI_MAX_IMAGE_BODY_BYTES } from "@/lib/ai/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "vision");
    if (limited) return limited;

    const body = await readJsonBody(request, visionRequestSchema, AI_MAX_IMAGE_BODY_BYTES);

    const hasCustomProvider = isAiConfigured();
    const hasGemini = isGeminiConfigured();

    if (!hasCustomProvider && !hasGemini) {
      throw new HttpError(
        "not_configured",
        "No AI provider is configured on this deployment. Set GEMINI_API_KEY or AI_API_KEY, then restart the server.",
      );
    }

    const quota = await guardAiQuota(request, "AI Image Analyzer");
    if (!quota.allowed) return quota.response;

    // The visitor's own words, when they gave any, become the question; the
    // system prompt sets the rules and the image travels as a content part.
    const taskInstruction = body.prompt ?? "Describe what is in this image.";
    const systemPrompt = [
      IMAGE_SYSTEM_PROMPTS.analysis ?? "",
      ...(IMAGE_TASK_DIRECTIVES[body.task] ?? []),
    ].join("\n");
    const userPrompt = buildImageUserMessage(taskInstruction, body.options);

    if (hasGemini && !shouldPreferCustomProvider()) {
      const geminiResult = await runGeminiVision({
        systemInstruction: systemPrompt,
        prompt: userPrompt,
        mime: body.image.mime,
        base64: body.image.base64,
        maxOutputTokens: 1_500,
      });
      await quota.commit();

      return Response.json(
        {
          ok: true as const,
          output: geminiResult.text,
          model: geminiResult.model,
        },
        { status: 200, headers: NO_STORE },
      );
    }

    if (shouldPreferCustomProvider() && hasGemini) {
      try {
        const provider = resolveProvider();
        const result = await provider.chat({
          system: systemPrompt,
          prompt: userPrompt,
          images: [{ mime: body.image.mime, base64: body.image.base64 }],
          maxOutputTokens: 1_200,
        });
        if (!result.text) {
          throw new AiError("upstream", { detail: "the model returned an empty answer" });
        }
        await quota.commit(result.usage?.totalTokens);
        return Response.json(
          {
            ok: true as const,
            output: result.text,
            model: result.model,
            usage: result.usage,
          },
          { status: 200, headers: NO_STORE },
        );
      } catch {
        const geminiResult = await runGeminiVision({
          systemInstruction: systemPrompt,
          prompt: userPrompt,
          mime: body.image.mime,
          base64: body.image.base64,
          maxOutputTokens: 1_500,
        });
        await quota.commit();
        return Response.json(
          {
            ok: true as const,
            output: geminiResult.text,
            model: geminiResult.model,
          },
          { status: 200, headers: NO_STORE },
        );
      }
    }

    const provider = resolveProvider();

    const result = await provider.chat({
      system: systemPrompt,
      prompt: userPrompt,
      images: [{ mime: body.image.mime, base64: body.image.base64 }],
      // Vision models are slower and cost more per token; a tight budget keeps
      // both the latency and the cost honest for a one-shot description.
      maxOutputTokens: 1_200,
    });

    if (!result.text) {
      throw new AiError("upstream", { detail: "the model returned an empty answer" });
    }
    await quota.commit(result.usage?.totalTokens);

    return Response.json(
      {
        ok: true as const,
        output: result.text,
        model: result.model,
        usage: result.usage,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    return handleAiFailure(error, "vision");
  }
}
