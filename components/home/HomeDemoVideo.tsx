"use client";

/**
 * Interactive 16:9 homepage product demo player for Balu Tools.
 *
 * - If `NEXT_PUBLIC_DEMO_VIDEO_URL` is configured with a safe HTTPS MP4/WebM or
 *   YouTube URL, renders that video inside the stage.
 * - Otherwise plays a smooth, real-time 4-scene animated walkthrough (20s loop)
 *   showcasing image compression, PDF merging, JSON formatting, and Ask AI +
 *   Workspace — with Play/Pause, restart, chapter scrubbing, and direct tool links.
 */

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Code2,
  FileImage,
  FileText,
  HardDrive,
  Mail,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface DemoChapter {
  id: string;
  label: string;
  title: string;
  caption: string;
  route: string;
  mode: string;
  icon: React.ElementType;
}

const CHAPTER_DURATION_MS = 5_000;
const TICK_MS = 50;

const CHAPTERS: readonly DemoChapter[] = [
  {
    id: "image",
    label: "Image",
    title: "Compress images privately",
    caption: "Drop PNG, JPG, or WebP files and shrink them right inside your browser tab.",
    route: "/tools/image/compress",
    mode: "Browser only",
    icon: FileImage,
  },
  {
    id: "pdf",
    label: "PDF",
    title: "Merge & organize PDFs",
    caption: "Reorder pages, combine decks, and export clean PDFs with zero upload.",
    route: "/tools/pdf/merge",
    mode: "Browser only",
    icon: FileText,
  },
  {
    id: "dev",
    label: "Developer",
    title: "Format & validate instantly",
    caption: "Beautify JSON, test regex, inspect JWTs, and convert formats offline.",
    route: "/tools/developer/json-formatter",
    mode: "Browser only",
    icon: Code2,
  },
  {
    id: "ai",
    label: "AI & Cloud",
    title: "Ask AI & Workspace sync",
    caption: "Chat with files, browse Drive, Gmail & Calendar, and earn +50 referral credits.",
    route: "/tools/ai/chat",
    mode: "AI + Sync",
    icon: MessageSquare,
  },
] as const;

const TOTAL_DURATION_MS = CHAPTERS.length * CHAPTER_DURATION_MS;

function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60);
  const s = String(totalSeconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function parseExternalVideoUrl(raw: string | undefined):
  | { kind: "youtube"; embedUrl: string }
  | { kind: "video"; src: string }
  | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\/[a-zA-Z0-9._/-]+\.(mp4|webm|mov)$/i.test(trimmed)) {
    return { kind: "video", src: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;

    if (
      parsed.hostname === "www.youtube.com" ||
      parsed.hostname === "youtube.com" ||
      parsed.hostname === "m.youtube.com"
    ) {
      const id = parsed.searchParams.get("v") ?? parsed.pathname.split("/").pop() ?? "";
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return {
          kind: "youtube",
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
        };
      }
      return null;
    }

    if (parsed.hostname === "youtu.be") {
      const id = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return {
          kind: "youtube",
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
        };
      }
      return null;
    }

    if (/\.(mp4|webm|mov)(\?.*)?$/i.test(parsed.pathname)) {
      return { kind: "video", src: parsed.toString() };
    }
  } catch {
    return null;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Animated Walkthrough Scenes                                        */
/* ------------------------------------------------------------------ */

function ImageDemoScene({ progress }: { progress: number }) {
  const pct = Math.min(100, Math.round(progress * 115));
  const done = progress >= 0.72;
  const sizeKb = Math.round(4820 - (4820 - 612) * Math.min(1, progress * 1.25));

  return (
    <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
      <div className="flex flex-col justify-between rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <FileImage className="size-4 text-brand-500" aria-hidden="true" />
          <span className="truncate font-mono text-[var(--text-ink)]">hero-banner.png</span>
        </div>
        <div className="my-5 space-y-2">
          <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
            <span className="text-[var(--text-muted)]">Original</span>
            <span className="text-[var(--text-ink)]">4.82 MB</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-card-2)]">
            <div
              className="h-full rounded-full bg-brand-500 transition-[width] duration-100"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
            <span className="text-[var(--text-muted)]">{done ? "Compressed" : "Processing"}</span>
            <span className="font-semibold text-emerald-500">
              {sizeKb >= 1000 ? `${(sizeKb / 1000).toFixed(2)} MB` : `${sizeKb} KB`}
            </span>
          </div>
        </div>
        <p className="text-[11.5px] text-[var(--text-muted)]">WebP quality 82 · Zero server upload</p>
      </div>

      <div className="flex flex-col justify-center gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
          Live result
        </p>
        <p className="font-mono text-3xl font-semibold tabular-nums text-[var(--text-ink)] sm:text-4xl">
          -{Math.round(87 * Math.min(1, progress * 1.25))}%
        </p>
        <div className="flex items-center gap-1.5 text-xs text-emerald-500">
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{done ? "Ready to download instantly" : "Optimizing pixels in browser…"}</span>
        </div>
      </div>
    </div>
  );
}

