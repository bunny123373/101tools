"use client";

import * as React from "react";
import { Film, Play, Square } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Slider } from "@/components/ui/form";
import { loadLocalAiImages, type SavedAiImage } from "@/lib/ai/image-gallery";
import { detectVideoSupport, pickVideoMime } from "@/lib/tools/engines/media";
import { SITE } from "@/lib/site";

type MotionPreset = "zoom-in" | "zoom-out" | "pan-lr" | "pan-rl" | "drift" | "breathe" | "tilt";
type RatioId = "16:9" | "9:16" | "1:1" | "4:5";

const RATIO_DIMS: Record<RatioId, { w: number; h: number }> = {
  "16:9": { w: 1280, h: 720 },
  "9:16": { w: 720, h: 1280 },
  "1:1": { w: 1080, h: 1080 },
  "4:5": { w: 864, h: 1080 },
};

function drawMotionFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  t: number, // 0..1
  motion: MotionPreset,
  caption: string,
  vignette: boolean,
  fadeEnds: boolean,
) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
  let zoom = 1.05;
  let tx = 0;
  let ty = 0;
  let rot = 0;

  switch (motion) {
    case "zoom-in":
      zoom = 1 + ease * 0.22;
      break;
    case "zoom-out":
      zoom = 1.24 - ease * 0.22;
      break;
    case "pan-lr":
      zoom = 1.2;
      tx = (ease - 0.5) * -0.12 * w;
      break;
    case "pan-rl":
      zoom = 1.2;
      tx = (0.5 - ease) * -0.12 * w;
      break;
    case "drift":
      zoom = 1.15 + ease * 0.1;
      tx = (ease - 0.5) * -0.07 * w;
      ty = (ease - 0.5) * -0.05 * h;
      break;
    case "breathe":
      zoom = 1.06 + Math.sin(t * Math.PI * 2) * 0.06;
      break;
    case "tilt":
      zoom = 1.22;
      rot = (ease - 0.5) * 0.05;
      break;
  }

  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const frameRatio = w / h;
  const coverScale = imgRatio > frameRatio ? h / img.naturalHeight : w / img.naturalWidth;
  const s = coverScale * zoom;

  ctx.save();
  ctx.translate(w / 2 + tx, h / 2 + ty);
  ctx.rotate(rot);
  ctx.drawImage(img, (-img.naturalWidth * s) / 2, (-img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
  ctx.restore();

  if (vignette) {
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.52)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  if (caption.trim()) {
    ctx.save();
    const fontSize = Math.max(22, Math.round(h * 0.042));
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    const textW = ctx.measureText(caption.trim()).width;
    const padX = 24;
    const boxH = fontSize * 1.55;
    ctx.fillRect(w / 2 - textW / 2 - padX, h * 0.84 - boxH / 2, textW + padX * 2, boxH);
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(caption.trim(), w / 2, h * 0.84);
    ctx.restore();
  }

  if (fadeEnds) {
    let alpha = 0;
    if (t < 0.12) alpha = 1 - t / 0.12;
    else if (t > 0.88) alpha = (t - 0.88) / 0.12;
    if (alpha > 0) {
      ctx.fillStyle = `rgba(0,0,0,${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }
}

export default function AiImageToVideoWorkspace() {
  const [imageSrc, setImageSrc] = React.useState<string | null>(null);
  const [imageEl, setImageEl] = React.useState<HTMLImageElement | null>(null);
  const [gallery, setGallery] = React.useState<SavedAiImage[]>([]);
  const [motion, setMotion] = React.useState<MotionPreset>("zoom-in");
  const [ratio, setRatio] = React.useState<RatioId>("16:9");
  const [durationSec, setDurationSec] = React.useState(5);
  const [caption, setCaption] = React.useState("");
  const [vignette, setVignette] = React.useState(true);
  const [fadeEnds, setFadeEnds] = React.useState(true);
  const [previewPlaying, setPreviewPlaying] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [resultBlob, setResultBlob] = React.useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = React.useState<string | null>(null);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const rafRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    setGallery(loadLocalAiImages().slice(0, 8));
  }, []);

  React.useEffect(() => {
    if (!imageSrc) {
      setImageEl(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => setImageEl(img);
    img.onerror = () => setError("Could not load that image.");
    img.src = imageSrc;
  }, [imageSrc]);

  React.useEffect(() => {
    if (!resultBlob) {
      setResultUrl(null);
      return;
    }
    const url = URL.createObjectURL(resultBlob);
    setResultUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [resultBlob]);

  const dims = RATIO_DIMS[ratio];

  // Draw static/preview frame
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageEl || recording) return;
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!previewPlaying) {
      drawMotionFrame(ctx, imageEl, dims.w, dims.h, 0.25, motion, caption, vignette, false);
      return;
    }

    const start = performance.now();
    const ms = durationSec * 1000;
    const tick = (now: number) => {
      const t = ((now - start) % ms) / ms;
      drawMotionFrame(ctx, imageEl, dims.w, dims.h, t, motion, caption, vignette, fadeEnds);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [caption, dims.h, dims.w, durationSec, fadeEnds, imageEl, motion, previewPlaying, recording, vignette]);

  const exportVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !imageEl) return;
    setPreviewPlaying(false);
    setRecording(true);
    setProgress(0);
    setError(null);
    setResultBlob(null);

    try {
      canvas.width = dims.w;
      canvas.height = dims.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable.");

      const support = await detectVideoSupport();
      const picked = pickVideoMime("video/webm;codecs=vp9,opus", support);
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, {
        ...(picked.supported ? { mimeType: picked.mime } : {}),
        videoBitsPerSecond: 4_500_000,
      });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      const ms = durationSec * 1000;
      const started = performance.now();
      recorder.start(250);

      await new Promise<void>((resolve) => {
        const frame = (now: number) => {
          const t = Math.min(1, (now - started) / ms);
          drawMotionFrame(ctx, imageEl, dims.w, dims.h, t, motion, caption, vignette, fadeEnds);
          setProgress(Math.round(t * 100));
          if (t < 1) {
            requestAnimationFrame(frame);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(frame);
      });

      recorder.stop();
      await done;
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
      if (blob.size === 0) throw new Error("Recording produced an empty video.");
      setResultBlob(blob);
    } catch (err) {
      setError((err as Error).message || "Could not export animated video.");
    } finally {
      setRecording(false);
    }
  };

  const handleUpload = (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setImageSrc(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        {!imageEl ? (
          <div className="flex flex-col gap-5">
            <FileDropzone
              category="image"
              maxBytes={SITE.limits.image}
              files={[]}
              onAdd={handleUpload}
              label="Upload any photo or artwork to animate"
              hint="Renders smooth cinematic Ken Burns motion directly in your browser and exports a real .WEBM video."
            />

            {gallery.length > 0 ? (
              <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
                <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Or pick from your saved AI Image Gallery
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {gallery.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setImageSrc(item.dataUrl)}
                      className="overflow-hidden rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] text-left transition-colors hover:border-brand-500"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.dataUrl} alt={item.prompt} className="aspect-square w-full object-cover" />
                      <p className="truncate px-2 py-1.5 text-[11px] text-[var(--text-muted)]">{item.prompt}</p>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <Film className="size-3.5" aria-hidden="true" />
                  {dims.w}×{dims.h} · {durationSec}s · {motion}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={recording}
                    onClick={() => setPreviewPlaying((v) => !v)}
                  >
                    {previewPlaying ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                    {previewPlaying ? "Stop preview" : "Preview motion"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={recording}
                    onClick={() => {
                      setImageSrc(null);
                      setImageEl(null);
                      setResultBlob(null);
                    }}
                  >
                    Change image
                  </Button>
                </div>
              </div>

              <div className="grid place-items-center overflow-hidden rounded-lg border border-[var(--surface-line)] bg-black p-2">
                <canvas
                  ref={canvasRef}
                  className="max-h-[420px] w-auto max-w-full rounded"
                  aria-label="Animated video preview canvas"
                />
              </div>

              {recording ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs">
                    <span>Rendering WebM video…</span>
                    <span className="font-mono tabular-nums">{progress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-line)]">
                    <div className="h-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              ) : null}

              {resultUrl && resultBlob ? (
                <div className="flex flex-col gap-3">
                  <video
                    src={resultUrl}
                    controls
                    loop
                    className="max-h-[340px] w-full rounded-lg border border-[var(--surface-line)] bg-black"
                  />
                  <DownloadButton
                    blob={resultBlob}
                    filename={`animated-${motion}-${durationSec}s.webm`}
                    mime="video/webm"
                    label="Download WebM video"
                    workspaceActions={false}
                  />
                </div>
              ) : null}

              {error ? <ToolError title="Export failed" detail={error} /> : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Motion style">
                {({ id }) => (
                  <Select id={id} value={motion} onChange={(e) => setMotion(e.target.value as MotionPreset)}>
                    <option value="zoom-in">Slow Zoom In</option>
                    <option value="zoom-out">Slow Zoom Out</option>
                    <option value="pan-lr">Pan Left → Right</option>
                    <option value="pan-rl">Pan Right → Left</option>
                    <option value="drift">Diagonal Drift</option>
                    <option value="breathe">Gentle Breathe</option>
                    <option value="tilt">Subtle Tilt Zoom</option>
                  </Select>
                )}
              </Field>

              <Field label="Aspect ratio">
                {({ id }) => (
                  <Select id={id} value={ratio} onChange={(e) => setRatio(e.target.value as RatioId)}>
                    <option value="16:9">16:9 Landscape (YouTube)</option>
                    <option value="9:16">9:16 Vertical (Reels / Shorts)</option>
                    <option value="1:1">1:1 Square</option>
                    <option value="4:5">4:5 Portrait Feed</option>
                  </Select>
                )}
              </Field>

              <Field
                label="Duration"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {durationSec}s
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={3}
                    max={10}
                    step={1}
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field label="Caption overlay (optional)">
                {({ id }) => (
                  <Input
                    id={id}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Add a short title or subtitle"
                  />
                )}
              </Field>

              <Checkbox
                label="Cinematic vignette"
                checked={vignette}
                onChange={(e) => setVignette(e.target.checked)}
              />
              <Checkbox
                label="Fade in & out"
                checked={fadeEnds}
                onChange={(e) => setFadeEnds(e.target.checked)}
              />

              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={recording}
                onClick={() => void exportVideo()}
              >
                Export .WEBM video
              </Button>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
