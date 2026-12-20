"use client";

import * as React from "react";
import { Music, Play, Sparkles, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Notice } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Slider } from "@/components/ui/form";
import { createAudioContext, encodeWav } from "@/lib/tools/engines/media";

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
  melody: MusicNote[];
  bass: MusicNote[];
  chords: { midis: number[]; startBeat: number; durationBeats: number }[];
  drums: {
    kick: number[];
    snare: number[];
    hihat: number[];
  };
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

function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function buildFallbackTrack(prompt: string, genre: string, key: string, bpm: number, bars: number): ComposedTrack {
  const root = KEY_OFFSETS[key] ?? 60;
  const isMinor = key.toLowerCase().includes("minor") || genre === "Lo-Fi" || genre === "Cinematic";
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
        durationBeats: stepDur * 0.9,
        velocity: 88,
      });
    });
  }

  const totalSteps = bars * 4;
  const kick: number[] = [];
  const snare: number[] = [];
  const hihat: number[] = [];
  for (let step = 0; step < totalSteps * 2; step += 1) {
    if (genre === "Electronic" || genre === "Synthwave") {
      if (step % 2 === 0) kick.push(step * 0.5);
      if (step % 4 === 2) snare.push(step * 0.5);
      if (step % 1 === 0) hihat.push(step * 0.5);
    } else if (genre === "Ambient" || genre === "Cinematic") {
      if (step % 8 === 0) kick.push(step * 0.5);
    } else {
      if (step % 8 === 0 || step % 8 === 5) kick.push(step * 0.5);
      if (step % 8 === 2 || step % 8 === 6) snare.push(step * 0.5);
      if (step % 2 === 0) hihat.push(step * 0.5);
    }
  }

  return {
    title: prompt.trim().slice(0, 40) || `${genre} Loop in ${key}`,
    bpm,
    key,
    bars,
    melody,
    bass,
    chords,
    drums: { kick, snare, hihat },
  };
}

function scheduleTrack(ctx: BaseAudioContext, track: ComposedTrack, startTime: number, genre: string) {
  const secPerBeat = 60 / track.bpm;
  const master = ctx.createGain();
  master.gain.value = 0.65;
  master.connect(ctx.destination);

  // Chords (warm pad/keys)
  for (const ch of track.chords) {
    const s = startTime + ch.startBeat * secPerBeat;
    const d = Math.max(0.1, ch.durationBeats * secPerBeat);
    for (const midi of ch.midis) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = genre === "Synthwave" ? "sawtooth" : "triangle";
      osc.frequency.value = midiToFreq(midi);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = genre === "Lo-Fi" ? 950 : 1800;
      g.gain.setValueAtTime(0.001, s);
      g.gain.linearRampToValueAtTime(0.06, s + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, s + d);
      osc.connect(lp).connect(g).connect(master);
      osc.start(s);
      osc.stop(s + d + 0.05);
    }
  }

  // Bass
  for (const note of track.bass) {
    const s = startTime + note.startBeat * secPerBeat;
    const d = Math.max(0.08, note.durationBeats * secPerBeat);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = genre === "Electronic" || genre === "Synthwave" ? "sawtooth" : "sine";
    osc.frequency.value = midiToFreq(note.midi);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 420;
    g.gain.setValueAtTime(0.001, s);
    g.gain.linearRampToValueAtTime(0.18, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, s + d);
    osc.connect(lp).connect(g).connect(master);
    osc.start(s);
    osc.stop(s + d + 0.05);
  }

  // Melody
  for (const note of track.melody) {
    const s = startTime + note.startBeat * secPerBeat;
    const d = Math.max(0.06, note.durationBeats * secPerBeat);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = genre === "Lo-Fi" || genre === "Ambient" ? "sine" : "triangle";
    osc.frequency.value = midiToFreq(note.midi);
    g.gain.setValueAtTime(0.001, s);
    g.gain.linearRampToValueAtTime(0.15, s + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, s + d);
    osc.connect(g).connect(master);
    osc.start(s);
    osc.stop(s + d + 0.04);
  }

  // Drums
  for (const beat of track.drums.kick) {
    const s = startTime + beat * secPerBeat;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(140, s);
    osc.frequency.exponentialRampToValueAtTime(42, s + 0.14);
    g.gain.setValueAtTime(0.32, s);
    g.gain.exponentialRampToValueAtTime(0.001, s + 0.18);
    osc.connect(g).connect(master);
    osc.start(s);
    osc.stop(s + 0.2);
  }

  const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.2), ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i += 1) nd[i] = Math.random() * 2 - 1;

  for (const beat of track.drums.snare) {
    const s = startTime + beat * secPerBeat;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, s);
    g.gain.exponentialRampToValueAtTime(0.001, s + 0.14);
    src.connect(bp).connect(g).connect(master);
    src.start(s);
    src.stop(s + 0.15);
  }

  for (const beat of track.drums.hihat) {
    const s = startTime + beat * secPerBeat;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.055, s);
    g.gain.exponentialRampToValueAtTime(0.001, s + 0.045);
    src.connect(hp).connect(g).connect(master);
    src.start(s);
    src.stop(s + 0.05);
  }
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

  for (const n of track.melody) pushNote(n.midi, n.startBeat, n.durationBeats, n.velocity ?? 92);
  for (const n of track.bass) pushNote(n.midi, n.startBeat, n.durationBeats, n.velocity ?? 96);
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

