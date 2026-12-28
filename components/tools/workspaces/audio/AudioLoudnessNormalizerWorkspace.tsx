"use client";

import * as React from "react";
import { AudioLines, Info, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import {
  FileStage,
  ResultsPanel,
  WorkspaceColumns,
} from "@/components/tools/workspaces/shared/FileStage";
import { AudioPreview } from "@/components/tools/FilePreview";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ProgressBar, type ProcessingStage } from "@/components/tools/ProgressBar";
import { Notice, ToolEmptyState, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Segmented, Slider, Stat } from "@/components/ui/form";
import { useFiles, useObjectUrl } from "@/lib/hooks";
import { SITE } from "@/lib/site";
import { formatBytes } from "@/lib/utils/format";
import { recordJob } from "@/components/user/recordJob";
import { ACCEPTED_EXTENSIONS } from "@/lib/tools/engines/ffmpeg-mp3";
import {
  runLoudnessNormalize,
  type LoudnessFormat,
  type LoudnessRunResult,
} from "@/lib/tools/engines/ffmpeg-edit";

type LoudnessPreset = "streaming" | "podcast" | "broadcast" | "custom";

const PRESET_OPTIONS: ReadonlyArray<{ value: LoudnessPreset; label: string }> = [
  { value: "streaming", label: "-14 LUFS" },
  { value: "podcast", label: "-16 LUFS" },
  { value: "broadcast", label: "-23 LUFS" },
  { value: "custom", label: "Custom" },
];

const FORMAT_OPTIONS: ReadonlyArray<{ value: LoudnessFormat; label: string }> = [
  { value: "wav", label: "WAV (16-bit)" },
  { value: "flac", label: "FLAC" },
  { value: "mp3", label: "MP3" },
];

