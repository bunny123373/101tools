"use client";

import * as React from "react";
import { Play, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Slider } from "@/components/ui/form";
import { createAudioContext, decodeAudio } from "@/lib/tools/engines/media";
import { SITE } from "@/lib/site";
import { baseName } from "@/lib/utils/files";

interface MidiNote {
  midi: number;
  startSec: number;
  endSec: number;
  velocity: number;
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function midiToName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12] ?? "C"}${octave}`;
}

function detectPitchAutocorr(frame: Float32Array, sampleRate: number, minHz: number, maxHz: number): number | null {
  let rms = 0;
  for (let i = 0; i < frame.length; i += 1) {
    rms += (frame[i] ?? 0) * (frame[i] ?? 0);
  }
  rms = Math.sqrt(rms / frame.length);
  if (rms < 0.015) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(frame.length / 2), Math.floor(sampleRate / minHz));
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < frame.length - lag; i += 1) {
      const a = frame[i] ?? 0;
      const b = frame[i + lag] ?? 0;
      sum += a * b;
      norm += a * a + b * b;
    }
    const corr = norm > 0 ? (2 * sum) / norm : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.62) return null;
  return sampleRate / bestLag;
}

function extractNotesFromBuffer(
  buffer: AudioBuffer,
  sensitivity: number,
  minNoteMs: number,
): MidiNote[] {
  const sr = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const frameSize = 2048;
  const hopSize = 1024;
  const threshold = 0.06 * (1.2 - sensitivity);

  const notes: MidiNote[] = [];
  let activeMidi: number | null = null;
  let activeStart = 0;
  let activePeak = 0;

  for (let offset = 0; offset + frameSize <= ch0.length; offset += hopSize) {
    const slice = ch0.subarray(offset, offset + frameSize);
    let rms = 0;
    for (let i = 0; i < slice.length; i += 1) {
      const v = slice[i] ?? 0;
      rms += v * v;
    }
    rms = Math.sqrt(rms / slice.length);
    const time = offset / sr;

    let detectedMidi: number | null = null;
    if (rms >= threshold) {
      const hz = detectPitchAutocorr(slice, sr, 65, 1100);
      if (hz && hz > 50) {
        const midi = Math.round(69 + 12 * Math.log2(hz / 440));
        if (midi >= 36 && midi <= 84) detectedMidi = midi;
      }
    }

    if (detectedMidi === activeMidi) {
      activePeak = Math.max(activePeak, rms);
      continue;
    }

    if (activeMidi !== null && (time - activeStart) * 1000 >= minNoteMs) {
      notes.push({
        midi: activeMidi,
        startSec: activeStart,
        endSec: time,
        velocity: Math.max(40, Math.min(127, Math.round(activePeak * 320))),
      });
    }

    activeMidi = detectedMidi;
    activeStart = time;
    activePeak = rms;
  }

  const endTime = ch0.length / sr;
  if (activeMidi !== null && (endTime - activeStart) * 1000 >= minNoteMs) {
    notes.push({
      midi: activeMidi,
      startSec: activeStart,
      endSec: endTime,
      velocity: Math.max(40, Math.min(127, Math.round(activePeak * 320))),
    });
  }

  return notes;
}

function writeVarLen(value: number): number[] {
  let buffer = value & 0x7f;
  const bytes: number[] = [];
  while ((value >>= 7) > 0) {
    buffer <<= 8;
    buffer |= (value & 0x7f) | 0x80;
  }
  while (true) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}

function encodeSmfMidi(notes: MidiNote[], bpm = 120): Blob {
  const ticksPerQuarter = 480;
  const ticksPerSec = (ticksPerQuarter * bpm) / 60;
  const events: { tick: number; bytes: number[] }[] = [];

  for (const note of notes) {
    const startTick = Math.max(0, Math.round(note.startSec * ticksPerSec));
    const endTick = Math.max(startTick + 1, Math.round(note.endSec * ticksPerSec));
    events.push({ tick: startTick, bytes: [0x90, note.midi, note.velocity] });
    events.push({ tick: endTick, bytes: [0x80, note.midi, 0] });
  }
  events.sort((a, b) => a.tick - b.tick);

  const track: number[] = [];
  // Set tempo meta event
  const mpqn = Math.round(60_000_000 / bpm);
  track.push(0x00, 0xff, 0x51, 0x03, (mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff);

  let lastTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - lastTick);
    lastTick = ev.tick;
    track.push(...writeVarLen(delta), ...ev.bytes);
  }
  // End of track
  track.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // header length
    0x00, 0x00, // SMF Type 0
    0x00, 0x01, // 1 track
    (ticksPerQuarter >> 8) & 0xff,
    ticksPerQuarter & 0xff,
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (track.length >> 24) & 0xff,
    (track.length >> 16) & 0xff,
    (track.length >> 8) & 0xff,
    track.length & 0xff,
  ];

  return new Blob([new Uint8Array([...header, ...track])], { type: "audio/midi" });
}

export default function AudioToMidiConverterWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [buffer, setBuffer] = React.useState<AudioBuffer | null>(null);
  const [sensitivity, setSensitivity] = React.useState(0.7);
  const [minNoteMs, setMinNoteMs] = React.useState(80);
  const [notes, setNotes] = React.useState<MidiNote[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const ctxRef = React.useRef<AudioContext | null>(null);

  React.useEffect(() => {
    if (!file) {
      setBuffer(null);
      setNotes([]);
      return;
    }
    setError(null);
    decodeAudio(file)
      .then((buf) => setBuffer(buf))
      .catch((err: unknown) => setError((err as Error).message));
  }, [file]);

  const analyze = () => {
    if (!buffer) return;
    setBusy(true);
    setError(null);
    window.setTimeout(() => {
      try {
        const extracted = extractNotesFromBuffer(buffer, sensitivity, minNoteMs);
        setNotes(extracted);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const midiBlob = React.useMemo(() => {
    if (notes.length === 0) return null;
    return encodeSmfMidi(notes, 120);
  }, [notes]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = 720;
    const h = 240;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0f1419";
    ctx.fillRect(0, 0, w, h);

    if (notes.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "13px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("Run note detection to populate the piano roll", w / 2, h / 2);
      return;
    }

    const totalSec = Math.max(1, notes[notes.length - 1]!.endSec);
    const minMidi = Math.max(24, Math.min(...notes.map((n) => n.midi)) - 2);
    const maxMidi = Math.min(96, Math.max(...notes.map((n) => n.midi)) + 2);
    const range = Math.max(12, maxMidi - minMidi);

    // Horizontal pitch guide lines
    ctx.strokeStyle = "rgba(148,163,184,0.12)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= range; i += 2) {
      const y = h - (i / range) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    for (const note of notes) {
      const x = (note.startSec / totalSec) * w;
      const nw = Math.max(3, ((note.endSec - note.startSec) / totalSec) * w);
      const y = h - ((note.midi - minMidi + 0.5) / range) * h;
      const nh = Math.max(5, h / range);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(x, y - nh / 2, nw, nh);
    }
  }, [notes]);

  const stopSynth = () => {
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => undefined);
      ctxRef.current = null;
    }
    setPlaying(false);
  };

  const playSynth = () => {
    if (notes.length === 0) return;
    if (playing) {
      stopSynth();
      return;
    }
    const ctx = createAudioContext();
    ctxRef.current = ctx;
    const now = ctx.currentTime + 0.05;
    let lastEnd = 0;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
      const start = now + note.startSec;
      const end = now + note.endSec;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime((note.velocity / 127) * 0.22, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
      lastEnd = Math.max(lastEnd, note.endSec);
    }
    setPlaying(true);
    window.setTimeout(() => {
      stopSynth();
    }, Math.ceil((lastEnd + 0.2) * 1000));
  };

  React.useEffect(() => () => stopSynth(), []);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        {!file ? (
          <FileDropzone
            category="audio"
            maxBytes={SITE.limits.audio}
            files={[]}
            onAdd={(files) => setFile(files[0] ?? null)}
            label="Upload a melody, voice, or solo instrument clip"
            hint="Uses autocorrelation pitch tracking to detect monophonic notes and export a standard .MID file."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-all text-sm font-semibold text-[var(--text-ink)]">{file.name}</h2>
                  {buffer ? (
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {buffer.duration.toFixed(1)}s · {notes.length} notes detected
                    </p>
                  ) : null}
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)}>
                  Change file
                </Button>
              </div>

              <canvas
                ref={canvasRef}
                className="h-56 w-full rounded-lg border border-[var(--surface-line)] bg-[#0f1419]"
                aria-label="MIDI piano roll preview"
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={notes.length === 0}
                  onClick={playSynth}
                >
                  {playing ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                  {playing ? "Stop preview" : "Play MIDI preview"}
                </Button>
                {midiBlob ? (
                  <DownloadButton
                    blob={midiBlob}
                    filename={`${baseName(file.name)}.mid`}
                    mime="audio/midi"
                    label="Download .MID"
                    workspaceActions={false}
                  />
                ) : null}
              </div>

              {notes.length > 0 ? (
                <div className="max-h-48 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)]">
                  <table className="w-full text-left font-mono text-[11.5px]">
                    <thead className="border-b border-[var(--surface-line)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Note</th>
                        <th className="px-3 py-1.5 font-medium">Start</th>
                        <th className="px-3 py-1.5 font-medium">Duration</th>
                        <th className="px-3 py-1.5 font-medium">Velocity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--surface-line)]">
                      {notes.slice(0, 80).map((note, idx) => (
                        <tr key={`${note.midi}-${idx}`}>
                          <td className="px-3 py-1 text-[var(--text-ink)]">{midiToName(note.midi)}</td>
                          <td className="px-3 py-1 tabular-nums text-[var(--text-muted)]">{note.startSec.toFixed(2)}s</td>
                          <td className="px-3 py-1 tabular-nums text-[var(--text-muted)]">
                            {(note.endSec - note.startSec).toFixed(2)}s
                          </td>
                          <td className="px-3 py-1 tabular-nums text-[var(--text-muted)]">{note.velocity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {error ? <ToolError title="Conversion failed" detail={error} /> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field
                label="Detection sensitivity"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(sensitivity * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={sensitivity}
                    onChange={(e) => setSensitivity(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Minimum note length"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {minNoteMs} ms
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={40}
                    max={400}
                    step={10}
                    value={minNoteMs}
                    onChange={(e) => setMinNoteMs(Number(e.target.value))}
                  />
                )}
              </Field>

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!buffer}
                onClick={analyze}
              >
                Detect notes & convert
              </Button>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
