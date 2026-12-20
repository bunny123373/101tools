"use client";

import {
  AI_IMAGE_STYLES,
  AI_IMAGE_TYPES,
  AI_SIZES,
  type AiImageStyle,
  type AiImageType,
  type AiSize,
} from "@/lib/ai/schemas";

export const AI_IMAGES_STORAGE_KEY = "balu:ai-images:v1";
const AI_IMAGES_EVENT = "balu:ai-images-changed";

export const IMAGE_GALLERY_LIMITS = {
  maxLocalItems: 24,
  maxCloudItems: 36,
  toolIdMax: 80,
  promptMax: 2000,
  revisedPromptMax: 2000,
  modelMax: 120,
  sizeMax: 24,
  styleMax: 40,
  imageTypeMax: 40,
  detailMax: 20,
  mimeMax: 40,
  /** Capped well under Firestore's 1 MiB document ceiling (~195 KB binary image). */
  dataUrlMax: 260_000,
  thumbnailMaxSide: 720,
} as const;

export const IMAGE_DATA_URL_PREFIX_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export interface SavedAiImage {
  id: string;
  toolId: string;
  prompt: string;
  revisedPrompt?: string;
  model: string;
  mime: string;
  dataUrl: string;
  size: AiSize;
  style?: AiImageStyle;
  imageType?: AiImageType;
  detail?: "standard" | "high";
  creativity?: number;
  createdAt: string;
  /** True once known to exist in Firestore for the signed-in user. */
  syncedToCloud?: boolean;
}

function isAllowed<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

export function generateAiImageId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `img_${Date.now().toString(36)}_${rand}`;
}

export function sanitizeAiImageRecord(raw: unknown): SavedAiImage | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128) : "";
  const dataUrl = typeof obj.dataUrl === "string" ? obj.dataUrl : "";
  const prompt = typeof obj.prompt === "string" ? obj.prompt.trim().slice(0, IMAGE_GALLERY_LIMITS.promptMax) : "";
  if (!id || !prompt || !dataUrl || dataUrl.length > IMAGE_GALLERY_LIMITS.dataUrlMax) {
    return null;
  }
  if (!IMAGE_DATA_URL_PREFIX_RE.test(dataUrl)) {
    return null;
  }

  const size = isAllowed(AI_SIZES, obj.size) ? obj.size : "1024x1024";
  const style = isAllowed(AI_IMAGE_STYLES, obj.style) ? obj.style : undefined;
  const imageType = isAllowed(AI_IMAGE_TYPES, obj.imageType) ? obj.imageType : undefined;
  const detail = obj.detail === "standard" || obj.detail === "high" ? obj.detail : undefined;
  const creativity =
    typeof obj.creativity === "number" && Number.isFinite(obj.creativity)
      ? Math.max(0, Math.min(1, Number(obj.creativity.toFixed(2))))
      : undefined;

  return {
    id,
    toolId:
      typeof obj.toolId === "string" && obj.toolId.trim()
        ? obj.toolId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, IMAGE_GALLERY_LIMITS.toolIdMax)
        : "ai-image-generator",
    prompt,
    ...(typeof obj.revisedPrompt === "string" && obj.revisedPrompt.trim()
      ? { revisedPrompt: obj.revisedPrompt.trim().slice(0, IMAGE_GALLERY_LIMITS.revisedPromptMax) }
      : {}),
    model:
      typeof obj.model === "string" && obj.model.trim()
        ? obj.model.trim().slice(0, IMAGE_GALLERY_LIMITS.modelMax)
        : "AI model",
    mime:
      typeof obj.mime === "string" && obj.mime.startsWith("image/")
        ? obj.mime.slice(0, IMAGE_GALLERY_LIMITS.mimeMax)
        : "image/webp",
    dataUrl,
    size,
    ...(style ? { style } : {}),
    ...(imageType ? { imageType } : {}),
    ...(detail ? { detail } : {}),
    ...(creativity !== undefined ? { creativity } : {}),
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt.trim()
        ? obj.createdAt
        : new Date().toISOString(),
    ...(obj.syncedToCloud === true ? { syncedToCloud: true } : {}),
  };
}

