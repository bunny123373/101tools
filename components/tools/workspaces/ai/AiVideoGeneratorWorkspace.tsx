"use client";

import * as React from "react";
import Link from "next/link";
import { Clapperboard, Film, Loader2, Sparkles, Video } from "lucide-react";
import type { Tool } from "@/lib/tools/types";
import { getTool } from "@/lib/tools/registry";
import { cn } from "@/lib/utils/cn";
import { formatBytes } from "@/lib/utils/format";
import { toast } from "@/lib/utils/toast";
import { ToolShell } from "@/components/tools/ToolShell";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolEmptyState, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Select, Slider, Textarea } from "@/components/ui/form";
import { recordJob } from "@/components/user/recordJob";
import { getOptionalAuthHeaders } from "./ai-client";
import { AiCheckingState, AiSetupState, useAiStatus } from "./useAiStatus";

const TOOL_ID = "ai-video-generator";

interface VideoModelOption {
  id: string;
  label: string;
  audio: boolean;
  pollenPerSecond: number;
  note: string;
}

const VIDEO_MODEL_OPTIONS: readonly VideoModelOption[] = [
  {
    id: "lightricks/ltx-2.5-fast",
    label: "LTX 2.5 Fast",
    audio: true,
    pollenPerSecond: 0.03,
    note: "Video + audio · fast default",
  },
  {
    id: "alibaba/wan-2.2-fast",
    label: "Wan 2.2 Fast",
    audio: false,
    pollenPerSecond: 0.01,
    note: "Lowest cost · video only",
  },
  {
    id: "prunaai/p-video",
    label: "P-Video",
    audio: false,
    pollenPerSecond: 0.02,
    note: "Balanced speed · video only",
  },
  {
    id: "heygen/heygen-video-1",
    label: "HeyGen Video 1",
    audio: true,
    pollenPerSecond: 0.02,
    note: "Video + audio · low cost",
  },
  {
    id: "lightricks/ltx-2.5-pro",
    label: "LTX 2.5 Pro",
    audio: true,
    pollenPerSecond: 0.12,
    note: "Video + audio · higher quality",
  },
];

const ASPECT_RATIOS = ["16:9", "9:16", "1:1"] as const;
type AspectRatio = (typeof ASPECT_RATIOS)[number];

const PROMPT_SUGGESTIONS = [
  "Slow aerial drone shot over misty pine mountains at sunrise, golden light",
  "Close-up of fresh espresso pouring into a ceramic cup, warm café bokeh",
  "Neon rain reflecting on a quiet Tokyo alleyway at night, smooth dolly forward",
];

interface GeneratedVideo {
  blob: Blob;
  url: string;
  filename: string;
  model: string;
  duration: number;
  aspectRatio: AspectRatio;
}

