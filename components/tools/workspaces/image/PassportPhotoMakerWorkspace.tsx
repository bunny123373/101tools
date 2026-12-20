"use client";

import * as React from "react";
import { Grid3x3, RotateCcw, RotateCw, Eye, EyeOff } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, Slider } from "@/components/ui/form";
import { SITE } from "@/lib/site";

interface PassportPreset {
  id: string;
  label: string;
  widthPx: number;
  heightPx: number;
  physical: string;
}

const PRESETS: PassportPreset[] = [
  { id: "us", label: "US Passport / Visa (2×2 in)", widthPx: 600, heightPx: 600, physical: "51 × 51 mm @ 300 DPI" },
  { id: "eu-uk-in", label: "UK / EU / India (35×45 mm)", widthPx: 413, heightPx: 531, physical: "35 × 45 mm @ 300 DPI" },
  { id: "ca", label: "Canada Passport (50×70 mm)", widthPx: 591, heightPx: 827, physical: "50 × 70 mm @ 300 DPI" },
  { id: "au", label: "Australia (35×45 mm)", widthPx: 413, heightPx: 531, physical: "35 × 45 mm @ 300 DPI" },
  { id: "jp", label: "Japan (35×45 mm)", widthPx: 413, heightPx: 531, physical: "35 × 45 mm @ 300 DPI" },
  { id: "sq-visa", label: "Square ID (600×600 px)", widthPx: 600, heightPx: 600, physical: "600 × 600 px" },
];

const BG_SWATCHES = [
  { label: "Pure white", value: "#ffffff" },
  { label: "Off-white", value: "#f3f4f6" },
  { label: "Light gray", value: "#e5e7eb" },
  { label: "Passport blue", value: "#dbeafe" },
  { label: "Sky blue", value: "#bfdbfe" },
];

function drawPassportFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  opts: {
    zoom: number;
    offsetX: number;
    offsetY: number;
    rotationDeg: number;
    bgColor: string;
    showGuide: boolean;
  },
) {
  ctx.save();
  ctx.fillStyle = opts.bgColor;
  ctx.fillRect(0, 0, targetW, targetH);

  // Base cover scale so image fills frame at zoom=1.
  const imgRatio = img.naturalWidth / img.naturalHeight;
  const frameRatio = targetW / targetH;
  const baseScale = imgRatio > frameRatio ? targetH / img.naturalHeight : targetW / img.naturalWidth;
  const scale = baseScale * opts.zoom;

  ctx.translate(targetW / 2 + opts.offsetX * targetW, targetH / 2 + opts.offsetY * targetH);
  ctx.rotate((opts.rotationDeg * Math.PI) / 180);
  ctx.drawImage(
    img,
    (-img.naturalWidth * scale) / 2,
    (-img.naturalHeight * scale) / 2,
    img.naturalWidth * scale,
    img.naturalHeight * scale,
  );
  ctx.restore();

  if (opts.showGuide) {
    ctx.save();
    ctx.strokeStyle = "rgba(239, 68, 68, 0.72)";
    ctx.lineWidth = Math.max(1.5, targetW * 0.004);
    ctx.setLineDash([targetW * 0.02, targetW * 0.015]);

    // Oval head guide (~55% to 65% of photo height)
    ctx.beginPath();
    ctx.ellipse(targetW / 2, targetH * 0.44, targetW * 0.25, targetH * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Eye line (~42% from top) and chin line (~74%)
    ctx.setLineDash([targetW * 0.01, targetW * 0.01]);
    ctx.strokeStyle = "rgba(59, 130, 246, 0.75)";
    ctx.beginPath();
    ctx.moveTo(0, targetH * 0.42);
    ctx.lineTo(targetW, targetH * 0.42);
    ctx.stroke();

    // Vertical center axis
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.beginPath();
    ctx.moveTo(targetW / 2, 0);
    ctx.lineTo(targetW / 2, targetH);
    ctx.stroke();
    ctx.restore();
  }
}

export default function PassportPhotoMakerWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [imageEl, setImageEl] = React.useState<HTMLImageElement | null>(null);
  const [presetId, setPresetId] = React.useState<string>("us");
  const [bgColor, setBgColor] = React.useState<string>("#ffffff");
  const [zoom, setZoom] = React.useState(1);
  const [offsetX, setOffsetX] = React.useState(0);
  const [offsetY, setOffsetY] = React.useState(0);
  const [rotationDeg, setRotationDeg] = React.useState(0);
  const [showGuide, setShowGuide] = React.useState(true);
  const [format, setFormat] = React.useState<"image/jpeg" | "image/png">("image/jpeg");
  const [singleBlob, setSingleBlob] = React.useState<Blob | null>(null);
  const [sheetBlob, setSheetBlob] = React.useState<Blob | null>(null);
  const [sheetCount, setSheetCount] = React.useState(0);

  const previewRef = React.useRef<HTMLCanvasElement | null>(null);
  const dragRef = React.useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const preset = React.useMemo(
    () => PRESETS.find((p) => p.id === presetId) ?? PRESETS[0]!,
    [presetId],
  );

  React.useEffect(() => {
    if (!file) {
      setImageEl(null);
      setSingleBlob(null);
      setSheetBlob(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImageEl(img);
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
      setRotationDeg(0);
    };
    img.onerror = () => setImageEl(null);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  React.useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !imageEl) return;
    canvas.width = preset.widthPx;
    canvas.height = preset.heightPx;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawPassportFrame(ctx, imageEl, preset.widthPx, preset.heightPx, {
      zoom,
      offsetX,
      offsetY,
      rotationDeg,
      bgColor,
      showGuide,
    });

    // Render clean single export without guides.
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = preset.widthPx;
    exportCanvas.height = preset.heightPx;
    const exportCtx = exportCanvas.getContext("2d");
    if (!exportCtx) return;
    drawPassportFrame(exportCtx, imageEl, preset.widthPx, preset.heightPx, {
      zoom,
      offsetX,
      offsetY,
      rotationDeg,
      bgColor,
      showGuide: false,
    });

    const extQuality = format === "image/jpeg" ? 0.94 : undefined;
    exportCanvas.toBlob(
      (blob) => setSingleBlob(blob),
      format,
      extQuality,
    );

    // Render printable 4x6 in (1200x1800 px @ 300 DPI) tiled sheet.
    const sheetW = 1200;
    const sheetH = 1800;
    const margin = 36;
    const gap = 24;
    const cols = Math.max(1, Math.floor((sheetW - margin * 2 + gap) / (preset.widthPx + gap)));
    const rows = Math.max(1, Math.floor((sheetH - margin * 2 + gap) / (preset.heightPx + gap)));
    const count = cols * rows;
    setSheetCount(count);

    const sheetCanvas = document.createElement("canvas");
    sheetCanvas.width = sheetW;
    sheetCanvas.height = sheetH;
    const sCtx = sheetCanvas.getContext("2d");
    if (sCtx) {
      sCtx.fillStyle = "#ffffff";
      sCtx.fillRect(0, 0, sheetW, sheetH);
      const gridW = cols * preset.widthPx + (cols - 1) * gap;
      const gridH = rows * preset.heightPx + (rows - 1) * gap;
      const startX = Math.round((sheetW - gridW) / 2);
      const startY = Math.round((sheetH - gridH) / 2);
      sCtx.strokeStyle = "#cbd5e1";
      sCtx.lineWidth = 2;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const x = startX + c * (preset.widthPx + gap);
          const y = startY + r * (preset.heightPx + gap);
          sCtx.drawImage(exportCanvas, x, y);
          sCtx.strokeRect(x, y, preset.widthPx, preset.heightPx);
        }
      }
      sheetCanvas.toBlob((blob) => setSheetBlob(blob), format, extQuality);
    }
  }, [bgColor, format, imageEl, offsetX, offsetY, preset, rotationDeg, showGuide, zoom]);

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageEl) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, ox: offsetX, oy: offsetY };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragRef.current;
    const canvas = previewRef.current;
    if (!start || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dx = (event.clientX - start.x) / Math.max(1, rect.width);
    const dy = (event.clientY - start.y) / Math.max(1, rect.height);
    setOffsetX(Math.max(-0.8, Math.min(0.8, start.ox + dx)));
    setOffsetY(Math.max(-0.8, Math.min(0.8, start.oy + dy)));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const ext = format === "image/jpeg" ? "jpg" : "png";

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        {!imageEl ? (
          <FileDropzone
            category="image"
            maxBytes={SITE.limits.image}
            files={file ? [file] : []}
            onAdd={(files) => setFile(files[0] ?? null)}
            onRemove={() => setFile(null)}
            label="Upload a portrait photo"
            hint="Use a clear front-facing photo against a plain background. Everything is processed locally on your device."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section className="flex min-w-0 flex-col items-center gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 sm:p-6">
              <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>Drag the photo to align head & eyes inside the guide</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowGuide((v) => !v)}
                >
                  {showGuide ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                  {showGuide ? "Hide guide" : "Show guide"}
                </Button>
              </div>
              <canvas
                ref={previewRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className="max-h-[460px] w-auto max-w-full cursor-grab touch-none rounded-lg border border-[var(--surface-line-strong)] active:cursor-grabbing"
                aria-label="Passport photo framing canvas"
              />
              <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {preset.widthPx} × {preset.heightPx} px · {preset.physical}
              </p>
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Country / size preset">
                {({ id }) => (
                  <Select id={id} value={presetId} onChange={(e) => setPresetId(e.target.value)}>
                    {PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>

              <Field
                label="Zoom"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {Math.round(zoom * 100)}%
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0.5}
                    max={3}
                    step={0.02}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Fine rotation"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {rotationDeg}°
                  </span>
                }
              >
                {({ id }) => (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-sm"
                      aria-label="Rotate left 90 degrees"
                      onClick={() => setRotationDeg((deg) => ((deg - 90 + 180) % 360) - 180)}
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Slider
                      id={id}
                      min={-180}
                      max={180}
                      step={1}
                      value={rotationDeg}
                      onChange={(e) => setRotationDeg(Number(e.target.value))}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-sm"
                      aria-label="Rotate right 90 degrees"
                      onClick={() => setRotationDeg((deg) => ((deg + 90 + 180) % 360) - 180)}
                    >
                      <RotateCw className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </Field>

              <Field label="Background fill (behind transparent or zoomed edges)">
                {() => (
                  <div className="flex flex-wrap items-center gap-2">
                    {BG_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.value}
                        type="button"
                        onClick={() => setBgColor(swatch.value)}
                        title={swatch.label}
                        aria-label={swatch.label}
                        className="size-8 rounded-lg border-2 transition-transform hover:scale-105"
                        style={{
                          backgroundColor: swatch.value,
                          borderColor:
                            bgColor === swatch.value ? "var(--brand-500, #ef4444)" : "var(--surface-line-strong)",
                        }}
                      />
                    ))}
                    <input
                      type="color"
                      value={bgColor}
                      onChange={(e) => setBgColor(e.target.value)}
                      aria-label="Custom background color"
                      className="size-8 cursor-pointer rounded-lg border border-[var(--surface-line)] bg-transparent p-0.5"
                    />
                  </div>
                )}
              </Field>

              <Field label="Export format">
                {({ id }) => (
                  <Select
                    id={id}
                    value={format}
                    onChange={(e) => setFormat(e.target.value as "image/jpeg" | "image/png")}
                  >
                    <option value="image/jpeg">JPEG (best for print & portals)</option>
                    <option value="image/png">PNG (lossless)</option>
                  </Select>
                )}
              </Field>

              <Checkbox
                label="Show head alignment overlay in preview"
                description="Guides are never drawn onto downloaded files."
                checked={showGuide}
                onChange={(e) => setShowGuide(e.target.checked)}
              />

              <div className="flex flex-col gap-2 pt-2">
                <DownloadButton
                  blob={singleBlob}
                  filename={`passport-${preset.id}.${ext}`}
                  mime={format}
                  label="Download single photo"
                  workspaceActions={false}
                />
                <DownloadButton
                  blob={sheetBlob}
                  filename={`passport-${preset.id}-4x6-sheet.${ext}`}
                  mime={format}
                  variant="secondary"
                  label={
                    <>
                      <Grid3x3 className="size-4" aria-hidden="true" />
                      Download 4×6 print sheet ({sheetCount}×)
                    </>
                  }
                  workspaceActions={false}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setFile(null)}
                >
                  Choose another photo
                </Button>
              </div>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
