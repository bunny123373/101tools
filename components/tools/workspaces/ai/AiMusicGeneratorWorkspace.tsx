"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  Disc3,
  Download,
  FileText,
  Mic,
  Music,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Segmented, Select, Slider, Textarea } from "@/components/ui/form";
import { decodeAudio, encodeMp3, encodeWav, type Mp3Bitrate } from "@/lib/tools/engines/media";
import { downloadBlob } from "@/lib/utils/files";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

interface MusicNote {
  midi: number;
  startBeat: number;
  durationBeats: number;
  velocity?: number;
}

interface ComposedTrack {
  title: string;
  bpm: number;
  key: string;
  bars: number;
  lyrics: string;
  melody: MusicNote[];
  bass: MusicNote[];
  chords: { midis: number[]; startBeat: number; durationBeats: number }[];
  drums: {
    kick: number[];
    snare: number[];
    hihat: number[];
  };
}

interface LyricLine {
  text: string;
  isSection: boolean;
  startSec: number;
}

const KEY_OFFSETS: Record<string, number> = {
  C: 60,
  D: 62,
  E: 64,
  F: 65,
  G: 67,
  A: 57,
  "A Minor": 57,
  "C Minor": 60,
  "D Minor": 62,
  "E Minor": 64,
  "G Minor": 67,
};

const VOICES = [
  { id: "Kore", label: "Kore (Warm Female)" },
  { id: "Zephyr", label: "Zephyr (Bright Pop)" },
  { id: "Puck", label: "Puck (Upbeat Male)" },
  { id: "Charon", label: "Charon (Deep Soulful)" },
  { id: "Fenrir", label: "Fenrir (Bold Energetic)" },
] as const;

type VoiceId = (typeof VOICES)[number]["id"];

const DELIVERY_STYLES = [
  { id: "melodic", label: "Melodic & Expressive", prompt: "Warm, rhythmic, melodic vocal delivery with musical cadence and gentle pauses between lines" },
  { id: "rap", label: "Rhythmic / Hip-Hop", prompt: "Confident, tight rhythmic spoken-rap flow hitting steady beats with crisp diction" },
  { id: "ballad", label: "Soft Ballad", prompt: "Intimate, emotional, slow lyrical vocal performance with soft phrasing and breath" },
  { id: "indie", label: "Indie Dreamy", prompt: "Laid-back, airy, nostalgic indie vocal delivery with subtle warmth" },
  { id: "pop", label: "Energetic Pop", prompt: "Bright, upbeat, catchy pop vocal phrasing with strong energy on choruses" },
] as const;

function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function buildFallbackArrangement(
  prompt: string,
  genre: string,
  key: string,
  bpm: number,
  bars: number,
  lyrics: string,
): ComposedTrack {
  const root = KEY_OFFSETS[key] ?? 60;
  const isMinor = key.toLowerCase().includes("minor") || genre === "Lo-Fi" || genre === "Cinematic" || genre === "Hip-Hop";
  const scale = isMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const prog = isMinor ? [0, 5, 3, 4] : [0, 4, 5, 3];

  const chords: ComposedTrack["chords"] = [];
  const bass: MusicNote[] = [];
  const melody: MusicNote[] = [];

  for (let bar = 0; bar < bars; bar += 1) {
    const deg = prog[bar % prog.length]!;
    const chordRoot = root + scale[deg]!;
    const third = root + scale[(deg + 2) % 7]! + (deg + 2 >= 7 ? 12 : 0);
    const fifth = root + scale[(deg + 4) % 7]! + (deg + 4 >= 7 ? 12 : 0);
    chords.push({ midis: [chordRoot, third, fifth], startBeat: bar * 4, durationBeats: 4 });
    bass.push({ midi: chordRoot - 12, startBeat: bar * 4, durationBeats: 2, velocity: 95 });
    bass.push({ midi: chordRoot - 12, startBeat: bar * 4 + 2, durationBeats: 2, velocity: 85 });

    const pattern = genre === "Synthwave" || genre === "Electronic" ? [0, 2, 4, 2, 5, 4, 2, 1] : [0, 2, 4, 7];
    const stepDur = 4 / pattern.length;
    pattern.forEach((p, idx) => {
      const noteOffset = scale[(deg + p) % 7]! + (p >= 7 ? 12 : 0);
      melody.push({
        midi: root + 12 + noteOffset,
        startBeat: bar * 4 + idx * stepDur,
        durationBeats: stepDur * 0.85,
        velocity: 78,
      });
    });
  }

  const totalBeats = bars * 4;
  const kick: number[] = [];
  const snare: number[] = [];
  const hihat: number[] = [];
  for (let step = 0; step < totalBeats * 2; step += 1) {
    if (genre === "Electronic" || genre === "Synthwave" || genre === "Pop") {
      if (step % 2 === 0) kick.push(step * 0.5);
      if (step % 4 === 2) snare.push(step * 0.5);
      hihat.push(step * 0.5);
    } else if (genre === "Ambient" || genre === "Cinematic") {
      if (step % 8 === 0) kick.push(step * 0.5);
    } else {
      if (step % 8 === 0 || step % 8 === 5) kick.push(step * 0.5);
      if (step % 8 === 2 || step % 8 === 6) snare.push(step * 0.5);
      if (step % 2 === 0) hihat.push(step * 0.5);
    }
  }

  return {
    title: prompt.trim().slice(0, 48) || `${genre} Song in ${key}`,
    bpm,
    key,
    bars,
    lyrics,
    melody,
    bass,
    chords,
    drums: { kick, snare, hihat },
  };
}

/** Loops the arrangement cleanly across a target duration so vocals sit smoothly over the full song. */
function scheduleLoopedArrangement(
  ctx: BaseAudioContext,
  dest: AudioNode,
  track: ComposedTrack,
  totalDurationSec: number,
  genre: string,
) {
  const secPerBeat = 60 / track.bpm;
  const patternBeats = Math.max(4, track.bars * 4);
  const patternSec = patternBeats * secPerBeat;
  const loops = Math.max(1, Math.ceil(totalDurationSec / patternSec));

  const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i += 1) nd[i] = Math.random() * 2 - 1;

  for (let loopIdx = 0; loopIdx < loops; loopIdx += 1) {
    const startOffset = loopIdx * patternSec;
    if (startOffset >= totalDurationSec) break;

    // Chords
    for (const ch of track.chords) {
      const s = startOffset + ch.startBeat * secPerBeat;
      if (s >= totalDurationSec) continue;
      const d = Math.min(totalDurationSec - s, Math.max(0.1, ch.durationBeats * secPerBeat));
      for (const midi of ch.midis) {
        const osc = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = genre === "Synthwave" ? "sawtooth" : "triangle";
        osc.frequency.value = midiToFreq(midi);
        lp.type = "lowpass";
        lp.frequency.value = genre === "Lo-Fi" ? 900 : 1750;
        g.gain.setValueAtTime(0.001, s);
        g.gain.linearRampToValueAtTime(0.055, s + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, s + d);
        osc.connect(lp).connect(g).connect(dest);
        osc.start(s);
        osc.stop(s + d + 0.05);
      }
    }

    // Bass
    for (const note of track.bass) {
      const s = startOffset + note.startBeat * secPerBeat;
      if (s >= totalDurationSec) continue;
      const d = Math.min(totalDurationSec - s, Math.max(0.08, note.durationBeats * secPerBeat));
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = genre === "Electronic" || genre === "Synthwave" ? "sawtooth" : "sine";
      osc.frequency.value = midiToFreq(note.midi);
      lp.type = "lowpass";
      lp.frequency.value = 380;
      g.gain.setValueAtTime(0.001, s);
      g.gain.linearRampToValueAtTime(0.19, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, s + d);
      osc.connect(lp).connect(g).connect(dest);
      osc.start(s);
      osc.stop(s + d + 0.05);
    }

    // Soft lead melody (kept tasteful under vocals)
    for (const note of track.melody) {
      const s = startOffset + note.startBeat * secPerBeat;
      if (s >= totalDurationSec) continue;
      const d = Math.min(totalDurationSec - s, Math.max(0.06, note.durationBeats * secPerBeat));
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = genre === "Lo-Fi" || genre === "Ambient" ? "sine" : "triangle";
      osc.frequency.value = midiToFreq(note.midi);
      g.gain.setValueAtTime(0.001, s);
      g.gain.linearRampToValueAtTime(0.085, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, s + d);
      osc.connect(g).connect(dest);
      osc.start(s);
      osc.stop(s + d + 0.04);
    }

    // Drums
    for (const beat of track.drums.kick) {
      const s = startOffset + beat * secPerBeat;
      if (s >= totalDurationSec) continue;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.setValueAtTime(138, s);
      osc.frequency.exponentialRampToValueAtTime(42, s + 0.14);
      g.gain.setValueAtTime(0.28, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.18);
      osc.connect(g).connect(dest);
      osc.start(s);
      osc.stop(s + 0.2);
    }

    for (const beat of track.drums.snare) {
      const s = startOffset + beat * secPerBeat;
      if (s >= totalDurationSec) continue;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.13);
      src.connect(bp).connect(g).connect(dest);
      src.start(s);
      src.stop(s + 0.14);
    }

    for (const beat of track.drums.hihat) {
      const s = startOffset + beat * secPerBeat;
      if (s >= totalDurationSec) continue;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 7200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.042, s);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.045);
      src.connect(hp).connect(g).connect(dest);
      src.start(s);
      src.stop(s + 0.05);
    }
  }
}

function createReverbImpulse(ctx: BaseAudioContext, seconds = 1.6, decay = 2.6): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
    }
  }
  return impulse;
}

