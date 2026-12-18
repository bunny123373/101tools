"use client";

import * as React from "react";
import { MoveHorizontal } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { clamp, formatBytes, percentSaved } from "@/lib/utils/format";
import { Slider, Stat } from "@/components/ui/form";
import { useObjectUrl } from "@/lib/hooks";

/* ------------------------------------------------------------------ */
/*  Dimensions + size comparison table                                 */
/* ------------------------------------------------------------------ */

export interface SizeComparison {
  beforeBytes: number;
  afterBytes: number;
  beforeWidth?: number;
  beforeHeight?: number;
  afterWidth?: number;
  afterHeight?: number;
}

/**
 * The "before / after" readout required for every image tool: original
 * dimensions and size on the left, result on the right, with the percentage
 * saved called out explicitly.
 */
export function SizeComparisonStats({
  beforeBytes,
  afterBytes,
  beforeWidth,
  beforeHeight,
  afterWidth,
  afterHeight,
  className,
}: SizeComparison & { className?: string }) {
  const saved = percentSaved(beforeBytes, afterBytes);
  const grew = afterBytes > beforeBytes;

  return (
    <dl className={cn("grid grid-cols-2 gap-2 sm:grid-cols-4", className)}>
      <Stat
        label="Original"
        value={formatBytes(beforeBytes)}
        hint={beforeWidth && beforeHeight ? `${beforeWidth} × ${beforeHeight}px` : undefined}
      />
      <Stat
        label="Result"
        value={formatBytes(afterBytes)}
        hint={afterWidth && afterHeight ? `${afterWidth} × ${afterHeight}px` : undefined}
        tone={grew ? "default" : "success"}
      />
      <Stat
        label={grew ? "Increase" : "Saved"}
        value={`${saved.toFixed(1)}%`}
        hint={grew ? "result is larger" : "of the original size"}
        tone={grew ? "default" : "success"}
      />
      <Stat
        label="Difference"
        value={`${grew ? "+" : "−"}${formatBytes(Math.abs(beforeBytes - afterBytes))}`}
        hint={grew ? "larger than input" : "smaller than input"}
      />
    </dl>
  );
}

/* ------------------------------------------------------------------ */
/*  Draggable comparison slider                                        */
/* ------------------------------------------------------------------ */

export interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
  /** Natural size of the "after" image, for the stats strip. */
  className?: string;
  height?: number | string;
}

/**
 * Two images stacked with a clip-path driven by a draggable divider.
 * Fully keyboard operable: the divider is a real `role="slider"`.
 */
