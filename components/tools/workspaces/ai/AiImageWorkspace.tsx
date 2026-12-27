"use client";

/**
 * The shared workspace for the six image tools.
 *
 * `kind` decides the shape of the input, not the output contract:
 *
 *  - `generate` — a prompt box. Nothing is uploaded.
 *  - `edit`     — a dropzone plus a prompt. The result is a new image; the file
 *                 on disk is only read.
 *  - `analyze`  — a dropzone plus an optional question. The result is text, so
 *                 this mode renders the model's readout rather than a picture.
 *
 * `kind` and `task` are typed as a union, so a workspace cannot pair the
 * analyzer's `task` with the editor's route and find out at runtime.
 *
 * The result image is delivered as base64 and shown through a `data:` URL. It is
 * never written anywhere and never put in the address bar, so a generated image
 * cannot leak through a shared link.
 */

import * as React from "react";
import { Check, HardDrive, Info, Sparkles, Upload } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { WorkspaceColumns } from "@/components/tools/workspaces/shared/FileStage";
// The indeterminate ProgressBar that used to sit here was replaced by
// `GeneratingPanel`, which reports the provider's real stages instead of a bar
// that cannot know its own percentage.
import { FileDropzone } from "@/components/tools/FileDropzone";
import { ImagePreview } from "@/components/tools/FilePreview";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { ToolPresetsBar } from "@/components/tools/ToolPresetsBar";
import { Notice, ToolEmptyState, ToolError } from "@/components/tools/states";
import { UpgradeNotice } from "@/components/billing/UpgradeNotice";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { SITE } from "@/lib/site";
import { toast } from "@/lib/utils/toast";
import { formatBytes, formatNumber } from "@/lib/utils/format";
import { baseName, sanitizeFilename } from "@/lib/utils/files";
import {
  AI_ALLOWED_IMAGE_MIME,
  AI_MAX_IMAGE_BYTES,
  AI_MAX_IMAGE_PROMPT_CHARS,
  extensionForMime,
  type AiErrorCode,
  type AiImageStyle,
  type AiImageTask,
  type AiImageType,
  type AiOptions,
  type AiSize,
  type AiVisionTask,
} from "@/lib/ai/schemas";
import { quoteImageGeneration } from "@/lib/ai/image-pricing";
import {
  clearLocalAiImages,
  createImageThumbnailDataUrl,
  deleteLocalAiImage,
  generateAiImageId,
  loadLocalAiImages,
  mergeAiImages,
  saveLocalAiImages,
  subscribeAiImages,
  upsertLocalAiImage,
  type SavedAiImage,
} from "@/lib/ai/image-gallery";
import {
  deleteAiImageInCloud,
  listAiImagesFromCloud,
  upsertAiImageInCloud,
} from "@/lib/firebase/db";
import { useAuth } from "@/components/providers/AuthProvider";
import { useAppSettings } from "@/lib/user/settings";
import type { Tool } from "@/lib/tools/types";
import {
  AiRequestError,
  runImageStreaming,
  runVision,
  type ImageStage,
  type QuotaExceededMeta,
} from "./ai-client";
import { AiControls, defaultControlValues, type AiControl, type AiControlValues } from "./controls";
import { AiImageGallery } from "./AiImageGallery";
import { AiCheckingState, AiSetupState, useAiStatus } from "./useAiStatus";

/** Uploads are capped by the stricter of the site limit and the route's own. */
const MAX_UPLOAD_BYTES = Math.min(SITE.limits.image, AI_MAX_IMAGE_BYTES);

interface AiImageWorkspaceBase {
  tool: Tool;
  /** The tool's declared controls. */
  options: readonly AiControl[];
  promptLabel?: string;
  promptPlaceholder?: string;
  /** Shown under the dropzone. */
  uploadHint?: React.ReactNode;
  dropzoneLabel?: React.ReactNode;
}

export type AiImageWorkspaceProps =
  | (AiImageWorkspaceBase & { kind: "generate"; task: AiImageTask })
  | (AiImageWorkspaceBase & { kind: "edit"; task: AiImageTask })
  | (AiImageWorkspaceBase & { kind: "analyze"; task: AiVisionTask });

interface ReadoutField {
  label: string;
  value: string;
}

/**
 * Splits a `key-value` readout into a labelled list. Deliberately conservative:
 * only lines that are exactly `Label: value` become fields, and the raw text is
 * always rendered underneath, so parsing can never hide what the model said.
 */
