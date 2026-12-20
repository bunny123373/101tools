"use client";

import * as React from "react";
import { Info, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Slider } from "@/components/ui/form";
import { detectVideoSupport, pickVideoMime, probeVideo } from "@/lib/tools/engines/media";
import { SITE } from "@/lib/site";
import { baseName } from "@/lib/utils/files";

function computeLuma(canvas: HTMLCanvasElement, w: number, h: number): Uint8Array {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const out = new Uint8Array(w * h);
  if (!ctx) return out;
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i += 1) {
    out[i] = Math.round(0.299 * (data[i * 4] ?? 0) + 0.587 * (data[i * 4 + 1] ?? 0) + 0.114 * (data[i * 4 + 2] ?? 0));
  }
  return out;
}

function estimateShift(prev: Uint8Array, curr: Uint8Array, w: number, h: number, maxRange: number): { dx: number; dy: number } {
  let bestDx = 0;
  let bestDy = 0;
  let bestSad = Infinity;
  const step = 2;

  for (let dy = -maxRange; dy <= maxRange; dy += 1) {
    for (let dx = -maxRange; dx <= maxRange; dx += 1) {
      let sad = 0;
      let count = 0;
      for (let y = maxRange; y < h - maxRange; y += step) {
        for (let x = maxRange; x < w - maxRange; x += step) {
          const a = prev[y * w + x] ?? 0;
          const b = curr[(y + dy) * w + (x + dx)] ?? 0;
          sad += Math.abs(a - b);
          count += 1;
        }
      }
      const avg = count > 0 ? sad / count : Infinity;
      if (avg < bestSad) {
        bestSad = avg;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  return { dx: bestDx, dy: bestDy };
}

export default function VideoStabilizerWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [meta, setMeta] = React.useState<{ width: number; height: number; duration: number } | null>(null);
  const [smoothing, setSmoothing] = React.useState(0.8);
  const [cropZoom, setCropZoom] = React.useState(1.12);
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [resultBlob, setResultBlob] = React.useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = React.useState<string | null>(null);
  const cancelRef = React.useRef(false);

  React.useEffect(() => {
    if (!file) {
      setMeta(null);
      setResultBlob(null);
      return;
    }
    setError(null);
    probeVideo(file)
      .then((probe) => {
        setMeta(probe.meta);
        probe.dispose();
      })
      .catch((err: unknown) => setError((err as Error).message));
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

  const runStabilize = async () => {
    if (!file || !meta) return;
    setBusy(true);
    setProgress(0);
    setError(null);
    setResultBlob(null);
    cancelRef.current = false;

    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;

    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("Could not load video clip."));
      });

      const outW = Math.min(1280, Math.round(meta.width / 2) * 2 || 640);
      const outH = Math.min(720, Math.round((outW * meta.height) / Math.max(1, meta.width) / 2) * 2 || 360);

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable.");

      const trackW = 64;
      const trackH = Math.max(36, Math.round((trackW * meta.height) / Math.max(1, meta.width)));
      const trackCanvas = document.createElement("canvas");
      trackCanvas.width = trackW;
      trackCanvas.height = trackH;
      const trackCtx = trackCanvas.getContext("2d", { willReadFrequently: true });
      if (!trackCtx) throw new Error("Tracking canvas unavailable.");

      const support = await detectVideoSupport();
      const picked = pickVideoMime("video/webm;codecs=vp9,opus", support);
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, {
        ...(picked.supported ? { mimeType: picked.mime } : {}),
        videoBitsPerSecond: 3_500_000,
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      let prevLuma: Uint8Array | null = null;
      let offsetX = 0;
      let offsetY = 0;
      const maxMarginX = (outW * (cropZoom - 1)) / 2;
      const maxMarginY = (outH * (cropZoom - 1)) / 2;
      const scaleX = outW / trackW;
      const scaleY = outH / trackH;

      recorder.start(500);
      await video.play();

      const loop = () => {
        if (cancelRef.current || video.ended || video.paused) {
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        trackCtx.drawImage(video, 0, 0, trackW, trackH);
        const currLuma = computeLuma(trackCanvas, trackW, trackH);
        if (prevLuma) {
          const shift = estimateShift(prevLuma, currLuma, trackW, trackH, 5);
          // Smooth counter-shift clamped inside zoom crop margins so black edges never show.
          offsetX = offsetX * smoothing - shift.dx * scaleX * (1 - smoothing * 0.6);
          offsetY = offsetY * smoothing - shift.dy * scaleY * (1 - smoothing * 0.6);
          offsetX = Math.max(-maxMarginX, Math.min(maxMarginX, offsetX));
          offsetY = Math.max(-maxMarginY, Math.min(maxMarginY, offsetY));
        }
        prevLuma = currLuma;

        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, outW, outH);
        const dw = outW * cropZoom;
        const dh = outH * cropZoom;
        ctx.drawImage(video, (outW - dw) / 2 + offsetX, (outH - dh) / 2 + offsetY, dw, dh);

        setProgress(meta.duration > 0 ? Math.min(99, Math.round((video.currentTime / meta.duration) * 100)) : 0);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);

      await stopped;
      video.pause();
      stream.getTracks().forEach((t) => t.stop());

      if (cancelRef.current) {
        setProgress(0);
        return;
      }

      const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
      if (blob.size === 0) throw new Error("Export produced an empty video.");
      setResultBlob(blob);
      setProgress(100);
    } catch (err) {
      setError((err as Error).message || "Stabilization failed.");
    } finally {
      video.pause();
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
      setBusy(false);
    }
  };

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        <Notice tone="info" icon={<Info className="size-4" />}>
          Uses browser-side frame-to-frame luminance shift tracking with zoom-crop margin protection to calm
          handheld shake. Encodes in real time to WebM.
        </Notice>

        {!file ? (
          <FileDropzone
            category="video"
            maxBytes={SITE.limits.video}
            files={[]}
            onAdd={(files) => setFile(files[0] ?? null)}
            label="Drop a shaky video clip to stabilize"
            hint="Works best on short handheld clips (5–30 seconds). Runs 100% locally."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-all text-sm font-semibold text-[var(--text-ink)]">{file.name}</h2>
                  {meta ? (
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {meta.width}×{meta.height} · {meta.duration.toFixed(1)}s
                    </p>
                  ) : null}
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)}>
                  Change clip
                </Button>
              </div>

              {busy ? (
                <div className="flex flex-col gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-ink)]">Stabilizing & encoding…</span>
                    <span className="font-mono tabular-nums text-[var(--text-muted)]">{progress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-line)]">
                    <div className="h-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      cancelRef.current = true;
                    }}
                    className="self-start"
                  >
                    <Square className="size-3.5" aria-hidden="true" />
                    Cancel
                  </Button>
                </div>
              ) : null}

              {resultUrl && resultBlob ? (
                <div className="flex flex-col gap-3">
                  <video
                    src={resultUrl}
                    controls
                    className="max-h-[400px] w-full rounded-lg border border-[var(--surface-line)] bg-black"
                  />
                  <DownloadButton
                    blob={resultBlob}
                    filename={`${baseName(file.name)}-stabilized.webm`}
                    mime="video/webm"
                    label="Download stabilized WebM"
                    workspaceActions={false}
                  />
                </div>
              ) : null}

              {error ? <ToolError title="Stabilization failed" detail={error} /> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field
                label="Motion smoothing"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(smoothing * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0.3}
                    max={0.95}
                    step={0.05}
                    value={smoothing}
                    onChange={(e) => setSmoothing(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Crop zoom (border protection)"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(cropZoom * 100)}%
                  </span>
                }
                hint="Hides moving edges while compensating for shake."
              >
                {({ id, describedBy }) => (
                  <Slider
                    id={id}
                    aria-describedby={describedBy}
                    min={1.04}
                    max={1.3}
                    step={0.02}
                    value={cropZoom}
                    onChange={(e) => setCropZoom(Number(e.target.value))}
                  />
                )}
              </Field>

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!meta}
                onClick={() => void runStabilize()}
              >
                Stabilize & export WebM
              </Button>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
