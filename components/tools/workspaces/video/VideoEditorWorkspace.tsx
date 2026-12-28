"use client";

import * as React from "react";
import { Info, SlidersHorizontal, Square, Terminal } from "lucide-react";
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
import { Checkbox, Field, Input, Segmented, Select, Slider, Stat } from "@/components/ui/form";
import { useFiles, useObjectUrl } from "@/lib/hooks";
import { SITE } from "@/lib/site";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { recordJob } from "@/components/user/recordJob";
import { ACCEPTED_EXTENSIONS, parseTimecode } from "@/lib/tools/engines/ffmpeg-mp3";
import {
  buildVideoEditArgs,
  runSinglePassVideoEdit,
  type EditAspectPreset,
  type EditAudioMode,
  type EditLookPreset,
  type EditRotatePreset,
  type VideoQualityPreset,
  type VideoRunResult,
} from "@/lib/tools/engines/ffmpeg-edit";

const ASPECT_OPTIONS: ReadonlyArray<{ value: EditAspectPreset; label: string }> = [
  { value: "keep", label: "Keep" },
  { value: "16:9", label: "16:9" },
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "4:5", label: "4:5" },
];

const QUALITY_OPTIONS: ReadonlyArray<{ value: VideoQualityPreset; label: string }> = [
  { value: "high", label: "High" },
  { value: "balanced", label: "Balanced" },
  { value: "compact", label: "Compact" },
];

const LOOK_OPTIONS: ReadonlyArray<{ value: EditLookPreset; label: string }> = [
  { value: "none", label: "Natural (none)" },
  { value: "grayscale", label: "Grayscale" },
  { value: "warm", label: "Warm tone" },
  { value: "cool", label: "Cool tone" },
  { value: "punch", label: "Crisp contrast" },
];

const AUDIO_OPTIONS: ReadonlyArray<{ value: EditAudioMode; label: string }> = [
  { value: "keep", label: "Keep" },
  { value: "loudnorm", label: "-14 LUFS" },
  { value: "gain", label: "Gain dB" },
  { value: "mute", label: "Mute" },
];

