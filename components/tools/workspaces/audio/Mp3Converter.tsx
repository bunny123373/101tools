"use client";

import * as React from "react";
import { FileAudio, Info, Music, TriangleAlert } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import {
  FileStage,
  ProcessButton,
  ResetButton,
  ResultsPanel,
  ToolEmptyState,
  WorkspaceColumns,
  useTransform,
  type TransformProgress,
  type TransformResult,
} from "@/components/tools/workspaces/shared/FileStage";
import { AudioPreview } from "@/components/tools/FilePreview";
import { DownloadButton, DownloadGroup, OpenButton } from "@/components/tools/DownloadButton";
import { Notice } from "@/components/tools/states";
import { Checkbox, Field, Segmented, Stat } from "@/components/ui/form";
import { useFiles, useObjectUrl } from "@/lib/hooks";
import { SITE } from "@/lib/site";
import { formatBytes, formatDuration, percentSaved } from "@/lib/utils/format";
import { recordJob } from "@/components/user/recordJob";
import type { Tool } from "@/lib/tools/types";
import {
  MP3_BITRATES,
  analyseAudio,
  decodeAudio,
  estimateFlacBytes,
  estimateMp3Bytes,
  type Mp3Bitrate,
} from "@/lib/tools/engines/media";
import {
  ACCEPTED_EXTENSIONS,
  formatInfo,
  type ConversionPhase,
} from "@/lib/tools/engines/ffmpeg-mp3";
import { convertAnyAudio, type AudioTarget } from "@/lib/tools/engines/any-to-audio";

const TOOL: Pick<Tool, "id" | "category" | "processing"> = {
  id: "mp3-converter",
  category: "audio",
  processing: "local",
};

const MAX_FILES = 20;

/**
 * FLAC encoder effort, as three points rather than a 0–12 slider.
 *
 * The cost is real and out of the ordinary for a slider: on the wasm core the
 * jump from level 5 to level 12 is several times the encode time for a
 * single-digit percent of file size. The three stops are where the curve bends.
 */
const FLAC_LEVELS = [
  { value: "5", label: "Fast", hint: "Level 5, FFmpeg's default. Big file, quickest encode." },
  { value: "8", label: "Balanced", hint: "Level 8. The usual choice for archiving." },
  { value: "12", label: "Smallest", hint: "Level 12. Slowest, and only a few percent smaller." },
] as const;

interface Options {
  format: AudioTarget;
  kbps: Mp3Bitrate;
  mono: boolean;
  compressionLevel: number;
}

/** Per-file facts, measured where possible, for the plan panel. */
interface TrackInfo {
  name: string;
  size: number;
  duration: number;
  channels: number;
  sampleRate: number;
  /** True when the browser's own decoder opened the file. */
  native: boolean;
  /** Set when the file could not be decoded natively at all. */
  error?: string;
}

