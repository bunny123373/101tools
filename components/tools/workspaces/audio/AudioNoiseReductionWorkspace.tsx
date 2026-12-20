"use client";

import * as React from "react";
import { Play, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Slider } from "@/components/ui/form";
import { decodeAudio, encodeWav } from "@/lib/tools/engines/media";
import { SITE } from "@/lib/site";
import { baseName } from "@/lib/utils/files";

function estimateNoiseFloorRms(buffer: AudioBuffer): number {
  const ch0 = buffer.getChannelData(0);
  const windowSize = Math.max(256, Math.floor(buffer.sampleRate * 0.05));
  const energies: number[] = [];
  for (let i = 0; i + windowSize <= ch0.length; i += windowSize) {
    let sum = 0;
    for (let j = 0; j < windowSize; j += 1) {
      const s = ch0[i + j] ?? 0;
      sum += s * s;
    }
    energies.push(Math.sqrt(sum / windowSize));
  }
  if (energies.length === 0) return 0.01;
  energies.sort((a, b) => a - b);
  return energies[Math.floor(energies.length * 0.1)] ?? 0.01;
}

async function denoiseAudio(
  input: AudioBuffer,
  strength: number,
  highPassHz: number,
  lowPassHz: number,
): Promise<{ blob: Blob; floorDb: number }> {
  const offline = new OfflineAudioContext(input.numberOfChannels, input.length, input.sampleRate);
  const src = offline.createBufferSource();
  src.buffer = input;

  const hp = offline.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = highPassHz;
  hp.Q.value = 0.707;

  const lp = offline.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = lowPassHz;
  lp.Q.value = 0.707;

  src.connect(hp).connect(lp).connect(offline.destination);
  src.start(0);
  const filtered = await offline.startRendering();

  const floorRms = estimateNoiseFloorRms(filtered);
  const floorDb = floorRms > 0 ? Math.round(20 * Math.log10(floorRms)) : -80;
  const threshold = floorRms * (1.2 + strength * 2.4);
  const reduction = 1 - Math.min(0.92, strength * 0.85);
  const smoothCoeff = 0.992;

  for (let ch = 0; ch < filtered.numberOfChannels; ch += 1) {
    const data = filtered.getChannelData(ch);
    let env = 0;
    let gain = 1;
    for (let i = 0; i < data.length; i += 1) {
      const sample = data[i] ?? 0;
      const abs = Math.abs(sample);
      env = abs > env ? abs * 0.2 + env * 0.8 : env * smoothCoeff;
      const targetGain = env < threshold ? reduction : 1;
      gain = gain * 0.985 + targetGain * 0.015;
      data[i] = sample * gain;
    }
  }

  return { blob: encodeWav(filtered, 16, {}), floorDb };
}

export default function AudioNoiseReductionWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [buffer, setBuffer] = React.useState<AudioBuffer | null>(null);
  const [sourceUrl, setSourceUrl] = React.useState<string | null>(null);
  const [strength, setStrength] = React.useState(0.65);
  const [highPassHz, setHighPassHz] = React.useState(85);
  const [lowPassHz, setLowPassHz] = React.useState(12000);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resultBlob, setResultBlob] = React.useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = React.useState<string | null>(null);
  const [floorDb, setFloorDb] = React.useState<number | null>(null);
  const [playing, setPlaying] = React.useState<"orig" | "clean" | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    if (!file) {
      setBuffer(null);
      setSourceUrl(null);
      setResultBlob(null);
      setFloorDb(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    setError(null);
    decodeAudio(file)
      .then((buf) => setBuffer(buf))
      .catch((err: unknown) => setError((err as Error).message));
    return () => URL.revokeObjectURL(url);
  }, [file]);

  React.useEffect(() => {
    if (!resultBlob) {
      setResultUrl(null);
      return;
    }
    const url = URL.createObjectURL(resultBlob);
    setResultUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [resultBlob]);

  const stop = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlaying(null);
  };

  const toggle = (which: "orig" | "clean") => {
    const url = which === "orig" ? sourceUrl : resultUrl;
    if (!url) return;
    if (playing === which) {
      stop();
      return;
    }
    stop();
    const el = new Audio(url);
    audioRef.current = el;
    el.onended = () => setPlaying(null);
    el.play()
      .then(() => setPlaying(which))
      .catch((err: unknown) => {
        setPlaying(null);
        setError(
          err instanceof Error ? `Playback error: ${err.message}` : "Could not play audio preview.",
        );
      });
  };

  React.useEffect(() => () => stop(), []);

  const run = async () => {
    if (!buffer) return;
    setBusy(true);
    setError(null);
    try {
      const res = await denoiseAudio(buffer, strength, highPassHz, lowPassHz);
      setResultBlob(res.blob);
      setFloorDb(res.floorDb);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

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
            label="Upload noisy speech, podcast, or recording"
            hint="Automatically profiles the noise floor and applies rumble/hiss filters plus a smooth soft gate in your browser."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-all text-sm font-semibold text-[var(--text-ink)]">{file.name}</h2>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {buffer ? `${buffer.duration.toFixed(1)}s · ${buffer.sampleRate} Hz` : "Decoding…"}
                    {floorDb !== null ? ` · estimated floor ${floorDb} dBFS` : ""}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)}>
                  Change file
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">A · Original</p>
                  <Button type="button" variant="secondary" size="sm" disabled={!sourceUrl} onClick={() => toggle("orig")}>
                    {playing === "orig" ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                    {playing === "orig" ? "Stop original" : "Play original"}
                  </Button>
                </div>
                <div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">B · Cleaned</p>
                  <Button type="button" variant="secondary" size="sm" disabled={!resultUrl} onClick={() => toggle("clean")}>
                    {playing === "clean" ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                    {playing === "clean" ? "Stop cleaned" : "Play cleaned"}
                  </Button>
                </div>
              </div>

              {resultBlob ? (
                <DownloadButton
                  blob={resultBlob}
                  filename={`${baseName(file.name)}-denoised.wav`}
                  mime="audio/wav"
                  label="Download cleaned WAV"
                  workspaceActions={false}
                />
              ) : null}

              {error ? <ToolError title="Noise reduction failed" detail={error} /> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field
                label="Noise reduction strength"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(strength * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={strength}
                    onChange={(e) => setStrength(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Rumble high-pass cutoff"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {highPassHz} Hz
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={20}
                    max={250}
                    step={5}
                    value={highPassHz}
                    onChange={(e) => setHighPassHz(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Hiss low-pass cutoff"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {lowPassHz} Hz
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={3000}
                    max={18000}
                    step={250}
                    value={lowPassHz}
                    onChange={(e) => setLowPassHz(Number(e.target.value))}
                  />
                )}
              </Field>

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!buffer}
                onClick={() => void run()}
              >
                Reduce noise
              </Button>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
