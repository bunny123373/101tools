"use client";

import * as React from "react";
import { Info, Play, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Segmented, Slider } from "@/components/ui/form";
import { decodeAudio, encodeWav } from "@/lib/tools/engines/media";
import { SITE } from "@/lib/site";
import { baseName } from "@/lib/utils/files";

type Mode = "instrumental" | "vocal-isolate";

async function processMidSide(
  input: AudioBuffer,
  mode: Mode,
  strength: number,
  bassKeepHz: number,
): Promise<{ buffer: AudioBuffer; blob: Blob }> {
  const channels = Math.max(2, input.numberOfChannels);
  const length = input.length;
  const sampleRate = input.sampleRate;

  const leftIn = input.getChannelData(0);
  const rightIn = input.numberOfChannels > 1 ? input.getChannelData(1) : input.getChannelData(0);

  // Extract low-end mono bass so kick drum and bass guitar aren't cancelled out.
  let bassMono: Float32Array | null = null;
  if (mode === "instrumental" && bassKeepHz > 20) {
    const bassCtx = new OfflineAudioContext(1, length, sampleRate);
    const src = bassCtx.createBufferSource();
    src.buffer = input;
    const lp = bassCtx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = bassKeepHz;
    lp.Q.value = 0.707;
    src.connect(lp).connect(bassCtx.destination);
    src.start(0);
    const rendered = await bassCtx.startRendering();
    bassMono = rendered.getChannelData(0);
  }

  const out = new AudioBuffer({
    numberOfChannels: channels === 1 ? 1 : 2,
    length,
    sampleRate,
  });

  const outL = out.getChannelData(0);
  const outR = out.numberOfChannels > 1 ? out.getChannelData(1) : outL;

  const k = Math.max(0, Math.min(1, strength));
  for (let i = 0; i < length; i += 1) {
    const l = leftIn[i] ?? 0;
    const r = rightIn[i] ?? 0;
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);
    const bass = bassMono ? bassMono[i] ?? 0 : 0;

    if (mode === "instrumental") {
      // Attenuate center-panned mid channel while retaining stereo side content + low bass.
      const nl = side + mid * (1 - k) + bass * k * 0.9;
      const nr = -side + mid * (1 - k) + bass * k * 0.9;
      outL[i] = Math.max(-1, Math.min(1, nl));
      outR[i] = Math.max(-1, Math.min(1, nr));
    } else {
      // Vocal isolate: emphasize center mid, cancel stereo side.
      const nl = mid + side * (1 - k);
      const nr = mid - side * (1 - k);
      outL[i] = Math.max(-1, Math.min(1, nl));
      outR[i] = Math.max(-1, Math.min(1, nr));
    }
  }

  const blob = encodeWav(out, 16, {});
  return { buffer: out, blob };
}