export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeLabel = "Before",
  afterLabel = "After",
  className,
  height = 320,
}: BeforeAfterSliderProps) {
  const [position, setPosition] = React.useState(50);
  const [isDragging, setIsDragging] = React.useState(false);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const dragging = React.useRef(false);

  const setFromClientX = React.useCallback((clientX: number) => {
    const node = frameRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0) return;
    setPosition(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
  }, []);

  React.useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!dragging.current) return;
      event.preventDefault();
      setFromClientX(event.clientX);
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      setIsDragging(false);
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [setFromClientX]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 2;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setPosition((p) => clamp(p - step, 0, 100));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setPosition((p) => clamp(p + step, 0, 100));
    } else if (event.key === "Home") {
      event.preventDefault();
      setPosition(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setPosition(100);
    }
  };

  const roundedPct = Math.round(position);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]",
        className,
      )}
    >
      <div
        className="checkerboard relative select-none overflow-hidden bg-[var(--surface-card-2)]"
        style={{ height }}
      >
        {/* After image fills the frame. */}
        <img
          src={afterSrc}
          alt={afterLabel}
          draggable={false}
          className="absolute inset-0 size-full object-contain"
        />

        {/* Before image is clipped to the left of the divider. */}
        <div
          className="absolute inset-0"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
          aria-hidden="true"
        >
          <img
            src={beforeSrc}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full object-contain"
          />
        </div>

        {/* Labels */}
        <span
          className={cn(
            "pointer-events-none absolute left-2.5 top-2.5 rounded-md border border-white/15 bg-black/70 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm transition-opacity duration-150",
            position < 18 && "opacity-0",
          )}
        >
          {beforeLabel}
        </span>
        <span
          className={cn(
            "pointer-events-none absolute right-2.5 top-2.5 rounded-md border border-white/15 bg-black/70 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm transition-opacity duration-150",
            position > 82 && "opacity-0",
          )}
        >
          {afterLabel}
        </span>

        {/* Divider + grab handle */}
        <div
          ref={frameRef}
          onPointerDown={(event) => {
            dragging.current = true;
            setIsDragging(true);
            setFromClientX(event.clientX);
          }}
          className="absolute inset-0 touch-none cursor-ew-resize"
          role="presentation"
        >
          <div
            className={cn(
              "absolute inset-y-0 w-0.5 -translate-x-1/2 transition-colors duration-150",
              isDragging
                ? "bg-brand-500 shadow-[0_0_12px_rgba(255,59,48,0.65)]"
                : "bg-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]",
            )}
            style={{ left: `${position}%` }}
          />
          <div
            role="slider"
            tabIndex={0}
            aria-label="Comparison position"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={roundedPct}
            aria-valuetext={`${roundedPct}% ${beforeLabel}`}
            onKeyDown={onKeyDown}
            onPointerDown={(event) => {
              event.stopPropagation();
              dragging.current = true;
              setIsDragging(true);
            }}
            className={cn(
              "absolute top-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize place-items-center rounded-full border-2 bg-black/80 text-white shadow-xl backdrop-blur-sm transition-transform duration-150 ease-[var(--ease-out-soft)]",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
              isDragging ? "scale-110 border-brand-500" : "border-white hover:scale-105",
            )}
            style={{ left: `${position}%` }}
          >
            <MoveHorizontal className="size-4" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Synced comparison scrubber bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPosition(100)}
            className={cn(
              "whitespace-nowrap rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors",
              roundedPct >= 95
                ? "bg-brand-500/15 text-brand-500"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)]",
            )}
          >
            {beforeLabel}
          </button>
          <button
            type="button"
            onClick={() => setPosition(50)}
            className={cn(
              "whitespace-nowrap rounded-md px-2 py-1 font-mono text-[11px] font-medium tabular-nums transition-colors",
              roundedPct > 45 && roundedPct < 55
                ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-xs"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)]",
            )}
          >
            50 / 50
          </button>
          <button
            type="button"
            onClick={() => setPosition(0)}
            className={cn(
              "whitespace-nowrap rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors",
              roundedPct <= 5
                ? "bg-brand-500/15 text-brand-500"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)]",
            )}
          >
            {afterLabel}
          </button>
        </div>

        <div className="flex min-w-[130px] flex-1 items-center gap-2.5 sm:max-w-[220px]">
          <Slider
            min={0}
            max={100}
            step={1}
            value={roundedPct}
            formatValue={(v) => `${v}%`}
            onChange={(event) => setPosition(Number(event.target.value))}
            aria-label="Adjust before and after split"
            className="flex-1"
          />
          <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {roundedPct}%
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Combined: stats + optional slider                                  */
/* ------------------------------------------------------------------ */

export function BeforeAfter({
  beforeBlob,
  afterBlob,
  beforeWidth,
  beforeHeight,
  afterWidth,
  afterHeight,
  beforeLabel = "Original",
  afterLabel = "Processed",
  slider = true,
  className,
}: SizeComparison & {
  beforeBlob: Blob;
  afterBlob: Blob;
  beforeLabel?: string;
  afterLabel?: string;
  /** Set false to show the two images side by side instead. */
  slider?: boolean;
  className?: string;
}) {
  const beforeUrl = useObjectUrl(beforeBlob);
  const afterUrl = useObjectUrl(afterBlob);

  if (!beforeUrl || !afterUrl) return null;

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <SizeComparisonStats
        beforeBytes={beforeBlob.size}
        afterBytes={afterBlob.size}
        beforeWidth={beforeWidth}
        beforeHeight={beforeHeight}
        afterWidth={afterWidth}
        afterHeight={afterHeight}
      />

      {slider ? (
        <BeforeAfterSlider
          beforeSrc={beforeUrl}
          afterSrc={afterUrl}
          beforeLabel={beforeLabel}
          afterLabel={afterLabel}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <figure className="m-0 flex flex-col gap-1.5">
            <div className="checkerboard flex min-h-32 items-center justify-center overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
              <img src={beforeUrl} alt={beforeLabel} className="max-h-64 w-auto max-w-full object-contain" />
            </div>
            <figcaption className="text-center text-xs text-[var(--text-muted)]">{beforeLabel}</figcaption>
          </figure>
          <figure className="m-0 flex flex-col gap-1.5">
            <div className="checkerboard flex min-h-32 items-center justify-center overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3">
              <img src={afterUrl} alt={afterLabel} className="max-h-64 w-auto max-w-full object-contain" />
            </div>
            <figcaption className="text-center text-xs text-[var(--text-muted)]">{afterLabel}</figcaption>
          </figure>
        </div>
      )}
    </div>
  );
}
