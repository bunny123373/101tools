/**
 * FFmpeg.wasm speech-prep and multi-format caption engine for MP3/audio files.
 *
 * Pure formatting, parsing, shifting, splitting, and FFmpeg arg builder helpers
 * are exported without browser side effects so they can be verified directly
 * with `npx tsx scripts/test-audio-captions.ts`.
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
import { parseSubtitles, type SubtitleCue } from "./subtitle-burn";

export { ConversionError, MAX_INPUT_BYTES, type ConversionPhase, type SubtitleCue };

export type CaptionPrepBitrate = 32 | 48 | 64;
export type CaptionExportFormat = "srt" | "vtt" | "lrc" | "txt";

export interface AudioCaptionPrepOptions {
  startSec?: number;
  endSec?: number;
  bitrateKbps?: CaptionPrepBitrate;
  stripMetadata?: boolean;
}

export interface RawTranscriptSegment {
  start?: number;
  end?: number;
  startSec?: number;
  endSec?: number;
  text: string;
}

export interface CaptionPrepCallbacks {
  onPhase?: (phase: ConversionPhase | "analyzing") => void;
  onProgress?: (ratio: number) => void;
  onLog?: (line: string) => void;
  signal?: AbortSignal;
}

export interface CaptionPrepResult {
  blob: Blob;
  filename: string;
  bytes: number;
  elapsedMs: number;
  inputBytes: number;
  commandPreview: {
    ffmpeg: string;
    ffmpegSkill: string;
  };
  logTail: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, "0");
}

export function buildOutputCaptionName(sourceName: string, ext: string): string {
  const base = sourceName.replace(/\.[^.]+$/, "").trim() || "audio";
  const safeBase = base.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80);
  const safeExt = ext.replace(/^\.+/, "").toLowerCase() || "srt";
  return `${safeBase}.${safeExt}`;
}

export function buildSpeechPrepArgs(
  inputName: string,
  outputName: string,
  options: AudioCaptionPrepOptions = {},
): string[] {
  const bitrate: CaptionPrepBitrate =
    options.bitrateKbps === 32 || options.bitrateKbps === 64 ? options.bitrateKbps : 48;
  const start =
    options.startSec !== undefined && Number.isFinite(options.startSec) && options.startSec > 0
      ? options.startSec
      : 0;
  const end =
    options.endSec !== undefined && Number.isFinite(options.endSec) && options.endSec > start
      ? options.endSec
      : undefined;

  const args: string[] = [];
  if (start > 0) args.push("-ss", start.toFixed(3));
  args.push("-i", inputName);
  if (end !== undefined) args.push("-t", (end - start).toFixed(3));
  args.push("-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", `${bitrate}k`);
  if (options.stripMetadata !== false) args.push("-map_metadata", "-1");
  args.push("-y", outputName);
  return args;
}

export function buildFfmpegCaptionCommandPreview(
  inputName: string,
  outputName: string,
  options: AudioCaptionPrepOptions = {},
): { ffmpeg: string; ffmpegSkill: string } {
  const safeIn = inputName.trim() || "input.mp3";
  const safeOut = outputName.trim() || "speech-ready.mp3";
  const srtOut = buildOutputCaptionName(safeIn, "srt");
  const args = buildSpeechPrepArgs(safeIn, safeOut, options);
  const quote = (token: string) => (/\s/.test(token) ? `"${token}"` : token);
  const ffmpeg = `ffmpeg ${args.map(quote).join(" ")}`;

  const skillParts = ["ffmpeg-skill", "edit", quote(safeIn), "-o", quote(srtOut), "--captions", "auto"];
  if (options.startSec && options.startSec > 0) {
    skillParts.push("--from", options.startSec.toFixed(1));
  }
  if (options.endSec && options.endSec > (options.startSec ?? 0)) {
    skillParts.push("--to", options.endSec.toFixed(1));
  }
  return {
    ffmpeg,
    ffmpegSkill: skillParts.join(" "),
  };
}

/* -------------------------------------------------------------------------- */
/*  Timestamp formatting                                                      */
/* -------------------------------------------------------------------------- */

