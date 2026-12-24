import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, AudioWaveform, Check, Play } from "lucide-react";
import {
  CATEGORIES,
  CATEGORY_COUNT,
  TOOL_COUNT,
  TOOLS,
  getCategoryCount,
  getPopularTools,
} from "@/lib/tools/registry";
import { SITE } from "@/lib/site";
import { HomeDemoVideo } from "@/components/home/HomeDemoVideo";
import {
  LandingCategoryExplorer,
  LandingMediaFrame,
  LandingToolRequestForm,
  type LandingCategoryItem,
  type LandingToolItem,
} from "@/components/landing/LandingShowcase";

export const metadata: Metadata = {
  title: `Overview — ${SITE.name}`,
  description: `Discover ${TOOL_COUNT} fast, browser-first tools across images, PDFs, video, audio, text, code, and streaming AI chat — no sign-up required.`,
  alternates: { canonical: "/landing" },
};

export const revalidate = 3600;

const COMPARISON_ROWS = [
  {
    dimension: "File privacy",
    balu: "Processed locally inside your browser tab",
    typical: "Uploaded to remote third-party servers",
  },
  {
    dimension: "Getting started",
    balu: "Open any tool and drop a file immediately",
    typical: "Mandatory account wall or trial form",
  },
  {
    dimension: "AI chat latency",
    balu: "Streaming replies starting in ~0.5s with failover",
    typical: "Waiting for full buffered completions",
  },
  {
    dimension: "Google Workspace",
    balu: "Optional Drive, Gmail, and Calendar handoff",
    typical: "Manual download, switch tabs, and re-upload",
  },
] as const;

