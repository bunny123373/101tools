/**
 * FFmpeg.wasm loader and MP3 conversion.
 *
 * Why this exists separately from `media.ts` and `dev.ts`: those engines use the
 * browser's native decoders, which cannot open a container or codec the Web
 * Audio API has no demuxer for. FFmpeg.wasm opens everything it was compiled
 * with. The cost is a ~31 MB core that has to be fetched before the first
 * conversion, which is why it is loaded on demand and never at import time.
 *
 * Everything here runs in the browser. No request is made to any server with
 * the user's media — the core binary itself is the only network fetch, and it
 * carries no user data.
 *
 * KNOWN GAP — read before deploying: the core is fetched from unpkg.com at
 * runtime rather than self-hosted. The trade-off was deliberate: vendoring
 * 31 MB of wasm into `public/` bloats the repository and the deploy artifact
 * for every visitor, including the ~95% who open this tool's URL by accident
 * from search and leave without converting anything.
 *
 * The consequence is that the engine depends on a third-party CDN being
 * reachable, and that first use needs internet. If this tool is ever promoted
 * out of beta, copy `@ffmpeg/core`'s `dist/umd` into `public/ffmpeg/`, point
 * `CORE_BASE` at `"/ffmpeg"`, and delete this note. That makes it offline-capable
 * and removes the external dependency, at the cost of the bundle size above.
 */

import type { FFmpeg } from "@ffmpeg/ffmpeg";

/**
 * Version pins, and they are deliberately NOT the same number.
 *
 * `@ffmpeg/ffmpeg` (the JS wrapper) is on 0.12.15. `@ffmpeg/core` (the wasm
 * binary) is only published up to **0.12.10**. Pinning the core to the
 * wrapper's version produced a 404 that surfaced to users as a generic
 * "could not load" — verified against the registry rather than assumed.
 *
 * Both are pinned exactly: an unpinned tag can swap the binary under an
 * already-cached page and change behaviour with no deploy on our side.
 */
const CORE_VERSION = "0.12.10";