function encodeTrackMidi(track: ComposedTrack): Blob {
  const tpq = 480;
  const events: { tick: number; bytes: number[] }[] = [];
  const pushNote = (midi: number, startBeat: number, durBeats: number, vel: number) => {
    const s = Math.max(0, Math.round(startBeat * tpq));
    const e = Math.max(s + 1, Math.round((startBeat + durBeats) * tpq));
    events.push({ tick: s, bytes: [0x90, Math.max(0, Math.min(127, midi)), vel] });
    events.push({ tick: e, bytes: [0x80, Math.max(0, Math.min(127, midi)), 0] });
  };

  for (const n of track.melody) pushNote(n.midi, n.startBeat, n.durationBeats, n.velocity ?? 90);
  for (const n of track.bass) pushNote(n.midi, n.startBeat, n.durationBeats, n.velocity ?? 95);
  for (const ch of track.chords) {
    for (const m of ch.midis) pushNote(m, ch.startBeat, ch.durationBeats, 70);
  }
  events.sort((a, b) => a.tick - b.tick);

  const varLen = (v: number) => {
    let b = v & 0x7f;
    const out: number[] = [];
    while ((v >>= 7) > 0) {
      b <<= 8;
      b |= (v & 0x7f) | 0x80;
    }
    while (true) {
      out.push(b & 0xff);
      if (b & 0x80) b >>= 8;
      else break;
    }
    return out;
  };

  const mpqn = Math.round(60_000_000 / track.bpm);
  const trk: number[] = [0x00, 0xff, 0x51, 0x03, (mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff];
  let last = 0;
  for (const ev of events) {
    trk.push(...varLen(ev.tick - last), ...ev.bytes);
    last = ev.tick;
  }
  trk.push(0x00, 0xff, 0x2f, 0x00);

  const hdr = [
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (tpq >> 8) & 0xff, tpq & 0xff,
    0x4d, 0x54, 0x72, 0x6b,
    (trk.length >> 24) & 0xff, (trk.length >> 16) & 0xff, (trk.length >> 8) & 0xff, trk.length & 0xff,
  ];
  return new Blob([new Uint8Array([...hdr, ...trk])], { type: "audio/midi" });
}

function parseLyricLines(lyrics: string, vocalOffsetSec: number, vocalDurationSec: number): LyricLine[] {
  const rawLines = lyrics
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const sungLinesCount = Math.max(1, rawLines.filter((l) => !/^\[.*\]$/.test(l)).length);
  const effectiveDur = Math.max(4, vocalDurationSec);
  let sungIndex = 0;

  return rawLines.map((line) => {
    const isSection = /^\[.*\]$/.test(line);
    const startSec = vocalOffsetSec + (sungIndex / sungLinesCount) * effectiveDur;
    if (!isSection) sungIndex += 1;
    return { text: line, isSection, startSec };
  });
}

function formatLrc(lines: LyricLine[], title: string): string {
  const out = [`[ti:${title}]`, `[by:Balu Tools]`];
  for (const line of lines) {
    if (line.isSection) continue;
    const m = String(Math.floor(line.startSec / 60)).padStart(2, "0");
    const s = (line.startSec % 60).toFixed(2).padStart(5, "0");
    out.push(`[${m}:${s}]${line.text}`);
  }
  return out.join("\n");
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type BusyStep = null | "lyrics" | "vocals" | "mixing";
type PreviewStem = "full" | "vocals" | "instrumental";

function computeWaveformPeaks(buffer: AudioBuffer | null, barCount = 96): number[] {
  if (!buffer || buffer.length === 0) return [];
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const blockSize = Math.max(1, Math.floor(buffer.length / barCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i += 1) {
    const start = i * blockSize;
    const end = Math.min(buffer.length, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 64));
    let sumSq = 0;
    let count = 0;
    let localPeak = 0;
    for (let j = start; j < end; j += step) {
      const sample = ch1 ? (Math.abs(ch0[j]!) + Math.abs(ch1[j]!)) * 0.5 : Math.abs(ch0[j]!);
      if (sample > localPeak) localPeak = sample;
      sumSq += sample * sample;
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const combined = rms * 0.65 + localPeak * 0.35;
    if (combined > maxPeak) maxPeak = combined;
    rawPeaks.push(combined);
  }

  return rawPeaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
}

const EQ_PATTERN = [
  0.34, 0.52, 0.78, 0.61, 0.92, 0.48, 0.85, 0.72, 0.96, 0.58, 0.8, 0.44,
  0.9, 0.68, 0.82, 0.54, 0.98, 0.63, 0.76, 0.46, 0.88, 0.62, 0.42, 0.3,
] as const;

const IDLE_WAVE_BARS = [
  0.22, 0.35, 0.28, 0.48, 0.62, 0.4, 0.55, 0.34, 0.72, 0.58, 0.42, 0.66,
  0.5, 0.38, 0.6, 0.76, 0.44, 0.52, 0.68, 0.36, 0.46, 0.58, 0.3, 0.4,
  0.64, 0.52, 0.74, 0.45, 0.32, 0.54, 0.42, 0.66, 0.5, 0.38, 0.48, 0.28,
  0.56, 0.4, 0.3, 0.44, 0.26, 0.34, 0.22, 0.28, 0.2, 0.24, 0.18, 0.22,
] as const;

function MusicPreparingPanel({
  step,
  includeVocals,
  mode,
  genre,
  bpm,
  musicKey,
  voice,
}: {
  step: Exclude<BusyStep, null>;
  includeVocals: boolean;
  mode: "full" | "vocals" | "remix";
  genre: string;
  bpm: number;
  musicKey: string;
  voice: VoiceId;
}) {
  const [elapsedMs, setElapsedMs] = React.useState(0);
  const startedAtRef = React.useRef<number>(0);

  React.useEffect(() => {
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  const steps = React.useMemo(() => {
    if (mode === "remix") {
      return [{ id: "mixing" as const, label: "Applying mix levels" }];
    }
    if (mode === "vocals") {
      return [
        { id: "vocals" as const, label: "Recording AI vocals" },
        { id: "mixing" as const, label: "Mixing & mastering" },
      ];
    }
    return includeVocals
      ? [
          { id: "lyrics" as const, label: "Lyrics & beat" },
          { id: "vocals" as const, label: "AI vocals" },
          { id: "mixing" as const, label: "Mix & master" },
        ]
      : [
          { id: "lyrics" as const, label: "Beat arrangement" },
          { id: "mixing" as const, label: "Mix & master" },
        ];
  }, [includeVocals, mode]);

  const activeIdx = Math.max(
    0,
    steps.findIndex((item) => item.id === step),
  );
  const elapsedSeconds = (elapsedMs / 1000).toFixed(1);

  const headline =
    step === "lyrics"
      ? includeVocals
        ? "Writing lyrics & chord progression…"
        : "Composing your instrumental beat…"
      : step === "vocals"
        ? `Recording ${voice} vocal performance…`
        : "Blending beat, vocals & reverb…";

  const speedSec = step === "mixing" ? 0.72 : step === "vocals" ? 0.95 : 1.3;

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-brand-500/35 bg-[var(--surface-card)] p-5 sm:p-6"
      aria-live="polite"
    >
      {/* Breathing studio aura */}
      <div
        aria-hidden="true"
        className="ai-prepare-aura pointer-events-none absolute -inset-12 rounded-full bg-[radial-gradient(circle_at_center,color-mix(in_srgb,var(--color-brand-500)_18%,transparent),transparent_68%)]"
      />
      {/* Diagonal light shimmer sweep */}
      <div
        aria-hidden="true"
        className="ai-prepare-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/10 to-transparent"
      />

      <div className="relative flex flex-col items-center gap-4 text-center">
        {/* Animated equalizer spectrum */}
        <div
          aria-hidden="true"
          className="flex h-16 w-full max-w-md items-center justify-center gap-1 sm:gap-1.5"
        >
          {EQ_PATTERN.map((heightRatio, idx) => (
            <span
              key={idx}
              className="music-eq-bar w-1.5 rounded-full bg-gradient-to-t from-brand-600 via-brand-500 to-brand-400 sm:w-2"
              style={{
                height: `${Math.round(heightRatio * 100)}%`,
                animationDuration: `${(speedSec + (idx % 5) * 0.14).toFixed(2)}s`,
                animationDelay: `${((idx * 65) % 900)}ms`,
              }}
            />
          ))}
        </div>

        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
            <Disc3 className="music-disc-spin size-4 text-brand-500" aria-hidden="true" />
            <span>{headline}</span>
          </div>
          <p className="font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
            {elapsedSeconds}s elapsed · {genre} · {bpm} BPM · {musicKey}
            {includeVocals && mode !== "remix" ? ` · ${voice}` : ""}
          </p>
        </div>

        {/* Pipeline step tracker */}
        <ol className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 pt-1">
          {steps.map((item, idx) => {
            const done = idx < activeIdx;
            const current = idx === activeIdx;
            return (
              <li key={item.id} className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-[12px] transition-colors",
                    current
                      ? "font-medium text-[var(--text-ink)]"
                      : done
                        ? "text-emerald-500"
                        : "text-[var(--text-muted)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-4 place-items-center rounded-full border text-[9px] transition-colors",
                      current
                        ? "border-brand-500 bg-brand-500/20 text-brand-500"
                        : done
                          ? "border-emerald-500 bg-emerald-500/15 text-emerald-500"
                          : "border-[var(--surface-line)]",
                    )}
                  >
                    {done ? <Check className="size-2.5" strokeWidth={3} /> : idx + 1}
                  </span>
                  {item.label}
                </span>
                {idx < steps.length - 1 ? (
                  <span aria-hidden="true" className="text-[var(--text-muted)]">
                    ·
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function WaveformScrubber({
  peaks,
  currentTime,
  duration,
  vocalStartSec,
  onSeek,
  playing,
}: {
  peaks: number[];
  currentTime: number;
  duration: number;
  vocalStartSec: number | null;
  onSeek: (timeSec: number) => void;
  playing: boolean;
}) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [hoverRatio, setHoverRatio] = React.useState<number | null>(null);
  const draggingRef = React.useRef(false);

  const safeDuration = Math.max(0.01, duration);
  const progressRatio = Math.max(0, Math.min(1, currentTime / safeDuration));
  const bars = peaks.length > 0 ? peaks : [...IDLE_WAVE_BARS];
  const vocalMarkerRatio =
    vocalStartSec !== null && vocalStartSec > 0 && duration > vocalStartSec
      ? vocalStartSec / duration
      : null;

  const seekFromClientX = (clientX: number) => {
    const el = containerRef.current;
    if (!el || duration <= 0) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(ratio * duration);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setHoverRatio(ratio);
    if (draggingRef.current) {
      seekFromClientX(e.clientX);
    }
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      onSeek(Math.min(duration, currentTime + 5));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSeek(Math.max(0, currentTime - 5));
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div
        ref={containerRef}
        role="slider"
        tabIndex={0}
        aria-label="Seek audio position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          draggingRef.current = false;
          setHoverRatio(null);
        }}
        onKeyDown={handleKeyDown}
        className="group relative flex h-20 cursor-pointer touch-none select-none items-center gap-[2px] overflow-hidden rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        {/* Vocal entry cue line */}
        {vocalMarkerRatio !== null ? (
          <div
            aria-hidden="true"
            title={`Vocals enter at ${formatClock(vocalStartSec ?? 0)}`}
            className="pointer-events-none absolute inset-y-0 z-10 w-px bg-brand-400/45"
            style={{ left: `${vocalMarkerRatio * 100}%` }}
          />
        ) : null}

        {/* Waveform bars */}
        {bars.map((amp, i) => {
          const barRatio = (i + 0.5) / bars.length;
          const played = barRatio <= progressRatio;
          const hovered = hoverRatio !== null && barRatio <= hoverRatio && !played;
          const isNearPlayhead = playing && Math.abs(barRatio - progressRatio) < 0.025;
          return (
            <span
              key={i}
              aria-hidden="true"
              className={cn(
                "flex-1 rounded-full transition-colors duration-100",
                played
                  ? "bg-brand-500"
                  : hovered
                    ? "bg-brand-500/45"
                    : "bg-[var(--surface-line-strong)] group-hover:bg-[var(--text-muted)]/45",
              )}
              style={{
                height: `${Math.round(amp * 100)}%`,
                transform: isNearPlayhead ? "scaleY(1.12)" : "scaleY(1)",
              }}
            />
          );
        })}

        {/* Hover cursor guide */}
        {hoverRatio !== null && duration > 0 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-20 w-px bg-[var(--text-ink)]/40"
            style={{ left: `${hoverRatio * 100}%` }}
          >
            <span className="absolute left-1.5 top-1 rounded bg-[var(--surface-card-2)]/95 px-1 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-ink)] shadow-sm">
              {formatClock(hoverRatio * duration)}
            </span>
          </div>
        ) : null}

        {/* Active playhead line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 z-20 w-0.5 rounded-full bg-[var(--text-ink)] shadow-sm"
          style={{ left: `calc(${progressRatio * 100}% - 1px)` }}
        />
      </div>

      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
        <span>{formatClock(currentTime)}</span>
        {vocalMarkerRatio !== null ? (
          <span className="text-[10.5px] text-[var(--text-ink-dim)]">
            Vocals enter at {formatClock(vocalStartSec ?? 0)}
          </span>
        ) : null}
        <span>{formatClock(duration)}</span>
      </div>
    </div>
  );
}

interface FreeMusicSong {
  id: string;
  title: string | null;
  status: "failed" | "ready" | "generating";
  audio_url: string | null;
  cover_url: string | null;
  download_url: string | null;
  duration: number | null;
  lyrics: string | null;
  style: string | null;
}

interface FreeMusicTask {
  unique_id: string;
  status: "pending" | "running" | "partial" | "succeeded" | "failed";
  is_complete: boolean;
  error_message: string | null;
  songs: FreeMusicSong[];
}

const FREEMUSIC_MODEL_OPTIONS = [
  { id: "V2_5", label: "V2.5 (Balanced)" },
  { id: "V3", label: "V3 (High fidelity)" },
  { id: "V3_CREATIVE", label: "V3 Creative" },
  { id: "MurekaV8", label: "Mureka V8" },
  { id: "Lyria3Pro", label: "Lyria 3 Pro" },
  { id: "ElevenLabs", label: "ElevenLabs" },
  { id: "V2", label: "V2" },
  { id: "V1_PLUS", label: "V1 Plus" },
] as const;

const FREEMUSIC_EXTEND_MODEL_OPTIONS = [
  { id: "V2_5", label: "V2.5 (Balanced)" },
  { id: "V3", label: "V3 (High fidelity)" },
  { id: "V3_CREATIVE", label: "V3 Creative" },
  { id: "Extend Beta", label: "Extend Beta" },
  { id: "V2", label: "V2" },
  { id: "V1_PLUS", label: "V1 Plus" },
] as const;

const FREEMUSIC_REMIX_MODEL_OPTIONS = [
  { id: "V2_5", label: "V2.5 (Balanced)" },
  { id: "V3", label: "V3 (High fidelity)" },
  { id: "V3_CREATIVE", label: "V3 Creative" },
  { id: "Cover Beta", label: "Cover Beta" },
  { id: "V2", label: "V2" },
  { id: "V1_PLUS", label: "V1 Plus" },
] as const;

const FREEMUSIC_REPLACE_MODEL_OPTIONS = [
  { id: "V2_5", label: "V2.5 (Balanced)" },
  { id: "V3", label: "V3 (High fidelity)" },
  { id: "V3_CREATIVE", label: "V3 Creative" },
  { id: "V2", label: "V2" },
  { id: "V1_PLUS", label: "V1 Plus" },
] as const;

type EditMode = null | "extend" | "remix" | "replace";

const FREEMUSIC_STORAGE_KEY = "balu_freemusic_songs_v1";
const FREEMUSIC_PENDING_KEY = "balu_freemusic_pending_task_v1";
const FREEMUSIC_MAX_SAVED = 20;

function proxyMediaUrl(url: string): string {
  return `/api/ai/music-pro/media?url=${encodeURIComponent(url)}`;
}

function loadSavedFreeMusicSongs(): FreeMusicSong[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FREEMUSIC_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is FreeMusicSong =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as FreeMusicSong).id === "string" &&
          (item as FreeMusicSong).id.length > 0,
      )
      .slice(0, FREEMUSIC_MAX_SAVED);
  } catch {
    return [];
  }
}

function savePendingTaskId(uniqueId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (uniqueId) {
      window.localStorage.setItem(FREEMUSIC_PENDING_KEY, uniqueId);
    } else {
      window.localStorage.removeItem(FREEMUSIC_PENDING_KEY);
    }
  } catch {
    // Ignore storage quota/access errors
  }
}

function loadPendingTaskId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(FREEMUSIC_PENDING_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function mergeSongsList(prev: FreeMusicSong[], incoming: FreeMusicSong[]): FreeMusicSong[] {
  const byId = new Map<string, FreeMusicSong>();
  for (const s of incoming) byId.set(s.id, s);
  for (const s of prev) {
    if (!byId.has(s.id)) byId.set(s.id, s);
  }
  return Array.from(byId.values()).slice(0, FREEMUSIC_MAX_SAVED);
}

function isValidSongId(id: string | null | undefined): id is string {
  return typeof id === "string" && /^[1-9]\d*$/.test(id);
}

function FreeMusicProView({
  configured,
  onSwitchToStudio,
}: {
  configured: boolean | null;
  onSwitchToStudio: () => void;
}) {
  const [mode, setMode] = React.useState<"simple" | "custom">("simple");
  const [model, setModel] = React.useState<string>("V2_5");
  const [prompt, setPrompt] = React.useState("A warm acoustic folk song about a journey");
  const [style, setStyle] = React.useState("warm acoustic folk, fingerpicked guitar, heartfelt vocals");
  const [title, setTitle] = React.useState("");
  const [negativeTags, setNegativeTags] = React.useState("");
  const [instrumental, setInstrumental] = React.useState(false);
  const [vocalGender, setVocalGender] = React.useState<"" | "m" | "f">("");

  // Advanced Generate options
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [variations, setVariations] = React.useState<"1" | "2" | "3">("2");
  const [targetDuration, setTargetDuration] = React.useState("");
  const [styleWeight, setStyleWeight] = React.useState<number | null>(null);
  const [weirdness, setWeirdness] = React.useState<number | null>(null);

  const [busyPhase, setBusyPhase] = React.useState<null | "submit" | "generating" | "loading">(null);
  const [taskStatus, setTaskStatus] = React.useState<string | null>(null);
  const [cost, setCost] = React.useState<number | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [songs, setSongs] = React.useState<FreeMusicSong[]>([]);
  const [selectedSongId, setSelectedSongId] = React.useState<string | null>(null);

  const [audioPeaks, setAudioPeaks] = React.useState<number[]>([]);
  const [audioDuration, setAudioDuration] = React.useState(0);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [looping, setLooping] = React.useState(false);

  // Post-generation edit tools (Extend / Remix / Replace section)
  const [editMode, setEditMode] = React.useState<EditMode>(null);

  const [extendModel, setExtendModel] = React.useState<string>("V2_5");
  const [extendMode, setExtendMode] = React.useState<"custom" | "simple">("custom");
  const [extendType, setExtendType] = React.useState<"tail" | "head">("tail");
  const [extendContinueAt, setExtendContinueAt] = React.useState("30");
  const [extendTitle, setExtendTitle] = React.useState("");
  const [extendStyle, setExtendStyle] = React.useState("");
  const [extendPrompt, setExtendPrompt] = React.useState("");
  const [extendInstrumental, setExtendInstrumental] = React.useState(false);
  const [extendAudioWeight, setExtendAudioWeight] = React.useState(0.5);
  const [extendStyleWeight, setExtendStyleWeight] = React.useState(0.5);
  const [extendWeirdness, setExtendWeirdness] = React.useState(0.5);

  const [remixModel, setRemixModel] = React.useState<string>("V2_5");
  const [remixMode, setRemixMode] = React.useState<"custom" | "simple">("custom");
  const [remixTitle, setRemixTitle] = React.useState("");
  const [remixStyle, setRemixStyle] = React.useState("");
  const [remixPrompt, setRemixPrompt] = React.useState("");
  const [remixInstrumental, setRemixInstrumental] = React.useState(false);
  const [remixVocalGender, setRemixVocalGender] = React.useState<"" | "m" | "f">("");
  const [remixAudioWeight, setRemixAudioWeight] = React.useState(0.5);
  const [remixStyleWeight, setRemixStyleWeight] = React.useState(0.5);
  const [remixWeirdness, setRemixWeirdness] = React.useState(0.5);

  const [replaceModel, setReplaceModel] = React.useState<string>("V2_5");
  const [replaceStartS, setReplaceStartS] = React.useState("10");
  const [replaceEndS, setReplaceEndS] = React.useState("25");
  const [replaceTitle, setReplaceTitle] = React.useState("");
  const [replaceStyle, setReplaceStyle] = React.useState("");
  const [replaceLyrics, setReplaceLyrics] = React.useState("");
  const [replaceNegativeTags, setReplaceNegativeTags] = React.useState("");

  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const abortRef = React.useRef(false);
  const hydratedRef = React.useRef(false);

  // Persist ready generated songs locally so paid tracks survive page reloads
  React.useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      const ready = songs.filter((s) => s.audio_url).slice(0, FREEMUSIC_MAX_SAVED);
      window.localStorage.setItem(FREEMUSIC_STORAGE_KEY, JSON.stringify(ready));
    } catch {
      // Ignore storage quota/access errors
    }
  }, [songs]);

  const selectedSong = React.useMemo(
    () => songs.find((s) => s.id === selectedSongId) ?? songs.find((s) => s.audio_url) ?? null,
    [selectedSongId, songs],
  );

  const proxiedAudioUrl = selectedSong?.audio_url
    ? proxyMediaUrl(selectedSong.audio_url)
    : null;

  const downloadSource = selectedSong?.audio_url || selectedSong?.download_url || null;
  const proxiedDownloadUrl = downloadSource
    ? `${proxyMediaUrl(downloadSource)}&download=1&filename=${encodeURIComponent(
        `${(selectedSong?.title || "ai-song").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ai-song"}.mp3`,
      )}`
    : null;

  // Decode real waveform peaks for the selected song preview
  React.useEffect(() => {
    if (!proxiedAudioUrl) {
      setAudioPeaks([]);
      setAudioDuration(0);
      return;
    }
    let cancelled = false;
    fetch(proxiedAudioUrl)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob ? decodeAudio(blob) : null))
      .then((buf) => {
        if (cancelled || !buf) return;
        setAudioPeaks(computeWaveformPeaks(buf, 96));
        setAudioDuration(buf.duration);
      })
      .catch(() => {
        // Player still plays even if peak extraction fails
      });
    return () => {
      cancelled = true;
    };
  }, [proxiedAudioUrl]);

  React.useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el && !el.paused) setCurrentTime(el.currentTime);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const handleCancel = () => {
    abortRef.current = true;
    savePendingTaskId(null);
    setBusyPhase(null);
    setTaskStatus(null);
  };

  const prefillEditForm = (next: EditMode, song: FreeMusicSong | null) => {
    if (!next || !song) {
      setEditMode(next);
      return;
    }
    const dur = audioDuration || song.duration || 30;
    if (next === "extend") {
      setExtendContinueAt(String(Math.max(10, Math.round(dur - 5))));
      setExtendTitle(song.title ? `${song.title} (Extended)` : "");
      setExtendStyle(song.style || style);
      setExtendPrompt("");
      setExtendInstrumental(instrumental);
    } else if (next === "remix") {
      setRemixTitle(song.title ? `${song.title} (Remix)` : "");
      setRemixStyle(song.style || style);
      setRemixPrompt(song.lyrics || "");
      setRemixInstrumental(instrumental);
    } else if (next === "replace") {
      const start = Math.max(0, Math.min(Math.round(dur / 3), Math.max(0, Math.round(dur - 15))));
      const end = Math.max(start + 5, Math.min(Math.round(dur), start + 15));
      setReplaceStartS(String(start));
      setReplaceEndS(String(end));
      setReplaceTitle(song.title ? `${song.title} (Edited)` : "");
      setReplaceStyle(song.style || style);
      setReplaceLyrics(song.lyrics || "");
    }
    setEditMode(next);
  };

  const toggleEditMode = (next: Exclude<EditMode, null>) => {
    if (editMode === next) {
      setEditMode(null);
      return;
    }
    setErrorMsg(null);
    prefillEditForm(next, selectedSong);
  };

  const pollTask = React.useCallback(async (uniqueId: string, actionLabel: string) => {
    setBusyPhase("generating");
    setTaskStatus(`Queued — ${actionLabel.toLowerCase()}…`);

    const maxAttempts = 48; // ~4 minutes
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await new Promise((r) => setTimeout(r, 5000));
      if (abortRef.current) return;

      const statusRes = await fetch("/api/ai/music-pro/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uniqueId }),
      });
      const statusJson = (await statusRes.json()) as {
        ok?: boolean;
        task?: FreeMusicTask | null;
        error?: string;
      };
      if (!statusRes.ok || !statusJson.ok) {
        throw new Error(statusJson.error || "Failed while checking song status.");
      }

      const task = statusJson.task;
      if (!task) continue;

      if (Array.isArray(task.songs) && task.songs.length > 0) {
        setSongs((prev) => mergeSongsList(prev, task.songs));
      }

      if (task.status === "failed") {
        savePendingTaskId(null);
        throw new Error(
          task.error_message || `${actionLabel} failed. Any credits are automatically refunded.`,
        );
      }

      if (task.status === "running" || task.status === "partial") {
        setTaskStatus(
          task.status === "partial"
            ? "Finishing audio mastering…"
            : `${actionLabel} track…`,
        );
      }

      if (task.is_complete || task.status === "succeeded") {
        savePendingTaskId(null);
        setBusyPhase("loading");
        const readySongs = task.songs.filter((s) => s.audio_url);
        if (readySongs[0]) {
          setSelectedSongId(readySongs[0].id);
          setCurrentTime(0);
          setPlaying(false);
        }
        setBusyPhase(null);
        setTaskStatus(null);
        return;
      }
    }

    savePendingTaskId(null);
    throw new Error(`Timed out waiting for ${actionLabel.toLowerCase()}. Please try again.`);
  }, []);

  // Hydrate saved songs and resume any in-flight generation task after a reload
  React.useEffect(() => {
    abortRef.current = false;
    const saved = loadSavedFreeMusicSongs();
    hydratedRef.current = true;
    if (saved.length > 0) {
      setSongs(saved);
      const firstReady = saved.find((s) => s.audio_url) ?? saved[0];
      if (firstReady) setSelectedSongId(firstReady.id);
    }
    const pendingId = loadPendingTaskId();
    if (pendingId) {
      void pollTask(pendingId, "Resuming").catch((err) => {
        if (!abortRef.current) {
          savePendingTaskId(null);
          setErrorMsg(err instanceof Error ? err.message : "Could not resume song status.");
        }
        setBusyPhase(null);
        setTaskStatus(null);
      });
    }
    return () => {
      abortRef.current = true;
    };
  }, [pollTask]);

  const runTaskRequest = async (
    endpoint: string,
    payload: Record<string, unknown>,
    actionLabel: string,
    onSubmitted?: () => void,
  ) => {
    abortRef.current = false;
    setBusyPhase("submit");
    setTaskStatus(`Submitting ${actionLabel.toLowerCase()} request…`);
    setErrorMsg(null);
    setCost(null);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        uniqueId?: string;
        cost?: number | null;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.uniqueId) {
        throw new Error(json.error || `Could not start ${actionLabel.toLowerCase()}.`);
      }

      savePendingTaskId(json.uniqueId);
      if (typeof json.cost === "number") setCost(json.cost);
      onSubmitted?.();
      await pollTask(json.uniqueId, actionLabel);
    } catch (err) {
      savePendingTaskId(null);
      if (!abortRef.current) {
        setErrorMsg(err instanceof Error ? err.message : `Could not complete ${actionLabel.toLowerCase()}.`);
      }
      setBusyPhase(null);
      setTaskStatus(null);
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setErrorMsg(mode === "custom" ? "Enter custom lyrics first." : "Describe the song you want to create.");
      return;
    }

    let parsedDuration: number | undefined;
    if (targetDuration.trim()) {
      const num = Number(targetDuration);
      if (!Number.isFinite(num) || num < 10 || num > 360) {
        setErrorMsg("Target duration must be between 10 and 360 seconds.");
        return;
      }
      parsedDuration = Math.round(num);
    }

    const payload: Record<string, unknown> = {
      mode,
      model,
      prompt: prompt.trim(),
      instrumental,
      n: Number(variations),
      ...(mode === "custom" && style.trim() ? { style: style.trim() } : {}),
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(!instrumental && vocalGender ? { vocal_gender: vocalGender } : {}),
      ...(negativeTags.trim() ? { negative_tags: negativeTags.trim() } : {}),
      ...(styleWeight !== null ? { style_weight: styleWeight } : {}),
      ...(weirdness !== null ? { weirdness } : {}),
      ...(parsedDuration
        ? model === "ElevenLabs"
          ? { duration_ms: parsedDuration * 1000 }
          : { duration: parsedDuration }
        : {}),
    };

    await runTaskRequest("/api/ai/music-pro", payload, "Composing");
  };

  const handleExtend = async () => {
    if (!selectedSong || !isValidSongId(selectedSong.id)) {
      setErrorMsg("Select a valid generated song before extending.");
      return;
    }
    const continueAt = Number(extendContinueAt);
    if (!Number.isFinite(continueAt) || continueAt <= 0) {
      setErrorMsg("Continue timestamp must be greater than 0 seconds.");
      return;
    }

    await runTaskRequest(
      "/api/ai/music-pro/extend",
      {
        songId: selectedSong.id,
        continueAt,
        extendType,
        model: extendModel,
        mode: extendMode,
        instrumental: extendInstrumental,
        ...(extendPrompt.trim() ? { prompt: extendPrompt.trim() } : {}),
        ...(extendStyle.trim() ? { style: extendStyle.trim() } : {}),
        ...(extendTitle.trim() ? { title: extendTitle.trim() } : {}),
        audio_weight: extendAudioWeight,
        style_weight: extendStyleWeight,
        weirdness: extendWeirdness,
      },
      "Extending",
      () => setEditMode(null),
    );
  };

  const handleRemix = async () => {
    if (!selectedSong || !isValidSongId(selectedSong.id)) {
      setErrorMsg("Select a valid generated song before remixing.");
      return;
    }

    await runTaskRequest(
      "/api/ai/music-pro/remix",
      {
        songId: selectedSong.id,
        model: remixModel,
        mode: remixMode,
        instrumental: remixInstrumental,
        ...(remixPrompt.trim() ? { prompt: remixPrompt.trim() } : {}),
        ...(remixStyle.trim() ? { style: remixStyle.trim() } : {}),
        ...(remixTitle.trim() ? { title: remixTitle.trim() } : {}),
        ...(!remixInstrumental && remixVocalGender ? { vocal_gender: remixVocalGender } : {}),
        audio_weight: remixAudioWeight,
        style_weight: remixStyleWeight,
        weirdness: remixWeirdness,
      },
      "Remixing",
      () => setEditMode(null),
    );
  };

  const handleReplace = async () => {
    if (!selectedSong || !isValidSongId(selectedSong.id)) {
      setErrorMsg("Select a valid generated song before replacing a section.");
      return;
    }
    const startS = Number(replaceStartS);
    const endS = Number(replaceEndS);
    if (!Number.isFinite(startS) || !Number.isFinite(endS) || startS < 0 || endS <= startS) {
      setErrorMsg("Replace end time must be greater than the start time.");
      return;
    }
    if (!replaceLyrics.trim() || !replaceStyle.trim() || !replaceTitle.trim()) {
      setErrorMsg("Title, style, and full edited lyrics are required to replace a section.");
      return;
    }

    await runTaskRequest(
      "/api/ai/music-pro/replace",
      {
        songId: selectedSong.id,
        model: replaceModel,
        fullLyrics: replaceLyrics.trim(),
        style: replaceStyle.trim(),
        title: replaceTitle.trim(),
        infillStartS: startS,
        infillEndS: endS,
        ...(replaceNegativeTags.trim() ? { negativeTags: replaceNegativeTags.trim() } : {}),
      },
      "Replacing section",
      () => setEditMode(null),
    );
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !proxiedAudioUrl) return;
    if (el.paused) {
      el.play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const seekTo = (timeSec: number) => {
    const el = audioRef.current;
    const maxDur = audioDuration || selectedSong?.duration || timeSec;
    const clamped = Math.max(0, Math.min(maxDur, timeSec));
    if (el) el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const mappedStep: Exclude<BusyStep, null> =
    busyPhase === "submit" ? "lyrics" : busyPhase === "generating" ? "vocals" : "mixing";

  if (configured === false) {
    return (
      <Notice tone="info" title="FreeMusic API key not configured">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>
            Add <code className="font-mono text-xs">FREEMUSIC_API_KEY</code> to your server environment to enable full-song generation, or keep creating in the built-in studio right now.
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={onSwitchToStudio}>
            Open Built-in Studio
          </Button>
        </div>
      </Notice>
    );
  }

  const canEditSelectedSong = Boolean(selectedSong && isValidSongId(selectedSong.id) && selectedSong.audio_url);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              label="Prompt mode"
              value={mode}
              onChange={(v) => setMode(v as "simple" | "custom")}
              options={[
                { value: "simple", label: "Simple prompt" },
                { value: "custom", label: "Custom lyrics & style" },
              ]}
            />
          </div>

          {mode === "custom" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Song title (optional)">
                {({ id }) => (
                  <Input
                    id={id}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Midnight Highway"
                    maxLength={100}
                  />
                )}
              </Field>
              <Field label="Music style tags">
                {({ id }) => (
                  <Input
                    id={id}
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    placeholder="warm acoustic folk, guitar, soft drums"
                    maxLength={1000}
                  />
                )}
              </Field>
            </div>
          ) : null}

          <Field
            label={mode === "custom" ? "Lyrics" : "Song description"}
            hint={
              mode === "custom"
                ? "Use [Verse 1], [Chorus], and [Bridge] tags for structure."
                : "Describe the genre, mood, instruments, vocal feel, and topic."
            }
          >
            {({ id, describedBy }) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                rows={mode === "custom" ? 8 : 4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  mode === "custom"
                    ? "[Verse 1]\nWrite your lyrics here…"
                    : "A warm acoustic folk song about a journey"
                }
                className="text-base sm:text-sm"
              />
            )}
          </Field>
        </section>

        {errorMsg ? <ToolError title="Full AI song notice" detail={errorMsg} /> : null}

        <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              {selectedSong?.cover_url && !busyPhase ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={proxyMediaUrl(selectedSong.cover_url)}
                  alt={selectedSong.title || "Track cover art"}
                  className={cn(
                    "size-11 shrink-0 rounded-xl border object-cover transition-colors",
                    playing ? "border-brand-500/55" : "border-[var(--surface-line)]",
                  )}
                />
              ) : (
                <div
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-xl border bg-[var(--surface-card)] transition-colors",
                    playing || busyPhase !== null
                      ? "border-brand-500/45 text-brand-500"
                      : "border-[var(--surface-line)] text-[var(--text-muted)]",
                  )}
                >
                  {playing || busyPhase !== null ? (
                    <Disc3 className="music-disc-spin size-5" aria-hidden="true" />
                  ) : (
                    <Music className="size-4.5" aria-hidden="true" />
                  )}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-[var(--text-ink)]">
                  {selectedSong?.title || title || "Full AI Song Preview"}
                </h2>
                <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {model} · {instrumental ? "Instrumental" : "With vocals"}
                  {cost !== null ? ` · Cost $${(cost / 100).toFixed(2)}` : ""}
                  {taskStatus && busyPhase ? ` · ${taskStatus}` : ""}
                </p>
              </div>
            </div>
            {busyPhase ? (
              <Button type="button" variant="ghost" size="sm" onClick={handleCancel}>
                Cancel
              </Button>
            ) : null}
          </div>

          {busyPhase !== null ? (
            <MusicPreparingPanel
              step={mappedStep}
              includeVocals={!instrumental}
              mode="full"
              genre={model}
              bpm={120}
              musicKey={instrumental ? "Instrumental" : "Full Vocals"}
              voice={vocalGender === "m" ? "Puck" : "Kore"}
            />
          ) : selectedSong && proxiedAudioUrl ? (
            <div key={selectedSong.id} className="music-stage-reveal flex flex-col gap-4">
              <audio
                key={proxiedAudioUrl}
                ref={audioRef}
                src={proxiedAudioUrl}
                preload="auto"
                loop={looping}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setAudioDuration(d);
                }}
                onEnded={() => {
                  if (!looping) setPlaying(false);
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                className="sr-only"
              />

              <WaveformScrubber
                peaks={audioPeaks}
                currentTime={currentTime}
                duration={audioDuration || selectedSong.duration || 0}
                vocalStartSec={null}
                onSeek={seekTo}
                playing={playing}
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Back 5 seconds" onClick={() => seekTo(currentTime - 5)}>
                    <RotateCcw className="size-4" aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="primary" size="sm" onClick={togglePlay} className="min-w-[104px] whitespace-nowrap">
                    {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                    {playing ? "Pause" : "Play song"}
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Forward 5 seconds" onClick={() => seekTo(currentTime + 5)}>
                    <RotateCw className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant={looping ? "secondary" : "ghost"}
                    size="icon-sm"
                    aria-label={looping ? "Disable loop" : "Enable loop"}
                    aria-pressed={looping}
                    onClick={() => setLooping((v) => !v)}
                    className={looping ? "text-brand-500" : undefined}
                  >
                    <Repeat className="size-4" aria-hidden="true" />
                  </Button>
                </div>

                {proxiedDownloadUrl ? (
                  <a
                    href={proxiedDownloadUrl}
                    download
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-500 px-3 text-xs font-medium text-white transition-colors hover:bg-brand-600"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    Download .MP3
                  </a>
                ) : null}
              </div>

              {canEditSelectedSong ? (
                <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      Edit this song
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={editMode === "extend" ? "primary" : "secondary"}
                        disabled={busyPhase !== null}
                        onClick={() => toggleEditMode("extend")}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <RotateCw className="size-3.5" aria-hidden="true" />
                        Extend ($0.10)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={editMode === "remix" ? "primary" : "secondary"}
                        disabled={busyPhase !== null}
                        onClick={() => toggleEditMode("remix")}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <Wand2 className="size-3.5" aria-hidden="true" />
                        Remix ($0.10)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={editMode === "replace" ? "primary" : "secondary"}
                        disabled={busyPhase !== null}
                        onClick={() => toggleEditMode("replace")}
                        className="shrink-0 whitespace-nowrap"
                      >
                        <Scissors className="size-3.5" aria-hidden="true" />
                        Replace section ($0.05)
                      </Button>
                    </div>
                  </div>

                  {editMode === "extend" ? (
                    <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Direction">
                          {({ id }) => (
                            <Select id={id} value={extendType} onChange={(e) => setExtendType(e.target.value as "head" | "tail")}>
                              <option value="tail">Continue from end (tail)</option>
                              <option value="head">Prepend intro (head)</option>
                            </Select>
                          )}
                        </Field>
                        <Field
                          label="Continue at (sec)"
                          action={
                            <button
                              type="button"
                              onClick={() => setExtendContinueAt(String(Math.max(1, Math.round(currentTime))))}
                              className="text-[11px] font-medium text-brand-500 hover:underline"
                            >
                              Use playhead
                            </button>
                          }
                        >
                          {({ id }) => (
                            <Input
                              id={id}
                              type="number"
                              min={1}
                              max={600}
                              step={1}
                              value={extendContinueAt}
                              onChange={(e) => setExtendContinueAt(e.target.value)}
                            />
                          )}
                        </Field>
                        <Field label="Extend model">
                          {({ id }) => (
                            <Select id={id} value={extendModel} onChange={(e) => setExtendModel(e.target.value)}>
                              {FREEMUSIC_EXTEND_MODEL_OPTIONS.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="New title (optional)">
                          {({ id }) => (
                            <Input id={id} value={extendTitle} onChange={(e) => setExtendTitle(e.target.value)} maxLength={100} />
                          )}
                        </Field>
                        <Field label="Mode">
                          {({ id }) => (
                            <Select id={id} value={extendMode} onChange={(e) => setExtendMode(e.target.value as "custom" | "simple")}>
                              <option value="custom">Custom lyrics & style</option>
                              <option value="simple">Simple description</option>
                            </Select>
                          )}
                        </Field>
                      </div>

                      {extendMode === "custom" ? (
                        <Field label="Style tags">
                          {({ id }) => (
                            <Input id={id} value={extendStyle} onChange={(e) => setExtendStyle(e.target.value)} maxLength={1000} />
                          )}
                        </Field>
                      ) : null}

                      <Field label={extendMode === "custom" ? "Additional lyrics (optional)" : "How should it continue?"}>
                        {({ id }) => (
                          <Textarea
                            id={id}
                            rows={3}
                            value={extendPrompt}
                            onChange={(e) => setExtendPrompt(e.target.value)}
                            placeholder={extendMode === "custom" ? "[Outro]\nKeep the melody soaring…" : "Build into a soaring acoustic outro"}
                          />
                        )}
                      </Field>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label={`Audio weight (${extendAudioWeight.toFixed(2)})`}>
                          {({ id }) => (
                            <Slider
                              id={id}
                              min={0}
                              max={1}
                              step={0.05}
                              value={extendAudioWeight}
                              onChange={(e) => setExtendAudioWeight(Number(e.target.value))}
                            />
                          )}
                        </Field>
                        <Field label={`Style weight (${extendStyleWeight.toFixed(2)})`}>
                          {({ id }) => (
                            <Slider
                              id={id}
                              min={0}
                              max={1}
                              step={0.05}
                              value={extendStyleWeight}
                              onChange={(e) => setExtendStyleWeight(Number(e.target.value))}
                            />
                          )}
                        </Field>
                        <Field label={`Weirdness (${extendWeirdness.toFixed(2)})`}>
                          {({ id }) => (
                            <Slider
                              id={id}
                              min={0}
                              max={1}
                              step={0.05}
                              value={extendWeirdness}
                              onChange={(e) => setExtendWeirdness(Number(e.target.value))}
                            />
                          )}
                        </Field>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <Checkbox
                          label="Instrumental continuation"
                          checked={extendInstrumental}
                          onChange={(e) => setExtendInstrumental(e.target.checked)}
                        />
                        <div className="flex items-center gap-2">
                          <Button type="button" variant="ghost" size="sm" onClick={() => setEditMode(null)}>
                            Cancel
                          </Button>
                          <Button type="button" variant="primary" size="sm" loading={busyPhase !== null} onClick={() => void handleExtend()}>
                            Extend song ($0.10)
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {editMode === "remix" ? (
                    <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Remix model">
                          {({ id }) => (
                            <Select id={id} value={remixModel} onChange={(e) => setRemixModel(e.target.value)}>
                              {FREEMUSIC_REMIX_MODEL_OPTIONS.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                        <Field label="Mode">
                          {({ id }) => (
                            <Select id={id} value={remixMode} onChange={(e) => setRemixMode(e.target.value as "custom" | "simple")}>
                              <option value="custom">Custom lyrics & style</option>
                              <option value="simple">Simple description</option>
                            </Select>
                          )}
                        </Field>
                        <Field label="New title (optional)">
                          {({ id }) => (
                            <Input id={id} value={remixTitle} onChange={(e) => setRemixTitle(e.target.value)} maxLength={100} />
                          )}
                        </Field>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="New style tags">
                          {({ id }) => (
                            <Input
                              id={id}
                              value={remixStyle}
                              onChange={(e) => setRemixStyle(e.target.value)}
                              placeholder="synthwave, retro bass, crisp drums"
                              maxLength={1000}
                            />
                          )}
                        </Field>
                        {!remixInstrumental ? (
                          <Field label="Vocal gender">
                            {({ id }) => (
                              <Select id={id} value={remixVocalGender} onChange={(e) => setRemixVocalGender(e.target.value as "" | "m" | "f")}>
                                <option value="">Auto</option>
                                <option value="f">Female</option>
                                <option value="m">Male</option>
                              </Select>
                            )}
                          </Field>
                        ) : null}
                      </div>

                      <Field label={remixMode === "custom" ? "Lyrics (optional)" : "Remix direction"}>
                        {({ id }) => (
                          <Textarea
                            id={id}
                            rows={3}
                            value={remixPrompt}
                            onChange={(e) => setRemixPrompt(e.target.value)}
                            placeholder={remixMode === "custom" ? "Keep or revise lyrics for the remix…" : "Reimagine as an upbeat lo-fi synthwave cover"}
                          />
                        )}
                      </Field>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label={`Audio weight (${remixAudioWeight.toFixed(2)})`}>
                          {({ id }) => (
                            <Slider
                              id={id}
                              min={0}
                              max={1}
                              step={0.05}
                              value={remixAudioWeight}
                              onChange={(e) => setRemixAudioWeight(Number(e.target.value))}
                            />
                          )}
                        </Field>
                        <Field label={`Style weight (${remixStyleWeight.toFixed(2)})`}>
                          {({ id }) => (
                            <Slider
                              id={id}
                              min={0}
                              max={1}
                              step={0.05}
                              value={remixStyleWeight}
                              onChange={(e) => setRemixStyleWeight(Number(e.target.value))}
                            />
                          )}
                        </Field>
                        <Field label={`Weirdness (${remixWeirdness.toFixed(2)})`}>
                          {({ id }) => (
                            <Slider
                              id={id}
                              min={0}
                              max={1}
                              step={0.05}
                              value={remixWeirdness}
                              onChange={(e) => setRemixWeirdness(Number(e.target.value))}
                            />
                          )}
                        </Field>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <Checkbox
                          label="Instrumental remix"
                          checked={remixInstrumental}
                          onChange={(e) => setRemixInstrumental(e.target.checked)}
                        />
                        <div className="flex items-center gap-2">
                          <Button type="button" variant="ghost" size="sm" onClick={() => setEditMode(null)}>
                            Cancel
                          </Button>
                          <Button type="button" variant="primary" size="sm" loading={busyPhase !== null} onClick={() => void handleRemix()}>
                            Remix song ($0.10)
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {editMode === "replace" ? (
                    <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field
                          label="Start (sec)"
                          action={
                            <button
                              type="button"
                              onClick={() => setReplaceStartS(String(Math.max(0, Math.round(currentTime))))}
                              className="text-[11px] font-medium text-brand-500 hover:underline"
                            >
                              Set start
                            </button>
                          }
                        >
                          {({ id }) => (
                            <Input
                              id={id}
                              type="number"
                              min={0}
                              max={600}
                              step={1}
                              value={replaceStartS}
                              onChange={(e) => setReplaceStartS(e.target.value)}
                            />
                          )}
                        </Field>
                        <Field
                          label="End (sec)"
                          action={
                            <button
                              type="button"
                              onClick={() => setReplaceEndS(String(Math.max(1, Math.round(currentTime))))}
                              className="text-[11px] font-medium text-brand-500 hover:underline"
                            >
                              Set end
                            </button>
                          }
                        >
                          {({ id }) => (
                            <Input
                              id={id}
                              type="number"
                              min={1}
                              max={600}
                              step={1}
                              value={replaceEndS}
                              onChange={(e) => setReplaceEndS(e.target.value)}
                            />
                          )}
                        </Field>
                        <Field label="Model">
                          {({ id }) => (
                            <Select id={id} value={replaceModel} onChange={(e) => setReplaceModel(e.target.value)}>
                              {FREEMUSIC_REPLACE_MODEL_OPTIONS.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </Select>
                          )}
                        </Field>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Title">
                          {({ id }) => (
                            <Input id={id} value={replaceTitle} onChange={(e) => setReplaceTitle(e.target.value)} maxLength={255} />
                          )}
                        </Field>
                        <Field label="Style">
                          {({ id }) => (
                            <Input id={id} value={replaceStyle} onChange={(e) => setReplaceStyle(e.target.value)} maxLength={1000} />
                          )}
                        </Field>
                      </div>

                      <Field label="Full edited lyrics" hint="Include the complete lyrics with your revised lines for the replaced section.">
                        {({ id, describedBy }) => (
                          <Textarea
                            id={id}
                            aria-describedby={describedBy}
                            rows={5}
                            value={replaceLyrics}
                            onChange={(e) => setReplaceLyrics(e.target.value)}
                            placeholder="[Verse 1]\nFull song lyrics with edited section…"
                          />
                        )}
                      </Field>

                      <Field label="Exclude styles (optional)">
                        {({ id }) => (
                          <Input
                            id={id}
                            value={replaceNegativeTags}
                            onChange={(e) => setReplaceNegativeTags(e.target.value)}
                            placeholder="Negative tags"
                            maxLength={1000}
                          />
                        )}
                      </Field>

                      <div className="flex items-center justify-end gap-2">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setEditMode(null)}>
                          Cancel
                        </Button>
                        <Button type="button" variant="primary" size="sm" loading={busyPhase !== null} onClick={() => void handleReplace()}>
                          Replace section ($0.05)
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {songs.length > 1 ? (
                <div className="flex flex-col gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    Session tracks ({songs.length})
                  </span>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {songs.map((song, idx) => (
                      <button
                        key={song.id}
                        type="button"
                        disabled={!song.audio_url}
                        onClick={() => {
                          setSelectedSongId(song.id);
                          setCurrentTime(0);
                          setPlaying(false);
                          if (editMode) prefillEditForm(editMode, song);
                        }}
                        className={cn(
                          "flex items-center gap-3 rounded-lg border p-2.5 text-left transition-colors",
                          song.id === selectedSong.id
                            ? "border-brand-500 bg-brand-500/10"
                            : "border-[var(--surface-line)] bg-[var(--surface-card)] hover:border-[var(--surface-line-strong)]",
                        )}
                      >
                        {song.cover_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={proxyMediaUrl(song.cover_url)} alt={song.title || `Variation ${idx + 1}`} className="size-11 shrink-0 rounded object-cover" />
                        ) : (
                          <div className="grid size-11 shrink-0 place-items-center rounded bg-[var(--surface-card-2)] text-[var(--text-muted)]">
                            <Music className="size-4" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--text-ink)]">
                            {song.title || `Variation ${idx + 1}`}
                          </p>
                          <p className="truncate font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                            {song.duration ? formatClock(song.duration) : song.status}
                            {song.style ? ` · ${song.style}` : ""}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {selectedSong.lyrics ? (
                <div className="max-h-56 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      Generated Lyrics
                    </span>
                    <CopyButton value={selectedSong.lyrics} label="Copy lyrics" what="Lyrics copied" />
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--text-ink)]">
                    {selectedSong.lyrics}
                  </pre>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-10 text-center">
              <div aria-hidden="true" className="flex h-12 w-full max-w-sm items-center justify-center gap-1 opacity-55">
                {IDLE_WAVE_BARS.slice(0, 32).map((h, idx) => (
                  <span
                    key={idx}
                    className="flex-1 rounded-full bg-[var(--surface-line-strong)]"
                    style={{ height: `${Math.round(h * 100)}%` }}
                  />
                ))}
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
                Enter a prompt and click <strong className="text-[var(--text-ink)]">Generate full AI song</strong>. Full tracks typically finish in 1–2 minutes and stream right here with Extend, Remix, Replace section, and MP3 download.
              </p>
            </div>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-4 self-start rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 lg:sticky lg:top-20">
        <Field label="AI model">
          {({ id }) => (
            <Select id={id} value={model} onChange={(e) => setModel(e.target.value)}>
              {FREEMUSIC_MODEL_OPTIONS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Checkbox
          label="Instrumental only"
          description="Generate music without sung vocals."
          checked={instrumental}
          onChange={(e) => setInstrumental(e.target.checked)}
        />

        {!instrumental ? (
          <Field label="Vocal gender preference">
            {({ id }) => (
              <Select id={id} value={vocalGender} onChange={(e) => setVocalGender(e.target.value as "" | "m" | "f")}>
                <option value="">Auto</option>
                <option value="f">Female</option>
                <option value="m">Male</option>
              </Select>
            )}
          </Field>
        ) : null}

        <Field label="Exclude styles (optional)" hint="e.g. heavy metal, screaming">
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={negativeTags}
              onChange={(e) => setNegativeTags(e.target.value)}
              placeholder="Negative tags"
              maxLength={500}
            />
          )}
        </Field>

        <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]/60"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              Advanced controls
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn("size-3.5 text-[var(--text-muted)] transition-transform", showAdvanced && "rotate-180")}
            />
          </button>

          {showAdvanced ? (
            <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] p-3">
              <Field label="Variations (n)">
                {() => (
                  <Segmented
                    label="Number of variations"
                    size="sm"
                    value={variations}
                    onChange={(v) => setVariations(v as "1" | "2" | "3")}
                    options={[
                      { value: "1", label: "1" },
                      { value: "2", label: "2" },
                      { value: "3", label: "3" },
                    ]}
                  />
                )}
              </Field>

              <Field label="Target duration (sec, optional)" hint="10–360 s (leave blank for auto).">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    type="number"
                    min={10}
                    max={360}
                    step={5}
                    value={targetDuration}
                    onChange={(e) => setTargetDuration(e.target.value)}
                    placeholder="Auto"
                  />
                )}
              </Field>

              <Field
                label={`Style weight (${styleWeight === null ? "Auto" : styleWeight.toFixed(2)})`}
                action={
                  styleWeight !== null ? (
                    <button
                      type="button"
                      onClick={() => setStyleWeight(null)}
                      className="text-[11px] font-medium text-brand-500 hover:underline"
                    >
                      Auto
                    </button>
                  ) : null
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0}
                    max={1}
                    step={0.05}
                    value={styleWeight ?? 0.5}
                    onChange={(e) => setStyleWeight(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label={`Weirdness (${weirdness === null ? "Auto" : weirdness.toFixed(2)})`}
                action={
                  weirdness !== null ? (
                    <button
                      type="button"
                      onClick={() => setWeirdness(null)}
                      className="text-[11px] font-medium text-brand-500 hover:underline"
                    >
                      Auto
                    </button>
                  ) : null
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0}
                    max={1}
                    step={0.05}
                    value={weirdness ?? 0.5}
                    onChange={(e) => setWeirdness(Number(e.target.value))}
                  />
                )}
              </Field>
            </div>
          ) : null}
        </div>

        <Button
          type="button"
          variant="primary"
          size="lg"
          loading={busyPhase !== null}
          onClick={() => void handleGenerate()}
        >
          <Sparkles className="size-4" aria-hidden="true" />
          {busyPhase === "submit"
            ? "Submitting…"
            : busyPhase === "generating"
              ? "Composing song…"
              : busyPhase === "loading"
                ? "Loading audio…"
                : "Generate full AI song"}
        </Button>

        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
          Powered by FreeMusic OpenAPI v1 via server-side proxy. Uses your prepaid API balance; failed jobs are refunded automatically.
        </p>
      </aside>
    </div>
  );
}

export default function AiMusicGeneratorWorkspace() {
  const [engine, setEngine] = React.useState<"pro" | "studio">("pro");
  const [proConfigured, setProConfigured] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    fetch("/api/ai/music-pro")
      .then((res) => res.json())
      .then((data: { configured?: boolean }) => {
        const ok = Boolean(data.configured);
        setProConfigured(ok);
        if (!ok) setEngine("studio");
      })
      .catch(() => {
        setProConfigured(false);
        setEngine("studio");
      });
  }, []);
  const [prompt, setPrompt] = React.useState("Late-night neon city drive about chasing dreams");
  const [genre, setGenre] = React.useState("Synthwave");
  const [musicKey, setMusicKey] = React.useState("A Minor");
  const [bpm, setBpm] = React.useState(96);
  const [bars, setBars] = React.useState(8);
  const [voice, setVoice] = React.useState<VoiceId>("Kore");
  const [deliveryStyle, setDeliveryStyle] = React.useState<string>("melodic");
  const [language, setLanguage] = React.useState("en-US");
  const [includeVocals, setIncludeVocals] = React.useState(true);

  const [lyrics, setLyrics] = React.useState(
    `[Verse 1]\nCity lights flicker on the windshield glass\nMidnight echoes of the days that passed\nEngine humming low down the avenue\nEvery mile brings me closer to you\n\n[Chorus]\nWe are running through the neon rain\nLet the music wash away the pain\nTurn the radio up into the night\nChasing shadows till the morning light`,
  );
  const [trackTitle, setTrackTitle] = React.useState("Neon Rain");
  const [track, setTrack] = React.useState<ComposedTrack | null>(null);

  const [customBeatFile, setCustomBeatFile] = React.useState<File | null>(null);
  const [customBeatBuffer, setCustomBeatBuffer] = React.useState<AudioBuffer | null>(null);

  const [vocalBuffer, setVocalBuffer] = React.useState<AudioBuffer | null>(null);
  const [instBuffer, setInstBuffer] = React.useState<AudioBuffer | null>(null);
  const [mixedBuffer, setMixedBuffer] = React.useState<AudioBuffer | null>(null);
  const [vocalWavBlob, setVocalWavBlob] = React.useState<Blob | null>(null);
  const [instWavBlob, setInstWavBlob] = React.useState<Blob | null>(null);
  const [mixedWavBlob, setMixedWavBlob] = React.useState<Blob | null>(null);
  const [midiBlob, setMidiBlob] = React.useState<Blob | null>(null);
  const [mp3Bitrate, setMp3Bitrate] = React.useState<Mp3Bitrate>(192);
  const [encodingMp3, setEncodingMp3] = React.useState<null | "full" | "vocals" | "instrumental">(null);
  const [mp3Progress, setMp3Progress] = React.useState(0);

  const [musicVolume, setMusicVolume] = React.useState(0.55);
  const [vocalVolume, setVocalVolume] = React.useState(1.0);
  const [vocalReverb, setVocalReverb] = React.useState(0.28);

  const [busyStep, setBusyStep] = React.useState<BusyStep>(null);
  const [busyMode, setBusyMode] = React.useState<"full" | "vocals" | "remix">("full");
  const [noticeMsg, setNoticeMsg] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [mixedUrl, setMixedUrl] = React.useState<string | null>(null);
  const [vocalUrl, setVocalUrl] = React.useState<string | null>(null);
  const [instUrl, setInstUrl] = React.useState<string | null>(null);
  const [previewStem, setPreviewStem] = React.useState<PreviewStem>("full");
  const [previewVersion, setPreviewVersion] = React.useState(0);

  const [playing, setPlaying] = React.useState(false);
  const [looping, setLooping] = React.useState(false);
  const [muted, setMuted] = React.useState(false);
  const [playerVolume, setPlayerVolume] = React.useState(1);
  const [playbackRate, setPlaybackRate] = React.useState(1);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);

  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const beatInputRef = React.useRef<HTMLInputElement | null>(null);
  const lyricsScrollRef = React.useRef<HTMLDivElement | null>(null);
  const INTRO_SEC = vocalBuffer ? 2.0 : 0;

  React.useEffect(() => {
    if (!mixedWavBlob) {
      setMixedUrl(null);
      return;
    }
    const url = URL.createObjectURL(mixedWavBlob);
    setMixedUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [mixedWavBlob]);

  React.useEffect(() => {
    if (!vocalWavBlob) {
      setVocalUrl(null);
      return;
    }
    const url = URL.createObjectURL(vocalWavBlob);
    setVocalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [vocalWavBlob]);

  React.useEffect(() => {
    if (!instWavBlob) {
      setInstUrl(null);
      return;
    }
    const url = URL.createObjectURL(instWavBlob);
    setInstUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [instWavBlob]);

  React.useEffect(() => {
    if (!customBeatFile) {
      setCustomBeatBuffer(null);
      return;
    }
    decodeAudio(customBeatFile)
      .then((buf) => setCustomBeatBuffer(buf))
      .catch((err: unknown) => setErrorMsg((err as Error).message || "Could not decode custom beat."));
  }, [customBeatFile]);

  const mixTracks = React.useCallback(
    async (
      activeTrack: ComposedTrack,
      activeGenre: string,
      activeVocal: AudioBuffer | null,
      activeCustomBeat: AudioBuffer | null,
      mVol: number,
      vVol: number,
      reverbAmt: number,
    ) => {
      const patternSec = ((activeTrack.bars * 4) / activeTrack.bpm) * 60;
      const intro = activeVocal ? 2.0 : 0;
      const outro = activeVocal ? 2.5 : 0.8;
      const totalSec = activeVocal
        ? Math.max(patternSec, intro + activeVocal.duration + outro)
        : Math.max(8, patternSec + 0.8);
      const sampleRate = 44100;
      const totalFrames = Math.ceil(totalSec * sampleRate);

      // Render instrumental stem
      const instOffline = new OfflineAudioContext(2, totalFrames, sampleRate);
      const instGain = instOffline.createGain();
      instGain.gain.setValueAtTime(1, 0);
      if (totalSec > 2) {
        instGain.gain.setValueAtTime(1, Math.max(0, totalSec - 1.5));
        instGain.gain.linearRampToValueAtTime(0.001, totalSec);
      }
      instGain.connect(instOffline.destination);

      if (activeCustomBeat) {
        const loopCount = Math.max(1, Math.ceil(totalSec / Math.max(0.5, activeCustomBeat.duration)));
        for (let i = 0; i < loopCount; i += 1) {
          const src = instOffline.createBufferSource();
          src.buffer = activeCustomBeat;
          src.connect(instGain);
          src.start(i * activeCustomBeat.duration);
        }
      } else {
        scheduleLoopedArrangement(instOffline, instGain, activeTrack, totalSec, activeGenre);
      }
      const instRendered = await instOffline.startRendering();
      setInstBuffer(instRendered);
      setInstWavBlob(encodeWav(instRendered, 16, {}));
      setMidiBlob(encodeTrackMidi(activeTrack));

      // Mix instrumental + vocals
      const mixOffline = new OfflineAudioContext(2, totalFrames, sampleRate);

      const beatSrc = mixOffline.createBufferSource();
      beatSrc.buffer = instRendered;
      const beatGain = mixOffline.createGain();
      // Gently duck instrumental while vocals play so lyrics stay crisp and intelligible.
      beatGain.gain.setValueAtTime(activeVocal ? mVol * 0.85 : mVol, 0);
      beatSrc.connect(beatGain).connect(mixOffline.destination);
      beatSrc.start(0);

      if (activeVocal) {
        const vSrc = mixOffline.createBufferSource();
        vSrc.buffer = activeVocal;
        const vDry = mixOffline.createGain();
        vDry.gain.value = vVol;

        const eq = mixOffline.createBiquadFilter();
        eq.type = "highpass";
        eq.frequency.value = 110;

        vSrc.connect(eq);
        eq.connect(vDry).connect(mixOffline.destination);

        if (reverbAmt > 0.02) {
          const convolver = mixOffline.createConvolver();
          convolver.buffer = createReverbImpulse(mixOffline, 1.5, 2.8);
          const vWet = mixOffline.createGain();
          vWet.gain.value = vVol * reverbAmt * 0.55;
          eq.connect(convolver).connect(vWet).connect(mixOffline.destination);
        }

        vSrc.start(intro);
      }

      const mixedRendered = await mixOffline.startRendering();
      setMixedBuffer(mixedRendered);
      setMixedWavBlob(encodeWav(mixedRendered, 16, {}));
      setDuration(totalSec);
      setPreviewVersion((v) => v + 1);
    },
    [],
  );

  const downloadMp3Stem = async (stem: "full" | "vocals" | "instrumental") => {
    const targetBuffer =
      stem === "full" ? mixedBuffer : stem === "vocals" ? vocalBuffer : instBuffer;
    if (!targetBuffer || encodingMp3) return;
    setEncodingMp3(stem);
    setMp3Progress(0);
    setErrorMsg(null);
    try {
      const mp3Blob = await encodeMp3(targetBuffer, mp3Bitrate, (pct) => {
        setMp3Progress(Math.round(pct));
      });
      const suffix = stem === "full" ? "full-song" : stem === "vocals" ? "vocals" : "instrumental";
      const fileName = `${slug}-${suffix}.mp3`;
      downloadBlob(mp3Blob, fileName);
      toast.downloadReady(fileName, mp3Blob.size);
    } catch (err) {
      setErrorMsg((err as Error).message || "Could not encode MP3.");
    } finally {
      setEncodingMp3(null);
      setMp3Progress(0);
    }
  };

  const writeLyricsAndBeat = async (): Promise<ComposedTrack | null> => {
    setBusyStep("lyrics");
    setErrorMsg(null);
    setNoticeMsg(null);

    let result: ComposedTrack | null = null;
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "text-generator",
          system:
            'You are a songwriter and music producer. Return ONLY valid JSON (no markdown fences) with: {"title": string, "lyrics": string, "bpm": number, "key": string, "bars": number, "melody": [{"midi": number, "startBeat": number, "durationBeats": number}], "bass": [{"midi": number, "startBeat": number, "durationBeats": number}], "chords": [{"midis": number[], "startBeat": number, "durationBeats": number}], "drums": {"kick": number[], "snare": number[], "hihat": number[]}}. Format lyrics with [Verse 1], [Chorus], [Verse 2], [Outro] labels and keep it concise (12-20 lines total so it fits neatly into a short song). Keep midi notes in 36-84 and beats within [0, bars*4).',
          prompt: `Write a ${genre} song in ${musicKey} at ${bpm} BPM (${bars}-bar looping beat). Concept/mood: ${prompt}. Language: ${language}.`,
          options: {},
        }),
      });
      const data = (await response.json()) as { ok?: boolean; output?: string };
      if (response.ok && data.ok && data.output) {
        const cleaned = data.output
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        const parsed = JSON.parse(cleaned) as Partial<ComposedTrack>;
        if (typeof parsed.lyrics === "string" && parsed.lyrics.trim()) {
          const fallback = buildFallbackArrangement(prompt, genre, musicKey, bpm, bars, parsed.lyrics.trim());
          result = {
            title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : fallback.title,
            lyrics: parsed.lyrics.trim(),
            bpm,
            key: musicKey,
            bars,
            melody: Array.isArray(parsed.melody) && parsed.melody.length > 0 ? parsed.melody : fallback.melody,
            bass: Array.isArray(parsed.bass) && parsed.bass.length > 0 ? parsed.bass : fallback.bass,
            chords: Array.isArray(parsed.chords) && parsed.chords.length > 0 ? parsed.chords : fallback.chords,
            drums: parsed.drums && Array.isArray(parsed.drums.kick) ? parsed.drums : fallback.drums,
          };
        }
      }
    } catch {
      // fall through
    }

    if (!result) {
      result = buildFallbackArrangement(prompt, genre, musicKey, bpm, bars, lyrics);
      setNoticeMsg("Used the built-in beat arranger with your current lyrics.");
    } else {
      setLyrics(result.lyrics);
      setTrackTitle(result.title);
    }
    setTrack(result);
    return result;
  };

  const generateVocals = async (targetLyrics: string): Promise<AudioBuffer | null> => {
    setBusyStep("vocals");
    setErrorMsg(null);
    const styleObj = DELIVERY_STYLES.find((s) => s.id === deliveryStyle) ?? DELIVERY_STYLES[0];
    const response = await fetch("/api/ai/music-vocals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lyrics: targetLyrics,
        voice,
        style: `${styleObj.prompt}. Genre feel: ${genre}. Tempo vibe: ${bpm} BPM.`,
        ...(language.trim() ? { language: language.trim() } : {}),
      }),
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string } | string;
      } | null;
      const msg =
        typeof payload?.error === "string"
          ? payload.error
          : payload?.error?.message || "Could not synthesize vocal audio right now.";
      throw new Error(msg);
    }

    const blob = await response.blob();
    const decoded = await decodeAudio(blob);
    setVocalWavBlob(blob);
    setVocalBuffer(decoded);
    return decoded;
  };

  const handleGenerateFullSong = async () => {
    setBusyMode("full");
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const composed = await writeLyricsAndBeat();
      if (!composed) return;

      let activeVocal: AudioBuffer | null = null;
      if (includeVocals) {
        try {
          activeVocal = await generateVocals(composed.lyrics);
        } catch (vocalErr) {
          setErrorMsg(
            `Instrumental & lyrics created, but vocal audio failed: ${(vocalErr as Error).message}`,
          );
        }
      } else {
        setVocalBuffer(null);
        setVocalWavBlob(null);
      }

      setBusyStep("mixing");
      await mixTracks(
        composed,
        genre,
        activeVocal,
        customBeatBuffer,
        musicVolume,
        vocalVolume,
        vocalReverb,
      );
      setPreviewStem("full");
      setCurrentTime(0);
      setPlaying(false);
    } finally {
      setBusyStep(null);
    }
  };

  const handleRegenerateVocalsOnly = async () => {
    if (!lyrics.trim()) {
      setErrorMsg("Write or paste lyrics first before generating vocals.");
      return;
    }
    setBusyMode("vocals");
    setErrorMsg(null);
    try {
      const activeTrack = track ?? buildFallbackArrangement(prompt, genre, musicKey, bpm, bars, lyrics);
      setTrack(activeTrack);
      const vBuf = await generateVocals(lyrics);
      setBusyStep("mixing");
      await mixTracks(
        { ...activeTrack, lyrics },
        genre,
        vBuf,
        customBeatBuffer,
        musicVolume,
        vocalVolume,
        vocalReverb,
      );
      setPreviewStem("full");
      setCurrentTime(0);
      setPlaying(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyStep(null);
    }
  };

  const handleRemixNow = async () => {
    const activeTrack = track ?? buildFallbackArrangement(prompt, genre, musicKey, bpm, bars, lyrics);
    setTrack(activeTrack);
    setBusyMode("remix");
    setBusyStep("mixing");
    try {
      await mixTracks(
        activeTrack,
        genre,
        vocalBuffer,
        customBeatBuffer,
        musicVolume,
        vocalVolume,
        vocalReverb,
      );
      setCurrentTime(0);
      setPlaying(false);
    } finally {
      setBusyStep(null);
    }
  };

  const activeStemUrl =
    previewStem === "vocals" && vocalUrl
      ? vocalUrl
      : previewStem === "instrumental" && instUrl
        ? instUrl
        : mixedUrl;

  const activeStemBuffer =
    previewStem === "vocals" && vocalBuffer
      ? vocalBuffer
      : previewStem === "instrumental" && instBuffer
        ? instBuffer
        : mixedBuffer;

  const activeStemPeaks = React.useMemo(
    () => computeWaveformPeaks(activeStemBuffer, 96),
    [activeStemBuffer],
  );

  // Keep audio element properties synced with transport controls
  React.useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = muted ? 0 : playerVolume;
    el.muted = muted;
    el.playbackRate = playbackRate;
    el.loop = looping;
  }, [activeStemUrl, looping, muted, playbackRate, playerVolume]);

  // Smooth playhead animation while audio is playing
  React.useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el && !el.paused) {
        setCurrentTime(el.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !activeStemUrl) return;
    if (el.paused) {
      el.play()
        .then(() => setPlaying(true))
        .catch((err: unknown) => {
          setPlaying(false);
          setErrorMsg(
            err instanceof Error
              ? `Playback error: ${err.message}`
              : "Could not play audio in this browser.",
          );
        });
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const seekTo = (timeSec: number) => {
    const el = audioRef.current;
    const clamped = Math.max(0, Math.min(duration || timeSec, timeSec));
    if (el) {
      el.currentTime = clamped;
    }
    setCurrentTime(clamped);
  };

  const switchPreviewStem = (nextStem: PreviewStem) => {
    if (nextStem === previewStem) return;
    setPreviewStem(nextStem);
    setPlaying(false);
    setCurrentTime(0);
  };

  const lyricOffset = previewStem === "vocals" ? 0 : INTRO_SEC;
  const parsedLines = React.useMemo(
    () =>
      parseLyricLines(
        lyrics,
        lyricOffset,
        vocalBuffer?.duration ?? Math.max(8, duration - lyricOffset),
      ),
    [duration, lyricOffset, lyrics, vocalBuffer],
  );

  const activeLineIndex = React.useMemo(() => {
    if (!playing && currentTime === 0) return -1;
    let found = -1;
    for (let i = 0; i < parsedLines.length; i += 1) {
      const item = parsedLines[i]!;
      if (!item.isSection && currentTime >= item.startSec) {
        found = i;
      }
    }
    return found;
  }, [currentTime, parsedLines, playing]);

  // Keep active lyric gently centered inside the scroll container (never scrolling the page)
  React.useEffect(() => {
    if (activeLineIndex < 0 || !playing) return;
    const container = lyricsScrollRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-lyric-idx="${activeLineIndex}"]`);
    if (!target) return;
    const top = target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [activeLineIndex, playing]);

  const lrcText = React.useMemo(() => formatLrc(parsedLines, trackTitle), [parsedLines, trackTitle]);
  const slug = trackTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ai-song";

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="ai" />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label="Music engine"
            value={engine}
            onChange={(v) => setEngine(v as "pro" | "studio")}
            options={[
              { value: "pro", label: "Full AI Song (FreeMusic)" },
              { value: "studio", label: "Built-in Studio (Lyrics + Vocals)" },
            ]}
          />
        </div>

        {engine === "pro" ? (
          <FreeMusicProView
            configured={proConfigured}
            onSwitchToStudio={() => setEngine("studio")}
          />
        ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Song concept / mood" hint="Describe the story, vibe, instruments, or theme.">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g. Upbeat summer road trip anthem about freedom and friendship"
                  />
                )}
              </Field>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-ink)]">
                  <FileText className="size-4 text-brand-500" aria-hidden="true" />
                  Lyrics Studio
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busyStep !== null}
                    onClick={() => {
                      setBusyMode("full");
                      void writeLyricsAndBeat().finally(() => setBusyStep(null));
                    }}
                  >
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    {busyStep === "lyrics" ? "Writing…" : "Rewrite lyrics"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busyStep !== null || !lyrics.trim()}
                    onClick={() => void handleRegenerateVocalsOnly()}
                  >
                    <Mic className="size-3.5" aria-hidden="true" />
                    {busyStep === "vocals" ? "Recording…" : "Generate vocals from lyrics"}
                  </Button>
                </div>
              </div>

              <Textarea
                rows={9}
                value={lyrics}
                onChange={(e) => setLyrics(e.target.value)}
                placeholder="[Verse 1]\nWrite or generate your song lyrics here…"
                className="font-mono text-base sm:text-[13px]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <CopyButton value={lyrics || null} label="Copy lyrics" what="Lyrics copied" />
                <DownloadButton
                  size="sm"
                  variant="secondary"
                  text={lyrics || null}
                  filename={`${slug}-lyrics.txt`}
                  mime="text/plain"
                  label="Download .TXT"
                  workspaceActions={false}
                />
                <DownloadButton
                  size="sm"
                  variant="secondary"
                  text={lyrics.trim() ? lrcText : null}
                  filename={`${slug}.lrc`}
                  mime="text/plain"
                  label="Download synced .LRC"
                  workspaceActions={false}
                />
              </div>
            </section>

            {noticeMsg ? <Notice tone="info">{noticeMsg}</Notice> : null}
            {errorMsg ? <ToolError title="Music studio notice" detail={errorMsg} /> : null}

            {/* Audio Player & Synced Lyrics */}
            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={cn(
                      "grid size-10 shrink-0 place-items-center rounded-xl border bg-[var(--surface-card)] transition-colors",
                      playing || busyStep !== null
                        ? "border-brand-500/45 text-brand-500"
                        : "border-[var(--surface-line)] text-[var(--text-muted)]",
                    )}
                  >
                    {playing || busyStep !== null ? (
                      <Disc3 className="music-disc-spin size-5" aria-hidden="true" />
                    ) : (
                      <Music className="size-4.5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-[var(--text-ink)]">
                      {trackTitle || "Untitled Song"}
                    </h2>
                    <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {genre} · {bpm} BPM · {musicKey}
                      {vocalBuffer ? ` · ${voice}` : " · Instrumental"}
                      {customBeatFile ? " · Custom beat" : ""}
                    </p>
                  </div>
                </div>

                {/* Stem preview switcher */}
                {mixedUrl && !busyStep ? (
                  <div
                    role="group"
                    aria-label="Preview stem"
                    className="flex items-center gap-1 rounded-lg bg-[var(--surface-card)] p-1"
                  >
                    {(
                      [
                        { id: "full", label: "Full mix", enabled: Boolean(mixedUrl) },
                        { id: "vocals", label: "Vocals", enabled: Boolean(vocalUrl) },
                        { id: "instrumental", label: "Beat", enabled: Boolean(instUrl) },
                      ] as const
                    )
                      .filter((item) => item.enabled)
                      .map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => switchPreviewStem(item.id)}
                          className={cn(
                            "whitespace-nowrap rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                            previewStem === item.id
                              ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                              : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                          )}
                        >
                          {item.label}
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>

              {busyStep !== null ? (
                <MusicPreparingPanel
                  step={busyStep}
                  includeVocals={includeVocals}
                  mode={busyMode}
                  genre={genre}
                  bpm={bpm}
                  musicKey={musicKey}
                  voice={voice}
                />
              ) : activeStemUrl ? (
                <div key={`${previewVersion}-${previewStem}`} className="music-stage-reveal flex flex-col gap-4">
                  <audio
                    key={activeStemUrl}
                    ref={audioRef}
                    src={activeStemUrl}
                    preload="auto"
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => {
                      const nextDur = e.currentTarget.duration;
                      if (Number.isFinite(nextDur) && nextDur > 0) setDuration(nextDur);
                    }}
                    onEnded={() => {
                      if (!looping) setPlaying(false);
                    }}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    className="sr-only"
                  />

                  {/* Interactive waveform scrubber */}
                  <WaveformScrubber
                    peaks={activeStemPeaks}
                    currentTime={currentTime}
                    duration={activeStemBuffer?.duration ?? duration}
                    vocalStartSec={previewStem === "full" && vocalBuffer ? INTRO_SEC : null}
                    onSeek={seekTo}
                    playing={playing}
                  />

                  {/* Studio transport bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Back 5 seconds"
                        onClick={() => seekTo(currentTime - 5)}
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={togglePlay}
                        className="min-w-[104px]"
                      >
                        {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                        {playing ? "Pause" : "Play preview"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Forward 5 seconds"
                        onClick={() => seekTo(currentTime + 5)}
                      >
                        <RotateCw className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant={looping ? "secondary" : "ghost"}
                        size="icon-sm"
                        aria-label={looping ? "Disable loop" : "Enable loop"}
                        aria-pressed={looping}
                        onClick={() => setLooping((v) => !v)}
                        className={looping ? "text-brand-500" : undefined}
                      >
                        <Repeat className="size-4" aria-hidden="true" />
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Select
                        aria-label="Playback speed"
                        value={String(playbackRate)}
                        onChange={(e) => setPlaybackRate(Number(e.target.value))}
                        className="h-8 w-[76px] font-mono text-[11.5px]"
                      >
                        <option value="0.75">0.75×</option>
                        <option value="1">1×</option>
                        <option value="1.25">1.25×</option>
                      </Select>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={muted ? "Unmute audio" : "Mute audio"}
                          onClick={() => setMuted((v) => !v)}
                        >
                          {muted || playerVolume === 0 ? (
                            <VolumeX className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
                          ) : (
                            <Volume2 className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
                          )}
                        </Button>
                        <input
                          type="range"
                          aria-label="Preview volume"
                          min={0}
                          max={1}
                          step={0.05}
                          value={muted ? 0 : playerVolume}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setPlayerVolume(next);
                            if (next > 0 && muted) setMuted(false);
                          }}
                          className="h-1.5 w-20 cursor-pointer accent-brand-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Clickable auto-scrolling synced lyrics */}
                  {parsedLines.length > 0 && previewStem !== "instrumental" ? (
                    <div
                      ref={lyricsScrollRef}
                      className="max-h-56 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-4"
                    >
                      <ul className="space-y-1 text-center">
                        {parsedLines.map((line, i) => {
                          if (line.isSection) {
                            return (
                              <li
                                key={`${i}-${line.text.slice(0, 12)}`}
                                className="pt-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-brand-500 first:pt-0"
                              >
                                {line.text}
                              </li>
                            );
                          }
                          const isActive = i === activeLineIndex;
                          return (
                            <li key={`${i}-${line.text.slice(0, 12)}`} data-lyric-idx={i}>
                              <button
                                type="button"
                                onClick={() => seekTo(line.startSec)}
                                className={cn(
                                  "w-full rounded-md px-2 py-1 text-center transition-colors hover:bg-[var(--surface-card-2)]",
                                  isActive
                                    ? "bg-brand-500/10 text-sm font-semibold text-[var(--text-ink)]"
                                    : "text-xs text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                                )}
                              >
                                {line.text}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-3 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-ink)]">Download audio</span>
                      <div className="flex items-center gap-2">
                        <label htmlFor="mp3-bitrate" className="text-[11px] text-[var(--text-muted)]">
                          MP3 quality
                        </label>
                        <Select
                          id="mp3-bitrate"
                          value={String(mp3Bitrate)}
                          onChange={(e) => setMp3Bitrate(Number(e.target.value) as Mp3Bitrate)}
                          className="h-8 w-[112px] text-xs"
                        >
                          <option value="128">128 kbps</option>
                          <option value="192">192 kbps</option>
                          <option value="320">320 kbps</option>
                        </Select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={encodingMp3 === "full"}
                        disabled={!mixedBuffer || encodingMp3 !== null}
                        onClick={() => void downloadMp3Stem("full")}
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        {encodingMp3 === "full"
                          ? `Encoding MP3 (${mp3Progress}%)`
                          : "Full song (.MP3)"}
                      </Button>
                      {vocalBuffer ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={encodingMp3 === "vocals"}
                          disabled={encodingMp3 !== null}
                          onClick={() => void downloadMp3Stem("vocals")}
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                          {encodingMp3 === "vocals"
                            ? `Encoding (${mp3Progress}%)`
                            : "Vocals (.MP3)"}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={encodingMp3 === "instrumental"}
                        disabled={!instBuffer || encodingMp3 !== null}
                        onClick={() => void downloadMp3Stem("instrumental")}
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        {encodingMp3 === "instrumental"
                          ? `Encoding (${mp3Progress}%)`
                          : "Instrumental (.MP3)"}
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--surface-line)] pt-2.5">
                      <DownloadButton
                        size="sm"
                        variant="secondary"
                        blob={mixedWavBlob}
                        filename={`${slug}-full-song.wav`}
                        mime="audio/wav"
                        label="Full song (.WAV)"
                        workspaceActions={false}
                      />
                      {vocalWavBlob ? (
                        <DownloadButton
                          blob={vocalWavBlob}
                          filename={`${slug}-vocals.wav`}
                          mime="audio/wav"
                          size="sm"
                          variant="secondary"
                          label="Vocals (.WAV)"
                          workspaceActions={false}
                        />
                      ) : null}
                      <DownloadButton
                        blob={instWavBlob}
                        filename={`${slug}-instrumental.wav`}
                        mime="audio/wav"
                        size="sm"
                        variant="secondary"
                        label="Instrumental (.WAV)"
                        workspaceActions={false}
                      />
                      <DownloadButton
                        blob={midiBlob}
                        filename={`${slug}.mid`}
                        mime="audio/midi"
                        size="sm"
                        variant="secondary"
                        label="MIDI (.MID)"
                        workspaceActions={false}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-10 text-center">
                  <div
                    aria-hidden="true"
                    className="flex h-12 w-full max-w-sm items-center justify-center gap-1 opacity-55"
                  >
                    {IDLE_WAVE_BARS.slice(0, 32).map((h, idx) => (
                      <span
                        key={idx}
                        className="flex-1 rounded-full bg-[var(--surface-line-strong)]"
                        style={{ height: `${Math.round(h * 100)}%` }}
                      />
                    ))}
                  </div>
                  <p className="max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
                    Click <strong className="text-[var(--text-ink)]">Generate song &amp; audio</strong> to compose lyrics, backing music, and AI vocal audio with a live waveform preview.
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Right Controls Column */}
          <aside className="flex flex-col gap-4 self-start rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 lg:sticky lg:top-20">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <Field label="Genre / style">
                {({ id }) => (
                  <Select id={id} value={genre} onChange={(e) => setGenre(e.target.value)}>
                    <option value="Synthwave">Synthwave</option>
                    <option value="Lo-Fi">Lo-Fi</option>
                    <option value="Pop">Pop</option>
                    <option value="Hip-Hop">Hip-Hop</option>
                    <option value="Electronic">Electronic</option>
                    <option value="Ambient">Ambient</option>
                    <option value="Cinematic">Cinematic</option>
                  </Select>
                )}
              </Field>

              <Field label="Musical key">
                {({ id }) => (
                  <Select id={id} value={musicKey} onChange={(e) => setMusicKey(e.target.value)}>
                    {Object.keys(KEY_OFFSETS).map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>

            <Field
              label="Tempo (BPM)"
              action={
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {bpm} BPM
                </span>
              }
            >
              {({ id }) => (
                <Slider id={id} min={60} max={160} step={2} value={bpm} onChange={(e) => setBpm(Number(e.target.value))} />
              )}
            </Field>

            <Field label="Beat loop length">
              {({ id }) => (
                <Select id={id} value={String(bars)} onChange={(e) => setBars(Number(e.target.value))}>
                  <option value="4">4 bars</option>
                  <option value="8">8 bars</option>
                  <option value="16">16 bars</option>
                </Select>
              )}
            </Field>

            <div className="border-t border-[var(--surface-line)] pt-3">
              <Checkbox
                label="Generate AI vocal audio"
                description="Performs your lyrics using Gemini TTS and mixes them with the beat."
                checked={includeVocals}
                onChange={(e) => setIncludeVocals(e.target.checked)}
              />
            </div>

            {includeVocals ? (
              <div className="flex flex-col gap-3">
                <Field label="Vocalist voice">
                  {({ id }) => (
                    <Select id={id} value={voice} onChange={(e) => setVoice(e.target.value as VoiceId)}>
                      {VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>

                <Field label="Vocal delivery style">
                  {({ id }) => (
                    <Select
                      id={id}
                      value={deliveryStyle}
                      onChange={(e) => setDeliveryStyle(e.target.value)}
                    >
                      {DELIVERY_STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>

                <Field label="Language code">
                  {({ id }) => (
                    <Input
                      id={id}
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      placeholder="en-US"
                    />
                  )}
                </Field>
              </div>
            ) : null}

            {/* Optional custom beat upload */}
            <div className="flex flex-col gap-2 border-t border-[var(--surface-line)] pt-3">
              <p className="text-xs font-medium text-[var(--text-ink)]">Custom beat / instrumental (optional)</p>
              <input
                ref={beatInputRef}
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => setCustomBeatFile(e.target.files?.[0] ?? null)}
              />
              {customBeatFile ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs">
                  <span className="truncate font-mono">{customBeatFile.name}</span>
                  <button
                    type="button"
                    aria-label="Remove custom beat"
                    onClick={() => setCustomBeatFile(null)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => beatInputRef.current?.click()}
                >
                  <Upload className="size-3.5" aria-hidden="true" />
                  Upload MP3 / WAV beat
                </Button>
              )}
            </div>

            {/* Mixer controls */}
            <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]">
                <Volume2 className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                Audio mixer
              </p>
              <Field
                label="Music level"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(musicVolume * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider id={id} min={0} max={1.2} step={0.05} value={musicVolume} onChange={(e) => setMusicVolume(Number(e.target.value))} />
                )}
              </Field>
              <Field
                label="Vocal level"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(vocalVolume * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider id={id} min={0} max={1.5} step={0.05} value={vocalVolume} onChange={(e) => setVocalVolume(Number(e.target.value))} />
                )}
              </Field>
              <Field
                label="Vocal reverb"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(vocalReverb * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider id={id} min={0} max={1} step={0.05} value={vocalReverb} onChange={(e) => setVocalReverb(Number(e.target.value))} />
                )}
              </Field>
              {track ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={busyStep === "mixing"}
                  disabled={busyStep !== null}
                  onClick={() => void handleRemixNow()}
                >
                  Apply mix levels
                </Button>
              ) : null}
            </div>

            <Button
              type="button"
              variant="primary"
              size="lg"
              loading={busyStep !== null}
              onClick={() => void handleGenerateFullSong()}
            >
              <Sparkles className="size-4" aria-hidden="true" />
              {busyStep === "lyrics"
                ? "Writing lyrics & beat…"
                : busyStep === "vocals"
                  ? "Generating vocal audio…"
                  : busyStep === "mixing"
                    ? "Mixing full song…"
                    : "Generate song & audio"}
            </Button>
          </aside>
        </div>
        )}
      </div>
    </ToolShell>
  );
}
