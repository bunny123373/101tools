"use client";

import * as React from "react";
import { Crop, Info, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import {
  FileStage,
  ResultsPanel,
  WorkspaceColumns,
} from "@/components/tools/workspaces/shared/FileStage";
import { VideoPreview } from "@/components/tools/FilePreview";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ProgressBar, type ProcessingStage } from "@/components/tools/ProgressBar";
import { Notice, ToolEmptyState, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Segmented, Slider, Stat } from "@/components/ui/form";
import { useFiles, useObjectUrl } from "@/lib/hooks";
import { SITE } from "@/lib/site";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { recordJob } from "@/components/user/recordJob";
import { ACCEPTED_EXTENSIONS, isMobileBrowser, parseTimecode } from "@/lib/tools/engines/ffmpeg-mp3";
import {
  runShortsConvert,
  type ShortsMode,
  type ShortsResolution,
  type VideoQualityPreset,
  type VideoRunResult,
} from "@/lib/tools/engines/ffmpeg-edit";

const MODE_OPTIONS: ReadonlyArray<{ value: ShortsMode; label: string }> = [
  { value: "blur-fill", label: "Blur fill" },
  { value: "crop-center", label: "Center crop" },
  { value: "pad-solid", label: "Solid pad" },
];

const RES_OPTIONS: ReadonlyArray<{ value: ShortsResolution; label: string }> = [
  { value: "1080x1920", label: "1080×1920" },
  { value: "720x1280", label: "720×1280" },
];

const QUALITY_OPTIONS: ReadonlyArray<{ value: VideoQualityPreset; label: string }> = [
  { value: "high", label: "High" },
  { value: "balanced", label: "Balanced" },
  { value: "compact", label: "Compact" },
];

