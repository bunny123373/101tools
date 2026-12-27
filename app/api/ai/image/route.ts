/**
 * `POST /api/ai/image` — the five image tools.
 *
 * Body: `{ task, prompt, image?, options? }`
 *   - `image-generator` and `background-generator` are text-to-image: no upload.
 *   - `image-enhancer`, `image-upscaler` and `background-remover` are edits and
 *     require `image: { mime, base64 }`. The MIME type is checked against an
 *     allow-list and the decoded size against a ceiling before anything is
 *     forwarded, so a visitor cannot use this route as an arbitrary file proxy.
 *   - Note that background removal lives here, not on `/api/ai/vision`: it takes
 *     an image in and returns an image out, and `/api/ai/vision` is the
 *     image-in/text-out route. The two share the same MIME and size guards.
 *
 * Out: `{ ok: true, image: { mime, base64 }, model, revisedPrompt? }`, or —
 * when the client sends `Accept: text/event-stream` — a stream of
 * `{ type: "stage", stage }` frames followed by `{ type: "image", … }` or
 * `{ type: "error", … }`. The stage frames carry the provider's real poll
 * count and elapsed time, so an interface can show where a queued job is
 * instead of animating a progress bar nobody can justify.
 *
 * Setup: when `AI_IMAGE_MODEL` (or `AI_EDIT_MODEL` for the edit tasks) is
 * missing, or the resolved adapter has no image capability, this answers `501`
 * and names the exact variable to set. It never pretends to have generated
 * something.
 */

