"use client";

import * as React from "react";
import {
  Cloud,
  Download,
  HardDrive,
  History,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { extensionForMime } from "@/lib/ai/schemas";
import { dataUrlToBlob, type SavedAiImage } from "@/lib/ai/image-gallery";
import { CopyButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/modal";

function formatRatioLabel(size: string): string {
  switch (size) {
    case "1024x1365":
      return "3:4";
    case "1365x1024":
      return "4:3";
    case "1024x1536":
      return "2:3";
    case "1536x1024":
      return "3:2";
    case "1024x1792":
      return "9:16";
    case "1792x1024":
      return "16:9";
    default:
      return "1:1";
  }
}

function formatSlug(value?: string): string | null {
  if (!value) return null;
  return value.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function downloadSavedImage(item: SavedAiImage): void {
  const blob = dataUrlToBlob(item.dataUrl);
  const ext = extensionForMime(item.mime);
  const slug =
    item.prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "ai-image";
  if (blob) {
    toast.download(blob, `${slug}.${ext}`);
    return;
  }
  const link = document.createElement("a");
  link.href = item.dataUrl;
  link.download = `${slug}.${ext}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export interface AiImageGalleryProps {
  items: SavedAiImage[];
  cloudSynced: boolean;
  loadingCloud?: boolean;
  onRemix: (item: SavedAiImage) => void;
  onDelete: (id: string) => void;
  onClearLocal?: () => void;
  className?: string;
}

export function AiImageGallery({
  items,
  cloudSynced,
  loadingCloud = false,
  onRemix,
  onDelete,
  onClearLocal,
  className,
}: AiImageGalleryProps) {
  const [selected, setSelected] = React.useState<SavedAiImage | null>(null);
  const [confirmClear, setConfirmClear] = React.useState(false);

  return (
    <section
      aria-label="Saved image gallery"
      className={cn(
        "rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)]"
          >
            <History className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
              Saved gallery
              {items.length > 0 ? (
                <span className="ml-2 font-mono text-[12px] font-normal text-[var(--text-muted)] tabular-nums">
                  {items.length}
                </span>
              ) : null}
            </h2>
            <p className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
              {cloudSynced ? (
                <>
                  <Cloud className="size-3 text-emerald-500" aria-hidden="true" />
                  <span>
                    {loadingCloud ? "Syncing cloud gallery…" : "Synced to your browser & cloud"}
                  </span>
                </>
              ) : (
                <>
                  <HardDrive className="size-3" aria-hidden="true" />
                  <span>Saved in this browser · sign in to sync across devices</span>
                </>
              )}
            </p>
          </div>
        </div>

        {items.length > 0 && onClearLocal ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setConfirmClear(true)}
            className="text-[var(--text-muted)] hover:text-red-500"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            Clear gallery
          </Button>
        ) : null}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--surface-line)] bg-[var(--surface-card-2)]/40 px-4 py-8 text-center">
          <ImageIcon className="size-5 text-[var(--text-muted)]" aria-hidden="true" />
          <p className="mt-2 text-[13px] font-medium text-[var(--text-ink)]">
            No saved images yet
          </p>
          <p className="mt-0.5 max-w-sm text-[12px] text-[var(--text-muted)]">
            Every generated or edited image is saved here automatically so you can compare, download, or remix it anytime.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => {
            const ratioLabel = formatRatioLabel(item.size);
            const styleLabel = formatSlug(item.style);
            const typeLabel = formatSlug(item.imageType);
            return (
              <article
                key={item.id}
                className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 transition-colors hover:border-[var(--surface-line-strong)]"
              >
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className="relative aspect-square w-full overflow-hidden bg-[var(--surface-canvas)] text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500"
                  aria-label={`View saved image: ${item.prompt}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.dataUrl}
                    alt={item.prompt}
                    loading="lazy"
                    className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-md bg-black/65 text-white backdrop-blur-sm"
                    title={item.syncedToCloud ? "Synced to cloud" : "Saved locally"}
                  >
                    {item.syncedToCloud ? (
                      <Cloud className="size-3 text-emerald-400" />
                    ) : (
                      <HardDrive className="size-3 text-white/80" />
                    )}
                  </span>
                </button>

                <div className="flex flex-1 flex-col gap-2 p-2.5">
                  <p className="line-clamp-2 text-[12px] leading-snug text-[var(--text-ink)]">
                    {item.prompt}
                  </p>
                  <div className="mt-auto flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="truncate">
                      <span className="font-mono tabular-nums">{ratioLabel}</span>
                      {typeLabel ? ` · ${typeLabel}` : styleLabel ? ` · ${styleLabel}` : ""}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onRemix(item)}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2 text-[11.5px] font-medium text-[var(--text-ink)] transition-colors hover:border-brand-500/45 hover:text-brand-500 sm:h-7"
                    >
                      <RotateCcw className="size-3" aria-hidden="true" />
                      <span>Remix</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadSavedImage(item)}
                      aria-label="Download saved image"
                      title="Download"
                      className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)] sm:size-7"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      aria-label="Delete saved image"
                      title="Delete"
                      className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] transition-colors hover:border-red-500/40 hover:text-red-500 sm:size-7"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox preview modal */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title="Saved image"
        className="max-w-2xl"
      >
        {selected ? (
          <div className="flex flex-col gap-4">
            <div className="overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-canvas)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selected.dataUrl}
                alt={selected.prompt}
                className="mx-auto max-h-[60vh] w-auto object-contain"
              />
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-[13px] leading-relaxed text-[var(--text-ink)]">
                {selected.prompt}
              </p>
              <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--text-muted)]">
                <div className="flex items-center gap-1.5">
                  <dt>Ratio</dt>
                  <dd className="font-mono text-[var(--text-ink)] tabular-nums">
                    {formatRatioLabel(selected.size)}
                  </dd>
                </div>
                {selected.imageType ? (
                  <div className="flex items-center gap-1.5">
                    <dt>Type</dt>
                    <dd className="text-[var(--text-ink)]">{formatSlug(selected.imageType)}</dd>
                  </div>
                ) : null}
                {selected.style ? (
                  <div className="flex items-center gap-1.5">
                    <dt>Style</dt>
                    <dd className="text-[var(--text-ink)]">{formatSlug(selected.style)}</dd>
                  </div>
                ) : null}
                <div className="flex items-center gap-1.5">
                  <dt>Storage</dt>
                  <dd className="text-[var(--text-ink)]">
                    {selected.syncedToCloud ? "Browser & Cloud" : "Browser only"}
                  </dd>
                </div>
              </dl>
              {selected.revisedPrompt ? (
                <details className="mt-1 text-[12px] text-[var(--text-muted)]">
                  <summary className="cursor-pointer select-none hover:text-[var(--text-ink)]">
                    Revised prompt
                  </summary>
                  <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 font-mono text-[11px] leading-relaxed">
                    {selected.revisedPrompt}
                  </pre>
                </details>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-line)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    onRemix(selected);
                    setSelected(null);
                  }}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  Remix settings
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => downloadSavedImage(selected)}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  Download
                </Button>
                <CopyButton
                  value={selected.prompt}
                  label="Copy prompt"
                  what="Prompt copied to clipboard"
                  size="sm"
                  variant="ghost"
                />
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => {
                  onDelete(selected.id);
                  setSelected(null);
                }}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Delete
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear local image gallery?"
        message="Removes saved image thumbnails stored in this browser. Cloud-synced images stay safely in your account unless you delete them individually."
        confirmLabel="Clear gallery"
        destructive
        onConfirm={() => {
          onClearLocal?.();
          setConfirmClear(false);
        }}
      />
    </section>
  );
}