export default function AudioLoudnessNormalizerWorkspace() {
  const { files, add, remove, clear } = useFiles({
    category: "audio",
    maxBytes: SITE.limits.audio,
    extAllow: [...ACCEPTED_EXTENSIONS],
  });
  const source = files[0] ?? null;
  const sourceUrl = useObjectUrl(source);

  const [preset, setPreset] = React.useState<LoudnessPreset>("streaming");
  const [targetI, setTargetI] = React.useState(-14);
  const [targetTp, setTargetTp] = React.useState(-1.5);
  const [targetLra, setTargetLra] = React.useState(11);
  const [format, setFormat] = React.useState<LoudnessFormat>("wav");
  const [bitrateKbps, setBitrateKbps] = React.useState(192);

  const [stage, setStage] = React.useState<ProcessingStage | "idle">("idle");
  const [percent, setPercent] = React.useState<number | null>(null);
  const [caption, setCaption] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [errorDetail, setErrorDetail] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<LoudnessRunResult | null>(null);
  const resultUrl = useObjectUrl(result?.blob ?? null);

  const abortRef = React.useRef<AbortController | null>(null);
  const running = stage === "preparing" || stage === "processing" || stage === "finalizing";

  React.useEffect(() => {
    setResult(null);
    setError(null);
    setErrorDetail(null);
    setStage("idle");
    setPercent(null);
  }, [sourceUrl]);

  const selectPreset = (next: LoudnessPreset) => {
    setPreset(next);
    if (next === "streaming") {
      setTargetI(-14);
      setTargetTp(-1.5);
      setTargetLra(11);
    } else if (next === "podcast") {
      setTargetI(-16);
      setTargetTp(-1.5);
      setTargetLra(9);
    } else if (next === "broadcast") {
      setTargetI(-23);
      setTargetTp(-1.0);
      setTargetLra(11);
    }
  };

  const handleNormalize = React.useCallback(async () => {
    if (!source || running) return;
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setErrorDetail(null);
    setResult(null);
    setStage("preparing");
    setPercent(null);
    setCaption("Starting FFmpeg...");

    try {
      const outcome = await runLoudnessNormalize(
        source,
        { targetI, targetTp, targetLra, format, bitrateKbps },
        {
          signal: controller.signal,
          onPhase: (phase) => {
            if (phase === "loading") {
              setStage("preparing");
              setPercent(null);
              setCaption("Downloading FFmpeg core (~31 MB, cached after first run)...");
            } else if (phase === "analyzing") {
              setStage("processing");
              setCaption("Pass 1/2: Measuring integrated LUFS and true peak...");
            } else if (phase === "converting") {
              setStage("processing");
              setCaption("Pass 2/2: Applying EBU R128 normalization...");
            } else if (phase === "verifying") {
              setStage("finalizing");
              setPercent(99);
              setCaption("Verifying normalized output...");
            }
          },
          onProgress: (ratio) => setPercent(Math.round(ratio * 100)),
        },
      );

      setResult(outcome);
      setStage("complete");
      setPercent(100);
      setCaption("Normalized audio ready");
      recordJob(
        { id: "audio-loudness-normalizer", category: "audio", processing: "local" },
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
      setError(caught instanceof Error ? caught.message : "Loudness normalization failed.");
      setErrorDetail(
        caught instanceof Error && typeof caught.cause === "string" ? caught.cause : null,
      );
    } finally {
      abortRef.current = null;
    }
  }, [source, running, targetI, targetTp, targetLra, format, bitrateKbps]);

  const handleReset = React.useCallback(() => {
    abortRef.current?.abort();
    setResult(null);
    setError(null);
    setErrorDetail(null);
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
            Unlike peak-only normalization, this tool runs FFmpeg&apos;s real two-pass EBU R128 <code className="font-mono text-xs">loudnorm</code> filter inside your browser (~31 MB FFmpeg core cached on first run).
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
              category="audio"
              maxBytes={SITE.limits.audio}
              extAllow={[...ACCEPTED_EXTENSIONS]}
              dropzoneLabel="Drop an audio or video file to normalize loudness"
              dropzoneHint="Supports MP3, WAV, FLAC, M4A, OGG, MP4, MOV, and MKV"
              lockWhileRunning
            />

            <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Loudness preset">
                {() => (
                  <Segmented
                    label="Loudness preset"
                    options={PRESET_OPTIONS}
                    value={preset}
                    onChange={selectPreset}
                    disabled={running}
                  />
                )}
              </Field>

              <Field
                label="Integrated target (LUFS)"
                action={
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {targetI.toFixed(1)} LUFS
                  </span>
                }
              >
                {(ids) => (
                  <Slider
                    id={ids.id}
                    min={-28}
                    max={-8}
                    step={0.5}
                    value={targetI}
                    showBounds
                    onChange={(e) => {
                      setPreset("custom");
                      setTargetI(Number(e.target.value));
                    }}
                    disabled={running}
                  />
                )}
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="True peak limit (dBTP)"
                  action={
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {targetTp.toFixed(1)} dBTP
                    </span>
                  }
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={-4}
                      max={-0.5}
                      step={0.5}
                      value={targetTp}
                      onChange={(e) => {
                        setPreset("custom");
                        setTargetTp(Number(e.target.value));
                      }}
                      disabled={running}
                    />
                  )}
                </Field>
                <Field
                  label="Loudness range (LU)"
                  action={
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {targetLra} LU
                    </span>
                  }
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={4}
                      max={20}
                      step={1}
                      value={targetLra}
                      onChange={(e) => {
                        setPreset("custom");
                        setTargetLra(Number(e.target.value));
                      }}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <Field label="Output format">
                {() => (
                  <Segmented
                    label="Output format"
                    options={FORMAT_OPTIONS}
                    value={format}
                    onChange={setFormat}
                    disabled={running}
                  />
                )}
              </Field>

              {format === "mp3" ? (
                <Field
                  label="MP3 bitrate"
                  action={
                    <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {bitrateKbps} kbps
                    </span>
                  }
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={128}
                      max={320}
                      step={64}
                      value={bitrateKbps}
                      showBounds
                      onChange={(e) => setBitrateKbps(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                variant="primary"
                onClick={handleNormalize}
                disabled={!source || running}
                loading={running}
                className="w-full sm:w-auto"
              >
                <AudioLines className="size-4" aria-hidden="true" />
                Normalize loudness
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

            {error ? <ToolError title={error} detail={errorDetail} onRetry={handleNormalize} /> : null}
          </div>
        }
        right={
          <div className="flex flex-col gap-4">
            {!source ? (
              <ToolEmptyState
                icon={<AudioLines className="size-5" />}
                title="Measure & normalize real LUFS"
                description="Drop audio or video to run FFmpeg's two-pass EBU R128 loudnorm analyzer with before/after LUFS and true-peak readings."
              />
            ) : result && resultUrl ? (
              <ResultsPanel title="Normalized audio">
                <AudioPreview file={result.blob} src={resultUrl} />
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat
                    label="Before (LUFS)"
                    value={`${result.measured.inputI.toFixed(1)}`}
                    hint={`TP ${result.measured.inputTp.toFixed(1)} dBTP`}
                  />
                  <Stat
                    label="After (LUFS)"
                    value={`${(result.finalMetrics?.outputI ?? result.measured.outputI).toFixed(1)}`}
                    tone="success"
                    hint={`TP ${(result.finalMetrics?.outputTp ?? result.measured.outputTp).toFixed(1)} dBTP`}
                  />
                  <Stat
                    label="Mode"
                    value={result.finalMetrics?.normalizationType ?? result.measured.normalizationType}
                    hint={`LRA ${result.measured.inputLra.toFixed(1)} LU`}
                  />
                </dl>
                <DownloadButton
                  blob={result.blob}
                  filename={result.filename}
                  mime={result.blob.type || "audio/wav"}
                  label={`Download ${format.toUpperCase()}`}
                  caption={`${formatBytes(result.bytes)} · ${(result.elapsedMs / 1000).toFixed(1)}s`}
                  className="w-full sm:w-auto"
                />
              </ResultsPanel>
            ) : sourceUrl ? (
              <ResultsPanel title="Original audio">
                <AudioPreview file={source} src={sourceUrl} />
              </ResultsPanel>
            ) : null}
          </div>
        }
      />
    </ToolShell>
  );
}
