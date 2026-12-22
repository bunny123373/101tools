"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Sparkles } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { ToolError } from "@/components/tools/states";
import { UpgradeNotice } from "@/components/billing/UpgradeNotice";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import { getOptionalAuthHeaders, type QuotaExceededMeta } from "@/components/tools/workspaces/ai/ai-client";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { cn } from "@/lib/utils/cn";

interface Slide {
  title: string;
  subtitle?: string;
  bullets: string[];
  notes?: string;
}

type ThemeId = "obsidian" | "paper" | "ocean" | "emerald" | "sunset";

const THEMES: Record<
  ThemeId,
  { label: string; bg: string; fg: string; muted: string; accent: string; htmlBg: string; htmlFg: string; htmlAccent: string }
> = {
  obsidian: {
    label: "Obsidian Dark",
    bg: "bg-neutral-950",
    fg: "text-neutral-50",
    muted: "text-neutral-400",
    accent: "text-rose-400",
    htmlBg: "#0a0a0a",
    htmlFg: "#fafafa",
    htmlAccent: "#fb7185",
  },
  paper: {
    label: "Clean Paper",
    bg: "bg-stone-50",
    fg: "text-stone-900",
    muted: "text-stone-600",
    accent: "text-red-600",
    htmlBg: "#fafaf9",
    htmlFg: "#1c1917",
    htmlAccent: "#dc2626",
  },
  ocean: {
    label: "Deep Ocean",
    bg: "bg-slate-950",
    fg: "text-slate-50",
    muted: "text-slate-300",
    accent: "text-sky-400",
    htmlBg: "#020617",
    htmlFg: "#f8fafc",
    htmlAccent: "#38bdf8",
  },
  emerald: {
    label: "Forest Studio",
    bg: "bg-emerald-950",
    fg: "text-emerald-50",
    muted: "text-emerald-200/80",
    accent: "text-emerald-400",
    htmlBg: "#022c22",
    htmlFg: "#ecfdf5",
    htmlAccent: "#34d399",
  },
  sunset: {
    label: "Warm Amber",
    bg: "bg-zinc-900",
    fg: "text-amber-50",
    muted: "text-zinc-300",
    accent: "text-amber-400",
    htmlBg: "#18181b",
    htmlFg: "#fffbeb",
    htmlAccent: "#fbbf24",
  },
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildHtmlDeck(title: string, slides: Slide[], themeId: ThemeId): string {
  const t = THEMES[themeId];
  const slideMarkup = slides
    .map(
      (s, i) => `
      <section class="slide${i === 0 ? " active" : ""}">
        <div class="meta">Slide ${i + 1} / ${slides.length}</div>
        <h1>${escapeHtml(s.title)}</h1>
        ${s.subtitle ? `<p class="sub">${escapeHtml(s.subtitle)}</p>` : ""}
        <ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
      </section>`,
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:${t.htmlBg};color:${t.htmlFg};height:100vh;overflow:hidden;display:flex;align-items:center;justify-content:center}
  .slide{display:none;max-width:960px;width:90vw;padding:48px;flex-direction:column;gap:20px}
  .slide.active{display:flex}
  .meta{font-family:ui-monospace,monospace;font-size:13px;color:${t.htmlAccent};letter-spacing:.08em;text-transform:uppercase}
  h1{font-size:clamp(2rem,4vw,3.4rem);line-height:1.1;margin:0}
  .sub{font-size:1.25rem;opacity:.75;margin:0}
  ul{font-size:clamp(1.1rem,2vw,1.5rem);line-height:1.6;margin:12px 0 0;padding-left:1.3em}
  li{margin-bottom:10px}
  .nav{position:fixed;bottom:20px;right:24px;display:flex;gap:8px;opacity:.65}
  button{background:transparent;color:${t.htmlFg};border:1px solid currentColor;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:13px}
</style>
</head>
<body>
${slideMarkup}
<div class="nav"><button onclick="go(-1)">Prev</button><button onclick="go(1)">Next</button></div>
<script>
const slides=[...document.querySelectorAll('.slide')];let i=0;
function go(d){slides[i].classList.remove('active');i=(i+d+slides.length)%slides.length;slides[i].classList.add('active')}
document.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key===' ')go(1);if(e.key==='ArrowLeft')go(-1)});
</script>
</body>
</html>`;
}

export default function AiPresentationMakerWorkspace() {
  const [topic, setTopic] = React.useState("Launching a Sustainable Coffee Brand");
  const [audience, setAudience] = React.useState("Seed investors and retail partners");
  const [slideCount, setSlideCount] = React.useState(6);
  const [themeId, setThemeId] = React.useState<ThemeId>("obsidian");
  const [slides, setSlides] = React.useState<Slide[]>([]);
  const [activeIdx, setActiveIdx] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [quotaError, setQuotaError] = React.useState<({ message: string } & QuotaExceededMeta) | null>(null);
  const [fullscreen, setFullscreen] = React.useState(false);

  const generateDeck = async () => {
    if (!topic.trim()) return;
    setBusy(true);
    setError(null);
    setQuotaError(null);
    try {
      const headers = await getOptionalAuthHeaders({ "Content-Type": "application/json" });
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({
          task: "text-generator",
          system:
            'You are a presentation designer. Return ONLY valid JSON (no markdown fences) as an array of slides: [{"title": string, "subtitle": string, "bullets": string[], "notes": string}]. Keep bullets crisp (under 14 words each, 3-4 bullets per slide).',
          prompt: `Create a ${slideCount}-slide presentation about "${topic.trim()}" for "${audience.trim() || "general audience"}". Include compelling titles, concise bullets, and speaker notes.`,
          options: {},
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        output?: string;
        error?: { code?: string; message?: string; used?: number; limit?: number; creditBalance?: number };
      };
      if (!response.ok || !data.ok || !data.output) {
        const msg = data.error?.message || "Could not generate presentation.";
        if (response.status === 402 || data.error?.code === "quota_exceeded") {
          setQuotaError({
            message: msg,
            used: data.error?.used,
            limit: data.error?.limit,
            creditBalance: data.error?.creditBalance,
          });
          return;
        }
        throw new Error(msg);
      }
      const cleaned = data.output
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as Slide[];
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("Model did not return a valid slide array.");
      }
      setSlides(parsed);
      setActiveIdx(0);
      emitBillingRefresh();
    } catch (err) {
      setError((err as Error).message || "Generation failed.");
    } finally {
      setBusy(false);
    }
  };

  const activeSlide = slides[activeIdx] ?? null;
  const theme = THEMES[themeId];

  const updateSlide = (idx: number, patch: Partial<Slide>) => {
    setSlides((current) => current.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const htmlDeck = React.useMemo(() => {
    if (slides.length === 0) return null;
    return buildHtmlDeck(topic, slides, themeId);
  }, [slides, themeId, topic]);

  const markdownDeck = React.useMemo(() => {
    if (slides.length === 0) return null;
    return slides
      .map(
        (s, i) =>
          `## Slide ${i + 1}: ${s.title}\n${s.subtitle ? `*${s.subtitle}*\n\n` : ""}${s.bullets.map((b) => `- ${b}`).join("\n")}${s.notes ? `\n\n> Speaker notes: ${s.notes}` : ""}`,
      )
      .join("\n\n---\n\n");
  }, [slides]);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="ai" />
        <AiUsageStrip />

        <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 lg:grid-cols-[1.2fr_1fr_auto_auto_auto] lg:items-end">
          <Field label="Presentation topic">
            {({ id }) => (
              <Input
                id={id}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="What is your presentation about?"
              />
            )}
          </Field>
          <Field label="Audience">
            {({ id }) => (
              <Input
                id={id}
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="e.g. Executives, students, buyers"
              />
            )}
          </Field>
          <Field label="Slides">
            {({ id }) => (
              <Select id={id} value={String(slideCount)} onChange={(e) => setSlideCount(Number(e.target.value))}>
                {[5, 6, 7, 8, 10, 12].map((n) => (
                  <option key={n} value={String(n)}>
                    {n} slides
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Theme">
            {({ id }) => (
              <Select id={id} value={themeId} onChange={(e) => setThemeId(e.target.value as ThemeId)}>
                {Object.entries(THEMES).map(([idKey, t]) => (
                  <option key={idKey} value={idKey}>
                    {t.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button type="button" variant="primary" size="lg" loading={busy} onClick={() => void generateDeck()}>
            <Sparkles className="size-4" aria-hidden="true" />
            Generate deck
          </Button>
        </div>

        {quotaError ? (
          <UpgradeNotice
            message={quotaError.message}
            used={quotaError.used}
            limit={quotaError.limit}
            creditBalance={quotaError.creditBalance}
          />
        ) : error ? (
          <ToolError title="Presentation generation failed" detail={error} />
        ) : null}

        {activeSlide ? (
          <div className="flex flex-col gap-4">
            <div className={cn("flex flex-col gap-4", fullscreen && "fixed inset-0 z-50 overflow-y-auto bg-black/95 p-4 sm:p-6")}>
              <div
                className={cn(
                  "mx-auto flex min-h-[240px] w-full flex-col justify-center gap-3 rounded-2xl border border-white/10 p-5 sm:aspect-[16/9] sm:gap-4 sm:p-10",
                  fullscreen ? "max-w-5xl" : "max-w-4xl",
                  theme.bg,
                  theme.fg,
                )}
              >
                <span className={cn("font-mono text-xs uppercase tracking-[0.1em]", theme.accent)}>
                  Slide {activeIdx + 1} / {slides.length}
                </span>
                <h2 className="text-xl font-bold leading-tight sm:text-4xl">{activeSlide.title}</h2>
                {activeSlide.subtitle ? (
                  <p className={cn("text-sm sm:text-lg", theme.muted)}>{activeSlide.subtitle}</p>
                ) : null}
                <ul className="mt-1 list-disc space-y-1.5 pl-5 text-sm leading-relaxed sm:mt-2 sm:space-y-2 sm:text-lg">
                  {activeSlide.bullets.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              </div>

              <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={activeIdx <= 0}
                    onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                  >
                    <ChevronLeft className="size-4" />
                    Prev
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={activeIdx >= slides.length - 1}
                    onClick={() => setActiveIdx((i) => Math.min(slides.length - 1, i + 1))}
                  >
                    Next
                    <ChevronRight className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setFullscreen((v) => !v)}
                  >
                    {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
                    {fullscreen ? "Exit" : "Present"}
                  </Button>
                </div>

                {!fullscreen ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <DownloadButton
                      size="sm"
                      variant="primary"
                      text={htmlDeck}
                      filename="presentation-deck.html"
                      mime="text/html"
                      label="Export HTML deck"
                      workspaceActions={false}
                    />
                    <DownloadButton
                      size="sm"
                      variant="secondary"
                      text={markdownDeck}
                      filename="presentation-outline.md"
                      mime="text/markdown"
                      label="Export .MD"
                      workspaceActions={false}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              {slides.map((s, idx) => (
                <button
                  key={`${s.title}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={cn(
                    "w-40 shrink-0 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                    idx === activeIdx
                      ? "border-brand-500 bg-brand-500/10 text-[var(--text-ink)]"
                      : "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:border-[var(--surface-line-strong)]",
                  )}
                >
                  <span className="font-mono text-[10px] opacity-70">Slide {idx + 1}</span>
                  <p className="mt-0.5 truncate font-medium">{s.title}</p>
                </button>
              ))}
            </div>

            <section className="grid gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 sm:grid-cols-2">
              <Field label="Edit slide title">
                {({ id }) => (
                  <Input
                    id={id}
                    value={activeSlide.title}
                    onChange={(e) => updateSlide(activeIdx, { title: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Speaker notes">
                {({ id }) => (
                  <Input
                    id={id}
                    value={activeSlide.notes ?? ""}
                    onChange={(e) => updateSlide(activeIdx, { notes: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Bullet points (one per line)" className="sm:col-span-2">
                {({ id }) => (
                  <Textarea
                    id={id}
                    rows={4}
                    value={activeSlide.bullets.join("\n")}
                    onChange={(e) =>
                      updateSlide(activeIdx, {
                        bullets: e.target.value.split(/\r?\n/),
                      })
                    }
                    className="text-base sm:text-sm"
                  />
                )}
              </Field>
            </section>
          </div>
        ) : null}
      </div>
    </ToolShell>
  );
}