export default function Mp3ConverterWorkspace() {
  const { files, add, remove, move, clear, totalBytes } = useFiles({
    category: "audio",
    maxBytes: SITE.limits.audio,
    multiple: true,
    maxFiles: MAX_FILES,
    /**
     * The shared audio set only lists what the browser has a demuxer for. This
     * tool can take MKV, WMA, AIFF, APE and the rest through FFmpeg, so the
     * extension list widens the accepted set without touching the tools that
     * decode natively and would only fail later.
     */
    extAllow: [...ACCEPTED_EXTENSIONS],
  });

  const [decoded, setDecoded] = React.useState<{ key: string; tracks: TrackInfo[] }>({
    key: "",
    tracks: [],
  });
  const [format, setFormat] = React.useState<AudioTarget>("mp3");
  const [kbps, setKbps] = React.useState<Mp3Bitrate>(192);
  const [mono, setMono] = React.useState(false);
  const [compressionLevel, setCompressionLevel] = React.useState(8);
  const [corePhase, setCorePhase] = React.useState<ConversionPhase | null>(null);

  // Decode every selected file up front so the estimates are real numbers. The
  // result is tagged with the queue, so an empty or changed list invalidates it
  // by comparison rather than by resetting state from an effect.
  const queueKey = files.map((file) => `${file.name}:${file.size}:${file.lastModified}`).join("|");
  // Memoised because everything downstream estimates from it: a fresh array on
  // every render would re-run those calculations on every render too.
  const tracks = React.useMemo(
    () => (decoded.key === queueKey ? decoded.tracks : []),
    [decoded, queueKey],
  );

  React.useEffect(() => {
    if (files.length === 0) return;
    let alive = true;
    void Promise.all(
      files.map(async (file): Promise<TrackInfo> => {
        try {
          const buffer = await decodeAudio(file);
          const analysis = analyseAudio(buffer);
          return {
            name: file.name,
            size: file.size,
            duration: analysis.duration,
            channels: analysis.channels,
            sampleRate: analysis.sampleRate,
            native: true,
          };
        } catch (error) {
          return {
            name: file.name,
            size: file.size,
            duration: 0,
            channels: 0,
            sampleRate: 0,
            native: false,
            error: error instanceof Error ? error.message : "This file could not be decoded.",
          };
        }
      }),
    ).then((value) => {
      if (alive) setDecoded({ key: queueKey, tracks: value });
    });
    return () => {
      alive = false;
    };
  }, [files, queueKey]);

  const totalDuration = tracks.reduce((sum, track) => sum + track.duration, 0);
  const unknown = tracks.filter((track) => !track.native).length;
  const lossless = format === "flac";

  /**
   * One estimate for the chosen target.
   *
   * MP3 is arithmetic — bitrate times duration — so it is exact. FLAC has no
   * target bitrate, so its figure is derived from the uncompressed PCM it has to
   * beat, using each file's real sample rate and channel count, and the panel
   * below labels it as an estimate.
   */
  const estimate = React.useMemo(() => {
    if (totalDuration <= 0) return 0;
    if (!lossless) return estimateMp3Bytes(kbps, totalDuration);
    const pcm = tracks.reduce(
      (sum, track) =>
        sum +
        track.duration *
          track.sampleRate *
          (mono ? 1 : track.channels) *
          2, // 16-bit FLAC is the sane default
      0,
    );
    return estimateFlacBytes(pcm, compressionLevel);
  }, [lossless, kbps, totalDuration, tracks, mono, compressionLevel]);

  /**
   * How many files can take the fast path.
   *
   * FLAC output never can: there is no JavaScript FLAC encoder here, so every
   * file routes through FFmpeg regardless of what the browser can decode.
   */
  const nativeCount = lossless ? 0 : tracks.filter((track) => track.native).length;
  const needsCore = tracks.length > 0 && nativeCount < tracks.length;

  const options = React.useMemo<Options>(
    () => ({ format, kbps, mono, compressionLevel }),
    [format, kbps, mono, compressionLevel],
  );

  const transform = React.useCallback(
    async (
      batch: File[],
      current: Options,
      report: (progress: TransformProgress) => void,
    ): Promise<TransformResult[]> => {
      const results: TransformResult[] = [];
      const label = formatInfo(current.format).label;

      for (let index = 0; index < batch.length; index += 1) {
        const file = batch[index]!;
        const share = (fraction: number) => report({
          percent: ((index + fraction) / batch.length) * 100,
          done: index,
          total: batch.length,
          caption: `Converting ${file.name} to ${label}`,
        });

        share(0);

        const outcome = await convertAnyAudio(file, {
          format: current.format,
          bitrateKbps: current.kbps,
          mono: current.mono,
          compressionLevel: current.compressionLevel,
          onProgress: (ratio) => share(ratio),
          /**
           * The core download is the one part of a run that can stall for a
           * while with no byte counter to show, so it gets its own wording
           * rather than a percentage that sits at zero.
           */
          onPhase: (phase) => {
            setCorePhase(phase === "checking" ? null : phase);
            if (phase === "loading") {
              report({
                percent: ((index + 0.02) / batch.length) * 100,
                done: index,
                total: batch.length,
                caption: "Downloading the FFmpeg core once (about 31 MB), then converting locally",
              });
            }
          },
        });

        results.push({
          blob: outcome.blob,
          filename: outcome.filename,
          source: file,
          note: `${outcome.note}${outcome.engine === "ffmpeg" ? " · converted with FFmpeg" : ""}`,
        });
      }

      setCorePhase(null);
      return results;
    },
    [],
  );

  const { results, stage, percent, done, total, error, run, reset, isRunning } = useTransform({
    transform,
    options,
  });

  const source = files[0] ?? null;
  const sourceUrl = useObjectUrl(source);
  const primary = results[0] ?? null;
  const primaryUrl = useObjectUrl(primary?.blob ?? null);
  const outputBytes = results.reduce((sum, item) => sum + item.blob.size, 0);
  const label = formatInfo(format).label;

  const start = React.useCallback(() => {
    if (files.length === 0 || isRunning) return;
    void run(files);
  }, [files, run, isRunning]);

  useShortcut(files.length > 0 && !isRunning, start);

  React.useEffect(() => {
    if (stage !== "complete" || results.length === 0) return;
    recordJob(TOOL, {
      status: "success",
      fileName: files.length === 1 ? files[0]?.name : undefined,
      fileCount: results.length,
      inputBytes: totalBytes,
      outputBytes,
      outputName: results.length === 1 ? results[0]?.filename : `${results.length} ${label} files`,
    });
  }, [stage, results, files, totalBytes, outputBytes, label]);

  React.useEffect(() => {
    if (stage !== "idle" || !error) return;
    recordJob(TOOL, {
      status: "error",
      fileName: files.length === 1 ? files[0]?.name : undefined,
      fileCount: files.length,
      errorMessage: error,
    });
  }, [stage, error, files]);

  const handleReset = () => {
    clear();
    reset();
    setCorePhase(null);
  };

  return (
    <ToolShell>
      <WorkspaceColumns
        stickyRight={results.length === 0}
        left={
          <>
            <FileStage
              files={files}
              onAdd={add}
              onRemove={remove}
              onClear={clear}
              onReorder={move}
              category="audio"
              extAllow={[...ACCEPTED_EXTENSIONS]}
              multiple
              maxFiles={MAX_FILES}
              maxBytes={SITE.limits.audio}
              reorderable
              emptyTitle={`Drop any audio or video file to convert to ${label}.`}
              emptyDescription="FLAC, WAV, M4A/ALAC, AIFF, WMA, APE, WavPack, OGG, Opus and more — plus MKV, MOV, AVI and MP4, whose audio track is kept. Up to 20 files at once."
              dropzoneHint={`Up to ${MAX_FILES} files, ${Math.round(SITE.limits.audio / 1024 / 1024)} MB each. Reorder to change the output order.`}
              error={error}
              stage={stage}
              percent={percent}
              done={done}
              total={total}
              onRetry={start}
              renderMeta={(file) => {
                const track = tracks.find((item) => item.name === file.name);
                if (!track) return null;
                if (!track.native) return <span className="text-brand-500">via FFmpeg</span>;
                return `${formatDuration(track.duration)} · ${track.sampleRate} Hz · ${track.channels === 1 ? "mono" : `${track.channels}ch`}`;
              }}
              controls={
                <div className="flex flex-col gap-4">
                  {tracks.length > 0 ? (
                    <dl className="grid grid-cols-2 gap-2">
                      <Stat
                        label="Files"
                        value={String(tracks.length)}
                        hint={lossless ? "all lossless out" : `${nativeCount} fast path`}
                      />
                      <Stat
                        label="Total length"
                        value={totalDuration > 0 ? formatDuration(totalDuration) : "unknown"}
                        hint={unknown > 0 ? `${unknown} not measurable here` : "measured"}
                      />
                      <Stat label="Input size" value={formatBytes(totalBytes)} />
                      <Stat
                        label="Output estimate"
                        value={formatBytes(estimate)}
                        hint={
                          lossless
                            ? `FLAC at level ${compressionLevel}, from the PCM size`
                            : `${kbps} kbps x ${formatDuration(totalDuration)}`
                        }
                        tone="brand"
                      />
                    </dl>
                  ) : null}

                  <Field
                    label="Output format"
                    hint={formatInfo(format).hint}
                  >
                    {() => (
                      <Segmented
                        label="Output format"
                        value={format}
                        onChange={(value) => setFormat(value as AudioTarget)}
                        options={[
                          { value: "mp3", label: "MP3" },
                          { value: "flac", label: "FLAC" },
                        ]}
                      />
                    )}
                  </Field>

                  {lossless ? (
                    <>
                      <Field
                        label="FLAC compression"
                        hint={
                          FLAC_LEVELS.find((level) => level.value === String(compressionLevel))?.hint ??
                          ""
                        }
                      >
                        {() => (
                          <Segmented
                            label="FLAC compression"
                            value={String(compressionLevel)}
                            onChange={(value) => setCompressionLevel(Number(value))}
                            options={FLAC_LEVELS.map((level) => ({
                              value: level.value,
                              label: level.label,
                            }))}
                          />
                        )}
                      </Field>

                      <Notice tone="info" icon={<FileAudio className="size-4" />}>
                        FLAC has no target bitrate, so the figure above is an estimate from the uncompressed size.
                        Real music lands around 55–65% of that, silence compresses to almost nothing, and white
                        noise barely at all.
                      </Notice>
                    </>
                  ) : (
                    <Field
                      label="MP3 bitrate"
                      hint={`${kbps} kbps: ${
                        kbps <= 128
                          ? "speech-optimised"
                          : kbps <= 192
                            ? "a good general default"
                            : "high quality, diminishing returns"
                      }. 128 suits speech, 192 suits most music, and 320 only helps sources that were already lossy at a high rate.`}
                    >
                      {() => (
                        <Segmented
                          label="MP3 bitrate"
                          value={String(kbps)}
                          onChange={(value) => setKbps(Number(value) as Mp3Bitrate)}
                          options={MP3_BITRATES.map((rate) => ({ value: String(rate), label: `${rate}` }))}
                        />
                      )}
                    </Field>
                  )}

                  <Checkbox
                    label="Force mono"
                    description={
                      lossless
                        ? "Downmixes to one channel. A mono file is about half the size, but stereo music loses its spatial image for good."
                        : "Halves the bitrate a mono stream needs. Most stereo music gains nothing and loses its spatial image."
                    }
                    checked={mono}
                    onChange={(event) => setMono(event.target.checked)}
                  />

                  {needsCore ? (
                    <Notice tone="warning" icon={<TriangleAlert className="size-4" />}>
                      {format === "flac"
                        ? `FLAC output always runs through the in-browser FFmpeg core, which is downloaded once and cached: about 31 MB, then every conversion after it is local.`
                        : `${unknown} of your files are containers this browser cannot decode, so they will be converted with the in-browser FFmpeg core — a one-time download of about 31 MB. The rest stay on the fast native path and never download it.`}
                    </Notice>
                  ) : null}

                  {corePhase === "loading" ? (
                    <Notice tone="info" icon={<TriangleAlert className="size-4" />}>
                      Downloading the FFmpeg core. It is cached after this, and your files never leave your device.
                    </Notice>
                  ) : null}

                  {!lossless && estimate > totalBytes && totalBytes > 0 ? (
                    <Notice tone="info" icon={<TriangleAlert className="size-4" />}>
                      At {kbps} kbps the output will be larger than the input ({formatBytes(estimate)} against{" "}
                      {formatBytes(totalBytes)}). Opus and Vorbis files are usually the reason; re-encoding them to MP3 costs
                      bytes without adding quality.
                    </Notice>
                  ) : null}
                </div>
              }
              action={
                <ProcessButton
                  onClick={start}
                  disabled={files.length === 0 || isRunning}
                  loading={isRunning}
                  label={`Convert to ${label}`}
                  icon={<Music className="size-4" aria-hidden="true" />}
                />
              }
              secondary={<ResetButton onClick={handleReset} />}
            />

            {lossless ? (
              <Notice tone="info" icon={<Info className="size-4" />}>
                Lossless means the sample rate and channel count survive intact: a 5.1 file stays 5.1, a 96 kHz master stays
                96 kHz. It also means the output will usually be larger than a well-compressed 192 kbps MP3 — that is the
                trade, and it only makes sense for sources you want to keep.
              </Notice>
            ) : (
              <Notice tone="info" icon={<Info className="size-4" />}>
                MP3 is mono or stereo at 44.1 or 48 kHz. Anything else is resampled and downmixed first, which is a required
                format constraint rather than a choice - and it is why a 5.1 source does not stay 5.1. For a lossless copy
                that keeps the original sample rate and channels, switch the output to FLAC.
              </Notice>
            )}

            <PrivacyNote mode="local" detailed />
          </>
        }
        right={
          <>
            {results.length > 0 ? (
              <ResultsPanel title={results.length === 1 ? `${label} ready` : `${results.length} ${label} files ready`}>
                <dl className="grid grid-cols-2 gap-2">
                  <Stat label="Files" value={String(results.length)} tone="brand" />
                  <Stat label="Output size" value={formatBytes(outputBytes)} />
                  <Stat
                    label={outputBytes < totalBytes ? "Saved" : "Increase"}
                    value={`${percentSaved(totalBytes, outputBytes).toFixed(1)}%`}
                    hint={outputBytes < totalBytes ? "of the input size" : "larger than the input"}
                    tone={outputBytes < totalBytes ? "success" : "default"}
                  />
                  <Stat
                    label={lossless ? "Compression" : "Bitrate"}
                    value={lossless ? `level ${compressionLevel}` : `${kbps} kbps`}
                    hint={lossless ? "lossless" : "target"}
                  />
                </dl>

                {results.length === 1 && primary && primaryUrl ? (
                  <div className="flex flex-col gap-3">
                    <div className="grid gap-3">
                      {source && sourceUrl ? (
                        <div className="flex flex-col gap-1.5">
                          <span className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                            Original
                          </span>
                          <AudioPreview file={source} src={sourceUrl} />
                        </div>
                      ) : null}
                      <div className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-medium uppercase tracking-[0.07em] text-brand-500">
                          {label} output
                        </span>
                        <AudioPreview file={primary.blob} src={primaryUrl} />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <DownloadButton blob={primary.blob} filename={primary.filename} label={`Download ${label}`} />
                      <OpenButton blob={primary.blob} filename={primary.filename} />
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">{primary.note}</p>
                  </div>
                ) : results.length > 1 ? (
                  <DownloadGroup
                    items={results.map((item) => ({ name: item.filename, blob: item.blob }))}
                    zipName={`${format}-converted.zip`}
                    originalTotalBytes={totalBytes}
                  />
                ) : null}
              </ResultsPanel>
            ) : source && sourceUrl ? (
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                  Original
                </span>
                <AudioPreview file={source} src={sourceUrl} />
                <p className="text-xs text-[var(--text-muted)]">
                  Run Convert to {label} on the left to compare the source against the converted output here.
                </p>
              </div>
            ) : (
              <ToolEmptyState
                icon={<Music className="size-5" />}
                title={`Original vs ${label} output`}
                description="Drop audio or video files on the left to preview the source and compare the converted output side by side."
              />
            )}
          </>
        }
      />
    </ToolShell>
  );
}

function useShortcut(enabled: boolean, action: () => void) {
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || (!event.ctrlKey && !event.metaKey) || !enabled) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, action]);
}