"use client";

import * as React from "react";
import { Info, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Select, Slider } from "@/components/ui/form";
import { detectVideoSupport, pickVideoMime, probeVideo } from "@/lib/tools/engines/media";
import { SITE } from "@/lib/site";
import { baseName } from "@/lib/utils/files";

type TargetPreset = "720p" | "1080p" | "2x";

function applySharpen(ctx: CanvasRenderingContext2D, width: number, height: number, amount: number) {
  if (amount <= 0.02) return;
  const img = ctx.getImageData(0, 0, width, height);
  const src = img.data;
  const out = new Uint8ClampedArray(src.length);
  const k = amount * 0.65;
  const center = 1 + 4 * k;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = (y * width + x) * 4;
      const up = i - width * 4;
      const down = i + width * 4;
      const left = i - 4;
      const right = i + 4;
      for (let c = 0; c < 3; c += 1) {
        const val =
          (src[i + c] ?? 0) * center -
          ((src[up + c] ?? 0) + (src[down + c] ?? 0) + (src[left + c] ?? 0) + (src[right + c] ?? 0)) * k;
        out[i + c] = val;
      }
      out[i + 3] = src[i + 3] ?? 255;
    }
  }
  img.data.set(out);
  ctx.putImageData(img, 0, 0);
}

export default function AiVideoUpscalerWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [meta, setMeta] = React.useState<{ width: number; height: number; duration: number } | null>(null);
  const [preset, setPreset] = React.useState<TargetPreset>("1080p");
  const [sharpen, setSharpen] = React.useState(0.35);
  const [contrast, setContrast] = React.useState(1.06);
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

  const targetSize = React.useMemo(() => {
    if (!meta || !meta.width || !meta.height) return { w: 1280, h: 720 };
    if (preset === "2x") {
      return {
        w: Math.min(2560, Math.round((meta.width * 2) / 2) * 2),
        h: Math.min(1440, Math.round((meta.height * 2) / 2) * 2),
      };
    }
    const targetH = preset === "1080p" ? 1080 : 720;
    const scale = targetH / meta.height;
    return {
      w: Math.max(2, Math.round((meta.width * scale) / 2) * 2),
      h: targetH,
    };
  }, [meta, preset]);

  const runUpscale = async () => {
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
        video.onerror = () => reject(new Error("Could not load video for upscaling."));
      });

      const canvas = document.createElement("canvas");
      canvas.width = targetSize.w;
      canvas.height = targetSize.h;
      const ctx = canvas.getContext("2d", { willReadFrequently: sharpen > 0.02 });
      if (!ctx) throw new Error("Canvas 2D context is unavailable.");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const support = await detectVideoSupport();
      const picked = pickVideoMime("video/webm;codecs=vp9,opus", support);
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, {
        ...(picked.supported ? { mimeType: picked.mime } : {}),
        videoBitsPerSecond: preset === "1080p" ? 6_000_000 : 4_000_000,
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      recorder.start(500);
      await video.play();

      const drawLoop = () => {
        if (cancelRef.current || video.ended || video.paused) {
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        ctx.filter = `contrast(${contrast})`;
        ctx.drawImage(video, 0, 0, targetSize.w, targetSize.h);
        ctx.filter = "none";
        if (sharpen > 0.02 && targetSize.w * targetSize.h <= 1280 * 720 * 1.1) {
          applySharpen(ctx, targetSize.w, targetSize.h, sharpen);
        }
        const pct = meta.duration > 0 ? Math.min(99, Math.round((video.currentTime / meta.duration) * 100)) : 0;
        setProgress(pct);
        requestAnimationFrame(drawLoop);
      };
      requestAnimationFrame(drawLoop);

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
      setError((err as Error).message || "Upscaling failed.");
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
          Runs locally using high-quality Canvas resampling, contrast tuning, and unsharp-mask sharpening
          recorded in real time via MediaRecorder (best for short clips; pixel-detail sharpening runs fastest up to 720p).
        </Notice>

        {!file ? (
          <FileDropzone
            category="video"
            maxBytes={SITE.limits.video}
            files={[]}
            onAdd={(files) => setFile(files[0] ?? null)}
            label="Drop a short video clip to upscale and sharpen"
            hint="Processed in your browser. Exports WebM at real-time playback speed."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-all text-sm font-semibold text-[var(--text-ink)]">{file.name}</h2>
                  {meta ? (
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      Input: {meta.width}×{meta.height} · {meta.duration.toFixed(1)}s → Output: {targetSize.w}×{targetSize.h}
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
                    <span className="text-[var(--text-ink)]">Encoding upscaled video…</span>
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
                    filename={`${baseName(file.name)}-${preset}.webm`}
                    mime="video/webm"
                    label="Download upscaled WebM"
                    workspaceActions={false}
                  />
                </div>
              ) : null}

              {error ? <ToolError title="Upscale failed" detail={error} /> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Target resolution">
                {({ id }) => (
                  <Select id={id} value={preset} onChange={(e) => setPreset(e.target.value as TargetPreset)}>
                    <option value="720p">720p HD</option>
                    <option value="1080p">1080p Full HD</option>
                    <option value="2x">2× Original Scale</option>
                  </Select>
                )}
              </Field>

              <Field
                label="Sharpening"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(sharpen * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0}
                    max={1}
                    step={0.05}
                    value={sharpen}
                    onChange={(e) => setSharpen(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Contrast boost"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {contrast.toFixed(2)}×
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0.9}
                    max={1.3}
                    step={0.02}
                    value={contrast}
                    onChange={(e) => setContrast(Number(e.target.value))}
                  />
                )}
              </Field>

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!meta}
                onClick={() => void runUpscale()}
              >
                Upscale & export WebM
              </Button>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