export default function VideoEditorWorkspace() {
  const { files, add, remove, clear } = useFiles({
    category: "video",
    maxBytes: SITE.limits.video,
    extAllow: [...ACCEPTED_EXTENSIONS],
  });
  const source = files[0] ?? null;
  const sourceUrl = useObjectUrl(source);

  const [sourceDuration, setSourceDuration] = React.useState<number | undefined>(undefined);
  const [startText, setStartText] = React.useState("");
  const [endText, setEndText] = React.useState("");
  const [aspect, setAspect] = React.useState<EditAspectPreset>("keep");
  const [maxWidth, setMaxWidth] = React.useState<number>(0);
  const [speed, setSpeed] = React.useState<number>(1);
  const [rotate, setRotate] = React.useState<EditRotatePreset>(0);
  const [flipH, setFlipH] = React.useState(false);
  const [fadeInSec, setFadeInSec] = React.useState(0);
  const [fadeOutSec, setFadeOutSec] = React.useState(0);
  const [look, setLook] = React.useState<EditLookPreset>("none");
  const [audioMode, setAudioMode] = React.useState<EditAudioMode>("keep");
  const [volumeDb, setVolumeDb] = React.useState(0);
  const [quality, setQuality] = React.useState<VideoQualityPreset>("balanced");
  const [stripMetadata, setStripMetadata] = React.useState(true);

  const [stage, setStage] = React.useState<ProcessingStage | "idle">("idle");
  const [caption, setCaption] = React.useState("");
  const [percent, setPercent] = React.useState<number | null>(null);
  const [logs, setLogs] = React.useState<string[]>([]);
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
    setLogs([]);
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

  const options = React.useMemo(
    () => ({
      startSec: parsedStart,
      endSec: parsedEnd,
      sourceDurationSec: sourceDuration,
      aspect,
      maxWidth,
      speed,
      rotate,
      flipH,
      fadeInSec,
      fadeOutSec,
      look,
      audioMode,
      volumeDb,
      quality,
      stripMetadata,
    }),
    [
      parsedStart,
      parsedEnd,
      sourceDuration,
      aspect,
      maxWidth,
      speed,
      rotate,
      flipH,
      fadeInSec,
      fadeOutSec,
      look,
      audioMode,
      volumeDb,
      quality,
      stripMetadata,
    ],
  );

  const commandPreview = React.useMemo(() => {
    const ext = source?.name.split(".").pop()?.toLowerCase() || "mp4";
    const args = buildVideoEditArgs(`input.${ext}`, "output.mp4", options);
    return `ffmpeg ${args.map((t) => (t.includes(" ") || t.includes(";") ? `"${t}"` : t)).join(" ")}`;
  }, [source, options]);

  const handleRun = React.useCallback(async () => {
    if (!source || running || trimInvalid) return;
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setErrorDetail(null);
    setResult(null);
    setLogs([]);
    setStage("preparing");
    setPercent(null);
    setCaption("Starting FFmpeg...");

    try {
      const outcome = await runSinglePassVideoEdit(source, options, {
        signal: controller.signal,
        onPhase: (phase) => {
          if (phase === "loading") {
            setStage("preparing");
            setPercent(null);
            setCaption("Downloading FFmpeg core (~31 MB, cached after first run)...");
          } else if (phase === "converting") {
            setStage("processing");
            setCaption("Encoding single-pass MP4...");
          } else if (phase === "verifying") {
            setStage("finalizing");
            setPercent(99);
            setCaption("Verifying output container...");
          }
        },
        onProgress: (ratio) => {
          setPercent(Math.round(ratio * 100));
        },
        onLog: (line) => {
          setLogs((prev) => [...prev.slice(-19), line]);
        },
      });

      setResult(outcome);
      setStage("complete");
      setPercent(100);
      setCaption("Render verified");
      recordJob(
        { id: "video-editor", category: "video", processing: "local" },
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
        setCaption("");
        return;
      }
      setStage("idle");
      setPercent(null);
      setError(caught instanceof Error ? caught.message : "Could not render this video.");
      setErrorDetail(
        caught instanceof Error && typeof caught.cause === "string" ? caught.cause : null,
      );
    } finally {
      abortRef.current = null;
    }
  }, [source, running, trimInvalid, options]);

  const handleCancel = React.useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleReset = React.useCallback(() => {
    abortRef.current?.abort();
    setStartText("");
    setEndText("");
    setAspect("keep");
    setMaxWidth(0);
    setSpeed(1);
    setRotate(0);
    setFlipH(false);
    setFadeInSec(0);
    setFadeOutSec(0);
    setLook("none");
    setAudioMode("keep");
    setVolumeDb(0);
    setQuality("balanced");
    setStripMetadata(true);
    setResult(null);
    setError(null);
    setErrorDetail(null);
    setLogs([]);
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
            Runs the single-threaded FFmpeg.wasm core (~31 MB fetched once on first render). Combining all edits into one encode avoids repeated quality loss.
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
              dropzoneLabel="Drop a video file to edit in one pass"
              dropzoneHint="MP4, MOV, WebM, MKV, or AVI up to 300 MB"
              lockWhileRunning
            />

            <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Trim start"
                  hint={sourceDuration ? `Source: ${formatDuration(sourceDuration)}` : "e.g. 0:05 or 12.5"}
                  error={startText.trim() !== "" && parsedStart === undefined ? "Use seconds or MM:SS" : null}
                >
                  {(ids) => (
                    <Input
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      invalid={ids.invalid}
                      placeholder="0:00"
                      value={startText}
                      onChange={(e) => setStartText(e.target.value)}
                      disabled={running}
                    />
                  )}
                </Field>
                <Field
                  label="Trim end"
                  hint="Blank keeps until end"
                  error={
                    endText.trim() !== "" && parsedEnd === undefined
                      ? "Use seconds or MM:SS"
                      : parsedStart !== undefined && parsedEnd !== undefined && parsedEnd <= parsedStart
                        ? "Must be after start"
                        : null
                  }
                >
                  {(ids) => (
                    <Input
                      id={ids.id}
                      aria-describedby={ids.describedBy}
                      invalid={ids.invalid}
                      placeholder="End"
                      value={endText}
                      onChange={(e) => setEndText(e.target.value)}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <Field label="Aspect crop">
                {() => (
                  <Segmented
                    label="Aspect ratio"
                    options={ASPECT_OPTIONS}
                    value={aspect}
                    onChange={setAspect}
                    disabled={running}
                  />
                )}
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Max width">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      value={String(maxWidth)}
                      onChange={(e) => setMaxWidth(Number(e.target.value))}
                      disabled={running}
                    >
                      <option value="0">Original width</option>
                      <option value="1920">1920 px (1080p)</option>
                      <option value="1280">1280 px (720p)</option>
                      <option value="1080">1080 px (Vertical HD)</option>
                      <option value="720">720 px (Compact)</option>
                      <option value="480">480 px (Lightweight)</option>
                    </Select>
                  )}
                </Field>
                <Field label="Rotate">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      value={String(rotate)}
                      onChange={(e) => setRotate(Number(e.target.value) as EditRotatePreset)}
                      disabled={running}
                    >
                      <option value="0">0° (None)</option>
                      <option value="90">90° clockwise</option>
                      <option value="180">180° flip</option>
                      <option value="270">270° clockwise</option>
                    </Select>
                  )}
                </Field>
              </div>

              <Field
                label="Playback speed"
                action={<span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{speed.toFixed(2)}×</span>}
              >
                {(ids) => (
                  <Slider
                    id={ids.id}
                    min={0.25}
                    max={4}
                    step={0.25}
                    value={speed}
                    formatValue={(v) => `${v.toFixed(2)}×`}
                    showBounds
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    disabled={running}
                  />
                )}
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Fade in"
                  action={<span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{fadeInSec.toFixed(1)}s</span>}
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={0}
                      max={4}
                      step={0.5}
                      value={fadeInSec}
                      onChange={(e) => setFadeInSec(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
                <Field
                  label="Fade out"
                  action={<span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{fadeOutSec.toFixed(1)}s</span>}
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={0}
                      max={4}
                      step={0.5}
                      value={fadeOutSec}
                      onChange={(e) => setFadeOutSec(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Visual look">
                  {(ids) => (
                    <Select
                      id={ids.id}
                      value={look}
                      onChange={(e) => setLook(e.target.value as EditLookPreset)}
                      disabled={running}
                    >
                      {LOOK_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Export quality">
                  {() => (
                    <Segmented
                      label="Export quality"
                      options={QUALITY_OPTIONS}
                      value={quality}
                      onChange={setQuality}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <Field label="Audio track">
                {() => (
                  <Segmented
                    label="Audio track"
                    options={AUDIO_OPTIONS}
                    value={audioMode}
                    onChange={setAudioMode}
                    disabled={running}
                  />
                )}
              </Field>

              {audioMode === "gain" ? (
                <Field
                  label="Audio gain"
                  action={
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {volumeDb > 0 ? `+${volumeDb.toFixed(1)}` : volumeDb.toFixed(1)} dB
                    </span>
                  }
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={-18}
                      max={12}
                      step={0.5}
                      value={volumeDb}
                      showBounds
                      onChange={(e) => setVolumeDb(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
              ) : null}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                <Checkbox
                  label="Mirror horizontally"
                  checked={flipH}
                  onChange={(e) => setFlipH(e.target.checked)}
                  disabled={running}
                />
                <Checkbox
                  label="Strip metadata"
                  checked={stripMetadata}
                  onChange={(e) => setStripMetadata(e.target.checked)}
                  disabled={running}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                variant="primary"
                onClick={handleRun}
                disabled={!source || running || trimInvalid}
                loading={running}
                className="w-full sm:w-auto"
              >
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                Render video
              </Button>
              {running ? (
                <Button variant="secondary" onClick={handleCancel} className="w-full sm:w-auto">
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

            {error ? <ToolError title={error} detail={errorDetail} onRetry={handleRun} /> : null}

            <details className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-2.5">
              <summary className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)]">
                <Terminal className="size-3.5" aria-hidden="true" />
                Single-pass FFmpeg command
              </summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-[var(--text-ink)]">
                {commandPreview}
              </pre>
            </details>
          </div>
        }
        right={
          <div className="flex flex-col gap-4">
            {!source ? (
              <ToolEmptyState
                icon={<SlidersHorizontal className="size-5" />}
                title="Load a clip to preview your edit"
                description="Combine trim, aspect crop, speed, fades, color look, and audio normalization into one local H.264 encode."
              />
            ) : result && resultUrl ? (
              <ResultsPanel title="Edited video">
                <VideoPreview
                  file={result.blob}
                  src={resultUrl}
                  caption={`${result.filename} · ${formatBytes(result.bytes)} · ${(result.elapsedMs / 1000).toFixed(1)}s render`}
                />
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat label="Output size" value={formatBytes(result.bytes)} />
                  <Stat
                    label="Encode time"
                    value={`${(result.elapsedMs / 1000).toFixed(1)}s`}
                    hint="Single pass"
                  />
                  <Stat
                    label="Source size"
                    value={formatBytes(source.size)}
                    hint={result.probe.rawSummary}
                  />
                </dl>
                <DownloadButton
                  blob={result.blob}
                  filename={result.filename}
                  mime="video/mp4"
                  label="Download MP4"
                  caption={`${formatBytes(result.bytes)} · ${result.probe.rawSummary}`}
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
                {logs.length > 0 ? (
                  <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
                    <p className="text-xs font-medium text-[var(--text-muted)]">FFmpeg log</p>
                    <pre className="mt-1.5 max-h-40 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-[var(--text-ink)]">
                      {logs.join("\n")}
                    </pre>
                  </div>
                ) : null}
              </ResultsPanel>
            ) : null}
          </div>
        }
      />
    </ToolShell>
  );
}
