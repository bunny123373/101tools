"use client";

import * as React from "react";
import { Info, MessageSquareText, Square, Upload } from "lucide-react";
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
import { Field, Segmented, Slider, Stat, Textarea } from "@/components/ui/form";
import { useFiles, useObjectUrl } from "@/lib/hooks";
import { SITE } from "@/lib/site";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { recordJob } from "@/components/user/recordJob";
import {
  detectVideoSupport,
  pickVideoMime,
  probeVideo,
  runCanvasRecorder,
  videoFormatById,
  type MediaSupport,
  type VideoMetaLite,
} from "@/lib/tools/engines/media";
import {
  SAMPLE_SRT,
  drawCaptionOverlay,
  findActiveCue,
  formatCueTimestamp,
  parseSubtitles,
  type CaptionPosition,
  type CaptionStyle,
} from "@/lib/tools/engines/subtitle-burn";

const POSITION_OPTIONS: ReadonlyArray<{ value: CaptionPosition; label: string }> = [
  { value: "bottom", label: "Bottom" },
  { value: "middle", label: "Center" },
  { value: "top", label: "Top" },
];

const STYLE_OPTIONS: ReadonlyArray<{ value: CaptionStyle; label: string }> = [
  { value: "box", label: "Shaded box" },
  { value: "outline", label: "Bold outline" },
  { value: "pill", label: "Highlight pill" },
];