export default function AiVideoGeneratorWorkspace() {
  const status = useAiStatus();
  const tool = React.useMemo<Tool | undefined>(() => getTool(TOOL_ID), []);

  const [prompt, setPrompt] = React.useState("");
  const [model, setModel] = React.useState<string>(VIDEO_MODEL_OPTIONS[0].id);
  const [duration, setDuration] = React.useState<number>(4);
  const [aspectRatio, setAspectRatio] = React.useState<AspectRatio>("16:9");
  const [loading, setLoading] = React.useState(false);
  const [elapsedSec, setElapsedSec] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<GeneratedVideo | null>(null);

  const urlRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    return () => {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [loading]);

  const selectedModel =
    VIDEO_MODEL_OPTIONS.find((item) => item.id === model) ?? VIDEO_MODEL_OPTIONS[0];
  const estimatedPollen = selectedModel.pollenPerSecond * duration;

  const generate = React.useCallback(async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || loading) return;

    setLoading(true);
    setError(null);

    try {
      const headers = await getOptionalAuthHeaders({ "Content-Type": "application/json" });
      const response = await fetch("/api/ai/video", {
        method: "POST",
        headers,
        body: JSON.stringify({
          prompt: cleanPrompt,
          model,
          duration,
          aspectRatio,
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(
          payload?.error?.message ?? "Could not generate the video. Please try again.",
        );
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error("The video provider returned an empty clip.");
      }

      const resolvedModel = response.headers.get("x-ai-model") ?? `pollinations/${model}`;
      const ext = blob.type.includes("webm") ? "webm" : "mp4";
      const slug = cleanPrompt
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 36);
      const filename = `${slug || "ai-video"}-${duration}s.${ext}`;

      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
      }
      const url = URL.createObjectURL(blob);
      urlRef.current = url;

      setResult({
        blob,
        url,
        filename,
        model: resolvedModel,
        duration,
        aspectRatio,
      });

      if (tool) {
        recordJob(tool, {
          status: "success",
          fileName: filename,
          fileCount: 1,
          outputBytes: blob.size,
        });
      }
      toast.processingComplete("Video generated", `${formatBytes(blob.size)} ready to download.`);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Could not generate the video.";
      setError(message);
      if (tool) {
        recordJob(tool, {
          status: "error",
          errorMessage: message,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [aspectRatio, duration, loading, model, prompt, tool]);

  if (!tool) return null;

  if (status.state === "checking") {
    return (
      <ToolShell>
        <AiCheckingState />
      </ToolShell>
    );
  }

  if (status.state !== "ready" || !status.features.video) {
    return (
      <ToolShell>
        <div className="flex flex-col gap-4">
          <AiSetupState
            tool={tool}
            reason={
              status.state === "ready"
                ? "Add POLLINATIONS_API_KEY on the server to enable AI text-to-video generation (LTX 2.5 Fast, Wan 2.2 Fast, P-Video)."
                : status.reason
            }
          />
          <Notice tone="info" icon={<Clapperboard className="size-4" />}>
            Want a completely free video right now with no API key? Try{" "}
            <Link
              href="/tools/ai/ai-image-to-video"
              className="font-medium text-brand-500 hover:underline"
            >
              AI Image to Video
            </Link>{" "}
            — it animates any image locally in your browser.
          </Notice>
        </div>
      </ToolShell>
    );
  }

  return (
    <ToolShell>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {/* Controls column */}
        <div className="flex min-w-0 flex-col gap-4">
          <Field
            label="Video prompt"
            hint="Describe the subject, camera movement, lighting, and atmosphere."
          >
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                rows={4}
                maxLength={1000}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void generate();
                  }
                }}
                placeholder="Slow aerial drone shot over misty pine mountains at sunrise, soft golden light…"
              />
            )}
          </Field>

          <div className="flex flex-wrap gap-1.5">
            {PROMPT_SUGGESTIONS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setPrompt(sample)}
                className="max-w-full truncate rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]"
              >
                {sample}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <Field label="Model" hint={selectedModel.note}>
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  disabled={loading}
                >
                  {VIDEO_MODEL_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label} · {option.pollenPerSecond} Pollen/s
                      {option.audio ? " (audio)" : ""}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field
              label={`Duration — ${duration}s`}
              hint={`Estimated provider cost: ~${estimatedPollen.toFixed(2)} Pollen (${selectedModel.pollenPerSecond} Pollen/sec)`}
            >
              {({ id, describedBy }) => (
                <Slider
                  id={id}
                  aria-describedby={describedBy}
                  min={2}
                  max={8}
                  step={1}
                  value={duration}
                  disabled={loading}
                  formatValue={(v) => `${v}s`}
                  showBounds
                  onChange={(event) => setDuration(Number(event.target.value))}
                />
              )}
            </Field>

            <fieldset className="flex flex-col gap-2">
              <legend className="text-[13px] font-medium text-[var(--text-ink)]">
                Aspect ratio
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_RATIOS.map((ratio) => {
                  const active = aspectRatio === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={active}
                      disabled={loading}
                      onClick={() => setAspectRatio(ratio)}
                      className={cn(
                        "h-8 whitespace-nowrap rounded-lg border px-3 font-mono text-xs font-medium transition-colors duration-150",
                        active
                          ? "border-brand-500 bg-brand-500 text-white"
                          : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
                      )}
                    >
                      {ratio}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--surface-line)] pt-3">
              <Button
                type="button"
                variant="primary"
                disabled={prompt.trim().length < 3 || loading}
                loading={loading}
                onClick={() => void generate()}
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Video className="size-4" aria-hidden="true" />
                )}
                <span className="whitespace-nowrap">
                  {loading ? `Generating… ${elapsedSec}s` : "Generate video"}
                </span>
              </Button>
              <span className="ml-auto hidden font-mono text-[11px] tabular-nums text-[var(--text-muted)] sm:inline">
                ~{estimatedPollen.toFixed(2)} Pollen
              </span>
            </div>
          </div>

          {error ? <ToolError detail={error} onRetry={() => void generate()} /> : null}
        </div>

        {/* Output column */}
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24">
          {result ? (
            <section aria-label="Generated video" className="flex flex-col gap-4">
              <div className="overflow-hidden rounded-[14px] border border-[var(--surface-line)] bg-black">
                <video
                  key={result.url}
                  src={result.url}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="max-h-[460px] w-full object-contain"
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
                <span className="font-mono text-[var(--text-ink)]">{result.model}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{result.duration}s</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{result.aspectRatio}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatBytes(result.blob.size)}</span>
              </div>

              <DownloadButton
                blob={result.blob}
                filename={result.filename}
                label="Download video"
                caption={`${formatBytes(result.blob.size)} · ready to share`}
              />
            </section>
          ) : loading ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-6 py-12 text-center">
              <Loader2 className="size-7 animate-spin text-brand-500" aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--text-ink)]">
                Rendering with {selectedModel.label}…
              </p>
              <p className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                {elapsedSec}s elapsed · video clips typically take 15–60s
              </p>
            </div>
          ) : (
            <div className="rounded-[14px] border border-[var(--surface-line)]">
              <ToolEmptyState
                title="AI video preview"
                description="Write a scene prompt and pick LTX 2.5 Fast (with audio) or Wan 2.2 Fast to generate a downloadable MP4 clip right here."
                className="py-12"
              />
            </div>
          )}

          <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            {selectedModel.audio ? (
              <Sparkles className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />
            ) : (
              <Film className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            )}
            <span>
              Prefer zero API usage?{" "}
              <Link href="/tools/ai/ai-image-to-video" className="text-brand-500 hover:underline">
                Animate a still photo locally
              </Link>
              .
            </span>
          </p>
        </div>
      </div>
    </ToolShell>
  );
}