import {
  AiError,
  getAiConfig,
  isAiConfigured,
  resolveProvider,
  shouldAllowMonthlyAllowanceForOpenAiImages,
  shouldPreferOpenAiForImage,
  type AiImageResult,
  type AiImageStage,
} from "@/lib/ai/provider";
import { quoteImageGeneration } from "@/lib/ai/image-pricing";
import { GEMINI_IMAGE_MODEL, isGeminiConfigured, runGeminiImage } from "@/lib/ai/gemini-stream";
import {
  getPollinationsImageModel,
  isPollinationsConfigured,
  runPollinationsImage,
  shouldPreferPollinationsForImage,
} from "@/lib/ai/pollinations";
import { HttpError, NO_STORE, guardAiQuota, guardRateLimit, handleAiFailure, readJsonBody } from "../lib/http";
import { IMAGE_SYSTEM_PROMPTS, IMAGE_TASK_DIRECTIVES, buildImageUserMessage } from "@/lib/ai/prompt";
import {
  AI_MAX_IMAGE_BODY_BYTES,
  imageRequestSchema,
  isImageEditTask,
  type AiImageTask,
} from "@/lib/ai/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "image");
    if (limited) return limited;

    const body = await readJsonBody(request, imageRequestSchema, AI_MAX_IMAGE_BODY_BYTES);
    const task: AiImageTask = body.task;
    const hasGemini = isGeminiConfigured();
    const hasCustom = isAiConfigured();
    const hasPollinations = isPollinationsConfigured();

    if (!hasGemini && !hasCustom && !hasPollinations) {
      throw new HttpError(
        "not_configured",
        "No AI provider is configured on this deployment. Set GEMINI_API_KEY, POLLINATIONS_API_KEY, or AI_API_KEY, then restart the server.",
      );
    }

    const edit = isImageEditTask(task);
    const image = body.image;
    if (edit && !image) {
      throw new HttpError("bad_request", "This tool needs an uploaded image to work on.");
    }

    const customConfig = hasCustom ? getAiConfig() : null;
    const customImageModel = customConfig?.imageModel ?? null;
    const customEditModel = customConfig?.editModel ?? customConfig?.imageModel ?? null;
    const preferOpenAi = shouldPreferOpenAiForImage();
    const usePollinations =
      !edit &&
      !preferOpenAi &&
      hasPollinations &&
      (shouldPreferPollinationsForImage() || (!hasGemini && !customImageModel));
    const useGemini = !usePollinations && !preferOpenAi && hasGemini;

    const targetModel = usePollinations
      ? `pollinations/${getPollinationsImageModel()}`
      : useGemini
        ? GEMINI_IMAGE_MODEL
        : edit
          ? customEditModel
          : customImageModel;

    const quote = quoteImageGeneration({
      model: targetModel,
      isEdit: edit,
      detail: body.options.detail,
      size: body.options.size,
      allowMonthlyAllowance: shouldAllowMonthlyAllowanceForOpenAiImages(),
    });

    const quota = await guardAiQuota(request, "AI image tools", {
      creditCost: quote.credits,
      creditsOnly: quote.creditsOnly,
      actionLabel: `${quote.tierLabel} ${edit ? "image edit" : "image generation"}`,
    });
    if (!quota.allowed) return quota.response;

    const prompt = buildImageUserMessage(
      body.prompt,
      body.options,
      IMAGE_TASK_DIRECTIVES[task] ?? [],
    );
    const size = quote.size ?? body.options.size;

    const run = async (onStage?: (stage: AiImageStage) => void): Promise<AiImageResult> => {
      if (usePollinations) {
        return runPollinationsImage({
          prompt,
          ...(size ? { size } : {}),
          onStage,
        });
      }

      if (useGemini) {
        const fullPrompt = edit
          ? `${IMAGE_SYSTEM_PROMPTS.edit ?? ""}\n\n${prompt}`
          : `${IMAGE_SYSTEM_PROMPTS.generation ?? ""}\n\n${prompt}`;
        return runGeminiImage({
          task,
          prompt: fullPrompt,
          ...(image ? { image } : {}),
          ...(size ? { size } : {}),
          ...(body.options.detail ? { detail: body.options.detail } : {}),
          ...(body.options.backgroundHandling
            ? { backgroundHandling: body.options.backgroundHandling }
            : {}),
          onStage: onStage
            ? (stage) => {
                if (stage.phase === "submitting") {
                  onStage({ phase: "submitting" });
                } else {
                  onStage({
                    phase: stage.phase,
                    polls: stage.polls ?? 1,
                    elapsedMs: stage.elapsedMs ?? 0,
                  });
                }
              }
            : undefined,
        });
      }

      const config = getAiConfig();
      if (edit) {
        if (!config.editModel && !config.imageModel) {
          throw new HttpError(
            "not_configured",
            "Image editing is not configured. Set AI_EDIT_MODEL to a model that supports /v1/images/edits (for example gpt-image-1) and restart the server.",
          );
        }
      } else if (!config.imageModel) {
        throw new HttpError(
          "not_configured",
          "Image generation is not configured. Set AI_IMAGE_MODEL to an image model id your provider offers (for example gpt-image-1 or dall-e-3) and restart the server.",
        );
      }

      const provider = resolveProvider();

      if (edit && typeof provider.editImage !== "function") {
        throw new HttpError(
          "not_configured",
          `The "${provider.id}" adapter has no image-editing endpoint, so ${task.replace(/-/g, " ")} cannot run here. Choose an AI_PROVIDER that supports /v1/images/edits.`,
        );
      }
      if (!edit && typeof provider.generateImage !== "function") {
        throw new HttpError(
          "not_configured",
          `The "${provider.id}" adapter has no image-generation endpoint. Choose an AI_PROVIDER that supports /v1/images/generations.`,
        );
      }

      const result = edit
        ? await provider.editImage?.({
            prompt: `${IMAGE_SYSTEM_PROMPTS.edit ?? ""}\n\n${prompt}`,
            image: image as NonNullable<typeof image>,
            ...(size ? { size } : {}),
            ...(quote.quality ? { quality: quote.quality } : {}),
            onStage,
          })
        : await provider.generateImage?.({
            prompt,
            ...(size ? { size } : {}),
            ...(quote.quality ? { quality: quote.quality } : {}),
            onStage,
          });

      if (!result) {
        throw new AiError("upstream", { detail: "the provider returned no image" });
      }
      return result;
    };

    // Streaming is opt-in. The provider's poll loop is the only thing that
    // knows how a queued job is progressing, so progress is reported by
    // streaming it rather than by guessing at it client-side.
    if (request.headers.get("accept")?.includes("text/event-stream")) {
      const encoder = new TextEncoder();
      const frame = (payload: Record<string, unknown>) =>
        encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const abort = new AbortController();
          request.signal.addEventListener("abort", () => abort.abort(), { once: true });
          let closed = false;
          const send = (payload: Record<string, unknown>) => {
            if (closed) return;
            controller.enqueue(frame(payload));
          };
          const finish = () => {
            if (closed) return;
            closed = true;
            try {
              controller.close();
            } catch {
              /* already closed by cancel() */
            }
          };

          try {
            const result = await run((stage) => send({ type: "stage", stage }));
            await quota.commit();
            send({
              type: "image",
              image: { mime: result.mime, base64: result.base64 },
              model: result.model,
              ...(result.revisedPrompt ? { revisedPrompt: result.revisedPrompt } : {}),
              creditsCharged: quote.credits,
            });
          } catch (caught) {
            // Once the stream is open the status can no longer change, so a
            // failure arrives as a final frame using the same public wording.
            if (!abort.signal.aborted) {
              const response = handleAiFailure(caught, "image");
              const payload = (await response.json()) as {
                error?: { code?: string; message?: string };
              };
              send({
                type: "error",
                code: payload.error?.code ?? "upstream",
                message: payload.error?.message ?? "The image could not be generated.",
              });
            }
          } finally {
            finish();
          }
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
        },
      });
    }

    const result = await run();
    await quota.commit();

    return Response.json(
      {
        ok: true as const,
        image: { mime: result.mime, base64: result.base64 },
        model: result.model,
        ...(result.revisedPrompt ? { revisedPrompt: result.revisedPrompt } : {}),
        creditsCharged: quote.credits,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    return handleAiFailure(error, "image");
  }
}