export default function VideoCaptionBurnerWorkspace() {
  const { files, add, remove, clear } = useFiles({
    category: "video",
    maxBytes: SITE.limits.video,
  });
  const source = files[0] ?? null;
  const sourceUrl = useObjectUrl(source);

  const [support, setSupport] = React.useState<MediaSupport | null>(null);
  const [meta, setMeta] = React.useState<VideoMetaLite | null>(null);
  const [subtitleText, setSubtitleText] = React.useState(SAMPLE_SRT);
  const [position, setPosition] = React.useState<CaptionPosition>("bottom");
  const [style, setStyle] = React.useState<CaptionStyle>("box");
  const [fontScale, setFontScale] = React.useState(1.0);
  const [marginPercent, setMarginPercent] = React.useState(10);
  const [textColor, setTextColor] = React.useState("#ffffff");
  const [accentColor, setAccentColor] = React.useState("#09090b");
  const [currentTime, setCurrentTime] = React.useState(0);

  const [stage, setStage] = React.useState<ProcessingStage | "idle">("idle");
  const [percent, setPercent] = React.useState<number | null>(null);
  const [caption, setCaption] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [outputBlob, setOutputBlob] = React.useState<Blob | null>(null);
  const [outputFilename, setOutputFilename] = React.useState("captioned.webm");
  const outputUrl = useObjectUrl(outputBlob);

  const recorderRef = React.useRef<{ cancel: (reason?: string) => void } | null>(null);
  const srtInputRef = React.useRef<HTMLInputElement | null>(null);
  const running = stage === "preparing" || stage === "processing" || stage === "finalizing";

  React.useEffect(() => {
    let alive = true;
    void detectVideoSupport().then((value) => {
      if (alive) setSupport(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    setOutputBlob(null);
    setError(null);
    setStage("idle");
    setPercent(null);
    setMeta(null);
    setCurrentTime(0);
    if (!source) return;
    let alive = true;
    let dispose: (() => void) | null = null;
    void probeVideo(source)
      .then((res) => {
        if (!alive) {
          res.dispose();
          return;
        }
        dispose = res.dispose;
        setMeta(res.meta);
      })
      .catch((err: unknown) => {
        if (alive) {
          setError(err instanceof Error ? err.message : "Could not read video metadata.");
        }
      });
    return () => {
      alive = false;
      dispose?.();
    };
  }, [source]);

  const cues = React.useMemo(() => parseSubtitles(subtitleText), [subtitleText]);
  const activePreviewCue = React.useMemo(
    () => findActiveCue(cues, currentTime) ?? cues[0] ?? null,
    [cues, currentTime],
  );

  const pickedFormat = React.useMemo(() => {
    if (!support) return null;
    return pickVideoMime(videoFormatById("webm-vp9").mime, support);
  }, [support]);

  const handleSubtitleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      setSubtitleText(text);
    });
    event.target.value = "";
  };

  const handleBurn = React.useCallback(async () => {
    if (!source || !meta || !pickedFormat?.mime || cues.length === 0 || running) return;
    setError(null);
    setOutputBlob(null);
    setStage("processing");
    setPercent(0);
    setCaption("Rendering captions in real time...");

    const run = runCanvasRecorder({
      file: source,
      mime: pickedFormat.mime,
      width: meta.width,
      height: meta.height,
      fps: 30,
      includeAudio: true,
      videoKbps: 3500,
      audioKbps: 128,
      overlay: (ctx, frame) => {
        const cue = findActiveCue(cues, frame.time);
        if (!cue) return;
        drawCaptionOverlay(ctx, cue, frame.width, frame.height, {
          position,
          style,
          fontScale,
          textColor,
          accentColor,
          marginPercent,
        });
      },
      onTick: (tick) => {
        if (tick.percent !== null) setPercent(Math.round(tick.percent * 100));
        if (tick.remaining !== null) {
          setCaption(`Recording frame overlay · ${formatDuration(tick.remaining)} left`);
        }
      },
    });
    recorderRef.current = run;

    try {
      const outcome = await run.result;
      const ext = pickedFormat.mime.includes("mp4") ? "mp4" : "webm";
      const base = source.name.replace(/\.[^.]+$/, "").trim() || "video";
      setOutputBlob(outcome.blob);
      setOutputFilename(`${base}-captioned.${ext}`);
      setStage("complete");
      setPercent(100);
      setCaption("Captioned video ready");
      recordJob(
        { id: "video-caption-burner", category: "video", processing: "local" },
        {
          status: "success",
          fileName: source.name,
          outputName: `${base}-captioned.${ext}`,
          inputBytes: source.size,
          outputBytes: outcome.blob.size,
        },
      );
    } catch (caught) {
      if (caught instanceof Error && caught.message === "Cancelled.") {
        setStage("idle");
        setPercent(null);
        return;
      }
      setStage("idle");
      setPercent(null);
      setError(caught instanceof Error ? caught.message : "Caption burn-in failed.");
    } finally {
      recorderRef.current = null;
    }
  }, [
    source,
    meta,
    pickedFormat,
    cues,
    running,
    position,
    style,
    fontScale,
    textColor,
    accentColor,
    marginPercent,
  ]);

  const handleReset = React.useCallback(() => {
    recorderRef.current?.cancel("Cancelled.");
    setOutputBlob(null);
    setError(null);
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
            Captions are painted onto each frame via Canvas + MediaRecorder so typography stays sharp with zero missing WASM fonts. Encoding runs in real time (about the length of your clip).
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
              dropzoneLabel="Drop a video file to burn captions into"
              dropzoneHint="Supports browser-playable MP4, WebM, and MOV"
              lockWhileRunning
            />

            <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field
                label={`Subtitles (${cues.length} ${cues.length === 1 ? "cue" : "cues"})`}
                action={
                  <div className="flex items-center gap-2">
                    <input
                      ref={srtInputRef}
                      type="file"
                      accept=".srt,.vtt,text/plain"
                      onChange={handleSubtitleFile}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      onClick={() => srtInputRef.current?.click()}
                      disabled={running}
                      className="inline-flex min-h-8 items-center gap-1.5 text-xs font-medium text-brand-500 hover:underline sm:min-h-0"
                    >
                      <Upload className="size-3" aria-hidden="true" />
                      Load .SRT / .VTT
                    </button>
                  </div>
                }
              >
                {(ids) => (
                  <Textarea
                    id={ids.id}
                    rows={6}
                    value={subtitleText}
                    onChange={(e) => setSubtitleText(e.target.value)}
                    disabled={running}
                    placeholder="Paste SRT or VTT subtitles here..."
                    className="font-mono text-base sm:text-xs"
                  />
                )}
              </Field>

              <Field label="Caption position">
                {() => (
                  <Segmented
                    label="Caption position"
                    options={POSITION_OPTIONS}
                    value={position}
                    onChange={setPosition}
                    disabled={running}
                  />
                )}
              </Field>

              <Field label="Caption style">
                {() => (
                  <Segmented
                    label="Caption style"
                    options={STYLE_OPTIONS}
                    value={style}
                    onChange={setStyle}
                    disabled={running}
                  />
                )}
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Text size"
                  action={<span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{Math.round(fontScale * 100)}%</span>}
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={0.7}
                      max={1.6}
                      step={0.05}
                      value={fontScale}
                      onChange={(e) => setFontScale(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
                <Field
                  label="Vertical safe margin"
                  action={<span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{marginPercent}%</span>}
                >
                  {(ids) => (
                    <Slider
                      id={ids.id}
                      min={4}
                      max={26}
                      step={1}
                      value={marginPercent}
                      onChange={(e) => setMarginPercent(Number(e.target.value))}
                      disabled={running}
                    />
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Text color">
                  {(ids) => (
                    <div className="flex items-center gap-2">
                      <input
                        id={ids.id}
                        type="color"
                        value={textColor}
                        onChange={(e) => setTextColor(e.target.value)}
                        disabled={running}
                        className="h-9 w-12 cursor-pointer rounded-lg border border-[var(--surface-line)] bg-transparent p-0.5"
                      />
                      <span className="font-mono text-xs uppercase text-[var(--text-muted)]">{textColor}</span>
                    </div>
                  )}
                </Field>
                <Field label="Highlight pill color">
                  {(ids) => (
                    <div className="flex items-center gap-2">
                      <input
                        id={ids.id}
                        type="color"
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        disabled={running || style !== "pill"}
                        className="h-9 w-12 cursor-pointer rounded-lg border border-[var(--surface-line)] bg-transparent p-0.5 disabled:opacity-40"
                      />
                      <span className="font-mono text-xs uppercase text-[var(--text-muted)]">{accentColor}</span>
                    </div>
                  )}
                </Field>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                variant="primary"
                onClick={handleBurn}
                disabled={!source || !meta || !pickedFormat?.mime || cues.length === 0 || running}
                loading={running}
                className="w-full sm:w-auto"
              >
                <MessageSquareText className="size-4" aria-hidden="true" />
                Burn captions
              </Button>
              {running ? (
                <Button
                  variant="secondary"
                  onClick={() => recorderRef.current?.cancel("Cancelled.")}
                  className="w-full sm:w-auto"
                >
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

            {error ? <ToolError title={error} onRetry={handleBurn} /> : null}
          </div>
        }
        right={
          <div className="flex flex-col gap-4">
            {!source ? (
              <ToolEmptyState
                icon={<MessageSquareText className="size-5" />}
                title="Live caption preview"
                description="Drop a video and load .SRT or .VTT subtitles to check placement, readability, and vertical safe areas before burning them in."
              />
            ) : outputBlob && outputUrl ? (
              <ResultsPanel title="Captioned video">
                <VideoPreview
                  file={outputBlob}
                  src={outputUrl}
                  caption={`${outputFilename} · ${formatBytes(outputBlob.size)}`}
                />
                <dl className="grid grid-cols-2 gap-3">
                  <Stat label="Cues burned" value={String(cues.length)} />
                  <Stat label="Output size" value={formatBytes(outputBlob.size)} />
                </dl>
                <DownloadButton
                  blob={outputBlob}
                  filename={outputFilename}
                  mime={outputBlob.type || "video/webm"}
                  label="Download captioned video"
                  caption={formatBytes(outputBlob.size)}
                  className="w-full sm:w-auto"
                />
              </ResultsPanel>
            ) : sourceUrl ? (
              <ResultsPanel title="Live caption preview">
                <div className="relative overflow-hidden rounded-xl border border-[var(--surface-line)] bg-black">
                  <video
                    controls
                    playsInline
                    preload="metadata"
                    src={sourceUrl}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    className="max-h-[26rem] w-full object-contain"
                  />
                  {activePreviewCue ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-4 flex justify-center"
                      style={{
                        top: position === "top" ? `${marginPercent}%` : position === "middle" ? "50%" : undefined,
                        bottom: position === "bottom" ? `${marginPercent}%` : undefined,
                        transform: position === "middle" ? "translateY(-50%)" : undefined,
                      }}
                    >
                      <span
                        className="max-w-[90%] whitespace-pre-line text-center font-bold leading-snug"
                        style={{
                          fontSize: `${Math.round(14 * fontScale)}px`,
                          color: textColor,
                          backgroundColor:
                            style === "box"
                              ? "rgba(9,9,11,0.78)"
                              : style === "pill"
                                ? accentColor
                                : "transparent",
                          padding: style === "outline" ? "0" : "4px 10px",
                          borderRadius: style === "outline" ? "0" : "6px",
                          textShadow:
                            style === "outline"
                              ? "-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000"
                              : undefined,
                        }}
                      >
                        {activePreviewCue.text}
                      </span>
                    </div>
                  ) : null}
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Preview cue:{" "}
                  {activePreviewCue
                    ? `${formatCueTimestamp(activePreviewCue.startSec)} – ${formatCueTimestamp(activePreviewCue.endSec)}`
                    : "No cues parsed"}
                </p>
              </ResultsPanel>
            ) : null}
          </div>
        }
      />
    </ToolShell>
  );
}