function parseReadout(text: string): { fields: ReadoutField[]; parseable: boolean } {
  const nonEmpty = text.split("\n").filter((line) => line.trim().length > 0);
  const fields: ReadoutField[] = [];
  for (const line of nonEmpty) {
    const match = /^(?:\*\*)?([A-Za-z][A-Za-z0-9 /&'-]{0,40}?)(?:\*\*)?\s*:\s*(.+?)\s*$/.exec(line.trim());
    if (match && match[1] && match[2]) fields.push({ label: match[1], value: match[2] });
  }
  // Only show the labelled grid when it actually covers most of the answer;
  // a long paragraph with one stray colon is not a structured readout.
  return { fields, parseable: fields.length >= 2 && fields.length >= nonEmpty.length / 2 };
}

export default function AiImageWorkspace(props: AiImageWorkspaceProps) {
  const { tool, options: controls, kind } = props;
  const status = useAiStatus();
  const { authReady, user, ensureWorkspaceAccess, authorizedFetch } = useAuth();
  const { settings: appSettings } = useAppSettings();
  const isCloudSynced = Boolean(authReady && user && user.emailVerified);

  const [file, setFile] = React.useState<File | null>(null);
  const [prompt, setPrompt] = React.useState("");
  const [values, setValues] = React.useState<AiControlValues>(() => defaultControlValues(controls));
  const [image, setImage] = React.useState<{ mime: string; base64: string } | null>(null);
  const [revisedPrompt, setRevisedPrompt] = React.useState<string | null>(null);
  const [readout, setReadout] = React.useState<string | null>(null);
  const [model, setModel] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [errorCode, setErrorCode] = React.useState<AiErrorCode | null>(null);
  const [quotaMeta, setQuotaMeta] = React.useState<QuotaExceededMeta | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [savingToDrive, setSavingToDrive] = React.useState(false);
  const [galleryItems, setGalleryItems] = React.useState<SavedAiImage[]>([]);
  const [loadingCloudGallery, setLoadingCloudGallery] = React.useState(false);
  /**
   * The provider's real position in a queued job. Null before the first frame.
   * Deliberately no percentage: nobody knows how far through an image a model
   * is, so the panel reports measured elapsed time instead of inventing a ratio.
   */
  const [stage, setStage] = React.useState<ImageStage | null>(null);
  const [sourceUrl, setSourceUrl] = React.useState<string | null>(null);

  const showGallery = kind === "generate" || kind === "edit";

  React.useEffect(() => {
    if (!showGallery) return;
    setGalleryItems(loadLocalAiImages());
    return subscribeAiImages(setGalleryItems);
  }, [showGallery]);

  React.useEffect(() => {
    if (!showGallery || !isCloudSynced || !user) return;
    let cancelled = false;
    setLoadingCloudGallery(true);
    listAiImagesFromCloud(user)
      .then((cloud) => {
        if (cancelled || !cloud) return;
        const merged = mergeAiImages(loadLocalAiImages(), cloud);
        saveLocalAiImages(merged);
        setGalleryItems(merged);
      })
      .catch(() => {
        // Keep local gallery usable if cloud fetch fails.
      })
      .finally(() => {
        if (!cancelled) setLoadingCloudGallery(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isCloudSynced, showGallery, user]);

  const ready = status.state === "ready";
  const disabled = busy || !ready;
  const needsFile = kind !== "generate";
  /** The analyzer can run with no question; the generators need one. */
  const needsPrompt = kind !== "analyze";
  const overLimit = prompt.length > AI_MAX_IMAGE_PROMPT_CHARS;
  const canRun =
    ready &&
    !busy &&
    !overLimit &&
    (needsPrompt ? prompt.trim().length > 0 : true) &&
    (needsFile ? file !== null : true);

  const priceQuote = React.useMemo(() => {
    if (status.state !== "ready" || kind === "analyze") return null;
    const activeModel = kind === "edit" ? (status.editModel ?? status.imageModel) : status.imageModel;
    return quoteImageGeneration({
      model: activeModel,
      isEdit: kind === "edit",
      detail: typeof values.detail === "string" ? values.detail : undefined,
      size: typeof values.size === "string" ? values.size : undefined,
      allowMonthlyAllowance: status.allowMonthlyAllowanceForOpenAi,
    });
  }, [kind, status, values.detail, values.size]);

  // The uploaded image is previewed through an object URL, so a 4 MB file is not
  // re-encoded as base64 just to be looked at.
  React.useEffect(() => {
    if (!file) {
      setSourceUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const reset = () => {
    setImage(null);
    setReadout(null);
    setRevisedPrompt(null);
    setModel(null);
    setError(null);
    setErrorCode(null);
    setQuotaMeta(null);
  };

  const acceptFile = (incoming: File[]) => {
    const next = incoming[0];
    if (!next) {
      setFile(null);
      return;
    }
    const normalizedType = next.type === "image/jpg" ? "image/jpeg" : next.type;
    const hasSupportedExtension = /\.(png|jpe?g|webp|gif)$/i.test(next.name);
    const mimeOk =
      (AI_ALLOWED_IMAGE_MIME as readonly string[]).includes(normalizedType) ||
      (normalizedType === "" && hasSupportedExtension);
    if (!mimeOk) {
      // The dropzone's own image set is wider than what the provider route will
      // accept, so the narrower list is enforced here, visibly.
      toast.rejected(
        `${next.name} is a ${next.type || "unknown"} file. Use ${AI_ALLOWED_IMAGE_MIME.join(", ")}.`,
      );
      setFile(null);
      return;
    }
    setFile(next);
    reset();
  };

  const run = async () => {
    if (!canRun) return;

    setBusy(true);
    setStage(null);
    reset();

    try {
      if (props.kind === "analyze") {
        const response = await runVision({
          task: props.task,
          ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
          options: values as AiOptions,
          file: file as File,
        });
        setReadout(response.output);
        setModel(response.model);
        toast.processingComplete("Readout ready", `Written by ${response.model}.`);
        return;
      }

      const response = await runImageStreaming(
        {
          task: props.task,
          prompt: prompt.trim(),
          options: values as AiOptions,
          ...(file ? { file } : {}),
        },
        setStage,
      );
      setImage(response.image);
      setRevisedPrompt(response.revisedPrompt ?? null);
      setModel(response.model);
      const chargedSuffix =
        typeof response.creditsCharged === "number" && response.creditsCharged > 0
          ? ` (${response.creditsCharged} ${response.creditsCharged === 1 ? "credit" : "credits"} used)`
          : "";
      toast.processingComplete("Image ready", `Generated by ${response.model}${chargedSuffix}.`);

      // Save compact thumbnail to local gallery and cloud when enabled and signed in.
      if (!appSettings.autoSaveImages) {
        return;
      }
      const capturedPrompt = prompt.trim();
      const capturedValues = { ...values };
      void (async () => {
        const thumb = await createImageThumbnailDataUrl(
          response.image.mime,
          response.image.base64,
        );
        if (!thumb) return;
        const sizeVal: AiSize =
          typeof capturedValues.size === "string"
            ? (capturedValues.size as AiSize)
            : "1024x1024";
        const record: SavedAiImage = {
          id: generateAiImageId(),
          toolId: tool.id,
          prompt: capturedPrompt,
          ...(response.revisedPrompt ? { revisedPrompt: response.revisedPrompt } : {}),
          model: response.model,
          mime: thumb.mime,
          dataUrl: thumb.dataUrl,
          size: sizeVal,
          ...(typeof capturedValues.style === "string"
            ? { style: capturedValues.style as AiImageStyle }
            : {}),
          ...(typeof capturedValues.imageType === "string"
            ? { imageType: capturedValues.imageType as AiImageType }
            : {}),
          ...(capturedValues.detail === "standard" || capturedValues.detail === "high"
            ? { detail: capturedValues.detail }
            : {}),
          ...(typeof capturedValues.creativity === "number"
            ? { creativity: capturedValues.creativity }
            : {}),
          createdAt: new Date().toISOString(),
          syncedToCloud: false,
        };
        const updated = upsertLocalAiImage(record);
        setGalleryItems(updated);

        if (isCloudSynced && user) {
          const synced = await upsertAiImageInCloud(user, record).catch(() => false);
          if (synced) {
            const marked = upsertLocalAiImage({ ...record, syncedToCloud: true });
            setGalleryItems(marked);
          }
        }
      })();
    } catch (caught) {
      const code: AiErrorCode = caught instanceof AiRequestError ? caught.code : "upstream";
      const message =
        caught instanceof AiRequestError
          ? caught.message
          : "Something went wrong on the way to the model. Try again in a moment.";
      setError(message);
      setErrorCode(code);
      setQuotaMeta(
        caught instanceof AiRequestError && code === "quota_exceeded" ? (caught.quota ?? null) : null,
      );
      toast.error(errorHeadline(code), message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveToDrive = async () => {
    if (!image || savingToDrive) return;
    setSavingToDrive(true);
    try {
      const token = await ensureWorkspaceAccess();
      if (!token) return;
      const binary = atob(image.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const ext = extensionForMime(image.mime);
      const slug =
        sanitizeFilename(baseName(prompt.trim() || tool.name))
          .toLowerCase()
          .replace(/\s+/g, "-")
          .slice(0, 48) || "ai-image";
      const uploadFile = new File([bytes], `${slug}.${ext}`, { type: image.mime });
      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("parentId", "root");

      const res = await authorizedFetch("/api/drive", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
        serviceLabel: "Google Drive",
      });
      const data = (await res.json()) as { file?: { name?: string }; error?: string };
      if (!res.ok) {
        toast.error("Drive upload failed", data.error ?? "Please try again.");
        return;
      }
      toast.success("Saved to Google Drive", data.file?.name ?? uploadFile.name);
    } catch {
      toast.error("Drive upload failed", "Could not reach Google Drive right now.");
    } finally {
      setSavingToDrive(false);
    }
  };

  const handleRemix = (saved: SavedAiImage) => {
    setPrompt(saved.prompt);
    setValues((current) => {
      const next: AiControlValues = { ...current };
      for (const control of controls) {
        if (control.key === "size" && saved.size) next.size = saved.size;
        if (control.key === "style" && saved.style) next.style = saved.style;
        if (control.key === "imageType" && saved.imageType) next.imageType = saved.imageType;
        if (control.key === "detail" && saved.detail) next.detail = saved.detail;
        if (control.key === "creativity" && saved.creativity !== undefined) {
          next.creativity = saved.creativity;
        }
      }
      return next;
    });
    toast.info("Settings loaded from gallery", "Adjust the prompt or run again to create a variation.");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleDeleteGalleryItem = (id: string) => {
    const next = deleteLocalAiImage(id);
    setGalleryItems(next);
    if (isCloudSynced && user) {
      void deleteAiImageInCloud(user, id).catch(() => undefined);
    }
    toast.success("Removed from gallery");
  };

  const handleClearLocalGallery = () => {
    clearLocalAiImages();
    setGalleryItems([]);
    toast.success("Local gallery cleared");
  };

  const dataUrl = image ? `data:${image.mime};base64,${image.base64}` : null;
  const downloadName = `${sanitizeFilename(baseName(tool.name)).toLowerCase().replace(/\s+/g, "-")}.${extensionForMime(image?.mime ?? "image/png")}`;
  const readoutData = readout ? parseReadout(readout) : null;

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="ai" detailed />
        <AiUsageStrip />

        {status.state === "checking" ? (
          <AiCheckingState />
        ) : status.state === "unavailable" ? (
          <AiSetupState tool={tool} reason={status.reason} />
        ) : (
          <WorkspaceColumns
            left={
              <>
                {needsFile ? (
                  <FileDropzone
                    category="image"
                    maxBytes={MAX_UPLOAD_BYTES}
                    files={file ? [file] : []}
                    onAdd={acceptFile}
                    {...(file ? { onRemove: () => setFile(null), onClear: () => setFile(null) } : {})}
                    label={props.dropzoneLabel ?? "Drop an image here"}
                    hint={
                      props.uploadHint ?? (
                        <>
                          {AI_ALLOWED_IMAGE_MIME.map((mime) => mime.replace("image/", "").toUpperCase()).join(", ")}
                          {" · "}
                          up to {formatBytes(MAX_UPLOAD_BYTES)}. The file is read here and sent straight to
                          the provider; we do not store it.
                        </>
                      )
                    }
                    disabled={busy}
                  />
                ) : null}

                <div className="flex flex-col gap-4">
                  <Field
                    label={
                      props.promptLabel ??
                      (kind === "generate" ? "Describe the image" : "What should change?")
                    }
                    {...(kind === "generate"
                      ? {
                          hint: "Concrete detail beats concept: subject, framing, light, colour, material.",
                        }
                      : {})}
                  >
                    {({ id, describedBy }) => (
                      <Textarea
                        id={id}
                        aria-describedby={describedBy}
                        rows={4}
                        disabled={disabled}
                        maxLength={AI_MAX_IMAGE_PROMPT_CHARS}
                        placeholder={
                          props.promptPlaceholder ??
                          (kind === "generate"
                            ? "A worn leather notebook on an oak desk beside a window, soft morning light, shallow depth of field…"
                            : kind === "analyze"
                              ? "Optional: what do you want to know about it? Leave blank for a general description."
                              : "Sharpen the edges of the label and calm the noise in the shadow areas.")
                        }
                        value={prompt}
                        onChange={(event) => setPrompt(event.target.value)}
                        className="resize-y"
                      />
                    )}
                  </Field>

                  <ToolPresetsBar<AiControlValues>
                    toolId={tool.id}
                    currentValues={values}
                    onApply={(preset) => setValues({ ...defaultControlValues(controls), ...preset })}
                    disabled={disabled}
                  />

                  <AiControls controls={controls} values={values} onChange={setValues} disabled={disabled} />

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      variant="primary"
                      size="lg"
                      onClick={() => void run()}
                      loading={busy}
                      disabled={!canRun}
                    >
                      {needsFile ? (
                        <Upload className="size-4" aria-hidden="true" />
                      ) : (
                        <Sparkles className="size-4" aria-hidden="true" />
                      )}
                      {tool.actionLabel ?? "Run"}
                      {priceQuote?.isOpenAi ? ` · ${priceQuote.credits} credits` : ""}
                    </Button>
                    {image || readout ? (
                      <Button variant="ghost" onClick={reset}>
                        Clear result
                      </Button>
                    ) : null}
                    {priceQuote?.isOpenAi && priceQuote.quality ? (
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {priceQuote.tierLabel} · {priceQuote.quality} quality
                        {priceQuote.creditsOnly ? " · credits only" : ""}
                      </span>
                    ) : null}
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {formatNumber(prompt.length)} / {formatNumber(AI_MAX_IMAGE_PROMPT_CHARS)} characters
                    </span>
                  </div>
                </div>

                {error ? (
                  errorCode === "quota_exceeded" ? (
                    <UpgradeNotice
                      message={error}
                      used={quotaMeta?.used}
                      limit={quotaMeta?.limit}
                      creditBalance={quotaMeta?.creditBalance}
                    />
                  ) : (
                    <ToolError
                      title={errorHeadline(errorCode)}
                      detail={error}
                      {...(needsPrompt && !prompt.trim() ? {} : { onRetry: () => void run() })}
                    />
                  )
                ) : null}

                <Notice tone="info" icon={<Info className="size-4" />}>
                  {kind === "analyze"
                    ? "A vision model will look at your image and write about it. It is told to report only what it can see and to admit when it cannot — and it still gets things wrong. It will not identify people."
                    : "A generative model will produce this image. It is inventing pixels rather than editing a photograph the way a photo editor would, so faces, lettering and fine detail can come out wrong."}
                </Notice>
              </>
            }
            right={
              <>
                {busy ? (
                  <GeneratingPanel
                    stage={stage}
                    size={values.size}
                    style={values.style}
                    imageType={values.imageType}
                  />
                ) : null}

                {image && dataUrl ? (
                  <section className="ai-image-reveal flex flex-col gap-3" aria-label="Result">
                    <div className={kind === "edit" && sourceUrl ? "grid gap-3 sm:grid-cols-2" : "grid gap-3"}>
                      {kind === "edit" && sourceUrl ? (
                        <ImagePreview
                          src={sourceUrl}
                          alt="The image you uploaded"
                          caption="Original — unchanged on your device"
                        />
                      ) : null}
                      <ImagePreview
                        src={dataUrl}
                        alt={`Result generated by ${model ?? "the configured model"}`}
                        caption="Result — rendered in the page and never uploaded anywhere"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <DownloadButton dataUrl={dataUrl} filename={downloadName} label="Download image" />
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={savingToDrive}
                        onClick={() => void handleSaveToDrive()}
                      >
                        <HardDrive className="size-3.5" aria-hidden="true" />
                        Save to Drive
                      </Button>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {image.mime} · generated by {model}
                      </span>
                    </div>
                    {revisedPrompt ? (
                      <details className="text-xs text-[var(--text-muted)]">
                        <summary className="cursor-pointer select-none hover:text-[var(--text-ink)]">
                          The model rewrote your description
                        </summary>
                        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 font-mono text-[11px] leading-relaxed">
                          {revisedPrompt}
                        </pre>
                        <p className="mt-2">
                          Some providers expand your prompt before generating. This is what was actually
                          rendered, which is usually the fastest way to see why the result looks the way it
                          does.
                        </p>
                      </details>
                    ) : null}
                  </section>
                ) : null}

                {readout ? (
                  <section className="flex flex-col gap-3" aria-label="Readout">
                    {sourceUrl ? (
                      <ImagePreview
                        src={sourceUrl}
                        alt="The image being analysed"
                        caption="Original — analysed locally via preview"
                      />
                    ) : null}
                    {readoutData?.parseable ? (
                      <dl className="grid gap-2 sm:grid-cols-2">
                        {readoutData.fields.map((field) => (
                          <div
                            key={field.label}
                            className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-3"
                          >
                            <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                              {field.label}
                            </dt>
                            <dd className="mt-1 break-words text-[13px] leading-relaxed text-[var(--text-ink)]">
                              {field.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    <div
                      role="region"
                      aria-label="Model readout, raw text"
                      className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 text-[13px] leading-relaxed text-[var(--text-ink)]"
                    >
                      {readout}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CopyButton value={readout} label="Copy readout" what="Readout copied to clipboard" />
                      <DownloadButton
                        size="sm"
                        variant="secondary"
                        text={readout}
                        filename={`${tool.slug}-readout.txt`}
                        label="Download readout"
                      />
                    </div>
                  </section>
                ) : null}

                {!busy && !image && !readout && sourceUrl ? (
                  <ImagePreview
                    src={sourceUrl}
                    alt="The image you uploaded"
                    caption="Original — ready to compare once you run"
                  />
                ) : null}

                {!busy && !image && !readout && !sourceUrl ? (
                  kind === "generate" ? (
                    <PreparedCanvasPreview
                      size={values.size}
                      style={values.style}
                      imageType={values.imageType}
                      hasPrompt={prompt.trim().length > 0}
                    />
                  ) : (
                    <div className="rounded-[10px] border border-[var(--surface-line)]">
                      <ToolEmptyState
                        title={needsFile ? "Add an image to get started." : "Your result will appear here."}
                        description={
                          needsFile
                            ? "Drop a file on the left to preview it here and compare the output side by side."
                            : "Describe the image on the left and run to generate and compare variations."
                        }
                        className="py-10"
                      />
                    </div>
                  )
                ) : null}
              </>
            }
          />
        )}

        {showGallery ? (
          <AiImageGallery
            items={galleryItems}
            cloudSynced={isCloudSynced}
            loadingCloud={loadingCloudGallery}
            onRemix={handleRemix}
            onDelete={handleDeleteGalleryItem}
            onClearLocal={handleClearLocalGallery}
          />
        ) : null}
      </div>
    </ToolShell>
  );
}

function resolveCanvasMetrics(size: unknown): { ratio: number; label: string; boxWidth: string } {
  const raw = typeof size === "string" ? size : "1024x1024";
  const [w = 1024, h = 1024] = raw.split("x").map(Number);
  const ratio = Number.isFinite(w) && Number.isFinite(h) && h > 0 ? w / h : 1;
  let label = "1:1";
  switch (raw) {
    case "1024x1365":
      label = "3:4";
      break;
    case "1365x1024":
      label = "4:3";
      break;
    case "1024x1536":
      label = "2:3";
      break;
    case "1536x1024":
      label = "3:2";
      break;
    case "1024x1792":
      label = "9:16";
      break;
    case "1792x1024":
      label = "16:9";
      break;
    default:
      label = "1:1";
  }
  const boxWidth = ratio >= 1.35 ? "max-w-[360px]" : ratio >= 0.9 ? "max-w-[300px]" : "max-w-[220px]";
  return { ratio, label, boxWidth };
}

function formatSlugLabel(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  return value
    .replace(/-/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * Interactive empty-state canvas for text-to-image tools. Smoothly animates
 * its proportions as you switch aspect ratios, image type, and visual style so
 * you can prepare the exact frame before running generation.
 */
function PreparedCanvasPreview({
  size,
  style,
  imageType,
  hasPrompt,
}: {
  size: unknown;
  style: unknown;
  imageType: unknown;
  hasPrompt: boolean;
}) {
  const { ratio, label, boxWidth } = resolveCanvasMetrics(size);
  const styleLabel = formatSlugLabel(style);
  const typeLabel = formatSlugLabel(imageType);

  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 sm:p-8">
      <div
        className={`relative w-full ${boxWidth} overflow-hidden rounded-xl border border-dashed border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]/70 transition-all duration-300`}
        style={{ aspectRatio: String(ratio) }}
      >
        {/* Corner registration marks */}
        <span aria-hidden="true" className="absolute left-2.5 top-2.5 size-3 rounded-tl-sm border-l-2 border-t-2 border-brand-500/70" />
        <span aria-hidden="true" className="absolute right-2.5 top-2.5 size-3 rounded-tr-sm border-r-2 border-t-2 border-brand-500/70" />
        <span aria-hidden="true" className="absolute bottom-2.5 left-2.5 size-3 rounded-bl-sm border-b-2 border-l-2 border-brand-500/70" />
        <span aria-hidden="true" className="absolute bottom-2.5 right-2.5 size-3 rounded-br-sm border-b-2 border-r-2 border-brand-500/70" />

        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
          <Sparkles
            className={`size-5 transition-colors ${hasPrompt ? "text-brand-500" : "text-[var(--text-muted)]"}`}
            aria-hidden="true"
          />
          <span className="font-mono text-[13px] font-semibold text-[var(--text-ink)] tabular-nums">
            {label}
          </span>
          <span className="text-[11.5px] text-[var(--text-muted)]">
            {hasPrompt ? "Ready to generate" : "Describe your image on the left"}
          </span>
        </div>
      </div>

      <dl className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[12px] text-[var(--text-muted)]">
        <div className="flex items-center gap-1.5">
          <dt className="text-[var(--text-ink-dim)]">Ratio</dt>
          <dd className="font-mono font-medium text-[var(--text-ink)] tabular-nums">{label}</dd>
        </div>
        {typeLabel ? (
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--text-ink-dim)]">Type</dt>
            <dd className="font-medium text-[var(--text-ink)]">{typeLabel}</dd>
          </div>
        ) : null}
        {styleLabel ? (
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--text-ink-dim)]">Style</dt>
            <dd className="font-medium text-[var(--text-ink)]">{styleLabel}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

/** The three steps, in the order the provider actually reports them. */
const STEPS = [
  { phase: "submitting", label: "Preparing frame & prompt" },
  { phase: "generating", label: "Composing image" },
  { phase: "fetching", label: "Finalizing result" },
] as const;

function stageIndex(phase: ImageStage["phase"]): number {
  return STEPS.findIndex((step) => step.phase === phase);
}

/**
 * Animated generation stage that frames the exact requested aspect ratio,
 * runs a smooth CSS shimmer + aura + scan sweep, and ticks real elapsed time
 * while reporting the provider's actual stage transitions (never a fake %).
 */
function GeneratingPanel({
  stage,
  size,
  style,
  imageType,
}: {
  stage: ImageStage | null;
  size: unknown;
  style: unknown;
  imageType?: unknown;
}) {
  const active = stage ? stageIndex(stage.phase) : 0;
  const polls = stage && "polls" in stage ? stage.polls : null;
  const [liveElapsedMs, setLiveElapsedMs] = React.useState(0);
  const startedAtRef = React.useRef<number>(0);

  React.useEffect(() => {
    startedAtRef.current = Date.now();
    setLiveElapsedMs(0);
    const id = window.setInterval(() => {
      setLiveElapsedMs(Date.now() - startedAtRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  const reportedElapsedMs = stage && "elapsedMs" in stage ? stage.elapsedMs : 0;
  const elapsedSeconds = (Math.max(liveElapsedMs, reportedElapsedMs) / 1000).toFixed(1);
  const { ratio, label, boxWidth } = resolveCanvasMetrics(size);
  const styleLabel = formatSlugLabel(style);
  const typeLabel = formatSlugLabel(imageType);

  return (
    <div
      className="flex flex-col items-center gap-4 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 sm:p-8"
      aria-live="polite"
    >
      <div
        className={`relative w-full ${boxWidth} overflow-hidden rounded-xl border border-brand-500/40 bg-[var(--surface-card-2)] transition-all duration-300`}
        style={{ aspectRatio: String(ratio) }}
      >
        {/* Ambient breathing aura */}
        <div
          aria-hidden="true"
          className="ai-prepare-aura absolute -inset-6 rounded-full bg-[radial-gradient(circle_at_center,rgba(255,59,48,0.22),transparent_68%)]"
        />
        {/* Diagonal light shimmer sweep */}
        <div
          aria-hidden="true"
          className="ai-prepare-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/15 to-transparent"
        />
        {/* Subtle horizontal scan pass */}
        <div
          aria-hidden="true"
          className="ai-prepare-scan pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-transparent via-brand-500/20 to-transparent"
        />
        {/* Corner registration marks */}
        <span aria-hidden="true" className="absolute left-2.5 top-2.5 size-3.5 rounded-tl-sm border-l-2 border-t-2 border-brand-500" />
        <span aria-hidden="true" className="absolute right-2.5 top-2.5 size-3.5 rounded-tr-sm border-r-2 border-t-2 border-brand-500" />
        <span aria-hidden="true" className="absolute bottom-2.5 left-2.5 size-3.5 rounded-bl-sm border-b-2 border-l-2 border-brand-500" />
        <span aria-hidden="true" className="absolute bottom-2.5 right-2.5 size-3.5 rounded-br-sm border-b-2 border-r-2 border-brand-500" />

        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
          <div className="grid size-10 place-items-center rounded-xl border border-brand-500/30 bg-[var(--surface-card)]/80 text-brand-500 backdrop-blur-sm">
            <Sparkles className="size-4 animate-pulse" aria-hidden="true" />
          </div>
          <p className="text-[13px] font-medium text-[var(--text-ink)]">
            {stage?.phase === "fetching"
              ? "Revealing your image…"
              : stage?.phase === "generating"
                ? "Drawing scene details…"
                : "Preparing canvas…"}
          </p>
          <span className="font-mono text-[11.5px] text-[var(--text-muted)] tabular-nums">
            {elapsedSeconds}s · {label}
          </span>
        </div>
      </div>

      {/* Live prepared recipe summary */}
      <dl className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12px] text-[var(--text-muted)]">
        <div className="flex items-center gap-1.5">
          <dt className="text-[var(--text-ink-dim)]">Ratio</dt>
          <dd className="font-mono font-medium text-[var(--text-ink)] tabular-nums">{label}</dd>
        </div>
        {typeLabel ? (
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--text-ink-dim)]">Type</dt>
            <dd className="font-medium text-[var(--text-ink)]">{typeLabel}</dd>
          </div>
        ) : null}
        {styleLabel ? (
          <div className="flex items-center gap-1.5">
            <dt className="text-[var(--text-ink-dim)]">Style</dt>
            <dd className="font-medium text-[var(--text-ink)]">{styleLabel}</dd>
          </div>
        ) : null}
      </dl>

      <ol className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5">
        {STEPS.map((step, index) => {
          const done = index < active;
          const current = index === active;
          return (
            <li key={step.phase} className="flex items-center gap-2">
              <span
                className={`flex items-center gap-1.5 text-[12px] transition-colors ${
                  current
                    ? "font-medium text-[var(--text-ink)]"
                    : done
                      ? "text-emerald-500"
                      : "text-[var(--text-muted)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`grid size-4 place-items-center rounded-full border text-[9px] transition-colors ${
                    current
                      ? "border-brand-500 bg-brand-500/20 text-brand-500"
                      : done
                        ? "border-emerald-500 bg-emerald-500/15 text-emerald-500"
                        : "border-[var(--surface-line)]"
                  }`}
                >
                  {done ? <Check className="size-2.5" strokeWidth={3} /> : index + 1}
                </span>
                {step.label}
              </span>
              {index < STEPS.length - 1 ? (
                <span aria-hidden="true" className="text-[var(--text-muted)]">
                  ·
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      <p className="text-center text-[11.5px] leading-relaxed text-[var(--text-muted)] tabular-nums">
        {elapsedSeconds}s elapsed
        {polls !== null ? ` · attempt ${polls}` : ""} · real elapsed time (no estimated %)
      </p>
    </div>
  );
}

function errorHeadline(code: AiErrorCode | null): string {
  switch (code) {
    case "quota_exceeded":
      return "Monthly AI allowance reached";
    case "billing":
      return "Paid API key required";
    case "unauthorized":
      return "Sign in required";
    case "auth":
      return "API key could not be verified";
    case "rate_limited":
      return "AI service is temporarily busy";
    case "content_filtered":
      return "Request blocked by safety filter";
    case "bad_request":
      return "Could not run with these settings";
    case "timeout":
      return "The request took too long";
    case "not_configured":
      return "AI provider not configured";
    default:
      return "The model could not be reached";
  }
}