export function sortAiImages(items: SavedAiImage[]): SavedAiImage[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function mergeAiImages(local: SavedAiImage[], cloud: SavedAiImage[]): SavedAiImage[] {
  const byId = new Map<string, SavedAiImage>();
  for (const item of local) {
    byId.set(item.id, item);
  }
  for (const item of cloud) {
    const existing = byId.get(item.id);
    if (!existing || item.createdAt >= existing.createdAt) {
      byId.set(item.id, { ...item, syncedToCloud: true });
    } else if (!existing.syncedToCloud) {
      byId.set(item.id, { ...existing, syncedToCloud: true });
    }
  }
  return sortAiImages([...byId.values()]).slice(0, IMAGE_GALLERY_LIMITS.maxCloudItems);
}

function notifyAiImagesChanged(items: SavedAiImage[]): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SavedAiImage[]>(AI_IMAGES_EVENT, { detail: items }));
}

export function loadLocalAiImages(): SavedAiImage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(AI_IMAGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed
      .map(sanitizeAiImageRecord)
      .filter((item): item is SavedAiImage => item !== null);
    return sortAiImages(valid).slice(0, IMAGE_GALLERY_LIMITS.maxLocalItems);
  } catch {
    return [];
  }
}

export function saveLocalAiImages(items: SavedAiImage[]): SavedAiImage[] {
  const clean = sortAiImages(items).slice(0, IMAGE_GALLERY_LIMITS.maxLocalItems);
  if (typeof window === "undefined") return clean;

  // Retry trimming oldest items if browser localStorage quota is tight.
  let candidate = clean;
  while (candidate.length >= 0) {
    try {
      window.localStorage.setItem(AI_IMAGES_STORAGE_KEY, JSON.stringify(candidate));
      break;
    } catch {
      if (candidate.length === 0) break;
      candidate = candidate.slice(0, candidate.length - 1);
    }
  }
  notifyAiImagesChanged(candidate);
  return candidate;
}

export function upsertLocalAiImage(item: SavedAiImage): SavedAiImage[] {
  const current = loadLocalAiImages().filter((entry) => entry.id !== item.id);
  return saveLocalAiImages([item, ...current]);
}

export function deleteLocalAiImage(id: string): SavedAiImage[] {
  const current = loadLocalAiImages().filter((entry) => entry.id !== id);
  return saveLocalAiImages(current);
}

export function clearLocalAiImages(): void {
  saveLocalAiImages([]);
}

export function subscribeAiImages(listener: (items: SavedAiImage[]) => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  const onLocal = (event: Event) => {
    const detail = (event as CustomEvent<SavedAiImage[]>).detail;
    if (Array.isArray(detail)) {
      listener(detail);
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === AI_IMAGES_STORAGE_KEY) {
      listener(loadLocalAiImages());
    }
  };

  window.addEventListener(AI_IMAGES_EVENT, onLocal);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AI_IMAGES_EVENT, onLocal);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Downscales a generated image in the browser to a crisp WebP/JPEG data URL
 * bounded under `IMAGE_GALLERY_LIMITS.dataUrlMax` so it safely fits in both
 * `localStorage` and a Firestore document without bloating storage.
 */
export async function createImageThumbnailDataUrl(
  mime: string,
  base64: string,
): Promise<{ dataUrl: string; mime: string } | null> {
  if (typeof window === "undefined" || !base64) return null;
  const sourceUrl = `data:${mime};base64,${base64}`;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode image"));
    el.src = sourceUrl;
  }).catch(() => null);

  if (!img) return null;

  const maxSide = IMAGE_GALLERY_LIMITS.thumbnailMaxSide;
  const attempts: { side: number; quality: number; type: "image/webp" | "image/jpeg" }[] = [
    { side: maxSide, quality: 0.8, type: "image/webp" },
    { side: maxSide, quality: 0.68, type: "image/webp" },
    { side: 560, quality: 0.65, type: "image/webp" },
    { side: 560, quality: 0.68, type: "image/jpeg" },
    { side: 440, quality: 0.6, type: "image/jpeg" },
  ];

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  for (const attempt of attempts) {
    const scale = Math.min(1, attempt.side / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || attempt.side) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || attempt.side) * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const candidate = canvas.toDataURL(attempt.type, attempt.quality);
    if (
      candidate.length <= IMAGE_GALLERY_LIMITS.dataUrlMax &&
      IMAGE_DATA_URL_PREFIX_RE.test(candidate)
    ) {
      return { dataUrl: candidate, mime: attempt.type };
    }
  }

  return null;
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match || !match[1] || !match[2]) return null;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: match[1] });
  } catch {
    return null;
  }
}