export default function AiVocalRemoverWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [sourceBuffer, setSourceBuffer] = React.useState<AudioBuffer | null>(null);
  const [sourceUrl, setSourceUrl] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<Mode>("instrumental");
  const [strength, setStrength] = React.useState(0.95);
  const [bassKeepHz, setBassKeepHz] = React.useState(140);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [resultBlob, setResultBlob] = React.useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = React.useState<string | null>(null);
  const [isPlaying, setIsPlaying] = React.useState<"original" | "processed" | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    if (!file) {
      setSourceBuffer(null);
      setSourceUrl(null);
      setResultBlob(null);
      setResultUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    setError(null);
    decodeAudio(file)
      .then((buf) => setSourceBuffer(buf))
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

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(null);
  };

  const togglePlay = (which: "original" | "processed") => {
    const targetUrl = which === "original" ? sourceUrl : resultUrl;
    if (!targetUrl) return;
    if (isPlaying === which) {
      stopPlayback();
      return;
    }
    stopPlayback();
    const audio = new Audio(targetUrl);
    audioRef.current = audio;
    audio.onended = () => setIsPlaying(null);
    audio
      .play()
      .then(() => setIsPlaying(which))
      .catch((err: unknown) => {
        setIsPlaying(null);
        setError(
          err instanceof Error ? `Playback error: ${err.message}` : "Could not play audio preview.",
        );
      });
  };

  React.useEffect(() => () => stopPlayback(), []);

  const runProcess = async () => {
    if (!sourceBuffer) return;
    setBusy(true);
    setError(null);
    try {
      const { blob } = await processMidSide(sourceBuffer, mode, strength, bassKeepHz);
      setResultBlob(blob);
    } catch (err) {
      setError((err as Error).message || "Could not process this audio file.");
    } finally {
      setBusy(false);
    }
  };

  const outName = `${baseName(file?.name ?? "track")}-${mode === "instrumental" ? "instrumental" : "vocals"}.wav`;

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        <Notice tone="info" icon={<Info className="size-4" />}>
          Uses browser-side stereo Mid/Side phase cancellation to remove or isolate center-panned vocals.
          Works best on stereo tracks where vocals sit dead center. Mono tracks cannot be separated by phase.
        </Notice>

        {!file ? (
          <FileDropzone
            category="audio"
            maxBytes={SITE.limits.audio}
            files={[]}
            onAdd={(files) => setFile(files[0] ?? null)}
            label="Drop a stereo song (MP3, WAV, M4A, OGG)"
            hint="All audio decoding and separation happens locally in your browser."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-all text-sm font-semibold text-[var(--text-ink)]">{file.name}</h2>
                  {sourceBuffer ? (
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {sourceBuffer.duration.toFixed(1)}s · {sourceBuffer.sampleRate} Hz ·{" "}
                      {sourceBuffer.numberOfChannels === 1 ? "Mono (limited effect)" : `${sourceBuffer.numberOfChannels} channels`}
                    </p>
                  ) : null}
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)}>
                  Change file
                </Button>
              </div>

              {sourceBuffer && sourceBuffer.numberOfChannels === 1 ? (
                <Notice tone="warning" icon={<Info className="size-4" />}>
                  This file is mono. Mid/Side cancellation requires a stereo (left/right) mix.
                </Notice>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">A · Original audio</p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!sourceUrl}
                    onClick={() => togglePlay("original")}
                  >
                    {isPlaying === "original" ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                    {isPlaying === "original" ? "Stop original" : "Play original"}
                  </Button>
                </div>

                <div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    B · {mode === "instrumental" ? "Instrumental" : "Vocal isolate"}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!resultUrl}
                    onClick={() => togglePlay("processed")}
                  >
                    {isPlaying === "processed" ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                    {isPlaying === "processed" ? "Stop processed" : "Play processed"}
                  </Button>
                </div>
              </div>

              {resultBlob ? (
                <DownloadButton
                  blob={resultBlob}
                  filename={outName}
                  mime="audio/wav"
                  label="Download WAV"
                  workspaceActions={false}
                />
              ) : null}

              {error ? <ToolError title="Processing failed" detail={error} /> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Output mode">
                {() => (
                  <Segmented
                    label="Output mode"
                    size="sm"
                    value={mode}
                    onChange={(v) => setMode(v as Mode)}
                    options={[
                      { value: "instrumental", label: "Remove vocals" },
                      { value: "vocal-isolate", label: "Isolate vocals" },
                    ]}
                  />
                )}
              </Field>

              <Field
                label="Cancellation strength"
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

              {mode === "instrumental" ? (
                <Field
                  label="Keep bass below"
                  action={
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {bassKeepHz} Hz
                    </span>
                  }
                  hint="Preserves centered kick drums and sub-bass."
                >
                  {({ id, describedBy }) => (
                    <Slider
                      id={id}
                      aria-describedby={describedBy}
                      min={0}
                      max={300}
                      step={10}
                      value={bassKeepHz}
                      onChange={(e) => setBassKeepHz(Number(e.target.value))}
                    />
                  )}
                </Field>
              ) : null}

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!sourceBuffer}
                onClick={() => void runProcess()}
              >
                {mode === "instrumental" ? "Remove vocals" : "Isolate vocals"}
              </Button>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
