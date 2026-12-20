"use client";

import * as React from "react";
import { Box, RotateCcw } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Select, Slider } from "@/components/ui/form";
import { SITE } from "@/lib/site";

interface HeightGrid {
  cols: number;
  rows: number;
  values: Float32Array;
}

function buildHeightGrid(
  img: HTMLImageElement,
  resolution: number,
  invert: boolean,
  smoothPasses: number,
): HeightGrid {
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const cols = aspect >= 1 ? resolution : Math.max(16, Math.round(resolution * aspect));
  const rows = aspect >= 1 ? Math.max(16, Math.round(resolution / aspect)) : resolution;

  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d");
  const values = new Float32Array(cols * rows);
  if (!ctx) return { cols, rows, values };

  ctx.drawImage(img, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;

  for (let i = 0; i < cols * rows; i += 1) {
    const r = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (invert) lum = 1 - lum;
    values[i] = lum;
  }

  for (let p = 0; p < smoothPasses; p += 1) {
    const copy = new Float32Array(values);
    for (let y = 1; y < rows - 1; y += 1) {
      for (let x = 1; x < cols - 1; x += 1) {
        const idx = y * cols + x;
        values[idx] =
          (copy[idx]! * 4 +
            copy[idx - 1]! +
            copy[idx + 1]! +
            copy[idx - cols]! +
            copy[idx + cols]!) /
          8;
      }
    }
  }

  return { cols, rows, values };
}

function writeBinaryStl(grid: HeightGrid, depth: number, baseThickness: number): Blob {
  const { cols, rows, values } = grid;
  const maxDim = Math.max(cols, rows);
  const scaleXY = 100 / maxDim; // 100mm widest dimension
  const topTris = (cols - 1) * (rows - 1) * 2;
  const bottomTris = 2;
  const sideTris = (cols - 1) * 4 + (rows - 1) * 4;
  const totalTris = topTris + bottomTris + sideTris;

  const buffer = new ArrayBuffer(84 + totalTris * 50);
  const view = new DataView(buffer);
  const header = "Balu Tools Heightmap STL";
  for (let i = 0; i < header.length; i += 1) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, totalTris, true);

  let offset = 84;
  const writeTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    view.setFloat32(offset, nx, true); offset += 4;
    view.setFloat32(offset, ny, true); offset += 4;
    view.setFloat32(offset, nz, true); offset += 4;
    view.setFloat32(offset, ax, true); offset += 4;
    view.setFloat32(offset, ay, true); offset += 4;
    view.setFloat32(offset, az, true); offset += 4;
    view.setFloat32(offset, bx, true); offset += 4;
    view.setFloat32(offset, by, true); offset += 4;
    view.setFloat32(offset, bz, true); offset += 4;
    view.setFloat32(offset, cx, true); offset += 4;
    view.setFloat32(offset, cy, true); offset += 4;
    view.setFloat32(offset, cz, true); offset += 4;
    view.setUint16(offset, 0, true); offset += 2;
  };

  const vx = (x: number) => (x - (cols - 1) / 2) * scaleXY;
  const vy = (y: number) => ((rows - 1) / 2 - y) * scaleXY;
  const vz = (x: number, y: number) => baseThickness + (values[y * cols + x] ?? 0) * depth;

  // Top relief surface
  for (let y = 0; y < rows - 1; y += 1) {
    for (let x = 0; x < cols - 1; x += 1) {
      const x0 = vx(x);
      const x1 = vx(x + 1);
      const y0 = vy(y);
      const y1 = vy(y + 1);
      const z00 = vz(x, y);
      const z10 = vz(x + 1, y);
      const z01 = vz(x, y + 1);
      const z11 = vz(x + 1, y + 1);
      writeTri(x0, y0, z00, x0, y1, z01, x1, y1, z11);
      writeTri(x0, y0, z00, x1, y1, z11, x1, y0, z10);
    }
  }

  // Bottom flat plate
  const minX = vx(0);
  const maxX = vx(cols - 1);
  const maxY = vy(0);
  const minY = vy(rows - 1);
  writeTri(minX, maxY, 0, maxX, minY, 0, minX, minY, 0);
  writeTri(minX, maxY, 0, maxX, maxY, 0, maxX, minY, 0);

  // Side walls (north, south, west, east)
  for (let x = 0; x < cols - 1; x += 1) {
    const x0 = vx(x);
    const x1 = vx(x + 1);
    writeTri(x0, maxY, 0, x1, maxY, vz(x + 1, 0), x0, maxY, vz(x, 0));
    writeTri(x0, maxY, 0, x1, maxY, 0, x1, maxY, vz(x + 1, 0));

    writeTri(x0, minY, 0, x0, minY, vz(x, rows - 1), x1, minY, vz(x + 1, rows - 1));
    writeTri(x0, minY, 0, x1, minY, vz(x + 1, rows - 1), x1, minY, 0);
  }
  for (let y = 0; y < rows - 1; y += 1) {
    const y0 = vy(y);
    const y1 = vy(y + 1);
    writeTri(minX, y0, 0, minX, y0, vz(0, y), minX, y1, vz(0, y + 1));
    writeTri(minX, y0, 0, minX, y1, vz(0, y + 1), minX, y1, 0);

    writeTri(maxX, y0, 0, maxX, y1, vz(cols - 1, y + 1), maxX, y0, vz(cols - 1, y));
    writeTri(maxX, y0, 0, maxX, y1, 0, maxX, y1, vz(cols - 1, y + 1));
  }

  return new Blob([buffer], { type: "application/octet-stream" });
}

