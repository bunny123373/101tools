/**
 * "Convert anything to MP3 / FLAC" — the engine that decides *which* engine runs.
 *
 * Why a router instead of one engine: the two engines have opposite strengths.
 *
 * The native path (Web Audio decode + the LAME port in `media.ts`) is fast,
 * dependency-free and instant to start, but it can only open what the browser
 * ships a demuxer for — MP3, WAV, M4A/AAC, OGG/Opus, FLAC. The FFmpeg.wasm path
 * opens nearly everything, but pays a one-off ~31 MB core download and encodes
 * several times slower than the native LAME build.
 *
 * So each file goes down whichever road it can actually travel: the native
 * engine when the browser can read the container, FFmpeg when it cannot or when
 * the requested output needs it. A folder of ordinary MP3s never touches the
 * 31 MB download; a folder of MKV and WMA files is not rejected for it.
 */

import {
  analyseAudio,
  decodeAudio,
  downmixToMono,
  encodeMp3,
  type AudioAnalysis,
} from "./media";
import {
  ConversionError,
  convertMedia,
  formatInfo,
  outputNameFor,
  type ConversionPhase,
} from "./ffmpeg-mp3";

/** Which engine actually did the work. Surfaced in the UI so nobody is guessing. */
export type AudioEngine = "native" | "ffmpeg";

/**
 * Output formats this router offers.
 *
 * Deliberately not the full `OutputFormat` union: MP4 belongs to the YouTube
 * tool, which is about ripping a video, not about converting audio. Offering it
 * here would invite someone to "convert an MP3 to MP4".
 */
export type AudioTarget = "mp3" | "flac";

export interface AnyAudioOptions {
  format?: AudioTarget;
  /** MP3 only. Ignored for FLAC, which has no target bitrate. */
  bitrateKbps?: number;
  /** MP3 only: 44100 or 48000, both of which the format is defined at. */
  sampleRateHz?: number;
  /** Downmix to one channel. Costs quality on stereo music, so it is opt-in. */
  mono?: boolean;
  /** FLAC only: encoder effort, 0–12. */
  compressionLevel?: number;
  /** Progress for the current file, 0–1. */
  onProgress?: (ratio: number) => void;
  /** "checking" covers the native decode probe, so the UI can say what it is doing. */
  onPhase?: (phase: "checking" | ConversionPhase) => void;
  signal?: AbortSignal;
}

export interface AnyAudioResult {
  blob: Blob;
  filename: string;
  bytes: number;
  engine: AudioEngine;
  elapsedMs: number;
  /**
   * Measured facts about the source. Zeroes when the browser could not decode
   * it, because in that case the duration came back with the FFmpeg result and
   * the native probe never ran.
   */
  analysis: AudioAnalysis | null;
  note: string;
}

/**
 * Convert one file to MP3 or FLAC, whichever engine can do it.
 *
 * The order matters: the native attempt is wrapped so that *only a decode
 * failure* falls through to FFmpeg. An encoding or out-of-memory failure is a
 * real error and is surfaced, not retried through a slower path that would
 * probably fail the same way after a 31 MB download.
 */
export async function convertAnyAudio(file: File, options: AnyAudioOptions = {}): Promise<AnyAudioResult> {
  const {
    format = "mp3",
    bitrateKbps = 192,
    sampleRateHz = 44100,
    mono = false,
    compressionLevel = 8,
    onProgress,
    onPhase,
    signal,
  } = options;

  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

  const startedAt = performance.now();

  /* ---------------------------------------------------------------------- */
  /*  Native path — MP3 only, and only when the browser can read the file    */
  /* ---------------------------------------------------------------------- */

  if (format === "mp3") {
    onPhase?.("checking");
    let buffer: AudioBuffer | null = null;
    try {
      buffer = await decodeAudio(file);
    } catch {
      // Expected for MKV, WMA, AIFF and friends. Falls through to FFmpeg.
      buffer = null;
    }

    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

    if (buffer && buffer.length > 0) {
      const analysis = analyseAudio(buffer);
      const prepared = mono ? await downmixToMono(buffer) : buffer;

      const blob = await encodeMp3(prepared, bitrateKbps, (percent) =>
        onProgress?.(Math.min(1, Math.max(0, percent / 100))),
      );

      if (blob.size === 0) {
        throw new ConversionError("The encoder produced an empty file.", { userFacing: true });
      }

      return {
        blob,
        filename: outputNameFor(file.name, "mp3"),
        bytes: blob.size,
        engine: "native",
        elapsedMs: performance.now() - startedAt,
        analysis,
        note: `${formatDurationSeconds(analysis.duration)} · ${bitrateKbps} kbps${
          mono ? " · mono" : ""
        } · peak ${Number.isFinite(analysis.peakDb) ? `${analysis.peakDb.toFixed(1)} dBFS` : "-inf dBFS"}`,
      };
    }
  }

  /* ---------------------------------------------------------------------- */
  /*  FFmpeg path — FLAC output, or any input the browser cannot open       */
  /* ---------------------------------------------------------------------- */

  onPhase?.("converting");

  const result = await convertMedia(file, {
    format,
    bitrateKbps,
    sampleRateHz,
    channels: mono ? 1 : 2,
    /**
     * Lossless means untouched, and the two halves are decided separately.
     *
     * A mono downmix needs `-ac 1` but does *not* need a resample, so
     * asking for one would silently turn a 96 kHz master into a 44.1 kHz one
     * and stop the output being a copy of the source.
     */
    keepSampleRate: format === "flac",
    keepChannels: format === "flac" && !mono,
    compressionLevel,
    onProgress,
    onPhase,
    signal,
  });

  const label = formatInfo(format).label;

  return {
    blob: result.blob,
    filename: result.filename,
    bytes: result.bytes,
    engine: "ffmpeg",
    elapsedMs: result.elapsedMs,
    analysis: null,
    note:
      format === "flac"
        ? `Lossless FLAC${mono ? " · downmixed to mono" : ""}`
        : `${label} at ${bitrateKbps} kbps${mono ? " · mono" : ""}`,
  };
}

/** Local copy so this engine has no dependency on a formatting module. */
function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}