export default function AiMusicGeneratorWorkspace() {
  const [prompt, setPrompt] = React.useState("Chill midnight synth melody for coding");
  const [genre, setGenre] = React.useState("Lo-Fi");
  const [musicKey, setMusicKey] = React.useState("A Minor");
  const [bpm, setBpm] = React.useState(92);
  const [bars, setBars] = React.useState(4);
  const [busy, setBusy] = React.useState(false);
  const [noteMsg, setNoteMsg] = React.useState<string | null>(null);
  const [track, setTrack] = React.useState<ComposedTrack | null>(null);
  const [wavBlob, setWavBlob] = React.useState<Blob | null>(null);
  const [midiBlob, setMidiBlob] = React.useState<Blob | null>(null);
  const [playing, setPlaying] = React.useState(false);
  const audioCtxRef = React.useRef<AudioContext | null>(null);

  const renderExports = React.useCallback(async (composed: ComposedTrack, activeGenre: string) => {
    const durationSec = ((composed.bars * 4) / composed.bpm) * 60 + 1.0;
    const sampleRate = 44100;
    const offline = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate);
    scheduleTrack(offline, composed, 0.05, activeGenre);
    const rendered = await offline.startRendering();
    setWavBlob(encodeWav(rendered, 16, {}));
    setMidiBlob(encodeTrackMidi(composed));
  }, []);

  const compose = async () => {
    setBusy(true);
    setNoteMsg(null);
    let composed: ComposedTrack | null = null;
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "text-generator",
          system:
            'You are a music composer. Return ONLY valid JSON (no markdown fences) matching: {"title": string, "bpm": number, "key": string, "bars": number, "melody": [{"midi": number, "startBeat": number, "durationBeats": number}], "bass": [{"midi": number, "startBeat": number, "durationBeats": number}], "chords": [{"midis": number[], "startBeat": number, "durationBeats": number}], "drums": {"kick": number[], "snare": number[], "hihat": number[]}}. Keep midi notes in playable range (36-84) and beat times within [0, bars*4).',
          prompt: `Compose a ${bars}-bar ${genre} instrumental track at ${bpm} BPM in key ${musicKey}. Mood/idea: ${prompt}`,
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
        if (Array.isArray(parsed.melody) && Array.isArray(parsed.chords) && Array.isArray(parsed.bass)) {
          composed = {
            title: typeof parsed.title === "string" ? parsed.title : `${genre} in ${musicKey}`,
            bpm,
            key: musicKey,
            bars,
            melody: parsed.melody,
            bass: parsed.bass,
            chords: parsed.chords,
            drums: parsed.drums ?? { kick: [], snare: [], hihat: [] },
          };
        }
      }
    } catch {
      // Fall through to deterministic composer below.
    }

    if (!composed) {
      composed = buildFallbackTrack(prompt, genre, musicKey, bpm, bars);
      setNoteMsg("Generated using the built-in algorithmic composer (AI response unavailable or invalid JSON).");
    }

    setTrack(composed);
    await renderExports(composed, genre);
    setBusy(false);
  };

  const stop = () => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setPlaying(false);
  };

  const togglePlay = () => {
    if (!track) return;
    if (playing) {
      stop();
      return;
    }
    const ctx = createAudioContext();
    audioCtxRef.current = ctx;
    scheduleTrack(ctx, track, ctx.currentTime + 0.05, genre);
    setPlaying(true);
    const totalMs = Math.ceil(((track.bars * 4) / track.bpm) * 60 * 1000 + 600);
    window.setTimeout(() => stop(), totalMs);
  };

  React.useEffect(() => () => stop(), []);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="ai" />

        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <Field label="Describe your music idea">
              {({ id }) => (
                <Input
                  id={id}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. Upbeat arcade chiptune loop with punchy bass"
                />
              )}
            </Field>

            {noteMsg ? <Notice tone="info">{noteMsg}</Notice> : null}

            {track ? (
              <div className="flex flex-col gap-4 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                      <Music className="size-4 text-brand-500" aria-hidden="true" />
                      {track.title}
                    </h2>
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {track.bpm} BPM · {track.key} · {track.bars} bars · {track.melody.length} melody notes
                    </p>
                  </div>
                  <Button type="button" variant="secondary" size="sm" onClick={togglePlay}>
                    {playing ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                    {playing ? "Stop" : "Play synth"}
                  </Button>
                </div>

                {/* Simple beat timeline bar */}
                <div className="flex flex-col gap-1.5">
                  {[
                    { label: "Melody", items: track.melody.map((n) => n.startBeat), color: "bg-brand-500" },
                    { label: "Bass", items: track.bass.map((n) => n.startBeat), color: "bg-sky-500" },
                    { label: "Kick", items: track.drums.kick, color: "bg-emerald-500" },
                    { label: "Snare", items: track.drums.snare, color: "bg-amber-500" },
                  ].map((lane) => (
                    <div key={lane.label} className="flex items-center gap-2">
                      <span className="w-12 shrink-0 text-[10.5px] text-[var(--text-muted)]">{lane.label}</span>
                      <div className="relative h-5 flex-1 overflow-hidden rounded bg-[var(--surface-card-2)]">
                        {lane.items.map((beat, idx) => (
                          <span
                            key={`${lane.label}-${idx}`}
                            className={`absolute top-1 bottom-1 w-1.5 rounded-sm ${lane.color}`}
                            style={{ left: `${Math.min(98, (beat / (track.bars * 4)) * 100)}%` }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <DownloadButton
                    blob={wavBlob}
                    filename="ai-music-track.wav"
                    mime="audio/wav"
                    label="Download .WAV"
                    workspaceActions={false}
                  />
                  <DownloadButton
                    blob={midiBlob}
                    filename="ai-music-track.mid"
                    mime="audio/midi"
                    variant="secondary"
                    label="Download .MID"
                    workspaceActions={false}
                  />
                </div>
              </div>
            ) : (
              <div className="grid place-items-center rounded-lg border border-dashed border-[var(--surface-line)] py-14 text-center text-xs text-[var(--text-muted)]">
                Choose a style and generate a playable synth arrangement with real WAV and MIDI exports.
              </div>
            )}
          </section>

          <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <Field label="Genre / style">
              {({ id }) => (
                <Select id={id} value={genre} onChange={(e) => setGenre(e.target.value)}>
                  <option value="Lo-Fi">Lo-Fi</option>
                  <option value="Synthwave">Synthwave</option>
                  <option value="Electronic">Electronic</option>
                  <option value="Ambient">Ambient</option>
                  <option value="Cinematic">Cinematic</option>
                  <option value="Pop">Pop</option>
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

            <Field label="Length">
              {({ id }) => (
                <Select id={id} value={String(bars)} onChange={(e) => setBars(Number(e.target.value))}>
                  <option value="4">4 bars</option>
                  <option value="8">8 bars</option>
                </Select>
              )}
            </Field>

            <Button type="button" variant="primary" size="lg" loading={busy} onClick={() => void compose()}>
              <Sparkles className="size-4" aria-hidden="true" />
              Generate music
            </Button>
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
