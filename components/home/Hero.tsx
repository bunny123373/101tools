"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, LayoutGrid } from "lucide-react";
import { PLATFORM_STATS } from "@/lib/tools/registry";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SearchBox } from "./SearchBox";

export function Hero() {
  const { messages, fmt } = useLanguage();

  const heroStats = [
    { value: `${PLATFORM_STATS.tools}+`, label: messages.hero.statTools },
    { value: `${PLATFORM_STATS.categories}`, label: messages.hero.statCategories },
    { value: `${PLATFORM_STATS.browserBased}`, label: messages.hero.statBrowserBased },
    { value: messages.hero.statFree, label: messages.hero.statToUse },
  ] as const;

  return (
    <section className="relative overflow-hidden border-b border-[var(--surface-line)]">
      {/* A single soft radial wash. Kept subtle on purpose — no gradients on
          the cards, and nothing that costs a paint on scroll. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-40 h-[28rem] opacity-[0.07]"
        style={{
          background:
            "radial-gradient(60% 60% at 50% 0%, #FF3B30 0%, transparent 70%)",
        }}
      />

      <div className="relative mx-auto max-w-[1400px] px-4 pb-10 pt-10 sm:px-6 sm:pb-12 sm:pt-14 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <Image
            src="/hearder.png"
            alt=""
            width={336}
            height={112}
            priority
            className="mx-auto mb-5 h-16 w-auto sm:mb-6 sm:h-24 lg:h-28"
          />

          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-1 text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)]">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-brand-500" />
            {messages.hero.badge}
          </span>

          <h1 className="mt-6 text-4xl font-semibold leading-[1.08] tracking-[-0.03em] text-[var(--text-ink)] sm:text-5xl lg:text-6xl">
            {messages.hero.titleLine1}
            <br />
            <span className="text-brand-500">{messages.hero.titleLine2}</span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[var(--text-muted)] sm:text-lg">
            {messages.hero.subtitle}
          </p>

          <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Link
              href="/tools"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-6 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              {messages.hero.exploreTools}
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
            <Link
              href="#categories"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[var(--surface-line-strong)] px-6 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              <LayoutGrid className="size-4" aria-hidden="true" />
              {messages.hero.viewCategories}
            </Link>
          </div>

          <div className="mx-auto mt-10 max-w-2xl">
            <SearchBox />
          </div>
        </div>

        <dl className="mx-auto mt-12 grid max-w-3xl grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-line)] sm:grid-cols-4">
          {heroStats.map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col items-center gap-0.5 bg-[var(--surface-card)] px-4 py-4"
            >
              <dt className="order-2 text-[11px] uppercase tracking-[0.08em] text-[var(--text-muted)]">
                {stat.label}
              </dt>
              <dd className="order-1 font-mono text-xl font-semibold tabular-nums text-[var(--text-ink)] sm:text-2xl">
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>

        <p className="mx-auto mt-6 max-w-2xl text-center text-[12px] leading-relaxed text-[var(--text-muted)]">
          {fmt(messages.hero.privacySplit, {
            browserBased: PLATFORM_STATS.browserBased,
            tools: PLATFORM_STATS.tools,
            serverBacked: PLATFORM_STATS.serverBacked,
          })}
        </p>
      </div>
    </section>
  );
}