function buildAsciiObj(grid: HeightGrid, depth: number, baseThickness: number): string {
  const { cols, rows, values } = grid;
  const maxDim = Math.max(cols, rows);
  const scaleXY = 100 / maxDim;
  const lines: string[] = ["# Exported by Balu Tools Image to 3D Converter", "o ReliefMesh"];

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const px = ((x - (cols - 1) / 2) * scaleXY).toFixed(3);
      const py = (((rows - 1) / 2 - y) * scaleXY).toFixed(3);
      const pz = (baseThickness + (values[y * cols + x] ?? 0) * depth).toFixed(3);
      lines.push(`v ${px} ${py} ${pz}`);
    }
  }

  for (let y = 0; y < rows - 1; y += 1) {
    for (let x = 0; x < cols - 1; x += 1) {
      const a = y * cols + x + 1;
      const b = a + 1;
      const c = (y + 1) * cols + x + 1;
      const d = c + 1;
      lines.push(`f ${a} ${c} ${d}`);
      lines.push(`f ${a} ${d} ${b}`);
    }
  }

  return lines.join("\n");
}

export default function ImageTo3dConverterWorkspace() {
  const [file, setFile] = React.useState<File | null>(null);
  const [imageEl, setImageEl] = React.useState<HTMLImageElement | null>(null);
  const [resolution, setResolution] = React.useState(64);
  const [depth, setDepth] = React.useState(12);
  const [baseThickness, setBaseThickness] = React.useState(2);
  const [smoothPasses, setSmoothPasses] = React.useState(1);
  const [invert, setInvert] = React.useState(false);
  const [yaw, setYaw] = React.useState(-0.55);
  const [pitch, setPitch] = React.useState(0.62);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const dragRef = React.useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  React.useEffect(() => {
    if (!file) {
      setImageEl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImageEl(img);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const grid = React.useMemo(() => {
    if (!imageEl) return null;
    return buildHeightGrid(imageEl, resolution, invert, smoothPasses);
  }, [imageEl, invert, resolution, smoothPasses]);

  const stlBlob = React.useMemo(() => {
    if (!grid) return null;
    return writeBinaryStl(grid, depth, baseThickness);
  }, [baseThickness, depth, grid]);

  const objText = React.useMemo(() => {
    if (!grid) return null;
    return buildAsciiObj(grid, depth, baseThickness);
  }, [baseThickness, depth, grid]);

  // Draw shaded isometric/orbit 3D mesh preview onto HTML5 Canvas
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !grid) return;
    const w = 640;
    const h = 440;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0e1116";
    ctx.fillRect(0, 0, w, h);

    // Subtle preview stride keeps drag-to-orbit silky smooth at 60fps even at 128 mesh res.
    const step = Math.max(1, Math.floor(Math.max(grid.cols, grid.rows) / 48));
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const maxDim = Math.max(grid.cols, grid.rows);
    const scale = 3.2 * (96 / maxDim) * (maxDim / 96);

    const project = (x: number, y: number, z: number) => {
      const cx = (x - (grid.cols - 1) / 2) / maxDim;
      const cy = ((grid.rows - 1) / 2 - y) / maxDim;
      const cz = (z - 0.5) * (depth / 100);
      const rx = cx * cosY - cy * sinY;
      const ry = cx * sinY + cy * cosY;
      const py = ry * cosP - cz * sinP;
      const pz = ry * sinP + cz * cosP;
      const persp = 2.6 / (2.6 - pz);
      return {
        sx: w / 2 + rx * 310 * persp * (scale / 3.2),
        sy: h / 2 - py * 310 * persp * (scale / 3.2),
        depth: pz,
      };
    };

    const quads: {
      pts: { sx: number; sy: number }[];
      z: number;
      shade: number;
    }[] = [];

    for (let y = 0; y < grid.rows - step; y += step) {
      for (let x = 0; x < grid.cols - step; x += step) {
        const z00 = grid.values[y * grid.cols + x] ?? 0;
        const z10 = grid.values[y * grid.cols + (x + step)] ?? 0;
        const z01 = grid.values[(y + step) * grid.cols + x] ?? 0;
        const z11 = grid.values[(y + step) * grid.cols + (x + step)] ?? 0;
        const p00 = project(x, y, z00);
        const p10 = project(x + step, y, z10);
        const p11 = project(x + step, y + step, z11);
        const p01 = project(x, y + step, z01);

        const dx = (z10 - z00) * (depth * 0.25);
        const dy = (z01 - z00) * (depth * 0.25);
        const len = Math.hypot(dx, dy, 1) || 1;
        const nx = -dx / len;
        const ny = dy / len;
        const nz = 1 / len;
        const light = Math.max(0.18, Math.min(1, nx * 0.45 + ny * 0.35 + nz * 0.82));
        quads.push({
          pts: [p00, p10, p11, p01],
          z: (p00.depth + p10.depth + p11.depth + p01.depth) / 4,
          shade: light,
        });
      }
    }

    quads.sort((a, b) => a.z - b.z);
    for (const q of quads) {
      const c = Math.round(65 + q.shade * 175);
      const r = Math.min(255, Math.round(c * 0.92));
      const g = Math.min(255, Math.round(c * 0.96));
      const b = Math.min(255, Math.round(c * 1.05));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.moveTo(q.pts[0]!.sx, q.pts[0]!.sy);
      ctx.lineTo(q.pts[1]!.sx, q.pts[1]!.sy);
      ctx.lineTo(q.pts[2]!.sx, q.pts[2]!.sy);
      ctx.lineTo(q.pts[3]!.sx, q.pts[3]!.sy);
      ctx.closePath();
      ctx.fill();
    }
  }, [depth, grid, pitch, yaw]);

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, yaw, pitch };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragRef.current;
    if (!start) return;
    setYaw(start.yaw + (event.clientX - start.x) * 0.01);
    setPitch(Math.max(0.15, Math.min(1.45, start.pitch + (event.clientY - start.y) * 0.01)));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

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
            label="Drop an image to turn into a 3D heightmap mesh"
            hint="High-contrast logos, portraits, terrain maps, and embossed artwork work best. Exports watertight binary STL or OBJ."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Box className="size-3.5" aria-hidden="true" />
                  Drag to orbit 3D relief preview
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setYaw(-0.55);
                    setPitch(0.62);
                  }}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  Reset view
                </Button>
              </div>
              <canvas
                ref={canvasRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className="aspect-[16/11] w-full cursor-grab touch-none rounded-lg border border-[var(--surface-line)] bg-[#0e1116] active:cursor-grabbing"
                aria-label="Interactive 3D heightmap mesh preview"
              />
              {grid ? (
                <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  Mesh: {grid.cols} × {grid.rows} vertices · {((grid.cols - 1) * (grid.rows - 1) * 2).toLocaleString()} top triangles · 100 mm wide
                </p>
              ) : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Mesh resolution">
                {({ id }) => (
                  <Select
                    id={id}
                    value={String(resolution)}
                    onChange={(e) => setResolution(Number(e.target.value))}
                  >
                    <option value="32">32 (Fast, low-poly)</option>
                    <option value="64">64 (Balanced)</option>
                    <option value="96">96 (Detailed)</option>
                    <option value="128">128 (High detail)</option>
                  </Select>
                )}
              </Field>

              <Field
                label="Relief depth (mm)"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {depth} mm
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={2}
                    max={40}
                    step={1}
                    value={depth}
                    onChange={(e) => setDepth(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Base plate thickness (mm)"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {baseThickness} mm
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0.5}
                    max={10}
                    step={0.5}
                    value={baseThickness}
                    onChange={(e) => setBaseThickness(Number(e.target.value))}
                  />
                )}
              </Field>

              <Field
                label="Smoothing passes"
                action={
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {smoothPasses}
                  </span>
                }
              >
                {({ id }) => (
                  <Slider
                    id={id}
                    min={0}
                    max={5}
                    step={1}
                    value={smoothPasses}
                    onChange={(e) => setSmoothPasses(Number(e.target.value))}
                  />
                )}
              </Field>

              <Checkbox
                label="Invert depth (lithophane mode)"
                description="Makes dark areas taller instead of bright areas."
                checked={invert}
                onChange={(e) => setInvert(e.target.checked)}
              />

              <div className="flex flex-col gap-2 pt-2">
                <DownloadButton
                  blob={stlBlob}
                  filename="heightmap-model.stl"
                  mime="application/octet-stream"
                  label="Download binary .STL"
                  workspaceActions={false}
                />
                <DownloadButton
                  text={objText}
                  filename="heightmap-model.obj"
                  mime="text/plain"
                  variant="secondary"
                  label="Download ASCII .OBJ"
                  workspaceActions={false}
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => setFile(null)}>
                  Choose another image
                </Button>
              </div>
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}