function PdfDemoScene({ progress }: { progress: number }) {
  const merged = progress >= 0.65;
  const docs = [
    { name: "01-cover.pdf", pages: "2 pages" },
    { name: "02-proposal.pdf", pages: "12 pages" },
    { name: "03-appendix.pdf", pages: "4 pages" },
  ];

  return (
    <div className="grid w-full max-w-2xl items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
      <ul className="space-y-2">
        {docs.map((doc, idx) => {
          const active = progress >= idx * 0.16;
          return (
            <li
              key={doc.name}
              className={cn(
                "flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs transition-all duration-300",
                active
                  ? "translate-x-0 border-brand-500/40 bg-[var(--surface-card)] opacity-100"
                  : "-translate-x-2 border-[var(--surface-line)] bg-[var(--surface-card)]/60 opacity-45",
              )}
            >
              <span className="flex min-w-0 items-center gap-2 font-mono text-[var(--text-ink)]">
                <FileText className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />
                <span className="truncate">{doc.name}</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {doc.pages}
              </span>
            </li>
          );
        })}
      </ul>

      <ArrowRight
        className={cn(
          "mx-auto size-5 rotate-90 transition-colors duration-300 sm:rotate-0",
          merged ? "text-brand-500" : "text-[var(--text-muted)]",
        )}
        aria-hidden="true"
      />

      <div
        className={cn(
          "rounded-xl border p-4 transition-all duration-300",
          merged
            ? "scale-100 border-emerald-500/40 bg-[var(--surface-card)]"
            : "scale-[0.98] border-[var(--surface-line)] bg-[var(--surface-card)]/80",
        )}
      >
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
          Output file
        </p>
        <p className="mt-1.5 font-mono text-sm font-semibold text-[var(--text-ink)]">
          final-deck.pdf
        </p>
        <p className="mt-1 font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {merged ? "18 pages · 0.4s local" : "Combining pages…"}
        </p>
        <div className="mt-3 flex items-center gap-1.5 text-xs text-emerald-500">
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{merged ? "Merged privately in browser" : "Preserving bookmarks"}</span>
        </div>
      </div>
    </div>
  );
}

function DevDemoScene({ progress }: { progress: number }) {
  const formatted = progress >= 0.4;

  return (
    <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-2">
      <div className="overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
        <div className="border-b border-[var(--surface-line)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-muted)]">
          input.json
        </div>
        <pre className="p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          <code>{`{"tool":"json","local":true,\n"items":[1,2,3],"fast":true}`}</code>
        </pre>
      </div>

      <div
        className={cn(
          "overflow-hidden rounded-xl border bg-[var(--surface-card)] transition-colors duration-300",
          formatted ? "border-emerald-500/40" : "border-[var(--surface-line)]",
        )}
      >
        <div className="flex items-center justify-between border-b border-[var(--surface-line)] px-3 py-1.5 font-mono text-[11px]">
          <span className="text-[var(--text-ink)]">formatted.json</span>
          <span className={formatted ? "text-emerald-500" : "text-[var(--text-muted)]"}>
            {formatted ? "Valid" : "Parsing…"}
          </span>
        </div>
        <pre className="p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-ink)]">
          <code>
            {formatted
              ? `{\n  "tool": "json",\n  "local": true,\n  "items": [1, 2, 3],\n  "fast": true\n}`
              : `Formatting indentation…`}
          </code>
        </pre>
      </div>
    </div>
  );
}

