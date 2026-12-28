/**
 * Subtitle parsing and Canvas burn-in renderer for Video Caption Burner.
 *
 * Why Canvas rendering instead of FFmpeg `subtitles=` filter here?
 * The standard `@ffmpeg/core@0.12.10` WASM bundle ships with no system fonts
 * under `/usr/share/fonts`. Painting captions directly onto the video frame
 * via Canvas + `MediaRecorder` guarantees crisp, accurate typography on every
 * device with live real-time preview and zero missing-font crashes.
 */

export interface SubtitleCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export type CaptionPosition = "bottom" | "middle" | "top";
export type CaptionStyle = "box" | "outline" | "pill";

export interface CaptionRenderOptions {
  position: CaptionPosition;
  style: CaptionStyle;
  /** Relative font size multiplier (0.7 to 1.6, where 1.0 = ~4.8% of video height). */
  fontScale: number;
  textColor: string;
  accentColor: string;
  /** Vertical safe-area margin as percentage of frame height (4 to 24). */
  marginPercent: number;
}

export function parseCueTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(",", ".");
  const match = cleaned.match(/^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

export function formatCueTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}` : `${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
}

/**
 * Parses standard `.SRT` and `.VTT` subtitle text into clean ordered cues.
 */
export function parseSubtitles(raw: string): SubtitleCue[] {
  const normalized = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^WEBVTT[^\n]*\n+/i, "");

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("NOTE "));

    if (lines.length === 0) continue;

    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex === -1) continue;

    const timingLine = lines[timingIndex];
    const [startRaw, endRest] = timingLine.split("-->");
    if (!startRaw || !endRest) continue;

    const endRaw = endRest.trim().split(/\s+/)[0] ?? "";
    const startSec = parseCueTimestamp(startRaw);
    const endSec = parseCueTimestamp(endRaw);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = lines
      .slice(timingIndex + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .trim();

    if (!text) continue;
    cues.push({
      index: cues.length + 1,
      startSec,
      endSec,
      text,
    });
  }

  return cues.sort((a, b) => a.startSec - b.startSec);
}

/**
 * Returns the active subtitle cue at `timeSec`, or `null` if none applies.
 */
export function findActiveCue(cues: readonly SubtitleCue[], timeSec: number): SubtitleCue | null {
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (timeSec >= cue.startSec && timeSec <= cue.endSec) return cue;
    if (cue.startSec > timeSec) break;
  }
  return null;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const result: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        result.push(current);
        current = words[i];
      }
    }
    result.push(current);
  }
  return result;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Draws the active caption cue onto a Canvas 2D context in output pixel space.
 */
export function drawCaptionOverlay(
  ctx: CanvasRenderingContext2D,
  cue: SubtitleCue,
  width: number,
  height: number,
  options: CaptionRenderOptions,
): void {
  const baseSize = Math.max(16, Math.round(height * 0.048 * options.fontScale));
  const lineHeight = Math.round(baseSize * 1.28);
  const maxTextWidth = Math.round(width * 0.84);
  const marginPx = Math.round((height * Math.max(4, Math.min(28, options.marginPercent))) / 100);

  ctx.save();
  ctx.font = `700 ${baseSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapLines(ctx, cue.text, maxTextWidth);
  if (lines.length === 0) {
    ctx.restore();
    return;
  }

  const blockHeight = lines.length * lineHeight;
  let centerY: number;
  if (options.position === "top") {
    centerY = marginPx + blockHeight / 2;
  } else if (options.position === "middle") {
    centerY = height / 2;
  } else {
    centerY = height - marginPx - blockHeight / 2;
  }

  const startY = centerY - blockHeight / 2 + lineHeight / 2;
  const maxLineWidth = Math.max(...lines.map((line) => ctx.measureText(line).width));
  const padX = Math.round(baseSize * 0.55);
  const padY = Math.round(baseSize * 0.3);

  if (options.style === "box") {
    const boxW = Math.min(width - 16, maxLineWidth + padX * 2);
    const boxH = blockHeight + padY * 1.4;
    ctx.fillStyle = "rgba(9, 9, 11, 0.78)";
    drawRoundedRect(
      ctx,
      width / 2 - boxW / 2,
      centerY - boxH / 2,
      boxW,
      boxH,
      Math.round(baseSize * 0.22),
    );
    ctx.fill();
  } else if (options.style === "pill") {
    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      const lineW = ctx.measureText(line).width;
      const pillW = Math.min(width - 16, lineW + padX * 1.6);
      const pillH = lineHeight * 0.92;
      ctx.fillStyle = options.accentColor || "rgba(9, 9, 11, 0.88)";
      drawRoundedRect(ctx, width / 2 - pillW / 2, y - pillH / 2, pillW, pillH, Math.round(baseSize * 0.25));
      ctx.fill();
    });
  }

  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;
    if (options.style === "outline") {
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = Math.max(3, Math.round(baseSize * 0.16));
      ctx.strokeStyle = "rgba(0, 0, 0, 0.92)";
      ctx.strokeText(line, width / 2, y);
    }
    ctx.fillStyle = options.textColor || "#ffffff";
    ctx.fillText(line, width / 2, y);
  });

  ctx.restore();
}

export const SAMPLE_SRT = `1
00:00:00,000 --> 00:00:03,200
Welcome! Replace this with your own SRT or VTT captions.

2
00:00:03,500 --> 00:00:06,800
Adjust size, style, and position for horizontal or vertical clips.
`;
