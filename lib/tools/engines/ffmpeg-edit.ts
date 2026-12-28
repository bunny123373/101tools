/**
 * Single-pass FFmpeg.wasm video & loudness engine.
 *
 * Inspired by `kajisho5/ffmpeg-skill`'s single-pass `edit`, `make_short`,
 * `loudness`, and `probe`/`check` architecture — implemented 100% locally in
 * the browser on top of the existing `@ffmpeg/ffmpeg` loader in `ffmpeg-mp3.ts`.
 *
 * Pure builder & parser functions are exported without browser side effects so
 * they can be verified directly with `tsx scripts/test-ffmpeg-edit.ts`.
 */

import {
  ConversionError,
  MAX_INPUT_BYTES,
  createLogCollector,
  extensionOf,
  isMemoryError,
  loadFFmpeg,
  resetFFmpeg,
  type ConversionPhase,
} from "./ffmpeg-mp3";

export { ConversionError, MAX_INPUT_BYTES, type ConversionPhase };

/* -------------------------------------------------------------------------- */
/*  Shared types                                                              */
/* -------------------------------------------------------------------------- */

export type VideoQualityPreset = "high" | "balanced" | "compact";

export const QUALITY_CRF: Record<VideoQualityPreset, number> = {
  high: 20,
  balanced: 25,
  compact: 30,
};

export type EditAspectPreset = "keep" | "16:9" | "9:16" | "1:1" | "4:5";
export type EditRotatePreset = 0 | 90 | 180 | 270;
export type EditAudioMode = "keep" | "mute" | "loudnorm" | "gain";
export type EditLookPreset = "none" | "grayscale" | "warm" | "cool" | "punch";

export interface SinglePassEditOptions {
  /** Input-side seek start in seconds (0 or omitted = start of file). */
  startSec?: number;
  /** End time in seconds (omitted = end of file). */
  endSec?: number;
  /** Total source duration in seconds, needed to place end fades accurately. */
  sourceDurationSec?: number;
  /** Aspect ratio conversion via smart center crop. */
  aspect?: EditAspectPreset;
  /** Target max width in pixels (even integer). 0 or omitted keeps source size. */
  maxWidth?: number;
  /** Playback speed multiplier (0.25x to 4x). */
  speed?: number;
  /** Clockwise rotation in degrees. */
  rotate?: EditRotatePreset;
  /** Mirror horizontally. */
  flipH?: boolean;
  /** Fade in/out duration in seconds (video + audio when enabled). */
  fadeInSec?: number;
  fadeOutSec?: number;
  /** Visual color grade look. */
  look?: EditLookPreset;
  /** Audio pipeline mode. */
  audioMode?: EditAudioMode;
  /** Volume gain in dB when `audioMode === "gain"` (-20 to +12 dB). */
  volumeDb?: number;
  /** H.264 quality preset. */
  quality?: VideoQualityPreset;
  /** Strip container metadata (`-map_metadata -1`). Defaults to true. */
  stripMetadata?: boolean;
}

export type ShortsMode = "blur-fill" | "crop-center" | "pad-solid";
export type ShortsResolution = "1080x1920" | "720x1280";

export interface ShortsConvertOptions {
  mode?: ShortsMode;
  resolution?: ShortsResolution;
  /** Hex background color (without `#` or with `#`) used by `pad-solid`. */
  padColor?: string;
  /** Blur sigma for `blur-fill`. Defaults to 20. */
  blurStrength?: number;
  startSec?: number;
  endSec?: number;
  /** Normalize audio to -14 LUFS for YouTube Shorts / Reels / TikTok. */
  normalizeAudio?: boolean;
  quality?: VideoQualityPreset;
}

export type LoudnessFormat = "wav" | "mp3" | "flac";

export interface LoudnessOptions {
  /** Integrated loudness target in LUFS (e.g. -14 streaming, -16 podcast, -23 broadcast). */
  targetI?: number;
  /** Maximum true peak in dBTP (e.g. -1.5 or -1.0). */
  targetTp?: number;
  /** Target loudness range in LU (e.g. 11). */
  targetLra?: number;
  /** Output container/codec. */
  format?: LoudnessFormat;
  /** Bitrate for MP3 output (kbps). */
  bitrateKbps?: number;
}