function AiDemoScene({ progress }: { progress: number }) {
  const showReply = progress >= 0.28;
  const showApps = progress >= 0.58;

  return (
    <div className="flex w-full max-w-xl flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
      <div className="flex justify-end">
        <p className="rounded-2xl rounded-tr-md bg-brand-500 px-3.5 py-2 text-xs text-white sm:text-[13px]">
          Which tool compresses a PDF before I email it?
        </p>
      </div>

      <div
        className={cn(
          "flex items-start gap-2.5 transition-all duration-300",
          showReply ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
        )}
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-500 text-white">
          <MessageSquare className="size-3.5" aria-hidden="true" />
        </span>
        <div className="rounded-2xl rounded-tl-md bg-[var(--surface-card-2)] px-3.5 py-2 text-xs leading-relaxed text-[var(--text-ink)] sm:text-[13px]">
          Use <strong>PDF Compressor</strong> right in your browser, then send it directly via Gmail.
        </div>
      </div>

      <div
        className={cn(
          "grid grid-cols-3 gap-2 border-t border-[var(--surface-line)] pt-3 transition-all duration-300",
          showApps ? "opacity-100" : "opacity-0",
        )}
      >
        {[
          { label: "Drive", icon: HardDrive },
          { label: "Gmail", icon: Mail },
          { label: "Calendar", icon: Calendar },
        ].map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-[var(--surface-card-2)] py-2 text-xs font-medium text-[var(--text-ink)]"
          >
            <item.icon className="size-3.5 text-brand-500" aria-hidden="true" />
            {item.label}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Player                                                        */
/* ------------------------------------------------------------------ */

export function HomeDemoVideo() {
  const externalVideo = React.useMemo(
    () => parseExternalVideoUrl(process.env.NEXT_PUBLIC_DEMO_VIDEO_URL),
    [],
  );

  const [viewMode, setViewMode] = React.useState<"video" | "tour">("video");
  const [reduceMotion, setReduceMotion] = React.useState(false);
  const [elapsedMs, setElapsedMs] = React.useState(0);
  const [playing, setPlaying] = React.useState(true);
  const [hovered, setHovered] = React.useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);

  // Respect prefers-reduced-motion on mount.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setReduceMotion(true);
      setPlaying(false);
      setElapsedMs(3_800);
    }
  }, []);

  React.useEffect(() => {
    if (externalVideo || viewMode !== "tour" || !playing || hovered) return;
    const timer = window.setInterval(() => {
      setElapsedMs((prev) => (prev + TICK_MS) % TOTAL_DURATION_MS);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [externalVideo, viewMode, playing, hovered]);

  // Pause background MP4 when switching to the interactive tour.
  React.useEffect(() => {
    if (viewMode === "tour" && videoRef.current) {
      videoRef.current.pause();
    }
  }, [viewMode]);

  const activeIndex = Math.min(
    CHAPTERS.length - 1,
    Math.floor(elapsedMs / CHAPTER_DURATION_MS),
  );
  const chapterProgress = (elapsedMs % CHAPTER_DURATION_MS) / CHAPTER_DURATION_MS;
  const activeChapter = CHAPTERS[activeIndex];

  const jumpToChapter = (index: number) => {
    setElapsedMs(index * CHAPTER_DURATION_MS + 100);
    setPlaying(true);
  };

  if (externalVideo) {
    return (
      <div className="overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
        <div className="relative aspect-video w-full bg-black">
          {externalVideo.kind === "youtube" ? (
            <iframe
              src={externalVideo.embedUrl}
              title="Balu Tools demo video"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full border-0"
            />
          ) : (
            <video
              src={externalVideo.src}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full object-cover"
            >
              Your browser does not support embedded video playback.
            </video>
          )}
        </div>
      </div>
    );
  }

  if (viewMode === "video") {
    return (
      <div className="flex flex-col gap-3">
        <div className="overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-medium text-[var(--text-ink)]">
                Balu Tools product reel
              </span>
              <span className="hidden text-[var(--text-muted)] sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden text-[var(--text-muted)] sm:inline">
                HD · 0:16
              </span>
            </div>
            <button
              type="button"
              onClick={() => setViewMode("tour")}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-500 transition-colors hover:underline whitespace-nowrap"
            >
              Interactive tour
              <ArrowRight className="size-3" aria-hidden="true" />
            </button>
          </div>

          <div className="relative aspect-video w-full bg-[#0f1115]">
            <video
              ref={videoRef}
              src="/demo-video.mp4"
              poster="/demo-poster.jpg"
              controls
              autoPlay={!reduceMotion}
              muted
              loop
              playsInline
              preload="metadata"
              className="h-full w-full object-cover"
            >
              Your browser does not support embedded video playback.
            </video>
          </div>
        </div>

        {/* Direct chapter links below the video */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CHAPTERS.map((chapter) => {
            const Icon = chapter.icon;
            return (
              <Link
                key={chapter.id}
                href={chapter.route}
                className="flex items-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]/60 px-3 py-2.5 text-left text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]"
              >
                <Icon className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                <span className="min-w-0 truncate text-[13px] font-medium">{chapter.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-3"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* 16:9 Demo Video Stage */}
      <div className="overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
        {/* Subtle window bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-[var(--text-ink)]">
              {activeChapter.title}
            </span>
            <span className="hidden text-[var(--text-muted)] sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="hidden text-[var(--text-muted)] sm:inline">
              {activeChapter.mode}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setViewMode("video")}
              className="font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)] whitespace-nowrap"
            >
              Watch video
            </button>
            <Link
              href={activeChapter.route}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-brand-500 transition-colors hover:underline whitespace-nowrap"
            >
              Try this tool
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Visual stage canvas */}
        <div className="relative flex min-h-[260px] flex-col items-center justify-center bg-[var(--surface-canvas)] px-4 py-8 sm:aspect-[16/7.5] sm:min-h-[300px] sm:px-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.05]"
            style={{
              background:
                "radial-gradient(50% 60% at 50% 45%, #FF3B30 0%, transparent 75%)",
            }}
          />
          <div className="relative flex w-full justify-center">
            {activeChapter.id === "image" ? <ImageDemoScene progress={chapterProgress} /> : null}
            {activeChapter.id === "pdf" ? <PdfDemoScene progress={chapterProgress} /> : null}
            {activeChapter.id === "dev" ? <DevDemoScene progress={chapterProgress} /> : null}
            {activeChapter.id === "ai" ? <AiDemoScene progress={chapterProgress} /> : null}
          </div>
        </div>

        {/* Interactive playback controls & chapter timeline */}
        <div className="flex flex-col gap-2.5 border-t border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3">
          {/* Segmented chapter progress scrubber */}
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Demo timeline">
            {CHAPTERS.map((chapter, idx) => {
              const fill =
                idx < activeIndex ? 100 : idx === activeIndex ? Math.round(chapterProgress * 100) : 0;
              return (
                <button
                  key={chapter.id}
                  type="button"
                  onClick={() => jumpToChapter(idx)}
                  aria-label={`Jump to ${chapter.label} demo`}
                  className="group py-1 focus-visible:outline-none"
                >
                  <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-card-2)]">
                    <span
                      className={cn(
                        "block h-full rounded-full transition-[width] duration-75",
                        idx === activeIndex ? "bg-brand-500" : "bg-[var(--text-ink)]/35 group-hover:bg-[var(--text-ink)]/55",
                      )}
                      style={{ width: `${fill}%` }}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPlaying((prev) => !prev)}
                aria-label={playing ? "Pause demo" : "Play demo"}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--text-ink)] px-3 text-xs font-medium text-[var(--surface-card)] transition-opacity hover:opacity-90"
              >
                {playing ? (
                  <>
                    <Pause className="size-3.5 fill-current" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="size-3.5 fill-current" aria-hidden="true" />
                    Play
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setElapsedMs(0);
                  setPlaying(true);
                }}
                aria-label="Restart demo"
                title="Restart"
                className="grid size-8 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
              </button>
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                {formatTime(elapsedMs)} / {formatTime(TOTAL_DURATION_MS)}
              </span>
            </div>

            <p className="hidden truncate text-xs text-[var(--text-muted)] md:block">
              {activeChapter.caption}
            </p>
          </div>
        </div>
      </div>

      {/* Chapter switcher row */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CHAPTERS.map((chapter, idx) => {
          const Icon = chapter.icon;
          const active = idx === activeIndex;
          return (
            <button
              key={chapter.id}
              type="button"
              onClick={() => jumpToChapter(idx)}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors",
                active
                  ? "border-brand-500/50 bg-[var(--surface-card)] text-[var(--text-ink)]"
                  : "border-[var(--surface-line)] bg-[var(--surface-card)]/60 text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
              )}
            >
              <Icon
                className={cn("size-4 shrink-0", active ? "text-brand-500" : "text-[var(--text-muted)]")}
                aria-hidden="true"
              />
              <span className="min-w-0 truncate text-[13px] font-medium">{chapter.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