const CORE_BASES = [
  `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
  `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`,
] as const;

export const FFMPEG_CORE_URL = `${CORE_BASES[0]}/ffmpeg-core.js`;
export const FFMPEG_WASM_URL = `${CORE_BASES[0]}/ffmpeg-core.wasm`;

/**
 * Same-origin ES module worker served from `public/ffmpeg/worker.js`.
 *
 * `@ffmpeg/ffmpeg@0.12.15` spawns `classWorkerURL` with `{ type: "module" }`.
 * Pointing at unpkg's `umd/814.ffmpeg.js` failed with:
 *   `Error: Cannot find module 'blob:...'`
 * because that pre-bundled worker replaces dynamic `import()` with a webpack
 * stub that rejects arbitrary URLs. Our clean module worker imports the ESM
 * core natively from its blob URL.
 */
const CLASS_WORKER_URL = "/ffmpeg/worker.js";

/**
 * Single-threaded core.
 *
 * The multithreaded build needs `SharedArrayBuffer`, which needs COOP/COEP, which
 * `next.config.ts` deliberately leaves off unless the operator opts in — it
 * would apply `require-corp` to every route in the app. Trading a site-wide
 * header change for maybe 2x on one tool is the wrong deal, so we take the
 * single-threaded core and keep the blast radius at zero.
 */
export const FFMPEG_MULTITHREADED = false;

export const MAX_INPUT_BYTES = 300 * 1024 * 1024;
/** Recommended ceiling on mobile devices where browser tabs have far less RAM. */
export const MOBILE_MAX_INPUT_BYTES = 100 * 1024 * 1024;

/** Kept short on purpose — a phone can lose several hundred MB of headroom. */
export const MIN_HEADROOM_BYTES = 200 * 1024 * 1024;

export function isMobileBrowser(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return Boolean(window.matchMedia?.("(pointer: coarse)").matches);
}

export function isMemoryError(error: unknown): boolean {
  const text = (
    error instanceof Error
      ? `${error.name} ${error.message} ${typeof error.cause === "string" ? error.cause : ""}`
      : String(error ?? "")
  ).toLowerCase();
  return (
    text.includes("out of memory") ||
    text.includes("memory access out of bounds") ||
    text.includes("cannot enlarge memory") ||
    text.includes("rangeerror") ||
    text.includes("array buffer allocation failed")
  );
}

/**
 * Every container this build can demux, grouped so the list stays readable.
 *
 * The native Web Audio path only opens what the browser implements a demuxer
 * for, which in practice is MP3, WAV, M4A/AAC, OGG/Opus and FLAC. Everything
 * else — MKV, AVI, WMA, AIFF, APE, WavPack, DSD — reaches this engine instead,
 * so the list here is deliberately far wider than the audio category set in
 * `lib/utils/files.ts`. Widening that shared set would be wrong: the other audio
 * tools decode natively and would then accept a file they cannot open.
 */
export const ACCEPTED_EXTENSIONS = [
  // Video containers, whose audio track is what we keep.
  "mp4",
  "m4v",
  "webm",
  "mov",
  "mkv",
  "avi",
  "flv",
  "wmv",
  "asf",
  "mpg",
  "mpeg",
  "m2v",
  "ts",
  "m2ts",
  "mts",
  "mxf",
  "ogv",
  "3gp",
  "vob",
  "rm",
  "rmvb",
  "divx",
  // Lossless audio.
  "flac",
  "wav",
  "aiff",
  "aif",
  "aifc",
  "alac",
  "ape",
  "wv",
  "tta",
  "mpc",
  "tak",
  "shn",
  "w64",
  "rf64",
  "caf",
  "au",
  "snd",
  "voc",
  // Lossy audio.
  "mp3",
  "mp2",
  "mp1",
  "m4a",
  "aac",
  "ogg",
  "oga",
  "opus",
  "spx",
  "wma",
  "amr",
  "ac3",
  "eac3",
  "dts",
  "ra",
  "mka",
  "ogx",
] as const;

export const ACCEPT_ATTRIBUTE = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "video/x-msvideo",
  "video/x-ms-wmv",
  "video/x-ms-asf",
  "video/mpeg",
  "video/ogg",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/vnd.wave",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/opus",
  "audio/flac",
  "audio/x-flac",
  "audio/x-aiff",
  "audio/aiff",
  "audio/x-ms-wma",
  "audio/x-monkeys-audio",
  "audio/x-wavpack",
  "audio/x-mpegurl",
  "audio/amr",
  "audio/ac3",
  "audio/vnd.dts",
  "audio/x-caf",
  "audio/basic",
  ...ACCEPTED_EXTENSIONS.map((ext) => `.${ext}`),
].join(",");

export type ConversionPhase = "loading" | "converting" | "done";

export interface ConvertOptions {
  /** Target container/codec pair. Defaults to audio-only MP3. */
  format?: OutputFormat;
  /** Audio bitrate, applied to both formats. */
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: 1 | 2;
  /**
   * FLAC only: encoder effort, 0 (fast, large) to 12 (slow, small).
   *
   * FFmpeg's default is 5. Anything above it costs real seconds per minute of
   * audio in wasm for single-digit percent gains, which is why the UI offers
   * three points rather than a thirteen-stop slider.
   */
  compressionLevel?: number;
  /**
   * Leave the source sample rate alone. Defaults to true for FLAC and false for
   * MP3/MP4, because those two formats *cannot* carry anything else — it is a
   * hard format constraint there rather than a choice.
   *
   * Separate from `keepChannels` on purpose: downmixing to mono does not require
   * resampling, and a FLAC request that had to resample "because of the mono
   * toggle" would quietly stop being a copy of the source.
   */
  keepSampleRate?: boolean;
  /** As above, for the channel count. */
  keepChannels?: boolean;
  /** H.264 quality for MP4 output. Lower is better quality and a bigger file. */
  crf?: number;
  /** Keep only [startSec, endSec]. Omit or omit `endSec` for "to the end". */
  trim?: { startSec?: number; endSec?: number };
  /** Normalise loudness to the streaming target (-14 LUFS). */
  normalize?: boolean;
  /** Progress sink; receives 0–1. */
  onProgress?: (ratio: number) => void;
  /** Distinguishes "downloading the 31 MB core" from "encoding your file". */
  onPhase?: (phase: ConversionPhase) => void;
  signal?: AbortSignal;
}

export interface ConvertResult {
  blob: Blob;
  filename: string;
  bytes: number;
  /** Wall-clock encode time, excluding the core download. */
  elapsedMs: number;
  format: OutputFormat;
}

export class ConversionError extends Error {
  /** True when the input is the problem rather than the browser or the core. */
  readonly userFacing: boolean;

  constructor(message: string, options?: { userFacing?: boolean; cause?: unknown }) {
    super(message);
    this.name = "ConversionError";
    this.userFacing = options?.userFacing ?? false;
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

/* -------------------------------------------------------------------------- */
/*  Output formats                                                            */
/* -------------------------------------------------------------------------- */

/**
 * What the user gets back.
 *
 * `mp3` is audio-only. `mp4` keeps a video stream and re-encodes it as H.264,
 * which is dramatically slower in wasm than LAME is — the UI warns about this
 * rather than letting someone discover it after waiting ten minutes on a
 * 10-minute clip. `flac` is the lossless option: it keeps the source sample
 * rate and channel count untouched, so a 5.1 or 96 kHz source stays 5.1 or
 * 96 kHz instead of being flattened to fit a format that cannot carry it.
 */
export type OutputFormat = "mp3" | "mp4" | "flac";

export const OUTPUT_FORMATS: readonly {
  id: OutputFormat;
  label: string;
  extension: string;
  mime: string;
  hint: string;
  /** Stem used when the input filename has nothing before its dot. */
  fallbackName: string;
  /** True when the output keeps every sample of the input. */
  lossless: boolean;
}[] = [
  {
    id: "mp3",
    label: "MP3",
    extension: "mp3",
    mime: "audio/mpeg",
    hint: "Audio only. Fast, and the right choice for listening.",
    fallbackName: "audio",
    lossless: false,
  },
  {
    id: "flac",
    label: "FLAC",
    extension: "flac",
    mime: "audio/flac",
    hint: "Lossless. Keeps the source sample rate and channel count, so nothing is thrown away.",
    fallbackName: "audio",
    lossless: true,
  },
  {
    id: "mp4",
    label: "MP4",
    extension: "mp4",
    mime: "video/mp4",
    hint: "Keeps the picture as H.264. Much slower to encode in the browser.",
    fallbackName: "video",
    lossless: false,
  },
] as const;

export function formatInfo(format: OutputFormat) {
  return OUTPUT_FORMATS.find((entry) => entry.id === format) ?? OUTPUT_FORMATS[0];
}

/* -------------------------------------------------------------------------- */
/*  YouTube link classification                                              */
/* -------------------------------------------------------------------------- */

export type LinkState =
  | { kind: "empty" }
  | { kind: "invalid"; message: string }
  | { kind: "video"; url: string; videoId: string }
  | { kind: "channel"; url: string }
  | { kind: "playlist"; url: string };

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

/**
 * Classifies a YouTube URL and returns the canonical watch page.
 *
 * This makes no network request, deliberately. Resolving a URL into a
 * streamable media URL requires either YouTube's internal player API or
 * signature extraction, and both are the thing this tool refuses to do — so the
 * only honest output is "here is the page, open it yourself".
 *
 * Kept as a pure function so the behaviour is testable without a DOM.
 */
export function classifyYouTubeUrl(raw: string): LinkState {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };

  let url: URL;
  try {
    url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      kind: "invalid",
      message: "That doesn't look like a URL. Paste the full link, including https://.",
    };
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { kind: "invalid", message: "Only http and https links are understood." };
  }

  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) {
    return {
      kind: "invalid",
      message: `That is a ${host} link, not a YouTube one. If you meant to convert a file, use the upload area below.`,
    };
  }

  if (url.pathname.startsWith("/playlist")) {
    return { kind: "playlist", url: `https://www.youtube.com${url.pathname}${url.search}` };
  }

  const id = host.endsWith("youtu.be")
    ? url.pathname.slice(1).split("/")[0]
    : (url.searchParams.get("v") ?? "");

  if (id && /^[\w-]{11}$/.test(id)) {
    return { kind: "video", url: `https://www.youtube.com/watch?v=${id}`, videoId: id };
  }

  if (
    url.pathname.startsWith("/channel/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/c/") ||
    url.pathname.startsWith("/user/")
  ) {
    return { kind: "channel", url: `https://www.youtube.com${url.pathname}` };
  }

  return {
    kind: "invalid",
    message:
      "That's a YouTube URL, but not a link to a single video. Copy the link from the browser address bar on the watch page.",
  };
}