export default function LandingPage() {
  const localCount = TOOLS.filter((tool) => tool.processing === "local").length;
  const aiCount = TOOLS.filter((tool) => tool.processing === "ai").length;

  const categories: LandingCategoryItem[] = CATEGORIES.map((cat) => ({
    slug: cat.slug,
    name: cat.name,
    blurb: cat.blurb,
    route: cat.route,
    count: getCategoryCount(cat.slug),
  }));

  // Provide popular tools first so the default "All popular" tab highlights top utilities.
  const popularIds = new Set(getPopularTools(16).map((t) => t.id));
  const orderedTools: LandingToolItem[] = [
    ...TOOLS.filter((t) => popularIds.has(t.id)),
    ...TOOLS.filter((t) => !popularIds.has(t.id)),
  ].map((tool) => ({
    id: tool.id,
    name: tool.name,
    description: tool.description,
    category: tool.category,
    route: tool.route,
    processing: tool.processing,
  }));

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-20 px-4 pt-10 pb-8 sm:px-6 sm:pt-14 lg:gap-24 lg:px-8">
      {/* Hero — Asymmetric 2-column split with stretched focal visual */}
      <section className="flex flex-col gap-10">
        <div className="grid items-stretch gap-8 lg:grid-cols-[1.05fr_1fr] lg:gap-12">
          <div className="flex flex-col justify-center gap-6">
            <p className="text-[13px] font-medium text-[var(--text-muted)]">
              <span>Balu Tools</span>
              <span className="mx-2" aria-hidden="true">
                ·
              </span>
              <span>Browser-first utility suite</span>
            </p>

            <h1 className="max-w-xl text-[clamp(2.25rem,4.1vw,3.75rem)] font-semibold leading-[1.05] tracking-[-0.03em] text-[var(--text-ink)] [text-wrap:balance]">
              One fast workspace for every file, format, and AI task.
            </h1>

            <p className="max-w-lg text-[16px] leading-[1.6] text-[var(--text-muted)]">
              Compress images, merge PDFs, convert media, format code, and run streaming AI
              chat from one clean interface. Most tools process directly in your browser so
              files never leave your device.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <Link
                href="/tools"
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-500 px-5 text-[14px] font-medium text-white transition-colors hover:bg-brand-600 whitespace-nowrap shrink-0"
              >
                Browse all tools
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a
                href="#reel"
                className="inline-flex h-11 items-center gap-2 px-2 text-[14px] font-medium text-[var(--text-ink)] transition-colors hover:text-brand-500 whitespace-nowrap shrink-0"
              >
                <Play className="size-3.5 fill-current" aria-hidden="true" />
                Watch product reel
              </a>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[#0a0b0e]">
            <div className="aspect-video h-full w-full lg:aspect-auto lg:min-h-[380px]">
              <LandingMediaFrame
                src="/images/landing-hero.jpg"
                alt="Minimalist floating glass cards representing image compression, PDF stacks, formatted code, and AI chat"
                fallbackTitle="Balu Tools workspace preview"
                priority
              />
            </div>
          </div>
        </div>

        {/* Full-width 4-column metric strip computed directly from the tool registry */}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-[var(--surface-line)] py-6 md:grid-cols-4">
          <div className="flex flex-col gap-1">
            <dt className="text-[12.5px] text-[var(--text-muted)]">Total tools</dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)] sm:text-3xl">
              {TOOL_COUNT}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-[12.5px] text-[var(--text-muted)]">Run strictly in browser</dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)] sm:text-3xl">
              {localCount}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-[12.5px] text-[var(--text-muted)]">Tool categories</dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)] sm:text-3xl">
              {CATEGORY_COUNT}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-[12.5px] text-[var(--text-muted)]">AI tools & referral bonus</dt>
            <dd className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-ink)] sm:text-3xl">
              {aiCount}
              <span className="ml-2 text-sm font-normal text-[var(--text-muted)]">
                · +50 credits/friend
              </span>
            </dd>
          </div>
        </dl>
      </section>

      {/* 01. Core Capabilities — Asymmetric Bento Grid */}
      <section aria-labelledby="capabilities-heading" className="flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-[var(--text-muted)]">
            01. Core capabilities
          </p>
          <h2
            id="capabilities-heading"
            className="max-w-2xl text-[clamp(1.5rem,2.6vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-ink)] [text-wrap:balance]"
          >
            Built for everyday file work without tab sprawl.
          </h2>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Card 1 — Wide */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] lg:col-span-2">
            <div className="aspect-[16/8.2] w-full overflow-hidden border-b border-[var(--surface-line)] bg-[#0b0c10]">
              <LandingMediaFrame
                src="/images/landing-media.jpg"
                alt="Frosted glass photograph layers and document sheets aligned cleanly on a dark surface"
                fallbackTitle="Image & PDF suite"
              />
            </div>
            <div className="flex flex-col gap-4 p-6">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--text-ink)]">
                  01. Private image and PDF processing
                </h3>
                <p className="max-w-xl text-[14.5px] leading-relaxed text-[var(--text-muted)]">
                  Shrink PNG and WebP assets, crop and resize batches, or merge, split, and
                  compress multi-page PDFs locally with zero server upload delay.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-medium">
                <Link
                  href="/tools/image/compress"
                  className="text-brand-500 hover:underline whitespace-nowrap"
                >
                  Compress image
                </Link>
                <Link
                  href="/tools/pdf/merge"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  Merge PDF
                </Link>
                <Link
                  href="/tools/pdf/compress"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  Compress PDF
                </Link>
              </div>
            </div>
          </article>

          {/* Card 2 — Narrow */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
            <div className="aspect-[4/3] w-full overflow-hidden border-b border-[var(--surface-line)] bg-[#0b0c10]">
              <LandingMediaFrame
                src="/images/landing-ai.jpg"
                alt="Layered frosted glass chat cards illuminated by a soft blue sphere"
                fallbackTitle="Streaming AI chat"
              />
            </div>
            <div className="flex flex-col gap-4 p-6">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--text-ink)]">
                  02. Instant AI chat and writing
                </h3>
                <p className="text-[14.5px] leading-relaxed text-[var(--text-muted)]">
                  Low-latency streaming replies with automatic model failover for chat, PDF
                  Q&amp;A, summarizing, and translation.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-medium">
                <Link
                  href="/tools/ai/chat"
                  className="text-brand-500 hover:underline whitespace-nowrap"
                >
                  Open AI Chat
                </Link>
                <Link
                  href="/tools/ai/pdf-chat"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  PDF Chat
                </Link>
              </div>
            </div>
          </article>

          {/* Card 3 — Narrow typographic/graphic visual */}
          <article className="flex flex-col justify-between rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6">
            <div className="flex h-36 flex-col items-center justify-center gap-3 rounded-xl bg-[var(--surface-card-2)]">
              <AudioWaveform className="size-8 text-brand-500" aria-hidden="true" />
              <div className="flex h-7 items-end gap-1.5" aria-hidden="true">
                {[38, 72, 100, 56, 86, 44, 68, 92, 50, 74, 42, 64].map((h, idx) => (
                  <span
                    key={idx}
                    className="w-1.5 rounded-sm bg-[var(--text-ink)]/25"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--text-ink)]">
                  03. Audio and video utilities
                </h3>
                <p className="text-[14.5px] leading-relaxed text-[var(--text-muted)]">
                  Trim clips, convert audio formats, extract soundtracks, or transcribe
                  recordings into clean text.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-medium">
                <Link
                  href="/tools/video"
                  className="text-brand-500 hover:underline whitespace-nowrap"
                >
                  Video tools
                </Link>
                <Link
                  href="/tools/audio"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  Audio tools
                </Link>
              </div>
            </div>
          </article>

          {/* Card 4 — Wide */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] lg:col-span-2">
            <div className="aspect-[16/8.2] w-full overflow-hidden border-b border-[var(--surface-line)] bg-[#0b0c10]">
              <LandingMediaFrame
                src="/images/landing-dev.jpg"
                alt="Isometric glass terminal panel connected to cloud, mail, and calendar nodes"
                fallbackTitle="Developer tools & Workspace sync"
              />
            </div>
            <div className="flex flex-col gap-4 p-6">
              <div className="flex flex-col gap-1.5">
                <h3 className="text-[19px] font-semibold tracking-[-0.015em] text-[var(--text-ink)]">
                  04. Developer tools and Google Workspace
                </h3>
                <p className="max-w-xl text-[14.5px] leading-relaxed text-[var(--text-muted)]">
                  Format JSON, inspect JWTs, and test regular expressions offline — or
                  connect Google Drive, Gmail, and Calendar when you want direct cloud handoff.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-medium">
                <Link
                  href="/tools/developer/json-formatter"
                  className="text-brand-500 hover:underline whitespace-nowrap"
                >
                  JSON formatter
                </Link>
                <Link
                  href="/drive"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  Google Drive
                </Link>
                <Link
                  href="/gmail"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  Gmail
                </Link>
                <Link
                  href="/calendar"
                  className="text-[var(--text-ink)] hover:text-brand-500 whitespace-nowrap"
                >
                  Calendar
                </Link>
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* 02. Product Reel + Claim-to-Proof Comparison */}
      <section id="reel" aria-labelledby="reel-heading" className="flex flex-col gap-10 scroll-mt-24">
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-[var(--text-muted)]">
            02. Product walkthrough
          </p>
          <h2
            id="reel-heading"
            className="max-w-2xl text-[clamp(1.5rem,2.6vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-ink)] [text-wrap:balance]"
          >
            See how the toolbox works in 16 seconds.
          </h2>
        </div>

        <HomeDemoVideo />

        {/* Hairline comparison ledger — zero nested boxes */}
        <div className="overflow-x-auto border-y border-[var(--surface-line)]">
          <table className="w-full min-w-[540px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-[var(--surface-line)] text-[12.5px] font-medium text-[var(--text-muted)]">
                <th className="py-3.5 pr-6 font-medium">Workflow</th>
                <th className="py-3.5 pr-6 font-medium text-[var(--text-ink)]">Balu Tools</th>
                <th className="py-3.5 font-medium">Typical converter site</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-line)]">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.dimension}>
                  <td className="py-4 pr-6 font-medium text-[var(--text-ink)] whitespace-nowrap">
                    {row.dimension}
                  </td>
                  <td className="py-4 pr-6 text-[var(--text-ink)]">
                    <span className="inline-flex items-center gap-2">
                      <Check className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                      {row.balu}
                    </span>
                  </td>
                  <td className="py-4 text-[var(--text-muted)]">{row.typical}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 03. Interactive Category Explorer */}
      <section aria-labelledby="explore-heading" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-[var(--text-muted)]">
            03. Explore the catalog
          </p>
          <h2
            id="explore-heading"
            className="max-w-2xl text-[clamp(1.5rem,2.6vw,2.25rem)] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text-ink)] [text-wrap:balance]"
          >
            Jump straight into any tool category.
          </h2>
        </div>

        <LandingCategoryExplorer categories={categories} tools={orderedTools} />
      </section>

      {/* Closing Conversion + Tool Idea Input */}
      <section className="grid gap-8 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-12">
        <div className="flex flex-col gap-4">
          <h2 className="text-[clamp(1.5rem,2.8vw,2.35rem)] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--text-ink)] [text-wrap:balance]">
            Start using {TOOL_COUNT} tools right now.
          </h2>
          <p className="max-w-md text-[15px] leading-relaxed text-[var(--text-muted)]">
            No credit card or sign-up needed for browser tools. Sign in optionally to sync
            AI chats, connect Google Workspace, and earn +50 credits for each friend you refer.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <Link
              href="/tools"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-500 px-5 text-[14px] font-medium text-white transition-colors hover:bg-brand-600 whitespace-nowrap shrink-0"
            >
              Open all tools
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              href="/dashboard?tab=referrals"
              className="text-[14px] font-medium text-[var(--text-ink)] underline decoration-[var(--surface-line-strong)] underline-offset-4 transition-colors hover:text-brand-500 whitespace-nowrap shrink-0"
            >
              Earn +50 referral credits
            </Link>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
          <h3 className="text-[15px] font-semibold text-[var(--text-ink)]">
            Missing a tool you use often?
          </h3>
          <p className="text-[13.5px] leading-relaxed text-[var(--text-muted)]">
            Tell us what format or workflow would save you time.
          </p>
          <LandingToolRequestForm />
        </div>
      </section>
    </div>
  );
}
