"use client";

import * as React from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileDown,
  HardDrive,
  ImageDown,
  ImageIcon,
  Loader2,
  Mail,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
  UploadCloud,
  X,
} from "lucide-react";
import type { Tool } from "@/lib/tools/types";
import {
  OUTPUT_FORMATS,
  formatForMime,
  probeEncoders,
  reencode,
  supportedOutputTypes,
  type OutputFormat,
  type OutputMime,
} from "@/lib/tools/engines/image";
import {
  baseName,
  buildAccept,
  downloadBlob,
  downloadZipBatch,
  getExtension,
  sanitizeFilename,
  validateFiles,
  withExtension,
} from "@/lib/utils/files";
import { clamp, formatBytes, percentSaved } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { SITE } from "@/lib/site";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleDrivePickerDialog } from "@/components/drive/GoogleDrivePickerDialog";
import { GmailSendDialog, type GmailSendDraft } from "@/components/gmail/GmailSendDialog";
import { ToolShell } from "@/components/tools/ToolShell";
import { BeforeAfter } from "@/components/tools/BeforeAfter";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ImagePreview } from "@/components/tools/FilePreview";
import { ToolPresetsBar } from "@/components/tools/ToolPresetsBar";
import { Notice, ToolEmptyState } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Slider } from "@/components/ui/form";
import { recordJob } from "@/components/user/recordJob";

const TOOL = {
  id: "image-compressor",
  category: "image",
  processing: "local",
} as const satisfies Pick<Tool, "id" | "category" | "processing">;

const MAX_FILES = 20;
const CONCURRENCY = 2;
const MB = 1024 * 1024;
const MAX_SIZE_LABEL =
  SITE.limits.image >= 1024 * MB
    ? `${Math.round(SITE.limits.image / (1024 * MB))} GB`
    : `${Math.round(SITE.limits.image / MB)} MB`;

const JPEG = OUTPUT_FORMATS[0];
const PNG = OUTPUT_FORMATS[1];
const WEBP = OUTPUT_FORMATS[2];

type TargetChoice = "auto" | "webp" | "jpeg" | "png";
type QueueFilter = "all" | "saved" | "larger" | "error";

const TARGET_BY_CHOICE: Record<Exclude<TargetChoice, "auto">, OutputFormat> = {
  webp: WEBP,
  jpeg: JPEG,
  png: PNG,
};

const CHOICES = [
  { value: "auto", label: "Auto" },
  { value: "webp", label: "WebP" },
  { value: "jpeg", label: "JPEG" },
  { value: "png", label: "PNG" },
] as const;

interface CompressorPreset {
  choice: TargetChoice;
  quality: number;
}

const COMPRESSOR_PRESETS = [
  { id: "web-webp", label: "Web WebP · 75%", values: { choice: "webp", quality: 75 } },
  { id: "hi-res", label: "High Quality · 88%", values: { choice: "auto", quality: 88 } },
  { id: "tiny-jpeg", label: "Small JPEG · 55%", values: { choice: "jpeg", quality: 55 } },
  { id: "lossless", label: "Lossless PNG", values: { choice: "png", quality: 100 } },
] as const;

interface BatchItem {
  id: string;
  file: File;
  signature: string;
  thumbUrl: string;
  status: "pending" | "compressing" | "done" | "error";
  outputBlob?: Blob;
  outputFilename?: string;
  targetLabel?: string;
  targetMime?: string;
  width?: number;
  height?: number;
  error?: string;
  encodedSettingsKey?: string;
}

interface EffectiveOutput {
  blob: Blob;
  filename: string;
  label: string;
  usedOriginal: boolean;
  isLarger: boolean;
  isSmaller: boolean;
  diffBytes: number;
  changePct: number;
}

function makeItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `img-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function fileSignature(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

function resolveTarget(
  choice: TargetChoice,
  file: File,
  encoders: Record<OutputMime, boolean>,
): OutputFormat {
  if (choice !== "auto") return TARGET_BY_CHOICE[choice];
  if (encoders["image/webp"]) return WEBP;
  return formatForMime(file.type) ?? PNG;
}

function makeSettingsKey(
  choice: TargetChoice,
  quality: number,
  encoders: Record<OutputMime, boolean>,
): string {
  const effectiveQuality = choice === "png" ? "lossless" : String(quality);
  return `${choice}:${effectiveQuality}:w${encoders["image/webp"] ? 1 : 0}`;
}

function resolveEffectiveOutput(
  item: BatchItem,
  keepOriginalIfLarger: boolean,
): EffectiveOutput | null {
  if (!item.outputBlob || !item.outputFilename) return null;

  const rawLarger = item.outputBlob.size > item.file.size;
  const usedOriginal = keepOriginalIfLarger && rawLarger;
  const blob = usedOriginal ? item.file : item.outputBlob;
  const filename = usedOriginal ? item.file.name : item.outputFilename;
  const label = usedOriginal ? "Original (kept)" : (item.targetLabel ?? "Compressed");
  const diffBytes = item.file.size - blob.size;
  const isLarger = blob.size > item.file.size;
  const isSmaller = blob.size < item.file.size;
  const changePct =
    item.file.size > 0
      ? isLarger
        ? ((blob.size - item.file.size) / item.file.size) * 100
        : percentSaved(item.file.size, blob.size)
      : 0;

  return {
    blob,
    filename,
    label,
    usedOriginal,
    isLarger,
    isSmaller,
    diffBytes,
    changePct,
  };
}

async function buildBatchZipFile(
  entries: { name: string; blob: Blob }[],
  zipName: string,
): Promise<File> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const used = new Set<string>();
  for (const entry of entries) {
    let name = sanitizeFilename(entry.name) || "image";
    if (used.has(name)) {
      const ext = getExtension(name);
      const stem = baseName(name);
      let n = 2;
      while (used.has(`${stem}-${n}${ext ? `.${ext}` : ""}`)) n += 1;
      name = `${stem}-${n}${ext ? `.${ext}` : ""}`;
    }
    used.add(name);
    zip.file(name, entry.blob);
  }
  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  const finalZipName = zipName.endsWith(".zip") ? zipName : `${zipName}.zip`;
  return new File([blob], sanitizeFilename(finalZipName) || "compressed-images.zip", {
    type: "application/zip",
  });
}

function hasDraggedFiles(event: React.DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

const IMAGE_ACCEPT = buildAccept("image");

export default function ImageCompressorWorkspace() {
  const { ensureWorkspaceAccess, authorizedFetch, user } = useAuth();

  const [items, setItems] = React.useState<BatchItem[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [quality, setQuality] = React.useState(75);
  const [choice, setChoice] = React.useState<TargetChoice>("auto");
  const [autoCompress, setAutoCompress] = React.useState(true);
  const [keepOriginalIfLarger, setKeepOriginalIfLarger] = React.useState(true);
  const [filter, setFilter] = React.useState<QueueFilter>("all");
  const [encoders, setEncoders] = React.useState<Record<OutputMime, boolean> | null>(null);

  const [isDraggingOver, setIsDraggingOver] = React.useState(false);
  const [driveOpen, setDriveOpen] = React.useState(false);
  const [zipping, setZipping] = React.useState(false);
  const [zipProgress, setZipProgress] = React.useState<number | null>(null);
  const [savingDrive, setSavingDrive] = React.useState(false);
  const [savedDriveLink, setSavedDriveLink] = React.useState<string | null>(null);
  const [gmailDraft, setGmailDraft] = React.useState<GmailSendDraft | null>(null);
  const [gmailPreparing, setGmailPreparing] = React.useState(false);
  const [isBatchRunning, setIsBatchRunning] = React.useState(false);
  const [failedThumbIds, setFailedThumbIds] = React.useState<Record<string, boolean>>({});

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const dragDepthRef = React.useRef(0);
  const runIdRef = React.useRef(0);
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReportedRef = React.useRef<string | null>(null);
  const itemsRef = React.useRef<BatchItem[]>([]);
  const createdUrlsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const resolvedEncoders = React.useMemo<Record<OutputMime, boolean>>(
    () => encoders ?? { "image/jpeg": true, "image/png": true, "image/webp": false },
    [encoders],
  );

  const settingsKey = React.useMemo(
    () => makeSettingsKey(choice, quality, resolvedEncoders),
    [choice, quality, resolvedEncoders],
  );

  // Probe real browser encoder support once on mount.
  React.useEffect(() => {
    let active = true;
    void probeEncoders().then((report) => {
      if (active) setEncoders(report);
    });
    return () => {
      active = false;
    };
  }, []);

  // Revoke any remaining object URLs on unmount.
  React.useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      runIdRef.current += 1;
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  // Reset global drag overlay if a drag finishes outside the drop target.
  React.useEffect(() => {
    const clearDrag = () => {
      dragDepthRef.current = 0;
      setIsDraggingOver(false);
    };
    window.addEventListener("drop", clearDrag);
    window.addEventListener("dragend", clearDrag);
    return () => {
      window.removeEventListener("drop", clearDrag);
      window.removeEventListener("dragend", clearDrag);
    };
  }, []);

  // Clear saved Drive link when the queue or compression settings change.
  React.useEffect(() => {
    setSavedDriveLink(null);
  }, [items.length, settingsKey, keepOriginalIfLarger]);

  const keepOriginalRef = React.useRef(keepOriginalIfLarger);
  React.useEffect(() => {
    keepOriginalRef.current = keepOriginalIfLarger;
  }, [keepOriginalIfLarger]);

  const activeRunSettingsRef = React.useRef<string | null>(null);
  const activeRunIdsRef = React.useRef<Set<string>>(new Set());

  const runBatch = React.useCallback(
    async (
      targetIds: string[] | null,
      activeChoice: TargetChoice,
      activeQuality: number,
      activeEncoders: Record<OutputMime, boolean>,
      logJob: boolean,
    ) => {
      const currentSettingsKey = makeSettingsKey(activeChoice, activeQuality, activeEncoders);
      const snapshot = itemsRef.current;
      const targets = snapshot.filter((item) => {
        if (targetIds && !targetIds.includes(item.id)) return false;
        if (targetIds) return true;
        return (
          (item.status !== "done" && item.status !== "error") ||
          item.encodedSettingsKey !== currentSettingsKey
        );
      });

      if (targets.length === 0) return;

      const runId = ++runIdRef.current;
      const targetIdSet = new Set(targets.map((t) => t.id));
      activeRunSettingsRef.current = currentSettingsKey;
      activeRunIdsRef.current = targetIdSet;
      setIsBatchRunning(true);

      setItems((prev) =>
        prev.map((item) =>
          targetIdSet.has(item.id)
            ? { ...item, status: "pending", error: undefined }
            : item,
        ),
      );

      let cursor = 0;
      let succeededCount = 0;
      let failedCount = 0;
      let firstError: string | null = null;

      const worker = async () => {
        while (cursor < targets.length) {
          if (runId !== runIdRef.current) return;
          const item = targets[cursor];
          cursor += 1;
          if (!item) continue;

          // Skip if user removed the file while queued.
          if (!itemsRef.current.some((current) => current.id === item.id)) continue;

          setItems((prev) =>
            prev.map((row) =>
              row.id === item.id ? { ...row, status: "compressing", error: undefined } : row,
            ),
          );

          const target = resolveTarget(activeChoice, item.file, activeEncoders);
          try {
            const encoded = await reencode(item.file, {
              type: target.mime,
              quality: target.lossy ? activeQuality / 100 : undefined,
              // Preserve PNG/WebP alpha transparency.
              background: null,
            });

            if (runId !== runIdRef.current) return;

            succeededCount += 1;
            const outputFilename = withExtension(item.file.name, target.ext);
            setItems((prev) =>
              prev.map((row) =>
                row.id === item.id
                  ? {
                      ...row,
                      status: "done",
                      outputBlob: encoded.blob,
                      outputFilename,
                      targetLabel: target.label,
                      targetMime: target.mime,
                      width: encoded.width,
                      height: encoded.height,
                      error: undefined,
                      encodedSettingsKey: currentSettingsKey,
                    }
                  : row,
              ),
            );
          } catch (caught) {
            if (runId !== runIdRef.current) return;
            failedCount += 1;
            const message =
              caught instanceof Error
                ? caught.message
                : "Could not compress this image in your browser.";
            if (!firstError) firstError = message;
            setItems((prev) =>
              prev.map((row) =>
                row.id === item.id
                  ? {
                      ...row,
                      status: "error",
                      error: message,
                      encodedSettingsKey: currentSettingsKey,
                    }
                  : row,
              ),
            );
          }
        }
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker());
      await Promise.all(workers);

      if (runId !== runIdRef.current) return;
      activeRunSettingsRef.current = null;
      activeRunIdsRef.current = new Set();
      setIsBatchRunning(false);

      if (logJob) {
        const currentItems = itemsRef.current;
        const doneItems = currentItems.filter((i) => i.status === "done" && i.outputBlob);
        const signature = `${currentSettingsKey}:${currentItems.map((i) => i.id).join(",")}`;
        if (doneItems.length > 0 && lastReportedRef.current !== signature) {
          lastReportedRef.current = signature;
          const totalIn = doneItems.reduce((sum, i) => sum + i.file.size, 0);
          const totalOut = doneItems.reduce((sum, i) => {
            if (!i.outputBlob) return sum + i.file.size;
            return sum + (keepOriginalRef.current ? Math.min(i.outputBlob.size, i.file.size) : i.outputBlob.size);
          }, 0);
          recordJob(TOOL, {
            status: "success",
            fileName: doneItems[0]?.outputFilename ?? doneItems[0]?.file.name,
            fileCount: doneItems.length,
            inputBytes: totalIn,
            outputBytes: totalOut,
          });
        } else if (failedCount > 0 && succeededCount === 0 && firstError) {
          recordJob(TOOL, {
            status: "error",
            fileName: targets[0]?.file.name,
            fileCount: targets.length,
            inputBytes: targets.reduce((sum, i) => sum + i.file.size, 0),
            errorMessage: firstError,
          });
        }
      }
    },
    [],
  );

  // Schedule auto-compression whenever settings change or newly added files arrive.
  const prevSettingsRef = React.useRef<string>(settingsKey);
  React.useEffect(() => {
    if (!autoCompress || items.length === 0 || encoders === null) return;

    const settingsChanged = prevSettingsRef.current !== settingsKey;
    prevSettingsRef.current = settingsKey;

    const sameRunActive = activeRunSettingsRef.current === settingsKey;
    const hasUnqueuedWork = items.some((item) => {
      if (item.encodedSettingsKey === settingsKey) return false;
      if (item.status === "error" && !settingsChanged) return false;
      if (sameRunActive && activeRunIdsRef.current.has(item.id)) return false;
      return true;
    });

    if (!hasUnqueuedWork) return;

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    const delay = settingsChanged ? 200 : 0;
    debounceTimerRef.current = setTimeout(() => {
      void runBatch(null, choice, quality, resolvedEncoders, true);
    }, delay);
  }, [autoCompress, choice, encoders, items, quality, resolvedEncoders, runBatch, settingsKey]);

  const addFiles = React.useCallback(
    (incoming: FileList | File[] | null) => {
      if (!incoming) return;
      const list = Array.from(incoming);
      if (list.length === 0) return;

      const { files: valid, errors } = validateFiles(list, {
        category: "image",
        maxBytes: SITE.limits.image,
      });

      const current = itemsRef.current;
      const existingSignatures = new Set(current.map((item) => item.signature));
      const slotsLeft = Math.max(0, MAX_FILES - current.length);

      let duplicateCount = 0;
      const unique: File[] = [];
      for (const file of valid) {
        const sig = fileSignature(file);
        if (existingSignatures.has(sig)) {
          duplicateCount += 1;
          continue;
        }
        existingSignatures.add(sig);
        unique.push(file);
      }

      const toAdd = unique.slice(0, slotsLeft);
      const overLimit = Math.max(0, unique.length - slotsLeft);

      if (toAdd.length > 0) {
        const nextItems: BatchItem[] = toAdd.map((file) => {
          const thumbUrl = URL.createObjectURL(file);
          createdUrlsRef.current.add(thumbUrl);
          return {
            id: makeItemId(),
            file,
            signature: fileSignature(file),
            thumbUrl,
            status: "pending",
          };
        });

        setItems((prev) => [...prev, ...nextItems]);
        setSelectedId((prev) => prev ?? nextItems[0]?.id ?? null);
        toast.fileAdded(toAdd.length, toAdd.length === 1 ? toAdd[0]?.name : undefined);
      }

      if (errors.length > 0 || overLimit > 0) {
        const count = errors.length + overLimit;
        toast.error(
          count === 1 ? "File rejected" : `${count} files rejected`,
          errors[0]?.message ?? `Up to ${MAX_FILES} images are allowed per batch.`,
        );
      } else if (duplicateCount > 0 && toAdd.length === 0) {
        toast.info(
          duplicateCount === 1
            ? "Skipped duplicate image"
            : `Skipped ${duplicateCount} duplicate images`,
        );
      } else if (duplicateCount > 0) {
        toast.info(
          `Skipped ${duplicateCount} ${duplicateCount === 1 ? "duplicate" : "duplicates"} already in queue`,
        );
      }
    },
    [],
  );

  const removeItem = React.useCallback((id: string) => {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.thumbUrl);
        createdUrlsRef.current.delete(target.thumbUrl);
      }
      const next = prev.filter((item) => item.id !== id);
      setSelectedId((currentSelected) => {
        if (currentSelected !== id) return currentSelected;
        return next[0]?.id ?? null;
      });
      return next;
    });
  }, []);

  const clearAll = React.useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    runIdRef.current += 1;
    activeRunSettingsRef.current = null;
    activeRunIdsRef.current = new Set();
    setIsBatchRunning(false);
    setItems((prev) => {
      for (const item of prev) {
        URL.revokeObjectURL(item.thumbUrl);
        createdUrlsRef.current.delete(item.thumbUrl);
      }
      return [];
    });
    setSelectedId(null);
    setFilter("all");
    setFailedThumbIds({});
    lastReportedRef.current = null;
  }, []);

  const resetAll = React.useCallback(() => {
    clearAll();
    setQuality(75);
    setChoice("auto");
    setKeepOriginalIfLarger(true);
    setAutoCompress(true);
  }, [clearAll]);

  const handleCompressNow = React.useCallback(() => {
    if (itemsRef.current.length === 0) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    lastReportedRef.current = null;
    const allIds = itemsRef.current.map((i) => i.id);
    void runBatch(allIds, choice, quality, resolvedEncoders, true);
  }, [choice, quality, resolvedEncoders, runBatch]);

  const handleRetryItem = React.useCallback(
    (id: string) => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      void runBatch([id], choice, quality, resolvedEncoders, false);
    },
    [choice, quality, resolvedEncoders, runBatch],
  );

  // Keyboard shortcut: Ctrl+Enter / Cmd+Enter triggers immediate compression.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || (!event.ctrlKey && !event.metaKey)) return;
      if (itemsRef.current.length === 0) return;
      event.preventDefault();
      handleCompressNow();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [handleCompressNow]);

  // Derived per-item effective outputs & live aggregate savings.
  const effectiveMap = React.useMemo(() => {
    const map = new Map<string, EffectiveOutput>();
    for (const item of items) {
      const effective = resolveEffectiveOutput(item, keepOriginalIfLarger);
      if (effective) map.set(item.id, effective);
    }
    return map;
  }, [items, keepOriginalIfLarger]);

  const stats = React.useMemo(() => {
    let totalInputBytes = 0;
    let processedInputBytes = 0;
    let processedOutputBytes = 0;
    let completedCount = 0;
    let freshCount = 0;
    let savedCount = 0;
    let largerCount = 0;
    let keptOriginalCount = 0;
    let errorCount = 0;

    for (const item of items) {
      totalInputBytes += item.file.size;
      if (item.status === "error") {
        errorCount += 1;
        continue;
      }
      const effective = effectiveMap.get(item.id);
      if (effective) {
        completedCount += 1;
        processedInputBytes += item.file.size;
        processedOutputBytes += effective.blob.size;
        if (item.encodedSettingsKey === settingsKey) freshCount += 1;
        if (effective.usedOriginal) {
          keptOriginalCount += 1;
        } else if (effective.isSmaller) {
          savedCount += 1;
        } else if (effective.isLarger) {
          largerCount += 1;
        }
      }
    }

    const netSavedBytes = processedInputBytes - processedOutputBytes;
    const netLarger = processedOutputBytes > processedInputBytes;
    const netChangePct =
      processedInputBytes > 0
        ? netLarger
          ? ((processedOutputBytes - processedInputBytes) / processedInputBytes) * 100
          : percentSaved(processedInputBytes, processedOutputBytes)
        : 0;
    const staleCount = Math.max(0, items.length - errorCount - freshCount);
    const progressPct =
      items.length > 0 ? clamp(((freshCount + errorCount) / items.length) * 100, 0, 100) : 0;

    return {
      totalInputBytes,
      processedInputBytes,
      processedOutputBytes,
      completedCount,
      freshCount,
      savedCount,
      largerCount,
      keptOriginalCount,
      errorCount,
      staleCount,
      netSavedBytes,
      netLarger,
      netChangePct,
      progressPct,
    };
  }, [effectiveMap, items, settingsKey]);

  const filteredItems = React.useMemo(() => {
    if (filter === "all") return items;
    return items.filter((item) => {
      if (filter === "error") return item.status === "error";
      const effective = effectiveMap.get(item.id);
      if (!effective) return false;
      if (filter === "saved") return effective.isSmaller && !effective.usedOriginal;
      if (filter === "larger") return effective.isLarger || effective.usedOriginal;
      return true;
    });
  }, [effectiveMap, filter, items]);

  const exportEntries = React.useMemo(() => {
    const entries: { name: string; blob: Blob }[] = [];
    for (const item of items) {
      const effective = effectiveMap.get(item.id);
      if (effective) {
        entries.push({ name: effective.filename, blob: effective.blob });
      }
    }
    return entries;
  }, [effectiveMap, items]);

  const activeIndex = React.useMemo(() => {
    if (items.length === 0) return -1;
    const found = items.findIndex((item) => item.id === selectedId);
    return found >= 0 ? found : 0;
  }, [items, selectedId]);

  const activeItem = activeIndex >= 0 ? (items[activeIndex] ?? null) : null;
  const activeEffective = activeItem ? (effectiveMap.get(activeItem.id) ?? null) : null;

  const stepSelection = React.useCallback(
    (delta: number) => {
      if (items.length <= 1) return;
      const nextIndex = (activeIndex + delta + items.length) % items.length;
      const nextItem = items[nextIndex];
      if (nextItem) setSelectedId(nextItem.id);
    },
    [activeIndex, items],
  );

  // Batch export handlers (ZIP, Drive, Gmail).
  const handleDownloadZip = async () => {
    if (exportEntries.length === 0 || zipping) return;
    setZipping(true);
    setZipProgress(0);
    try {
      await downloadZipBatch(exportEntries, "compressed-images", (pct) => setZipProgress(pct));
      toast.downloadReady(
        exportEntries.length === 1 ? exportEntries[0].name : "compressed-images.zip",
      );
    } catch (error) {
      toast.error("Couldn't build the ZIP", (error as Error).message);
    } finally {
      setZipping(false);
      setZipProgress(null);
    }
  };

  const handleSaveZipToDrive = async () => {
    if (exportEntries.length === 0 || savingDrive) return;
    setSavingDrive(true);
    try {
      const token = await ensureWorkspaceAccess();
      if (!token) {
        toast.info("Connect Google to upload outputs to Google Drive.");
        return;
      }
      const batchFile =
        exportEntries.length === 1 && exportEntries[0]
          ? new File([exportEntries[0].blob], sanitizeFilename(exportEntries[0].name) || "image", {
              type: exportEntries[0].blob.type || "application/octet-stream",
            })
          : await buildBatchZipFile(exportEntries, "compressed-images");

      const formData = new FormData();
      formData.append("file", batchFile);
      const res = await authorizedFetch("/api/drive", {
        method: "POST",
        body: formData,
        headers: { Authorization: `Bearer ${token}` },
        invalidateOnForbidden: true,
        serviceLabel: "Google Drive",
      });
      const data = (await res.json().catch(() => null)) as {
        file?: { name?: string; webViewLink?: string };
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error("Drive upload failed", data?.error ?? "Could not upload to Google Drive.");
        return;
      }
      setSavedDriveLink(data?.file?.webViewLink ?? null);
      toast.success("Saved to Google Drive", `${data?.file?.name ?? batchFile.name} is in My Drive.`);
    } catch {
      toast.error("Drive upload failed", "Could not upload batch output to Google Drive.");
    } finally {
      setSavingDrive(false);
    }
  };

  const handleEmailBatch = async () => {
    if (exportEntries.length === 0 || gmailPreparing) return;
    setGmailPreparing(true);
    try {
      const batchFile =
        exportEntries.length === 1 && exportEntries[0]
          ? new File([exportEntries[0].blob], sanitizeFilename(exportEntries[0].name) || "image", {
              type: exportEntries[0].blob.type || "application/octet-stream",
            })
          : await buildBatchZipFile(exportEntries, "compressed-images");

      setGmailDraft({
        to: user?.email ?? "",
        subject: `Shared from Balu Tools: ${batchFile.name}`,
        body: `Attached ${exportEntries.length === 1 ? batchFile.name : `${exportEntries.length} compressed images (${batchFile.name})`} optimized with Balu Tools.`,
        files: [batchFile],
        heading: "Send compressed batch via Gmail",
        description: `Attach ${batchFile.name} and send from your Gmail account.`,
      });
    } catch {
      toast.error("Could not prepare attachment", "Try downloading the ZIP instead.");
    } finally {
      setGmailPreparing(false);
    }
  };

  // Whole-workspace drag handlers.
  const handleWorkspaceDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingOver(true);
  };

  const handleWorkspaceDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleWorkspaceDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDraggingOver(false);
    }
  };

  const handleWorkspaceDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingOver(false);
    addFiles(event.dataTransfer.files);
  };

  const unsupportedEncoders =
    encoders !== null && supportedOutputTypes().length < OUTPUT_FORMATS.length;
  const slotsRemaining = Math.max(0, MAX_FILES - items.length);
  const needsManualRun =
    !autoCompress &&
    items.some(
      (item) =>
        item.status === "pending" ||
        (item.status === "done" && item.encodedSettingsKey !== settingsKey),
    );
  const largerOrKeptCount = stats.largerCount + stats.keptOriginalCount;

  return (
    <ToolShell className="relative overflow-hidden">
      <div
        onDragEnter={handleWorkspaceDragEnter}
        onDragOver={handleWorkspaceDragOver}
        onDragLeave={handleWorkspaceDragLeave}
        onDrop={handleWorkspaceDrop}
        className="relative flex flex-col gap-5"
      >
        {/* Hidden shared file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          className="sr-only"
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }}
        />

        {/* Whole-workspace drag-and-drop overlay */}
        {isDraggingOver ? (
          <div
            aria-hidden="true"
            className="animate-dropzone-pop pointer-events-none absolute -inset-2 z-30 flex flex-col items-center justify-center gap-3 rounded-[14px] border-2 border-dashed border-brand-500 bg-[var(--surface-card)]/92 px-6 text-center backdrop-blur-[2px] ring-4 ring-brand-500/15 motion-reduce:animate-none"
          >
            <span className="animate-dropzone-icon grid size-14 place-items-center rounded-2xl border border-brand-500/40 bg-brand-500/15 text-brand-500 shadow-sm motion-reduce:animate-none">
              <UploadCloud className="size-7" />
            </span>
            <p className="text-base font-semibold text-[var(--text-ink)]">
              {items.length === 0 ? "Drop images to compress" : "Drop images to add to batch"}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {slotsRemaining > 0
                ? `${slotsRemaining} of ${MAX_FILES} batch slots open · live savings calculate automatically`
                : `Batch limit reached (${MAX_FILES} images max)`}
            </p>
          </div>
        ) : null}

        {/* Live Batch Savings Strip */}
        {items.length > 0 ? (
          <div
            aria-live="polite"
            className="relative overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]"
          >
            <dl className="grid grid-cols-2 divide-y divide-[var(--surface-line)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3">
                <dt className="text-[11px] font-medium text-[var(--text-muted)]">Original total</dt>
                <dd className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-ink)]">
                  {formatBytes(stats.totalInputBytes)}
                </dd>
                <p className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {items.length} {items.length === 1 ? "image" : "images"}
                  {stats.completedCount < items.length
                    ? ` · ${stats.completedCount} measured`
                    : ""}
                </p>
              </div>

              <div className="px-4 py-3">
                <dt className="text-[11px] font-medium text-[var(--text-muted)]">
                  Compressed total
                </dt>
                <dd
                  className={cn(
                    "mt-0.5 font-mono text-base font-semibold tabular-nums",
                    stats.completedCount === 0
                      ? "text-[var(--text-muted)]"
                      : stats.netLarger
                        ? "text-amber-500"
                        : "text-emerald-500",
                  )}
                >
                  {stats.completedCount > 0
                    ? formatBytes(stats.processedOutputBytes)
                    : "Calculating…"}
                </dd>
                <p className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {isBatchRunning
                    ? `Updating ${stats.freshCount} / ${items.length - stats.errorCount}`
                    : needsManualRun
                      ? "Settings changed · ready to re-run"
                      : stats.keptOriginalCount > 0
                        ? `${stats.keptOriginalCount} kept original`
                        : "All processed locally"}
                </p>
              </div>

              <div className="px-4 py-3">
                <dt className="text-[11px] font-medium text-[var(--text-muted)]">
                  {stats.netLarger ? "Size increase" : "Total saved"}
                </dt>
                <dd
                  className={cn(
                    "mt-0.5 font-mono text-base font-semibold tabular-nums",
                    stats.completedCount === 0
                      ? "text-[var(--text-muted)]"
                      : stats.netLarger
                        ? "text-amber-500"
                        : stats.netSavedBytes > 0
                          ? "text-emerald-500"
                          : "text-[var(--text-ink)]",
                  )}
                >
                  {stats.completedCount > 0
                    ? `${stats.netLarger ? "+" : stats.netSavedBytes > 0 ? "−" : ""}${stats.netChangePct.toFixed(1)}%`
                    : "—"}
                </dd>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  {stats.completedCount === 0
                    ? "Waiting for first file"
                    : stats.netLarger
                      ? "Larger than original"
                      : stats.netSavedBytes > 0
                        ? "Smaller than original"
                        : "Same size as original"}
                </p>
              </div>

              <div className="px-4 py-3">
                <dt className="text-[11px] font-medium text-[var(--text-muted)]">
                  Byte difference
                </dt>
                <dd
                  className={cn(
                    "mt-0.5 font-mono text-base font-semibold tabular-nums",
                    stats.completedCount === 0
                      ? "text-[var(--text-muted)]"
                      : stats.netLarger
                        ? "text-amber-500"
                        : stats.netSavedBytes > 0
                          ? "text-emerald-500"
                          : "text-[var(--text-ink)]",
                  )}
                >
                  {stats.completedCount > 0
                    ? `${stats.netLarger ? "+" : stats.netSavedBytes > 0 ? "−" : ""}${formatBytes(Math.abs(stats.netSavedBytes))}`
                    : "—"}
                </dd>
                <p className="mt-0.5 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {stats.errorCount > 0
                    ? `${stats.errorCount} failed`
                    : `${stats.savedCount} smaller`}
                  {stats.largerCount > 0 ? ` · ${stats.largerCount} larger` : ""}
                </p>
              </div>
            </dl>

            {/* Thin compositor-only progress bar along bottom edge */}
            <div className="h-0.5 w-full bg-[var(--surface-line)]" aria-hidden="true">
              <div
                className={cn(
                  "h-full w-full origin-left transition-transform duration-200 ease-[var(--ease-out-soft)]",
                  isBatchRunning
                    ? "bg-brand-500"
                    : stats.netLarger
                      ? "bg-amber-500"
                      : "bg-emerald-500",
                )}
                style={{ transform: `scaleX(${stats.progressPct / 100})` }}
              />
            </div>
          </div>
        ) : null}

        {/* Main 2-column workspace */}
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
          {/* LEFT COLUMN: Dropzone / Queue + Settings */}
          <div className="flex min-w-0 flex-col gap-4">
            {items.length === 0 ? (
              <div className="flex flex-col gap-3">
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Upload images to compress"
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={cn(
                    "group flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[14px] border-2 border-dashed px-6 py-12 text-center will-change-transform",
                    "transition-[border-color,background-color,box-shadow,transform] duration-300 ease-[var(--ease-spring)]",
                    "motion-reduce:transition-none motion-reduce:transform-none",
                    isDraggingOver
                      ? "scale-[1.02] border-brand-500 bg-brand-500/[0.08] ring-4 ring-brand-500/15"
                      : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] hover:border-brand-500/55 hover:bg-[var(--surface-card)] hover:shadow-[var(--shadow-panel-hover)] active:scale-[0.985]",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-12 place-items-center rounded-xl border will-change-transform",
                      "transition-[transform,border-color,background-color,color,box-shadow] duration-300 ease-[var(--ease-spring)]",
                      "motion-reduce:transition-none motion-reduce:transform-none",
                      isDraggingOver
                        ? "-translate-y-1.5 scale-110 border-brand-500/50 bg-brand-500/15 text-brand-500"
                        : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] group-hover:-translate-y-1 group-hover:scale-105 group-hover:border-brand-500/40 group-hover:text-brand-500 group-active:scale-95",
                    )}
                  >
                    <UploadCloud className="size-5" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-[15px] font-medium text-[var(--text-ink)]">
                      Drop images here to compress in batch
                    </p>
                    <p className="text-[13px] text-[var(--text-muted)]">
                      or <span className="font-medium text-brand-500">browse from your device</span>
                    </p>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    JPG, PNG, WebP, GIF, BMP, AVIF · up to {MAX_FILES} images · max {MAX_SIZE_LABEL}{" "}
                    each
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3.5 py-2">
                  <span className="text-[12px] text-[var(--text-muted)]">
                    Need images from cloud storage?
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setDriveOpen(true)}
                  >
                    <HardDrive className="size-3.5 text-brand-500" aria-hidden="true" />
                    Import from Google Drive
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {/* Compact toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={slotsRemaining === 0}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span className="whitespace-nowrap">
                        {slotsRemaining === 0 ? "Batch full" : "Add images"}
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={slotsRemaining === 0}
                      onClick={() => setDriveOpen(true)}
                    >
                      <HardDrive className="size-3.5 text-brand-500" aria-hidden="true" />
                      <span className="whitespace-nowrap">From Drive</span>
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
                      Drop more anywhere
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={clearAll}>
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span className="whitespace-nowrap">Clear all</span>
                    </Button>
                  </div>
                </div>

                {/* Filter tabs when batch has multiple files */}
                {items.length > 1 ? (
                  <div
                    role="tablist"
                    aria-label="Filter batch queue"
                    className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--surface-card-2)] p-1"
                  >
                    {(
                      [
                        { key: "all", label: `All (${items.length})` },
                        { key: "saved", label: `Smaller (${stats.savedCount})` },
                        ...(largerOrKeptCount > 0
                          ? [{ key: "larger" as const, label: `Larger / Kept (${largerOrKeptCount})` }]
                          : []),
                        ...(stats.errorCount > 0
                          ? [{ key: "error" as const, label: `Errors (${stats.errorCount})` }]
                          : []),
                      ] as Array<{ key: QueueFilter; label: string }>
                    ).map((tab) => {
                      const active = filter === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setFilter(tab.key)}
                          className={cn(
                            "whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors duration-150",
                            active
                              ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-xs"
                              : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                          )}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {/* Batch queue rows */}
                {filteredItems.length === 0 ? (
                  <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                    No images match this filter.{" "}
                    <button
                      type="button"
                      onClick={() => setFilter("all")}
                      className="font-medium text-brand-500 hover:underline"
                    >
                      Show all
                    </button>
                  </div>
                ) : (
                  <ul
                    aria-label="Image batch queue"
                    className="flex max-h-[420px] flex-col gap-1.5 overflow-y-auto pr-0.5"
                  >
                    {filteredItems.map((item) => {
                      const effective = effectiveMap.get(item.id);
                      const isSelected = activeItem?.id === item.id;
                      const isStale =
                        item.status === "done" && item.encodedSettingsKey !== settingsKey;
                      const isWorking = item.status === "compressing";
                      const barRatio = effective
                        ? clamp(effective.blob.size / Math.max(1, item.file.size), 0.04, 1)
                        : 1;

                      return (
                        <li
                          key={item.id}
                          className={cn(
                            "group flex items-center gap-3 rounded-xl border px-2.5 py-2 transition-[border-color,background-color] duration-150",
                            isSelected
                              ? "border-brand-500/60 bg-brand-500/[0.05]"
                              : "border-[var(--surface-line)] bg-[var(--surface-card-2)] hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card)]",
                          )}
                        >
                          {/* Clickable preview + meta area */}
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setSelectedId(item.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                          >
                            {/* Thumbnail */}
                            <div className="checkerboard relative size-11 shrink-0 overflow-hidden rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)]">
                              {failedThumbIds[item.id] ? (
                                <span className="grid size-full place-items-center text-[var(--text-muted)]">
                                  <ImageIcon className="size-4" aria-hidden="true" />
                                </span>
                              ) : (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={item.thumbUrl}
                                  alt={item.file.name}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedThumbIds((prev) => ({ ...prev, [item.id]: true }))
                                  }
                                  className="size-full object-cover"
                                />
                              )}
                              {isWorking ? (
                                <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
                                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                                </span>
                              ) : null}
                            </div>

                            {/* Text & live savings bar */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="min-w-0 truncate text-[13px] font-medium text-[var(--text-ink)]"
                                  title={item.file.name}
                                >
                                  {item.file.name}
                                </span>

                                <span
                                  className={cn(
                                    "shrink-0 whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums",
                                    item.status === "error"
                                      ? "text-brand-500"
                                      : isWorking
                                        ? "text-[var(--text-muted)]"
                                        : !effective
                                          ? "text-[var(--text-muted)]"
                                          : effective.usedOriginal
                                            ? "text-[var(--text-muted)]"
                                            : effective.isLarger
                                              ? "text-amber-500"
                                              : effective.isSmaller
                                                ? "text-emerald-500"
                                                : "text-[var(--text-muted)]",
                                  )}
                                >
                                  {item.status === "error"
                                    ? "Error"
                                    : isWorking
                                      ? "Compressing…"
                                      : !effective
                                        ? "Queued"
                                        : effective.usedOriginal
                                          ? "Kept orig."
                                          : effective.isLarger
                                            ? `+${effective.changePct.toFixed(1)}%`
                                            : effective.isSmaller
                                              ? `−${effective.changePct.toFixed(1)}%`
                                              : "0.0%"}
                                </span>
                              </div>

                              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[var(--text-muted)]">
                                <span className="font-mono tabular-nums">
                                  {formatBytes(item.file.size)}
                                </span>
                                {effective ? (
                                  <>
                                    <span aria-hidden="true">→</span>
                                    <span className="font-mono tabular-nums text-[var(--text-ink)]">
                                      {formatBytes(effective.blob.size)}
                                    </span>
                                  </>
                                ) : null}
                                {item.width && item.height ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {item.width}×{item.height}
                                    </span>
                                  </>
                                ) : null}
                                {effective ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{effective.label}</span>
                                  </>
                                ) : null}
                                {isStale && !isWorking ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-amber-500">Outdated</span>
                                  </>
                                ) : null}
                              </p>

                              {/* Proportional size savings rail */}
                              {item.status !== "error" ? (
                                <div
                                  className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-line)]"
                                  aria-hidden="true"
                                >
                                  <div
                                    className={cn(
                                      "h-full w-full origin-left rounded-full transition-transform duration-200 ease-[var(--ease-out-soft)]",
                                      !effective
                                        ? "bg-[var(--surface-line-strong)]"
                                        : effective.usedOriginal
                                          ? "bg-[var(--text-muted)]/60"
                                          : effective.isLarger
                                            ? "bg-amber-500"
                                            : "bg-emerald-500",
                                      isWorking && "opacity-55",
                                    )}
                                    style={{ transform: `scaleX(${barRatio})` }}
                                  />
                                </div>
                              ) : (
                                <p className="mt-1 truncate text-[11px] text-brand-500">
                                  {item.error}
                                </p>
                              )}
                            </div>
                          </button>

                          {/* Per-row action buttons */}
                          <div className="flex shrink-0 items-center gap-0.5">
                            {item.status === "error" ? (
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Retry ${item.file.name}`}
                                onClick={() => handleRetryItem(item.id)}
                              >
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                              </Button>
                            ) : effective ? (
                              <Button
                                type="button"
                                size="icon-sm"
                                variant="ghost"
                                aria-label={`Download ${effective.filename}`}
                                onClick={() => {
                                  downloadBlob(effective.blob, effective.filename);
                                  toast.downloadReady(effective.filename, effective.blob.size);
                                }}
                              >
                                <Download className="size-3.5" aria-hidden="true" />
                              </Button>
                            ) : null}

                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Remove ${item.file.name}`}
                              onClick={() => removeItem(item.id)}
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Compression Controls */}
            <div className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <ToolPresetsBar<CompressorPreset>
                toolId={TOOL.id}
                builtin={COMPRESSOR_PRESETS}
                currentValues={{ choice, quality }}
                onApply={(preset) => {
                  setChoice(preset.choice);
                  setQuality(preset.quality);
                }}
              />

              <Field
                label={`Quality — ${choice === "png" ? "Lossless" : `${quality}%`}`}
                hint={
                  choice === "png"
                    ? "PNG ignores quality because it is lossless. Pick WebP or JPEG to shrink file size."
                    : "Lower is smaller. Below 60 artefacts appear in smooth gradients; 72–85 is usually the sweet spot."
                }
              >
                {({ id, describedBy }) => (
                  <Slider
                    id={id}
                    aria-describedby={describedBy}
                    min={10}
                    max={100}
                    step={1}
                    value={quality}
                    disabled={choice === "png"}
                    formatValue={(v) => `${v}%`}
                    showBounds
                    onChange={(event) => setQuality(Number(event.target.value))}
                  />
                )}
              </Field>

              <fieldset className="flex flex-col gap-2">
                <legend className="text-[13px] font-medium text-[var(--text-ink)]">
                  Output format
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {CHOICES.map((option) => {
                    const unavailable =
                      option.value !== "auto" &&
                      encoders !== null &&
                      !encoders[TARGET_BY_CHOICE[option.value].mime];
                    const active = choice === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={active}
                        disabled={unavailable}
                        onClick={() => setChoice(option.value)}
                        title={unavailable ? "Not supported in this browser" : undefined}
                        className={cn(
                          "h-8 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium transition-colors duration-150",
                          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                          "disabled:cursor-not-allowed disabled:opacity-40",
                          active
                            ? "border-brand-500 bg-brand-500 text-white"
                            : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {choice === "auto"
                    ? resolvedEncoders["image/webp"]
                      ? "Auto writes WebP, usually the smallest format for photos and web graphics."
                      : "Auto keeps each file's own format because this browser cannot encode WebP."
                    : choice === "png"
                      ? "Lossless PNG re-encodes without quality loss and preserves full transparency."
                      : `${TARGET_BY_CHOICE[choice].label} is lossy — adjust the slider above to watch real savings update.`}
                </p>
              </fieldset>

              <div className="grid gap-3 border-t border-[var(--surface-line)] pt-3 sm:grid-cols-2">
                <Checkbox
                  label="Auto-compress live"
                  description="Calculate real savings as you drop files or slide quality."
                  checked={autoCompress}
                  onChange={(event) => setAutoCompress(event.target.checked)}
                />
                <Checkbox
                  label="Keep original if larger"
                  description="Use the smaller source file when re-encoding increases bytes."
                  checked={keepOriginalIfLarger}
                  onChange={(event) => setKeepOriginalIfLarger(event.target.checked)}
                />
              </div>

              {unsupportedEncoders ? (
                <Notice tone="warning" icon={<TriangleAlert className="size-4" />}>
                  This browser can only write{" "}
                  {supportedOutputTypes()
                    .map((item) => item.label)
                    .join(" and ")}
                  . Unavailable formats are disabled above.
                </Notice>
              ) : null}

              {/* Action row */}
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--surface-line)] pt-3">
                <Button
                  type="button"
                  variant="primary"
                  disabled={items.length === 0}
                  loading={isBatchRunning}
                  onClick={handleCompressNow}
                >
                  <ImageDown className="size-4" aria-hidden="true" />
                  <span className="whitespace-nowrap">
                    {items.length > 1 ? "Re-compress batch" : "Compress"}
                  </span>
                </Button>
                <Button type="button" variant="ghost" onClick={resetAll}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span className="whitespace-nowrap">Reset</span>
                </Button>
                <span className="ml-auto hidden text-[11px] text-[var(--text-muted)] sm:inline">
                  <kbd className="rounded border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-1 py-0.5 font-mono text-[10px]">
                    Ctrl + Enter
                  </kbd>
                </span>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Live Before/After Comparison & Export */}
          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24">
            {activeItem ? (
              <section
                aria-label="Active image comparison"
                className="flex flex-col gap-4"
              >
                {/* Selection header + stepper */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[var(--text-ink)]">
                      {activeItem.file.name}
                    </h3>
                    <p className="text-[11px] tabular-nums text-[var(--text-muted)]">
                      Image {activeIndex + 1} of {items.length}
                      {activeItem.width && activeItem.height
                        ? ` · ${activeItem.width} × ${activeItem.height}px`
                        : ""}
                    </p>
                  </div>

                  {items.length > 1 ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="secondary"
                        aria-label="Previous image"
                        onClick={() => stepSelection(-1)}
                      >
                        <ChevronLeft className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="secondary"
                        aria-label="Next image"
                        onClick={() => stepSelection(1)}
                      >
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {/* Comparison or current state */}
                {activeItem.status === "error" ? (
                  <Notice tone="brand" icon={<AlertCircle className="size-4" />}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>{activeItem.error ?? "This image could not be compressed."}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => handleRetryItem(activeItem.id)}
                      >
                        Retry
                      </Button>
                    </div>
                  </Notice>
                ) : activeEffective ? (
                  <>
                    <BeforeAfter
                      beforeBlob={activeItem.file}
                      afterBlob={activeEffective.blob}
                      beforeBytes={activeItem.file.size}
                      afterBytes={activeEffective.blob.size}
                      beforeWidth={activeItem.width}
                      beforeHeight={activeItem.height}
                      afterWidth={activeItem.width}
                      afterHeight={activeItem.height}
                      beforeLabel="Original"
                      afterLabel={
                        activeEffective.usedOriginal
                          ? "Original (kept)"
                          : `${activeEffective.label}${choice === "png" ? "" : ` ${quality}%`}`
                      }
                    />

                    {activeEffective.usedOriginal ? (
                      <Notice tone="info" icon={<TriangleAlert className="size-4" />}>
                        Re-encoding increased this file size, so the smaller original file is kept
                        for export. Try lowering quality or switching to WebP to shrink it further.
                      </Notice>
                    ) : activeEffective.isLarger ? (
                      <Notice tone="warning" icon={<TriangleAlert className="size-4" />}>
                        This output is{" "}
                        <span className="font-mono tabular-nums">
                          {formatBytes(activeEffective.blob.size - activeItem.file.size)}
                        </span>{" "}
                        larger than the original. Enable &ldquo;Keep original if larger&rdquo; or
                        lower quality to avoid bloating it.
                      </Notice>
                    ) : null}

                    <DownloadButton
                      blob={activeEffective.blob}
                      filename={activeEffective.filename}
                      label={items.length > 1 ? "Download this image" : "Download compressed image"}
                      caption={
                        activeEffective.usedOriginal
                          ? `${formatBytes(activeEffective.blob.size)} · original kept (smaller than re-encode)`
                          : activeEffective.isLarger
                            ? `${formatBytes(activeEffective.blob.size)} · +${formatBytes(Math.abs(activeEffective.diffBytes))} larger than original`
                            : `${formatBytes(activeEffective.blob.size)} · ${activeEffective.changePct.toFixed(1)}% smaller`
                      }
                    />
                  </>
                ) : (
                  <ImagePreview
                    src={activeItem.thumbUrl}
                    alt={activeItem.file.name}
                    caption={
                      <span>
                        {activeItem.status === "compressing"
                          ? "Compressing preview…"
                          : needsManualRun
                            ? "Ready to compress · click Compress or press Ctrl + Enter"
                            : "Queued for live compression…"}
                        {" · "}
                        <span className="font-mono tabular-nums">
                          {formatBytes(activeItem.file.size)}
                        </span>
                      </span>
                    }
                  />
                )}

                {/* Batch export bar (when 2+ files are queued) */}
                {items.length > 1 ? (
                  <div className="flex flex-col gap-2.5 border-t border-[var(--surface-line)] pt-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                        Batch export
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {exportEntries.length} / {items.length} ready ·{" "}
                        {formatBytes(stats.processedOutputBytes)}
                        {stats.netSavedBytes > 0
                          ? ` · saved ${formatBytes(stats.netSavedBytes)}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        disabled={exportEntries.length === 0 || zipping}
                        loading={zipping}
                        onClick={() => void handleDownloadZip()}
                      >
                        <FileDown className="size-4" aria-hidden="true" />
                        <span className="whitespace-nowrap">
                          Download all as ZIP ({exportEntries.length})
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={exportEntries.length === 0 || savingDrive}
                        loading={savingDrive}
                        onClick={() => void handleSaveZipToDrive()}
                      >
                        <HardDrive className="size-3.5 text-brand-500" aria-hidden="true" />
                        <span className="whitespace-nowrap">
                          {savedDriveLink ? "Saved" : "Save ZIP to Drive"}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={exportEntries.length === 0 || gmailPreparing}
                        loading={gmailPreparing}
                        onClick={() => void handleEmailBatch()}
                      >
                        <Mail className="size-3.5 text-brand-500" aria-hidden="true" />
                        <span className="whitespace-nowrap">Gmail</span>
                      </Button>

                      {savedDriveLink ? (
                        <a
                          href={savedDriveLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:underline"
                        >
                          Open in Drive
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>

                    {zipping ? (
                      <div
                        role="progressbar"
                        aria-valuenow={zipProgress ?? undefined}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Building ZIP archive"
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-line)]"
                      >
                        <div
                          className="h-full w-full origin-left rounded-full bg-brand-500 transition-transform duration-150"
                          style={{ transform: `scaleX(${(zipProgress ?? 0) / 100})` }}
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : (
              <div className="rounded-[14px] border border-[var(--surface-line)]">
                <ToolEmptyState
                  title="Live before & after comparison"
                  description="Drop one or up to 20 images. Each file compresses privately in your browser with real byte savings as you adjust quality or output format."
                  className="py-12"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <GoogleDrivePickerDialog
        open={driveOpen}
        mode="file"
        fileCategory="image"
        onClose={() => setDriveOpen(false)}
        onSelectBrowserFile={(file) => addFiles([file])}
      />

      <GmailSendDialog
        open={Boolean(gmailDraft)}
        draft={gmailDraft}
        onClose={() => setGmailDraft(null)}
      />
    </ToolShell>
  );
}