export interface LoudnessMetrics {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  outputI: number;
  outputTp: number;
  outputLra: number;
  outputThresh: number;
  targetOffset: number;
  normalizationType: string;
}

export interface ProbeSummary {
  durationSec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  audioSampleRateHz: number | null;
  audioChannels: string | null;
  rawSummary: string;
}

export interface EditRunCallbacks {
  onPhase?: (phase: ConversionPhase | "analyzing" | "verifying") => void;
  onProgress?: (ratio: number) => void;
  onLog?: (line: string) => void;
  signal?: AbortSignal;
}

export interface VideoRunResult {
  blob: Blob;
  filename: string;
  bytes: number;
  elapsedMs: number;
  commandPreview: string;
  probe: ProbeSummary;
  logTail: string;
}

export interface LoudnessRunResult {
  blob: Blob;
  filename: string;
  bytes: number;
  elapsedMs: number;
  format: LoudnessFormat;
  measured: LoudnessMetrics;
  finalMetrics: LoudnessMetrics | null;
  logTail: string;
}

/* -------------------------------------------------------------------------- */
/*  Pure helpers & filter builders                                            */
/* -------------------------------------------------------------------------- */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeHexColor(raw: string | undefined): string {
  const cleaned = (raw ?? "09090b").replace(/^#/, "").trim();
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toLowerCase() : "09090b";
}

function formatFloat(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

/**
 * Splits any speed multiplier in `[0.25, 4]` into valid FFmpeg `atempo` stages,
 * because a single `atempo` filter only accepts values in `[0.5, 2.0]`.
 */
export function buildAtempoChain(speed: number): string[] {
  let remaining = clamp(Number.isFinite(speed) ? speed : 1, 0.25, 4);
  const filters: string[] = [];
  while (remaining > 2.0 + 1e-6) {
    filters.push("atempo=2");
    remaining /= 2;
  }
  while (remaining < 0.5 - 1e-6) {
    filters.push("atempo=0.5");
    remaining *= 2;
  }
  if (Math.abs(remaining - 1) > 1e-4) {
    filters.push(`atempo=${formatFloat(remaining, 4)}`);
  }
  return filters;
}

function aspectRatioExpr(aspect: EditAspectPreset): string | null {
  switch (aspect) {
    case "16:9":
      return "16/9";
    case "9:16":
      return "9/16";
    case "1:1":
      return "1";
    case "4:5":
      return "4/5";
    default:
      return null;
  }
}

function lookFilter(look: EditLookPreset): string | null {
  switch (look) {
    case "grayscale":
      return "hue=s=0";
    case "warm":
      return "eq=contrast=1.04:saturation=1.14:brightness=0.02,colorbalance=rs=0.06:gs=0.02:bs=-0.05";
    case "cool":
      return "eq=contrast=1.04:saturation=0.95,colorbalance=rs=-0.04:gs=0.01:bs=0.07";
    case "punch":
      return "eq=contrast=1.12:saturation=1.18:brightness=0.01";
    default:
      return null;
  }
}

function trimFlags(startSec?: number, endSec?: number): { seek: string[]; duration: string[]; effectiveDuration: number | null } {
  const start = startSec && Number.isFinite(startSec) && startSec > 0 ? startSec : 0;
  const end = endSec !== undefined && Number.isFinite(endSec) && endSec > start ? endSec : undefined;
  const seek = start > 0 ? ["-ss", start.toFixed(3)] : [];
  const duration = end !== undefined ? ["-t", (end - start).toFixed(3)] : [];
  return {
    seek,
    duration,
    effectiveDuration: end !== undefined ? end - start : null,
  };
}

/**
 * Builds the single-pass FFmpeg argument list for `Single-Pass Video Editor`.
 * Combines trim, aspect crop, scaling, rotation, flip, speed, color look,
 * fades, and audio normalization/gain in ONE libx264/AAC encode pass.
 */
export function buildVideoEditArgs(
  inputName: string,
  outputName: string,
  options: SinglePassEditOptions = {},
): string[] {
  const {
    startSec,
    endSec,
    sourceDurationSec,
    aspect = "keep",
    maxWidth = 0,
    speed = 1,
    rotate = 0,
    flipH = false,
    fadeInSec = 0,
    fadeOutSec = 0,
    look = "none",
    audioMode = "keep",
    volumeDb = 0,
    quality = "balanced",
    stripMetadata = true,
  } = options;

  const { seek, duration, effectiveDuration } = trimFlags(startSec, endSec);
  const clampedSpeed = clamp(Number.isFinite(speed) ? speed : 1, 0.25, 4);
  const vFilters: string[] = [];
  const aFilters: string[] = [];

  if (rotate === 90) vFilters.push("transpose=1");
  else if (rotate === 180) vFilters.push("transpose=2,transpose=2");
  else if (rotate === 270) vFilters.push("transpose=2");

  if (flipH) vFilters.push("hflip");

  const ratio = aspectRatioExpr(aspect);
  if (ratio) {
    vFilters.push(`crop='if(gt(a,${ratio}),ih*(${ratio}),iw)':'if(gt(a,${ratio}),ih,iw/(${ratio}))'`);
  }

  if (maxWidth > 0 && Number.isFinite(maxWidth)) {
    const evenWidth = Math.max(128, Math.round(maxWidth / 2) * 2);
    vFilters.push(`scale='min(${evenWidth},iw)':-2`);
  }

  const grade = lookFilter(look);
  if (grade) vFilters.push(grade);

  if (Math.abs(clampedSpeed - 1) > 1e-4) {
    vFilters.push(`setpts=PTS/${formatFloat(clampedSpeed, 4)}`);
    aFilters.push(...buildAtempoChain(clampedSpeed));
  }

  const safeFadeIn = Math.max(0, Number.isFinite(fadeInSec) ? fadeInSec : 0);
  const safeFadeOut = Math.max(0, Number.isFinite(fadeOutSec) ? fadeOutSec : 0);
  const rawClipDur =
    effectiveDuration ??
    (sourceDurationSec && Number.isFinite(sourceDurationSec)
      ? Math.max(0, sourceDurationSec - (startSec ?? 0))
      : null);
  const outClipDur = rawClipDur !== null ? rawClipDur / clampedSpeed : null;

  if (safeFadeIn > 0) {
    vFilters.push(`fade=t=in:st=0:d=${formatFloat(safeFadeIn, 2)}`);
    aFilters.push(`afade=t=in:st=0:d=${formatFloat(safeFadeIn, 2)}`);
  }
  if (safeFadeOut > 0 && outClipDur !== null && outClipDur > safeFadeOut) {
    const startOut = Math.max(0, outClipDur - safeFadeOut);
    vFilters.push(`fade=t=out:st=${formatFloat(startOut, 2)}:d=${formatFloat(safeFadeOut, 2)}`);
    aFilters.push(`afade=t=out:st=${formatFloat(startOut, 2)}:d=${formatFloat(safeFadeOut, 2)}`);
  }

  // Always guarantee even dimensions + square pixels for universal H.264 playback.
  vFilters.push("scale='trunc(iw/2)*2':'trunc(ih/2)*2'", "setsar=1");

  if (audioMode === "loudnorm") {
    aFilters.push("loudnorm=I=-14:TP=-1.5:LRA=11");
  } else if (audioMode === "gain" && Math.abs(volumeDb) > 0.05) {
    aFilters.push(`volume=${formatFloat(clamp(volumeDb, -20, 12), 1)}dB`);
  }

  const args: string[] = [...seek, "-i", inputName, ...duration];
  if (stripMetadata) args.push("-map_metadata", "-1");
  if (vFilters.length > 0) args.push("-vf", vFilters.join(","));

  args.push(
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    String(QUALITY_CRF[quality]),
    "-pix_fmt",
    "yuv420p",
  );

  if (audioMode === "mute") {
    args.push("-an");
  } else {
    if (aFilters.length > 0) args.push("-af", aFilters.join(","));
    args.push("-c:a", "aac", "-b:a", "160k");
  }

  args.push("-movflags", "+faststart", "-f", "mp4", outputName);
  return args;
}

/**
 * Builds FFmpeg arguments for 9:16 vertical Shorts / Reels / TikTok conversion.
 */
export function buildShortsReframeArgs(
  inputName: string,
  outputName: string,
  options: ShortsConvertOptions = {},
): string[] {
  const {
    mode = "blur-fill",
    resolution = "1080x1920",
    padColor = "09090b",
    blurStrength = 20,
    startSec,
    endSec,
    normalizeAudio = true,
    quality = "balanced",
  } = options;

  const [wStr, hStr] = resolution.split("x");
  const w = Number(wStr) || 1080;
  const h = Number(hStr) || 1920;
  const { seek, duration } = trimFlags(startSec, endSec);
  const args: string[] = [...seek, "-i", inputName, ...duration, "-map_metadata", "-1"];

  if (mode === "blur-fill") {
    const sigma = Math.round(clamp(blurStrength, 5, 45));
    const graph = [
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=${sigma}:2[bg]`,
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=decrease[fg]`,
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[vout]`,
    ].join(";");
    args.push("-filter_complex", graph, "-map", "[vout]", "-map", "0:a?");
  } else if (mode === "crop-center") {
    args.push(
      "-vf",
      `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`,
    );
  } else {
    const color = sanitizeHexColor(padColor);
    args.push(
      "-vf",
      `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x${color},setsar=1`,
    );
  }

  if (normalizeAudio) {
    args.push("-af", "loudnorm=I=-14:TP=-1.5:LRA=11");
  }

  args.push(
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    String(QUALITY_CRF[quality]),
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    outputName,
  );
  return args;
}

/**
 * Pass 1 of EBU R128 loudness normalization: measures integrated loudness,
 * true peak, loudness range, threshold, and offset without writing media.
 */
export function buildLoudnormPass1Args(
  inputName: string,
  options: LoudnessOptions = {},
): string[] {
  const i = clamp(options.targetI ?? -14, -36, -5);
  const tp = clamp(options.targetTp ?? -1.5, -9, 0);
  const lra = clamp(options.targetLra ?? 11, 1, 20);
  return [
    "-i",
    inputName,
    "-vn",
    "-af",
    `loudnorm=I=${formatFloat(i, 1)}:TP=${formatFloat(tp, 1)}:LRA=${formatFloat(lra, 1)}:print_format=json`,
    "-f",
    "null",
    "-",
  ];
}

/**
 * Pass 2 of EBU R128 loudness normalization using the exact measured stats.
 */
export function buildLoudnormPass2Args(
  inputName: string,
  outputName: string,
  measured: LoudnessMetrics,
  options: LoudnessOptions = {},
): string[] {
  const i = clamp(options.targetI ?? -14, -36, -5);
  const tp = clamp(options.targetTp ?? -1.5, -9, 0);
  const lra = clamp(options.targetLra ?? 11, 1, 20);
  const format = options.format ?? "wav";
  const bitrateKbps = clamp(options.bitrateKbps ?? 192, 96, 320);

  const filter = [
    `loudnorm=I=${formatFloat(i, 1)}`,
    `TP=${formatFloat(tp, 1)}`,
    `LRA=${formatFloat(lra, 1)}`,
    `measured_I=${formatFloat(measured.inputI, 2)}`,
    `measured_TP=${formatFloat(measured.inputTp, 2)}`,
    `measured_LRA=${formatFloat(measured.inputLra, 2)}`,
    `measured_thresh=${formatFloat(measured.inputThresh, 2)}`,
    `offset=${formatFloat(measured.targetOffset, 2)}`,
    "linear=true",
    "print_format=json",
  ].join(":");

  const args = ["-i", inputName, "-vn", "-map_metadata", "-1", "-af", filter];

  if (format === "mp3") {
    args.push("-b:a", `${Math.round(bitrateKbps)}k`, "-ar", "48000", "-f", "mp3", outputName);
  } else if (format === "flac") {
    args.push("-compression_level", "8", "-f", "flac", outputName);
  } else {
    args.push("-c:a", "pcm_s16le", "-f", "wav", outputName);
  }
  return args;
}

/**
 * Extracts and validates the last JSON object printed by FFmpeg's `loudnorm` filter.
 */
export function parseLoudnormJson(logText: string): LoudnessMetrics | null {
  const matches = logText.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
  if (!matches || matches.length === 0) return null;

  const raw = matches[matches.length - 1];
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const num = (key: string): number | null => {
      const value = Number(parsed[key]);
      return Number.isFinite(value) ? value : null;
    };

    const inputI = num("input_i");
    const inputTp = num("input_tp");
    const inputLra = num("input_lra");
    const inputThresh = num("input_thresh");
    const outputI = num("output_i");
    const outputTp = num("output_tp");
    const outputLra = num("output_lra");
    const outputThresh = num("output_thresh");
    const targetOffset = num("target_offset");

    if (
      inputI === null ||
      inputTp === null ||
      inputLra === null ||
      inputThresh === null ||
      outputI === null ||
      outputTp === null ||
      outputLra === null ||
      outputThresh === null ||
      targetOffset === null
    ) {
      return null;
    }

    return {
      inputI,
      inputTp,
      inputLra,
      inputThresh,
      outputI,
      outputTp,
      outputLra,
      outputThresh,
      targetOffset,
      normalizationType: typeof parsed.normalization_type === "string" ? parsed.normalization_type : "dynamic",
    };
  } catch {
    return null;
  }
}

/**
 * Parses FFmpeg stderr lines into a concise media summary for post-run verification.
 */
export function probeMediaLog(logText: string): ProbeSummary {
  const durationMatch = logText.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const durationSec = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : null;

  const videoMatch = logText.match(/Stream #0:\d+[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b[^\n]*/);
  const width = videoMatch ? Number(videoMatch[1]) : null;
  const height = videoMatch ? Number(videoMatch[2]) : null;
  const fpsMatch = videoMatch ? videoMatch[0].match(/(\d+(?:\.\d+)?)\s*fps/) : null;
  const fps = fpsMatch ? Number(fpsMatch[1]) : null;

  const audioMatch = logText.match(/Stream #0:\d+[^\n]*Audio:[^\n]*?(\d+)\s*Hz,\s*([^,\n]+)/);
  const audioSampleRateHz = audioMatch ? Number(audioMatch[1]) : null;
  const audioChannels = audioMatch ? audioMatch[2].trim() : null;

  const parts: string[] = [];
  if (width && height) parts.push(`${width}x${height}`);
  if (fps) parts.push(`${fps} fps`);
  if (durationSec !== null && Number.isFinite(durationSec)) parts.push(`${durationSec.toFixed(1)}s`);
  if (audioSampleRateHz) parts.push(`${audioSampleRateHz} Hz${audioChannels ? ` ${audioChannels}` : ""}`);

  return {
    durationSec,
    width,
    height,
    fps,
    audioSampleRateHz,
    audioChannels,
    rawSummary: parts.join(" · ") || "Output verified",
  };
}

function buildOutputFilename(sourceName: string, suffix: string, ext: string): string {
  const base = sourceName.replace(/\.[^.]+$/, "").trim() || "media";
  return `${base}-${suffix}.${ext}`;
}

function formatCommandPreview(args: string[]): string {
  return `ffmpeg ${args.map((token) => (token.includes(" ") || token.includes(";") ? `"${token}"` : token)).join(" ")}`;
}

/* -------------------------------------------------------------------------- */
/*  Browser execution runners                                                 */
/* -------------------------------------------------------------------------- */

function assertFileWithinLimit(file: File, signal?: AbortSignal): void {
  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
  if (file.size > MAX_INPUT_BYTES) {
    throw new ConversionError(
      `That file is ${Math.round(file.size / 1024 / 1024)} MB. The browser FFmpeg engine stops at ${Math.round(
        MAX_INPUT_BYTES / 1024 / 1024,
      )} MB to avoid running out of tab memory.`,
      { userFacing: true },
    );
  }
}

async function runVideoPipeline(
  file: File,
  args: string[],
  inputName: string,
  outputName: string,
  outputFilename: string,
  callbacks: EditRunCallbacks,
): Promise<VideoRunResult> {
  const { onPhase, onProgress, onLog, signal } = callbacks;
  assertFileWithinLimit(file, signal);

  const ffmpeg = await loadFFmpeg((phase) => onPhase?.(phase));
  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

  const logs = createLogCollector(120);
  const handleLog = (entry: { type: string; message: string }) => {
    logs.onLog(entry);
    onLog?.(entry.message);
  };
  const handleProgress = ({ progress }: { progress: number }) => {
    onProgress?.(clamp(progress, 0, 1));
  };
  const handleAbort = () => {
    try {
      ffmpeg.terminate();
    } catch {
      // Worker may already be stopped.
    }
    resetFFmpeg();
  };

  signal?.addEventListener("abort", handleAbort, { once: true });
  ffmpeg.on("log", handleLog);
  ffmpeg.on("progress", handleProgress);

  const startedAt = performance.now();
  try {
    onPhase?.("converting");
    const { fetchFile } = await import("@ffmpeg/util");
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    const code = await ffmpeg.exec(args);
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (code !== 0) {
      throw new ConversionError(
        "FFmpeg could not finish this encode. Check the technical log below for details.",
        { userFacing: true, cause: logs.tail(16) },
      );
    }

    onPhase?.("verifying");
    const raw = (await ffmpeg.readFile(outputName)) as Uint8Array;
    if (raw.byteLength === 0) {
      throw new ConversionError("FFmpeg produced an empty file. Try adjusting the options or input clip.", {
        userFacing: true,
      });
    }

    const bytes = new Uint8Array(raw);
    const fullLog = logs.tail(80);
    const probe = probeMediaLog(fullLog);

    return {
      blob: new Blob([bytes], { type: "video/mp4" }),
      filename: outputFilename,
      bytes: bytes.byteLength,
      elapsedMs: performance.now() - startedAt,
      commandPreview: formatCommandPreview(args),
      probe,
      logTail: logs.tail(20),
    };
  } catch (error) {
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (error instanceof ConversionError) throw error;
    if (isMemoryError(error)) {
      throw new ConversionError(
        "Your browser ran out of memory processing this video. On mobile devices, try a shorter/smaller clip, choose 720×1280, or close other tabs.",
        { userFacing: true, cause: error },
      );
    }
    throw new ConversionError("The video processing failed unexpectedly.", {
      userFacing: true,
      cause: error,
    });
  } finally {
    signal?.removeEventListener("abort", handleAbort);
    ffmpeg.off("log", handleLog);
    ffmpeg.off("progress", handleProgress);
    if (!signal?.aborted) {
      await Promise.allSettled([ffmpeg.deleteFile(inputName), ffmpeg.deleteFile(outputName)]);
    }
  }
}

export async function runSinglePassVideoEdit(
  file: File,
  options: SinglePassEditOptions = {},
  callbacks: EditRunCallbacks = {},
): Promise<VideoRunResult> {
  const ext = extensionOf(file.name) || "mp4";
  const inputName = `edit-in.${ext}`;
  const outputName = "edit-out.mp4";
  const args = buildVideoEditArgs(inputName, outputName, options);
  return runVideoPipeline(
    file,
    args,
    inputName,
    outputName,
    buildOutputFilename(file.name, "edited", "mp4"),
    callbacks,
  );
}

export async function runShortsConvert(
  file: File,
  options: ShortsConvertOptions = {},
  callbacks: EditRunCallbacks = {},
): Promise<VideoRunResult> {
  const ext = extensionOf(file.name) || "mp4";
  const inputName = `shorts-in.${ext}`;
  const outputName = "shorts-out.mp4";
  const args = buildShortsReframeArgs(inputName, outputName, options);
  return runVideoPipeline(
    file,
    args,
    inputName,
    outputName,
    buildOutputFilename(file.name, "shorts-9x16", "mp4"),
    callbacks,
  );
}

export async function runLoudnessNormalize(
  file: File,
  options: LoudnessOptions = {},
  callbacks: EditRunCallbacks = {},
): Promise<LoudnessRunResult> {
  const { onPhase, onProgress, onLog, signal } = callbacks;
  assertFileWithinLimit(file, signal);

  const format = options.format ?? "wav";
  const mimeMap: Record<LoudnessFormat, string> = {
    wav: "audio/wav",
    mp3: "audio/mpeg",
    flac: "audio/flac",
  };
  const ext = extensionOf(file.name) || "wav";
  const inputName = `loud-in.${ext}`;
  const outputName = `loud-out.${format}`;

  const ffmpeg = await loadFFmpeg((phase) => onPhase?.(phase));
  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

  const pass1Lines: string[] = [];
  const pass2Lines: string[] = [];
  let activePass: 1 | 2 = 1;

  const handleLog = ({ message }: { type: string; message: string }) => {
    if (activePass === 1) pass1Lines.push(message);
    else pass2Lines.push(message);
    onLog?.(message);
  };
  const handleProgress = ({ progress }: { progress: number }) => {
    const ratio = clamp(progress, 0, 1);
    onProgress?.(activePass === 1 ? ratio * 0.45 : 0.45 + ratio * 0.55);
  };
  const handleAbort = () => {
    try {
      ffmpeg.terminate();
    } catch {
      // Worker may already be stopped.
    }
    resetFFmpeg();
  };

  signal?.addEventListener("abort", handleAbort, { once: true });
  ffmpeg.on("log", handleLog);
  ffmpeg.on("progress", handleProgress);

  const startedAt = performance.now();
  try {
    const { fetchFile } = await import("@ffmpeg/util");
    onPhase?.("analyzing");
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    const pass1Code = await ffmpeg.exec(buildLoudnormPass1Args(inputName, options));
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (pass1Code !== 0) {
      throw new ConversionError("FFmpeg could not analyze the loudness of this file.", {
        userFacing: true,
        cause: pass1Lines.slice(-14).join("\n"),
      });
    }

    const measured = parseLoudnormJson(pass1Lines.join("\n"));
    if (!measured) {
      throw new ConversionError(
        "Could not parse EBU R128 loudness measurements from FFmpeg output. The file may be silent or lack a valid audio track.",
        { userFacing: true, cause: pass1Lines.slice(-14).join("\n") },
      );
    }

    activePass = 2;
    onPhase?.("converting");
    const pass2Code = await ffmpeg.exec(
      buildLoudnormPass2Args(inputName, outputName, measured, options),
    );
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (pass2Code !== 0) {
      throw new ConversionError("FFmpeg failed during the loudness normalization pass.", {
        userFacing: true,
        cause: pass2Lines.slice(-14).join("\n"),
      });
    }

    onPhase?.("verifying");
    const raw = (await ffmpeg.readFile(outputName)) as Uint8Array;
    if (raw.byteLength === 0) {
      throw new ConversionError("FFmpeg produced an empty audio file.", { userFacing: true });
    }

    const bytes = new Uint8Array(raw);
    const finalMetrics = parseLoudnormJson(pass2Lines.join("\n"));

    return {
      blob: new Blob([bytes], { type: mimeMap[format] }),
      filename: buildOutputFilename(file.name, `${Math.round(Math.abs(options.targetI ?? -14))}lufs`, format),
      bytes: bytes.byteLength,
      elapsedMs: performance.now() - startedAt,
      format,
      measured,
      finalMetrics,
      logTail: pass2Lines.slice(-16).join("\n"),
    };
  } catch (error) {
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (error instanceof ConversionError) throw error;
    if (isMemoryError(error)) {
      throw new ConversionError(
        "Your browser ran out of memory normalizing this file. Try a shorter clip or close other open tabs.",
        { userFacing: true, cause: error },
      );
    }
    throw new ConversionError("Loudness normalization failed unexpectedly.", {
      userFacing: true,
      cause: error,
    });
  } finally {
    signal?.removeEventListener("abort", handleAbort);
    ffmpeg.off("log", handleLog);
    ffmpeg.off("progress", handleProgress);
    if (!signal?.aborted) {
      await Promise.allSettled([ffmpeg.deleteFile(inputName), ffmpeg.deleteFile(outputName)]);
    }
  }
}
