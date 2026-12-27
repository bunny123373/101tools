/**
 * Shared OpenAI image pricing, quality resolution, size normalization, and
 * gross-margin model.
 *
 * Pure TypeScript (no `server-only`, no Node built-ins, no env reads) so both
 * the server API routes and the client image workspace calculate the exact
 * same credit price for a generation or edit request.
 *
 * Margin guarantee:
 *   The cheapest credit pack sold is the Studio pack ($49 / 1,500 credits =
 *   $0.03267/credit; INR ₹3,999 / 1,500 credits ≈ ₹2.67/credit). Every OpenAI
 *   credit tier below is priced so gross margin stays positive (+36% to +75%)
 *   even at that worst-case bulk discount.
 */

import type { AiDetail } from "./schemas";

export const MIN_CREDIT_REVENUE_USD = 49 / 1500;
export const MAX_IMAGE_CREDIT_COST = 20;

export type OpenAiImageQuality = "low" | "medium" | "high" | "standard" | "hd";

export interface ImagePriceQuote {
  /** Model id evaluated for this quote (or `null` when unknown). */
  model: string | null;
  /** True when the request targets an OpenAI-billed image model. */
  isOpenAi: boolean;
  /** True when the request must be paid with credit packs (never flat monthly plans). */
  creditsOnly: boolean;
  /** Number of AI credits charged on a successful generation/edit. */
  credits: number;
  /** Upstream quality parameter passed to OpenAI (undefined for non-OpenAI models). */
  quality?: OpenAiImageQuality;
  /** Normalized size supported by the target model. */
  size?: string;
  /** Estimated OpenAI API cost in USD (used for margin transparency). */
  estimatedUpstreamCostUsd: number;
  /** Short UI label for the selected tier (e.g. "Draft", "Standard", "HD"). */
  tierLabel: string;
}

export function isDallE3Model(model?: string | null): boolean {
  if (!model) return false;
  return /(?:^|\/)dall-e-3(?:$|[-@:])/i.test(model.trim());
}

export function isGptImageModel(model?: string | null): boolean {
  if (!model) return false;
  return /(?:^|\/)gpt-image(?:[-@:\d]|$)/i.test(model.trim());
}

export function isOpenAiImageModel(model?: string | null): boolean {
  return isGptImageModel(model) || isDallE3Model(model);
}

/**
 * Resolves the UI `detail` control into the exact `quality` parameter accepted
 * by OpenAI's image models so lower tiers actually bill less upstream.
 */
export function resolveImageQuality(
  model: string | null | undefined,
  detail?: AiDetail | string | null,
): OpenAiImageQuality | undefined {
  if (isDallE3Model(model)) {
    return detail === "high" ? "hd" : "standard";
  }
  if (isGptImageModel(model)) {
    if (detail === "low") return "low";
    if (detail === "high") return "high";
    return "medium";
  }
  return undefined;
}

/**
 * Maps any workspace canvas size onto a size supported by OpenAI's image APIs.
 * - `gpt-image-*`: `1024x1024`, `1024x1536`, `1536x1024`
 * - `dall-e-3`: `1024x1024`, `1024x1792`, `1792x1024`
 */
export function normalizeOpenAiSize(
  model: string | null | undefined,
  size?: string | null,
): string | undefined {
  if (!size) return undefined;
  const match = /^(\d+)x(\d+)$/.exec(size.trim());
  if (!match) return size;
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || h <= 0) return size;

  if (isGptImageModel(model)) {
    if (w > h) return "1536x1024";
    if (h > w) return "1024x1536";
    return "1024x1024";
  }

  if (isDallE3Model(model)) {
    if (w > h) return "1792x1024";
    if (h > w) return "1024x1792";
    return "1024x1024";
  }

  return size;
}

/**
 * Quotes the exact credit cost, upstream quality, normalized size, and
 * estimated OpenAI cost for an image generation or edit request.
 */
export function quoteImageGeneration(params: {
  model: string | null | undefined;
  isEdit: boolean;
  detail?: AiDetail | string | null;
  size?: string | null;
  allowMonthlyAllowance?: boolean;
}): ImagePriceQuote {
  const model = params.model?.trim() || null;
  const normalizedSize = normalizeOpenAiSize(model, params.size);

  if (isGptImageModel(model)) {
    const quality = resolveImageQuality(model, params.detail) ?? "medium";
    let credits = 4;
    let estimatedUpstreamCostUsd = 0.063;
    let tierLabel = "Standard";

    if (quality === "low") {
      credits = params.isEdit ? 4 : 2;
      estimatedUpstreamCostUsd = params.isEdit ? 0.036 : 0.016;
      tierLabel = "Draft";
    } else if (quality === "high") {
      credits = params.isEdit ? 14 : 12;
      estimatedUpstreamCostUsd = params.isEdit ? 0.285 : 0.25;
      tierLabel = "HD";
    } else {
      credits = params.isEdit ? 6 : 4;
      estimatedUpstreamCostUsd = params.isEdit ? 0.085 : 0.063;
      tierLabel = "Standard";
    }

    return {
      model,
      isOpenAi: true,
      creditsOnly: !params.allowMonthlyAllowance,
      credits,
      quality,
      ...(normalizedSize ? { size: normalizedSize } : {}),
      estimatedUpstreamCostUsd,
      tierLabel,
    };
  }

  if (isDallE3Model(model)) {
    const quality = resolveImageQuality(model, params.detail) ?? "standard";
    const nonSquare = Boolean(normalizedSize && normalizedSize !== "1024x1024");
    let credits = 3;
    let estimatedUpstreamCostUsd = 0.04;
    let tierLabel = "Standard";

    if (quality === "hd") {
      credits = 7;
      estimatedUpstreamCostUsd = 0.12;
      tierLabel = "HD";
    } else if (nonSquare) {
      credits = 5;
      estimatedUpstreamCostUsd = 0.08;
      tierLabel = "Wide";
    }

    return {
      model,
      isOpenAi: true,
      creditsOnly: !params.allowMonthlyAllowance,
      credits,
      quality,
      ...(normalizedSize ? { size: normalizedSize } : {}),
      estimatedUpstreamCostUsd,
      tierLabel,
    };
  }

  return {
    model,
    isOpenAi: false,
    creditsOnly: false,
    credits: 1,
    ...(params.size ? { size: params.size } : {}),
    estimatedUpstreamCostUsd: 0,
    tierLabel: "Standard",
  };
}