export function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const h = Math.floor(safeMs / 3_600_000);
  const m = Math.floor((safeMs % 3_600_000) / 60_000);
  const s = Math.floor((safeMs % 60_000) / 1000);
  const ms = safeMs % 1000;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

export function formatVttTimestamp(seconds: number): string {
  return formatSrtTimestamp(seconds).replace(",", ".");
}

export function formatLrcTimestamp(seconds: number): string {
  const safeCs = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 100));
  const m = Math.floor(safeCs / 6000);
  const s = Math.floor((safeCs % 6000) / 100);
  const cs = safeCs % 100;
  return `${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
}

/* -------------------------------------------------------------------------- */
/*  Cue normalization, parsing, shifting, splitting                           */
/* -------------------------------------------------------------------------- */

export function sanitizeCueSequence(cues: readonly SubtitleCue[]): SubtitleCue[] {
  return cues
    .map((cue) => {
      const startSec = Math.max(0, Number.isFinite(cue.startSec) ? cue.startSec : 0);
      const rawEnd = Number.isFinite(cue.endSec) ? cue.endSec : startSec + 2;
      const endSec = Math.max(startSec + 0.1, rawEnd);
      return {
        startSec,
        endSec,
        text: cue.text.trim(),
      };
    })
    .filter((cue) => cue.text.length > 0)
    .sort((a, b) => a.startSec - b.startSec)
    .map((cue, idx) => ({
      index: idx + 1,
      startSec: Number(cue.startSec.toFixed(3)),
      endSec: Number(cue.endSec.toFixed(3)),
      text: cue.text,
    }));
}

export function segmentsToCues(
  segments: readonly RawTranscriptSegment[],
  transcript = "",
  durationSec?: number,
): SubtitleCue[] {
  if (segments.length > 0) {
    const mapped: SubtitleCue[] = [];
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const text = (seg.text ?? "").trim();
      if (!text) continue;
      const prevEnd = mapped.length > 0 ? mapped[mapped.length - 1].endSec : 0;
      const startRaw = seg.startSec ?? seg.start ?? prevEnd;
      const startSec = Number.isFinite(startRaw) ? Math.max(0, startRaw) : prevEnd;
      const endRaw = seg.endSec ?? seg.end;
      const fallbackEnd =
        i + 1 < segments.length
          ? Math.max(startSec + 0.5, segments[i + 1].startSec ?? segments[i + 1].start ?? startSec + 3)
          : durationSec && durationSec > startSec
            ? durationSec
            : startSec + 3;
      const endSec =
        endRaw !== undefined && Number.isFinite(endRaw) && endRaw > startSec ? endRaw : fallbackEnd;
      mapped.push({ index: mapped.length + 1, startSec, endSec, text });
    }
    if (mapped.length > 0) return sanitizeCueSequence(mapped);
  }

  const cleanText = transcript.trim();
  if (!cleanText) return [];

  const sentences = cleanText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length === 0) return [];

  const totalChars = sentences.reduce((sum, s) => sum + Math.max(4, s.length), 0);
  const totalDuration =
    durationSec && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : Math.max(sentences.length * 3, totalChars / 15);

  let cursor = 0;
  const cues: SubtitleCue[] = sentences.map((text, idx) => {
    const weight = Math.max(4, text.length) / totalChars;
    const sliceDur = Math.max(0.8, totalDuration * weight);
    const startSec = cursor;
    const endSec = idx === sentences.length - 1 ? Math.max(startSec + 0.8, totalDuration) : startSec + sliceDur;
    cursor = endSec;
    return { index: idx + 1, startSec, endSec, text };
  });

  return sanitizeCueSequence(cues);
}

export function shiftCues(cues: readonly SubtitleCue[], offsetSec: number): SubtitleCue[] {
  if (!Number.isFinite(offsetSec) || Math.abs(offsetSec) < 1e-6) {
    return sanitizeCueSequence(cues);
  }
  return sanitizeCueSequence(
    cues.map((cue) => ({
      ...cue,
      startSec: Math.max(0, cue.startSec + offsetSec),
      endSec: Math.max(0.1, cue.endSec + offsetSec),
    })),
  );
}

function splitTextIntoChunks(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (next.length <= maxChars) {
      current = next;
    } else {
      chunks.push(current);
      current = words[i];
    }
  }
  chunks.push(current);
  return chunks;
}

export function splitLongCues(cues: readonly SubtitleCue[], maxChars = 46): SubtitleCue[] {
  const limit = clamp(Math.round(maxChars), 18, 120);
  const out: SubtitleCue[] = [];
  for (const cue of sanitizeCueSequence(cues)) {
    const flat = cue.text.replace(/\s+/g, " ").trim();
    if (flat.length <= limit) {
      out.push(cue);
      continue;
    }
    const chunks = splitTextIntoChunks(flat, limit);
    if (chunks.length <= 1) {
      out.push(cue);
      continue;
    }
    const duration = Math.max(0.2, cue.endSec - cue.startSec);
    const totalChars = chunks.reduce((sum, ch) => sum + ch.length, 0);
    let cursor = cue.startSec;
    chunks.forEach((chunk, idx) => {
      const part = (chunk.length / totalChars) * duration;
      const startSec = cursor;
      const endSec = idx === chunks.length - 1 ? cue.endSec : Math.min(cue.endSec, cursor + part);
      cursor = endSec;
      out.push({
        index: out.length + 1,
        startSec,
        endSec: Math.max(startSec + 0.1, endSec),
        text: chunk,
      });
    });
  }
  return sanitizeCueSequence(out);
}

export function parseLrc(raw: string, fallbackLastDurationSec = 4): SubtitleCue[] {
  const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/);
  const timed: Array<{ timeSec: number; text: string }> = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const line of lines) {
    const matches = Array.from(line.matchAll(tagRegex));
    if (matches.length === 0) continue;
    const text = line.replace(tagRegex, "").trim();
    if (!text) continue;
    for (const match of matches) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const fracRaw = match[3] ?? "0";
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      if (!Number.isFinite(min) || !Number.isFinite(sec) || !Number.isFinite(frac)) continue;
      timed.push({ timeSec: min * 60 + sec + frac, text });
    }
  }

  timed.sort((a, b) => a.timeSec - b.timeSec);
  const cues: SubtitleCue[] = timed.map((entry, idx) => {
    const next = timed[idx + 1];
    const endSec =
      next && next.timeSec > entry.timeSec
        ? next.timeSec
        : entry.timeSec + Math.max(0.5, fallbackLastDurationSec);
    return {
      index: idx + 1,
      startSec: entry.timeSec,
      endSec,
      text: entry.text,
    };
  });
  return sanitizeCueSequence(cues);
}

export function parseAnyCaptions(raw: string): SubtitleCue[] {
  if (raw.includes("-->")) {
    return sanitizeCueSequence(parseSubtitles(raw));
  }
  if (/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(raw)) {
    return parseLrc(raw);
  }
  return [];
}

/**
 * Extracts clean sung lyric lines, ignoring blank lines, section headers
 * such as `[Chorus]` / `(Intro)`, and optional LRC time prefixes.
 */
export function parseOfficialLyricsLines(rawLyrics: string): string[] {
  return rawLyrics
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, "").trim())
    .filter((line) => {
      if (!line) return false;
      if (/^\[[^\]]{1,40}\]$/.test(line)) return false;
      if (/^\([^)]{1,40}\)$/.test(line)) return false;
      return true;
    });
}

/**
 * Aligns official lyric text onto existing caption cues while strictly
 * preserving every cue's `startSec` and `endSec` timestamps.
 *
 * - Exact line-count match: 1-to-1 replacement preserving original timing.
 * - More lyric lines than cues: groups consecutive full lines by cue weight.
 * - Fewer lyric lines than cues: distributes words sequentially by cue weight.
 */
export function alignLyricsToCues(
  cues: readonly SubtitleCue[],
  rawLyrics: string,
): SubtitleCue[] {
  const cleanCues = sanitizeCueSequence(cues);
  const lines = parseOfficialLyricsLines(rawLyrics);
  if (cleanCues.length === 0 || lines.length === 0) return cleanCues;

  if (lines.length === cleanCues.length) {
    return cleanCues.map((cue, idx) => ({
      ...cue,
      text: lines[idx] ?? cue.text,
    }));
  }

  const cueWeights = cleanCues.map((cue) => Math.max(1, cue.text.replace(/\s+/g, " ").trim().length));
  const totalCueWeight = cueWeights.reduce((sum, w) => sum + w, 0);

  if (lines.length > cleanCues.length) {
    const lineWeights = lines.map((line) => Math.max(1, line.length));
    const totalLineWeight = lineWeights.reduce((sum, w) => sum + w, 0);
    const aligned: SubtitleCue[] = [];
    let lineIdx = 0;
    let cumCue = 0;
    let cumLine = 0;

    for (let i = 0; i < cleanCues.length; i += 1) {
      cumCue += cueWeights[i] ?? 1;
      const targetShare = cumCue / totalCueWeight;
      const bucket: string[] = [];

      if (i === cleanCues.length - 1) {
        while (lineIdx < lines.length) {
          bucket.push(lines[lineIdx]!);
          lineIdx += 1;
        }
      } else {
        const remainingCuesAfter = cleanCues.length - 1 - i;
        while (lineIdx < lines.length - remainingCuesAfter) {
          const lineW = lineWeights[lineIdx] ?? 1;
          const nextShare = (cumLine + lineW) / totalLineWeight;
          if (bucket.length > 0 && Math.abs(nextShare - targetShare) > Math.abs(cumLine / totalLineWeight - targetShare)) {
            break;
          }
          bucket.push(lines[lineIdx]!);
          cumLine += lineW;
          lineIdx += 1;
          if (cumLine / totalLineWeight >= targetShare) break;
        }
      }

      aligned.push({
        ...cleanCues[i]!,
        text: bucket.length > 0 ? bucket.join("\n") : cleanCues[i]!.text,
      });
    }

    return sanitizeCueSequence(aligned);
  }

  // Fewer lyric lines than cues: distribute words proportionally while keeping original timestamps.
  const words = lines.join(" ").split(/\s+/).filter(Boolean);
  if (words.length < cleanCues.length) {
    // Not enough words for every cue — assign lines directly to the first cues.
    return sanitizeCueSequence(
      cleanCues.map((cue, idx) => ({
        ...cue,
        text: lines[idx] ?? cue.text,
      })),
    );
  }

  const aligned: SubtitleCue[] = [];
  let wordIdx = 0;
  let cumCue = 0;
  for (let i = 0; i < cleanCues.length; i += 1) {
    cumCue += cueWeights[i] ?? 1;
    const remainingCuesAfter = cleanCues.length - 1 - i;
    const targetWords =
      i === cleanCues.length - 1
        ? words.length
        : Math.min(
            words.length - remainingCuesAfter,
            Math.max(wordIdx + 1, Math.round((cumCue / totalCueWeight) * words.length)),
          );
    const slice = words.slice(wordIdx, targetWords);
    wordIdx = targetWords;
    aligned.push({
      ...cleanCues[i]!,
      text: slice.length > 0 ? slice.join(" ") : cleanCues[i]!.text,
    });
  }

  return sanitizeCueSequence(aligned);
}

/* -------------------------------------------------------------------------- */
/*  Exporters                                                                 */
/* -------------------------------------------------------------------------- */

export function formatSrt(cues: readonly SubtitleCue[]): string {
  const clean = sanitizeCueSequence(cues);
  if (clean.length === 0) return "";
  return (
    clean
      .map(
        (cue) =>
          `${cue.index}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text}`,
      )
      .join("\n\n") + "\n"
  );
}

export function formatVtt(cues: readonly SubtitleCue[]): string {
  const clean = sanitizeCueSequence(cues);
  if (clean.length === 0) return "";
  const body = clean
    .map(
      (cue) =>
        `${formatVttTimestamp(cue.startSec)} --> ${formatVttTimestamp(cue.endSec)}\n${cue.text}`,
    )
    .join("\n\n");
  return `WEBVTT\n\n${body}\n`;
}

export function formatLrc(cues: readonly SubtitleCue[]): string {
  const clean = sanitizeCueSequence(cues);
  if (clean.length === 0) return "";
  return (
    clean
      .map((cue) => `[${formatLrcTimestamp(cue.startSec)}]${cue.text.replace(/\s*\n\s*/g, " ")}`)
      .join("\n") + "\n"
  );
}

export function formatPlainText(cues: readonly SubtitleCue[]): string {
  return sanitizeCueSequence(cues)
    .map((cue) => cue.text.replace(/\s+/g, " ").trim())
    .join("\n");
}

export function formatCaptions(cues: readonly SubtitleCue[], format: CaptionExportFormat): string {
  switch (format) {
    case "vtt":
      return formatVtt(cues);
    case "lrc":
      return formatLrc(cues);
    case "txt":
      return formatPlainText(cues);
    case "srt":
    default:
      return formatSrt(cues);
  }
}

/* -------------------------------------------------------------------------- */
/*  Browser FFmpeg.wasm speech-prep runner                                    */
/* -------------------------------------------------------------------------- */

/**
 * Converts/trims any audio or video file locally into a compact mono 16 kHz MP3
 * optimized for fast caption transcription under the 18 MB upload ceiling.
 */
export async function prepareAudioForCaptions(
  file: File,
  options: AudioCaptionPrepOptions = {},
  callbacks: CaptionPrepCallbacks = {},
): Promise<CaptionPrepResult> {
  if (file.size > MAX_INPUT_BYTES) {
    throw new ConversionError(
      `File exceeds the ${Math.round(MAX_INPUT_BYTES / (1024 * 1024))} MB browser limit.`,
      { userFacing: true },
    );
  }

  const { onPhase, onProgress, onLog, signal } = callbacks;
  const ext = extensionOf(file.name) || "mp3";
  const inputName = `cap-in.${ext}`;
  const outputName = "cap-speech.mp3";
  const args = buildSpeechPrepArgs(inputName, outputName, options);

  const ffmpeg = await loadFFmpeg((phase) => onPhase?.(phase));
  if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });

  const collector = createLogCollector(40);
  const handleLog = ({ type, message }: { type: string; message: string }) => {
    collector.onLog({ type, message });
    onLog?.(message);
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
    const { fetchFile } = await import("@ffmpeg/util");
    onPhase?.("analyzing");
    await ffmpeg.writeFile(inputName, await fetchFile(file));

    onPhase?.("converting");
    const exitCode = await ffmpeg.exec(args);
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (exitCode !== 0) {
      throw new ConversionError("FFmpeg could not prepare this audio file for captions.", {
        userFacing: true,
        cause: collector.tail(),
      });
    }

    const raw = (await ffmpeg.readFile(outputName)) as Uint8Array;
    if (raw.byteLength === 0) {
      throw new ConversionError("FFmpeg returned an empty audio file.", { userFacing: true });
    }

    const bytes = new Uint8Array(raw);
    const outName = buildOutputCaptionName(file.name, "speech.mp3");
    return {
      blob: new Blob([bytes], { type: "audio/mpeg" }),
      filename: outName,
      bytes: bytes.byteLength,
      elapsedMs: performance.now() - startedAt,
      inputBytes: file.size,
      commandPreview: buildFfmpegCaptionCommandPreview(file.name, outName, options),
      logTail: collector.tail(),
    };
  } catch (error) {
    if (signal?.aborted) throw new ConversionError("Cancelled.", { userFacing: true });
    if (error instanceof ConversionError) throw error;
    if (isMemoryError(error)) {
      throw new ConversionError(
        "Your browser ran out of memory processing this file. Try trimming a shorter section or closing other tabs.",
        { userFacing: true, cause: error },
      );
    }
    throw new ConversionError("Audio preparation failed unexpectedly.", {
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