export default function VideoShortsConverterWorkspace() {
  const { files, add, remove, clear } = useFiles({
    category: "video",
    maxBytes: SITE.limits.video,
    extAllow: [...ACCEPTED_EXTENSIONS],
  });
  const source = files[0] ?? null;
  const sourceUrl = useObjectUrl(source);

  const [sourceDuration, setSourceDuration] = React.useState<number | undefined>(undefined);
  const [mode, setMode] = React.useState<ShortsMode>("blur-fill");
  const [resolution, setResolution] = React.useState<ShortsResolution>("1080x1920");
  React.useEffect(() => {
    if (isMobileBrowser()) setResolution("720x1280");
  }, []);
  const [blurStrength, setBlurStrength] = React.useState(20);
  const [padColor, setPadColor] = React.useState("#09090b");
  const [startText, setStartText] = React.useState("");
  const [endText, setEndText] = React.useState("");
  const [normalizeAudio, setNormalizeAudio] = React.useState(true);
  const [quality, setQuality] = React.useState<VideoQualityPreset>("balanced");

  const [stage, setStage] = React.useState<ProcessingStage | "idle">("idle");
  const [caption, setCaption] = React.useState("");
  const [percent, setPercent] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [errorDetail, setErrorDetail] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<VideoRunResult | null>(null);
  const resultUrl = useObjectUrl(result?.blob ?? null);

  const abortRef = React.useRef<AbortController | null>(null);
  const running = stage === "preparing" || stage === "processing" || stage === "finalizing";

  React.useEffect(() => {
    setResult(null);
    setError(null);
    setErrorDetail(null);
    setStage("idle");
    setPercent(null);
    setSourceDuration(undefined);
    if (!sourceUrl) return;
    const video = document.createElement("video");
    video.preload = "metadata";
    video.src = sourceUrl;
    const onLoaded = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setSourceDuration(video.duration);
      }
    };
    video.addEventListener("loadedmetadata", onLoaded);
    return () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.src = "";
    };
  }, [sourceUrl]);

  const parsedStart = parseTimecode(startText);
  const parsedEnd = parseTimecode(endText);
  const trimInvalid =
    (startText.trim() !== "" && parsedStart === undefined) ||
    (endText.trim() !== "" && parsedEnd === undefined) ||
    (parsedStart !== undefined && parsedEnd !== undefined && parsedEnd <= parsedStart);

  const handleConvert = React.useCallback(async () => {
    if (!source || running || trimInvalid) return;
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setErrorDetail(null);
    setResult(null);
    setStage("preparing");
    setPercent(null);
    setCaption("Starting FFmpeg...");

    try {
      const outcome = await runShortsConvert(
        source,
        {
          mode,
          resolution,
          blurStrength,
          padColor,
          startSec: parsedStart,
          endSec: parsedEnd,
          normalizeAudio,
          quality,
        },
        {
          signal: controller.signal,
          onPhase: (phase) => {
            if (phase === "loading") {
              setStage("preparing");
              setPercent(null);
              setCaption("Downloading FFmpeg core (~31 MB, cached after first run)...");
            } else if (phase === "converting") {
              setStage("processing");
              setCaption(`Reframing to ${resolution}...`);
            } else if (phase === "verifying") {
              setStage("finalizing");
              setPercent(99);
              setCaption("Verifying vertical MP4...");
            }
          },
          onProgress: (ratio) => setPercent(Math.round(ratio * 100)),
        },
      );

      setResult(outcome);
      setStage("complete");
      setPercent(100);
      setCaption("Vertical MP4 ready");
      recordJob(
        { id: "video-shorts-converter", category: "video", processing: "local" },
        {
          status: "success",
          fileName: source.name,
          outputName: outcome.filename,
          inputBytes: source.size,
          outputBytes: outcome.bytes,
        },
      );
    } catch (caught) {
      if (controller.signal.aborted) {
        setStage("idle");
        setPercent(null);
        return;
      }
      setStage("idle");
      setPercent(null);
      setError(caught instanceof Error ? caught.message : "Could not convert this clip to 9:16.");
      setErrorDetail(
        caught instanceof Error && typeof caught.cause === "string" ? caught.cause : null,
      );
    } finally {
      abortRef.current = null;
    }
  }, [
    source,
    running,
    trimInvalid,
    mode,
    resolution,
    blurStrength,
    padColor,
    parsedStart,
    parsedEnd,
    normalizeAudio,
    quality,
  ]);

  const handleReset = React.useCallback(() => {
    abortRef.current?.abort();
    setResult(null);
    setError(null);
    setErrorDetail(null);
    setStartText("");
    setEndText("");
    setStage("idle");
    setPercent(null);
    clear();
  }, [clear]);

  return (
    <ToolShell
      footer={
        <div className="flex flex-col gap-3">
          <PrivacyNote mode="local" />
          <Notice tone="info" icon={<Info className="size-3.5" />}>
            Choose 720×1280 for faster browser encoding on longer clips, or 1080×1920 for full vertical resolution. First run caches the ~31 MB FFmpeg core.
          </Notice>
        </div>
      }
    >
      <WorkspaceColumns
        left={
          <div className="flex flex-col gap-4">
            <FileStage
              files={files}
              onAdd={add}
              onRemove={remove}
              onClear={handleReset}
              category="video"
              maxBytes={SITE.limits.video}
              extAllow={[...ACCEPTED_EXTENSIONS]}
              dropzoneLabel="Drop a landscape video to convert to 9:16"
              dropzoneHint="YouTube Shorts, Instagram Reels, or TikTok format"
              lockWhileRunning
            />

            <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Framing mode">
                {() => (
                  <Segmented
                    label="Framing mode"
                    options={MODE_OPTIONS}
                    value={mode}
                    onChange={setMode}
                    disabled={running}
                  />
                )}
              </Field>

              {mode === "blur-fill" ? (
                <Field
                  label="Background blur"
                  action={<span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{blurStrength}px</span>}
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={6}
                      max={40}
                      step={2}
                      value={blurStrength}
                      showBounds
                      onChange={(e) => setBlurStrength(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
              ) : null}

              {mode === "pad-solid" ? (
                <Field label="Bar color">
                  {(ids) => (
                    <div className="flex items-center gap-3">
                      <input
                        id={ids.id}
                        type="color"
                        value={padColor}
                        onChange={(e) => setPadColor(e.target.value)}
                        disabled={running}
                        className="h-10 w-14 cursor-pointer rounded-lg border border-[var(--surface-line)] bg-transparent p-1"
                      />
                      <span className="font-mono text-xs uppercase text-[var(--text-muted)]">{padColor}</span>
                    </div>
                  )}
                </Field>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Resolution">
                  {() => (
                    <Segmented
                      label="Output resolution"
                      options={RES_OPTIONS}
                      value={resolution}
                      onChange={setResolution}
                      disabled={running}
                    />
                  )}
                </Field>
                <Field label="Quality">
                  {() => (
                    <Segmented
                      label="Quality preset"
                      options={QUALITY_OPTIONS}
                      value={quality}
                      onChange={setQuality}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Trim start (optional)"
                  hint={sourceDuration ? `Length: ${formatDuration(sourceDuration)}` : "MM:SS or seconds"}
                  error={startText.trim() !== "" && parsedStart === undefined ? "Invalid timecode" : null}
                >
                  {(ids) => (
                    <Input
                      id={ids.id}
                      invalid={ids.invalid}
                      placeholder="0:00"
                      value={startText}
                      onChange={(e) => setStartText(e.target.value)}
                      disabled={running}
                    />
                  )}
                </Field>
                <Field
                  label="Trim end (optional)"
                  hint="Shorts work best under 60s"
                  error={
                    endText.trim() !== "" && parsedEnd === undefined
                      ? "Invalid timecode"
                      : parsedStart !== undefined && parsedEnd !== undefined && parsedEnd <= parsedStart
                        ? "Must be after start"
                        : null
                  }
                >
                  {(ids) => (
                    <Input
                      id={ids.id}
                      invalid={ids.invalid}
                      placeholder="0:59"
                      value={endText}
                      onChange={(e) => setEndText(e.target.value)}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <Checkbox
                label="Normalize audio to -14 LUFS"
                description="Matches mobile loudness targets for YouTube Shorts, Reels, and TikTok."
                checked={normalizeAudio}
                onChange={(e) => setNormalizeAudio(e.target.checked)}
                disabled={running}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                variant="primary"
                onClick={handleConvert}
                disabled={!source || running || trimInvalid}
                loading={running}
                className="w-full sm:w-auto"
              >
                <Crop className="size-4" aria-hidden="true" />
                Convert to 9:16
              </Button>
              {running ? (
                <Button variant="secondary" onClick={() => abortRef.current?.abort()} className="w-full sm:w-auto">
                  <Square className="size-3.5" aria-hidden="true" />
                  Cancel
                </Button>
              ) : source ? (
                <Button variant="ghost" onClick={handleReset} className="w-full sm:w-auto">
                  Reset
                </Button>
              ) : null}
            </div>

            {running || stage === "complete" ? (
              <ProgressBar stage={stage} percent={percent} caption={caption} />
            ) : null}

            {error ? <ToolError title={error} detail={errorDetail} onRetry={handleConvert} /> : null}
          </div>
        }
        right={
          <div className="flex flex-col gap-4">
            {!source ? (
              <ToolEmptyState
                icon={<Crop className="size-5" />}
                title="Preview your vertical 9:16 output"
                description="Upload a horizontal clip and reframe it cleanly with blurred background fill, center crop, or solid bars."
              />
            ) : result && resultUrl ? (
              <ResultsPanel title="Vertical 9:16 MP4">
                <VideoPreview
                  file={result.blob}
                  src={resultUrl}
                  caption={`${result.filename} · ${resolution} · ${formatBytes(result.bytes)}`}
                />
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat label="Resolution" value={resolution} />
                  <Stat label="Output size" value={formatBytes(result.bytes)} />
                  <Stat label="Encode time" value={`${(result.elapsedMs / 1000).toFixed(1)}s`} />
                </dl>
                <DownloadButton
                  blob={result.blob}
                  filename={result.filename}
                  mime="video/mp4"
                  label="Download vertical MP4"
                  caption={`${resolution} · ${formatBytes(result.bytes)}`}
                  className="w-full sm:w-auto"
                />
              </ResultsPanel>
            ) : sourceUrl ? (
              <ResultsPanel title="Source preview">
                <VideoPreview
                  file={source}
                  src={sourceUrl}
                  caption={`${source.name} · ${formatBytes(source.size)}${sourceDuration ? ` · ${formatDuration(sourceDuration)}` : ""}`}
                />
              </ResultsPanel>
            ) : null}
          </div>
        }
      />
    </ToolShell>
  );
}
