/**
 * `GET /api/ai/status`
 *
 * The single source of truth the workspaces use to decide between the working
 * interface and the setup panel. It is deliberately boring:
 *
 *  - **no secrets.** It reports whether a provider is configured and which model
 *    ids are in play. It never returns the key, the base URL, or an upstream
 *    response — a key that leaks through a status endpoint leaks to every
 *    anonymous visitor.
 *  - **uncacheable.** `no-store`, so a deployment that adds `AI_API_KEY` is
 *    picked up on the next reload without a rebuild.
 *  - **rate limited**, because it is unauthenticated and cheap to call.
 *
 * The response is `{ configured, provider, model, imageModel, features }`,
 * where `features` says what the resolved provider adapter can actually do.
 * That is what lets the image tools say "this provider has no image model"
 * instead of rendering a button that returns a 501.
 */

import {
  getAiConfig,
  getProviderDisplayName,
  isAiConfigured,
  providerFeatures,
  resolveProvider,
  shouldAllowMonthlyAllowanceForOpenAiImages,
  shouldPreferCustomProvider,
  shouldPreferOpenAiForImage,
} from "@/lib/ai/provider";
import { isOpenAiImageModel } from "@/lib/ai/image-pricing";
import {
  GEMINI_FAST_CHAT_MODEL,
  GEMINI_IMAGE_MODEL,
  isGeminiConfigured,
} from "@/lib/ai/gemini-stream";
import {
  getPollinationsImageModel,
  getPollinationsVideoModel,
  isPollinationsConfigured,
  shouldPreferPollinationsForImage,
} from "@/lib/ai/pollinations";
import { hasAnyExternalCaptionProvider } from "@/lib/ai/transcribe-providers";
import { NO_STORE, guardRateLimit } from "../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "status");
    if (limited) return limited;

    const hasGemini = isGeminiConfigured();
    const hasCustom = isAiConfigured();
    const hasPollinations = isPollinationsConfigured();
    const preferOpenAi = shouldPreferOpenAiForImage();
    const preferPollinations = !preferOpenAi && shouldPreferPollinationsForImage();
    const allowMonthlyOpenAi = shouldAllowMonthlyAllowanceForOpenAiImages();
    const pollinationsModel = hasPollinations ? `pollinations/${getPollinationsImageModel()}` : null;
    const pollinationsVideoModel = hasPollinations ? `pollinations/${getPollinationsVideoModel()}` : null;
    const hasTranscription = hasGemini || hasAnyExternalCaptionProvider();

    if (!hasGemini && !hasCustom && !hasPollinations) {
      return Response.json(
        {
          configured: false,
          provider: null,
          model: null,
          imageModel: null,
          editModel: null,
          videoModel: null,
          transcription: hasTranscription,
          features: { chat: false, image: false, edit: false, vision: false, video: false },
        },
        { status: 200, headers: NO_STORE },
      );
    }

    if (!hasGemini && !hasCustom && hasPollinations) {
      return Response.json(
        {
          configured: true,
          provider: "Pollinations",
          model: null,
          imageModel: pollinationsModel,
          editModel: null,
          videoModel: pollinationsVideoModel,
          transcription: hasTranscription,
          features: { chat: false, image: true, edit: false, vision: false, video: true },
        },
        { status: 200, headers: NO_STORE },
      );
    }

    if (hasGemini && !shouldPreferCustomProvider()) {
      const customConfig = hasCustom ? getAiConfig() : null;
      const resolvedImageModel = preferOpenAi
        ? (customConfig?.imageModel ?? customConfig?.editModel ?? GEMINI_IMAGE_MODEL)
        : preferPollinations
          ? pollinationsModel
          : (customConfig?.imageModel ?? GEMINI_IMAGE_MODEL);
      const resolvedEditModel = preferOpenAi
        ? (customConfig?.editModel ?? customConfig?.imageModel ?? GEMINI_IMAGE_MODEL)
        : (customConfig?.editModel ?? GEMINI_IMAGE_MODEL);
      return Response.json(
        {
          configured: true,
          provider: "Gemini",
          model: GEMINI_FAST_CHAT_MODEL,
          imageModel: resolvedImageModel,
          editModel: resolvedEditModel,
          videoModel: pollinationsVideoModel,
          transcription: true,
          openAiImageBilling:
            isOpenAiImageModel(resolvedImageModel) || isOpenAiImageModel(resolvedEditModel),
          allowMonthlyAllowanceForOpenAi: allowMonthlyOpenAi,
          features: {
            chat: true,
            image: true,
            edit: true,
            vision: true,
            video: hasPollinations,
          },
        },
        { status: 200, headers: NO_STORE },
      );
    }

    const config = getAiConfig();
    const features = providerFeatures(resolveProvider());
    const resolvedImageModel = preferOpenAi
      ? (config.imageModel ?? config.editModel)
      : preferPollinations
        ? pollinationsModel
        : (config.imageModel ?? (hasGemini ? GEMINI_IMAGE_MODEL : pollinationsModel));
    const resolvedEditModel = preferOpenAi
      ? (config.editModel ?? config.imageModel)
      : (config.editModel ?? (hasGemini ? GEMINI_IMAGE_MODEL : null));

    return Response.json(
      {
        configured: true,
        // The label, not the base URL and not any secret: an operator may
        // be running an internal gateway whose hostname is not public.
        provider: getProviderDisplayName(config),
        model: config.model,
        imageModel: resolvedImageModel,
        editModel: resolvedEditModel,
        videoModel: pollinationsVideoModel,
        transcription: hasTranscription,
        openAiImageBilling:
          isOpenAiImageModel(resolvedImageModel) || isOpenAiImageModel(resolvedEditModel),
        allowMonthlyAllowanceForOpenAi: allowMonthlyOpenAi,
        features: {
          ...features,
          image: features.image || hasGemini || hasPollinations,
          edit: features.edit || hasGemini,
          vision: features.vision || hasGemini,
          video: hasPollinations,
        },
      },
      { status: 200, headers: NO_STORE },
    );
  } catch {
    // A misconfigured AI_PROVIDER must still render the setup panel rather than
    // crash the page, so we report "not configured" instead of an error status.
    return Response.json(
      {
        configured: false,
        provider: null,
        model: null,
        imageModel: null,
        editModel: null,
        videoModel: null,
        features: { chat: false, image: false, edit: false, vision: false, video: false },
      },
      { status: 200, headers: NO_STORE },
    );
  }
}