/* -------------------------------------------------------------------------- */
/*  Filename helpers                                                          */
/* -------------------------------------------------------------------------- */

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
}

export function isSupported(file: { name: string; type?: string }): boolean {
  const ext = extensionOf(file.name);
  if ((ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) return true;
  // Some browsers report an empty or generic type for MKV/AVI; fall back to it
  // rather than rejecting a file FFmpeg would open happily.
  const type = (file.type ?? "").toLowerCase();
  return type.startsWith("video/") || type.startsWith("audio/");
}

export function outputNameFor(filename: string, format: OutputFormat): string {
  const base = filename.replace(/\.[^.]+$/, "") || formatInfo(format).fallbackName;
  return `${base}.${formatInfo(format).extension}`;
}

/* -------------------------------------------------------------------------- */
/*  Core loading                                                              */
/* -------------------------------------------------------------------------- */

let ffmpegPromise: Promise<FFmpeg> | null = null;

/**
 * Loads FFmpeg once per tab and reuses it for every later conversion.
 *
 * The promise is cached rather than the instance so two clicks during the
 * 31 MB download share one fetch instead of racing two.
 */
export function loadFFmpeg(onPhase?: (phase: ConversionPhase) => void): Promise<FFmpeg> {
  if (ffmpegPromise) return ffmpegPromise;

  ffmpegPromise = (async () => {
    onPhase?.("loading");
    let coreURL: string | null = null;
    let wasmURL: string | null = null;
    try {
      if (typeof WebAssembly === "undefined" || typeof Worker === "undefined") {
        throw new ConversionError(
          "This browser does not support WebAssembly or Web Workers required for local FFmpeg processing.",
          { userFacing: true },
        );
      }

      const [{ FFmpeg: FFmpegClass }] = await Promise.all([
        import("@ffmpeg/ffmpeg"),
      ]);

      const instance = new FFmpegClass();

      /**
       * Fetch each asset once with CDN fallback (unpkg -> jsDelivr) so mobile
       * networks that throttle one CDN still load reliably.
       */
      const fetchAssetWithFallback = async (filename: string, mimeType: string): Promise<string> => {
        let lastError: unknown = null;
        for (const base of CORE_BASES) {
          const url = `${base}/${filename}`;
          try {
            const response = await fetch(url);
            if (!response.ok) {
              lastError = new Error(`HTTP ${response.status} from ${url}`);
              continue;
            }
            const buffer = await response.arrayBuffer();
            return URL.createObjectURL(new Blob([buffer], { type: mimeType }));
          } catch (err) {
            lastError = err;
          }
        }
        throw new ConversionError(
          "Could not download the FFmpeg core from the CDN. Check your mobile data/Wi-Fi connection and try again.",
          { userFacing: true, cause: lastError },
        );
      };

      [coreURL, wasmURL] = await Promise.all([
        fetchAssetWithFallback("ffmpeg-core.js", "text/javascript"),
        fetchAssetWithFallback("ffmpeg-core.wasm", "application/wasm"),
      ]);

      // Use our same-origin ES module worker directly; works cleanly with CSP.
      const classWorkerURL = `${window.location.origin}${CLASS_WORKER_URL}`;

      await instance.load({ coreURL, wasmURL, classWorkerURL });
      return instance;
    } catch (error) {
      // Clear the cache so a retry re-downloads rather than replaying the failure.
      ffmpegPromise = null;
      if (isMemoryError(error)) {
        throw new ConversionError(
          "Your browser ran out of memory loading FFmpeg. Close other open tabs and try again.",
          { userFacing: true, cause: error },
        );
      }
      throw new ConversionError(
        error instanceof ConversionError
          ? error.message
          : "The FFmpeg core could not be loaded. Check your connection and try again.",
        { userFacing: true, cause: error },
      );
    } finally {
      // Free the ~31 MB blob backing buffers immediately after WASM instantiation
      // — critical to avoid tab kills on iOS Safari and Android Chrome.
      if (coreURL) URL.revokeObjectURL(coreURL);
      if (wasmURL) URL.revokeObjectURL(wasmURL);
    }
  })();

  return ffmpegPromise;
}

/** Test seam, and the escape hatch for the "load failed" retry button. */
export function resetFFmpeg(): void {
  ffmpegPromise = null;
}

export function isCoreLoaded(): boolean {
  return ffmpegPromise !== null;
}

/* -------------------------------------------------------------------------- */
/*  Conversion                                                                */
/* -------------------------------------------------------------------------- */

/** Turns FFmpeg's stderr tail into something a person can act on. */
function explain(log: string, format: OutputFormat): string {
  const text = log.toLowerCase();
  const label = formatInfo(format).label;
  if (text.includes("no such file or directory")) {
    return "FFmpeg could not read the file. It may be empty, corrupt, or still syncing from your device.";
  }
  if (text.includes("invalid data found when processing input")) {
    return "FFmpeg could not decode this file. It may be corrupt, or use a codec this build does not include.";
  }
  if (text.includes("does not contain any stream")) {
    return format === "mp4"
      ? "This file has no audio or video stream to convert."
      : `This file has no audio track, so there is nothing to convert to ${label}.`;
  }
  if (text.includes("video:") && text.includes("no such filter")) {
    return "This build could not encode the video stream to H.264. Try MP3, which only needs the audio encoder.";
  }
  if (text.includes("unknown format")) {
    return "FFmpeg does not recognise this file's container format.";
  }
  if (format === "mp4" && text.includes("audio")) {
    return "FFmpeg could not encode this file's audio to AAC. Try MP3 instead.";
  }
  return `The conversion to ${label} failed inside FFmpeg. The technical log is below.`;
}

/** Accumulates stderr during a run so a failure can explain itself. */
export function createLogCollector(limit = 40) {
  const lines: string[] = [];
  return {
    onLog: ({ message }: { type: string; message: string }) => {
      lines.push(message);
      if (lines.length > limit) lines.shift();
    },
    tail(count = 12): string {
      return lines.slice(-count).join("\n");
    },
  };
}

/**
 * Builds the FFmpeg argument vector for a target format.
 *
 * Exported so the exact flags are testable without a browser and a 31 MB
 * download — these strings are where a silent quality regression would hide.
 */
export function buildArgs(options: {
  inputName: string;
  outputName: string;
  format: OutputFormat;
  bitrateKbps: number;
  sampleRateHz: number;
  channels: number;
  compressionLevel: number;
  /** Leave the source sample rate alone. FLAC only. */
  keepSampleRate: boolean;
  /** Leave the source channel count alone. FLAC only. */
  keepChannels: boolean;
  crf: number;
  trim?: { startSec?: number; endSec?: number };
  normalize?: boolean;
}): string[] {
  const {
    inputName,
    outputName,
    format,
    bitrateKbps,
    sampleRateHz,
    channels,
    compressionLevel,
    keepSampleRate,
    keepChannels,
    crf,
    trim,
    normalize,
  } = options;

  /**
   * Input-side seek.
   *
   * `-ss` goes *before* `-i` so FFmpeg seeks by jumping to the nearest keyframe
   * and only decodes from there. Placed after `-i` it would decode the entire
   * lead-in and discard it, which on a long file costs minutes for nothing.
   * The cut lands on a keyframe rather than the exact frame, which is
   * imperceptible at the start of a trimmed clip.
   */
  const seek =
    trim?.startSec && trim.startSec > 0
      ? ["-ss", trim.startSec.toFixed(3)]
      : [];

  /**
   * `-t` (duration) rather than `-to` (absolute end) because `-t` is measured
   * from wherever the seek landed, so the same value works whether or not the
   * user set a start point. Omitting it converts to the end of the file.
   */
  const duration =
    trim?.endSec !== undefined && trim.startSec !== undefined && trim.endSec > trim.startSec
      ? ["-t", (trim.endSec - trim.startSec).toFixed(3)]
      : [];

  /**
   * EBU R128 normalisation to -14 LUFS, the target every streaming platform
   * normalises to, so the result will not need turning down on playback.
   *
   * `-af` applies to the audio stream only, leaving video untouched — which is
   * what makes it safe to run on an MP4.
   *
   * Note for the lossless path: `loudnorm` is a dynamic process, not a codec,
   * so asking for it with a FLAC target makes the output *not* lossless. The
   * callers therefore never set both, and the UI hides the toggle for FLAC.
   */
  const loudness = normalize ? ["-af", "loudnorm=I=-14:TP=-1.5:LRA=11"] : [];

  /**
   * Rate and channel count, emitted only when they are actually being changed.
   *
   * For MP3 and MP4 both are mandatory: those formats are defined at 44.1/48 kHz
   * and one or two channels, so anything else is a resample or a downmix. For
   * FLAC they are omitted by default, which is the whole point of the format — a
   * 5.1 track stays 5.1 and a 96 kHz master stays 96 kHz instead of being
   * flattened to fit a container that could not carry it.
   */
  const rate = keepSampleRate ? [] : ["-ar", String(sampleRateHz)];
  const ac = keepChannels ? [] : ["-ac", String(channels)];

  const audio = [
    "-map_metadata",
    "-1", // strip identifying metadata
    ...loudness,
    "-b:a",
    `${bitrateKbps}k`,
    ...rate,
    ...ac,
  ];

  if (format === "flac") {
    /**
     * FLAC, lossless.
     *
     * No `-b:a`: a lossless codec has no target bitrate, and passing one makes
     * FFmpeg warn that it is being ignored. `-compression_level` (0–12) is the
     * only quality/size dial, and higher means smaller and slower.
     *
     * `-sample_fmt` is deliberately omitted. FFmpeg's FLAC encoder writes 16- or
     * 32-bit samples and picks whichever matches the decoded source, so an
     * explicit `s32` here would double the size of every ordinary 16-bit file
     * for no gain — and an explicit `s16` would quietly truncate a 24-bit master.
     */
    return [
      ...seek,
      "-i",
      inputName,
      ...duration,
      "-vn", // drop any video stream; FLAC is audio-only
      "-map_metadata",
      "-1",
      ...loudness,
      ...rate,
      ...ac,
      "-compression_level",
      String(compressionLevel),
      "-f",
      "flac",
      outputName,
    ];
  }

  if (format === "mp3") {
    return [
      ...seek,
      "-i",
      inputName,
      ...duration,
      "-vn", // drop any video stream; MP3 is audio-only
      ...audio,
      "-f",
      "mp3",
      outputName,
    ];
  }

  /**
   * MP4 / H.264.
   *
   * `-preset ultrafast` is not optional here. The default preset spends most of
   * its time on motion estimation and psychovisual tuning that buys nothing
   * visible at CRF 28 — but in wasm it is the difference between a conversion
   * that finishes and one that appears to hang.
   *
   * `-pix_fmt yuv420p` because H.264 in 4:2:2 or 4:4:4 plays in Chrome and
   * fails in Safari, QuickTime and every phone gallery. Forcing 4:2:0 costs a
   * little chroma detail and makes the file actually portable.
   *
   * `-movflags +faststart` moves the index to the front so the file starts
   * playing before it has fully downloaded — without it a browser has to fetch
   * the whole file before it will play anything.
   */
  return [
    ...seek,
    "-i",
    inputName,
    ...duration,
    ...audio,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    outputName,
  ];
}

/** Parses "1:23", "83", "1:23.5" or "" into seconds. Returns undefined when blank/invalid. */
export function parseTimecode(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parts = trimmed.split(":");
  if (parts.length > 3) return undefined;
  let seconds = 0;
  for (const part of parts) {
    if (!/^\d+(\.\d+)?$/.test(part)) return undefined;
    seconds = seconds * 60 + Number(part);
  }
  return Number.isFinite(seconds) ? seconds : undefined;
}

export async function convertMedia(file: File, options: ConvertOptions = {}): Promise<ConvertResult> {
  const {
    format = "mp3",
    bitrateKbps = 192,
    sampleRateHz = 44100,
    channels = 2,
    compressionLevel = 8,
    keepSampleRate = formatInfo(format).lossless,
    keepChannels = formatInfo(format).lossless,
    crf = 28,
    trim,
    normalize = false,
    onProgress,
    onPhase,
    signal,
  } = options;

  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

  if (file.size > MAX_INPUT_BYTES) {
    throw new ConversionError(
      `That file is ${Math.round(file.size / 1024 / 1024)} MB. The in-browser engine stops at ${Math.round(
        MAX_INPUT_BYTES / 1024 / 1024,
      )} MB — a phone runs out of memory well before that.`,
      { userFacing: true },
    );
  }

  if (typeof SharedArrayBuffer === "undefined" && FFMPEG_MULTITHREADED) {
    throw new ConversionError(
      "This browser is not cross-origin isolated, so the multi-threaded core cannot start.",
      { userFacing: true },
    );
  }

  const ffmpeg = await loadFFmpeg(onPhase);
  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

  const inputName = `input.${extensionOf(file.name) || "bin"}`;
  const target = formatInfo(format);
  const outputName_ = `output.${target.extension}`;

  // FFmpeg reports progress and stderr on worker messages; both callbacks are
  // registered per run and torn down in `finally` so a second conversion cannot
  // write into the first one's state.
  const logs = createLogCollector();
  const handleProgress = ({ progress }: { progress: number }) => {
    // FFmpeg occasionally reports >1 while flushing the final packets.
    onProgress?.(Math.min(1, Math.max(0, progress)));
  };
  ffmpeg.on("progress", handleProgress);
  ffmpeg.on("log", logs.onLog);

  const startedAt = performance.now();

  try {
    onPhase?.("converting");
    const { fetchFile } = await import("@ffmpeg/util");
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    const code = await ffmpeg.exec(
      buildArgs({
        inputName,
        outputName: outputName_,
        format,
        bitrateKbps,
        sampleRateHz,
        channels,
        compressionLevel,
        keepSampleRate,
        keepChannels,
        crf,
        trim,
        normalize,
      }),
    );

    if (code !== 0) {
      const detail = logs.tail(12);
      throw new ConversionError(explain(detail, format), { userFacing: true, cause: detail });
    }

    const data = (await ffmpeg.readFile(outputName_)) as Uint8Array;
    if (data.byteLength === 0) {
      throw new ConversionError(
        format === "mp3"
          ? "FFmpeg produced an empty file. The input may have no decodable audio track."
          : `FFmpeg produced an empty file. This build cannot encode that input to ${target.label}.`,
        { userFacing: true },
      );
    }

    // Copy out of the wasm heap before deleting: `readFile` returns a view into
    // memory that `deleteFile` invalidates.
    const bytes = new Uint8Array(data);
    const blob = new Blob([bytes], { type: target.mime });

    return {
      blob,
      filename: outputNameFor(file.name, format),
      bytes: bytes.byteLength,
      elapsedMs: performance.now() - startedAt,
      format,
    };
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    if (isMemoryError(error)) {
      throw new ConversionError(
        "Your browser ran out of memory converting this file. On mobile devices, try a smaller or shorter clip, or close other tabs.",
        { userFacing: true, cause: error },
      );
    }
    throw new ConversionError("The conversion failed unexpectedly.", {
      userFacing: true,
      cause: error,
    });
  } finally {
    ffmpeg.off("progress", handleProgress);
    ffmpeg.off("log", logs.onLog);
    // Best-effort cleanup; a failure here must not mask a real result.
    await Promise.allSettled([ffmpeg.deleteFile(inputName), ffmpeg.deleteFile(outputName_)]);
  }
}