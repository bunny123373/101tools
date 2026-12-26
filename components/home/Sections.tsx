"use client";

import Link from "next/link";
import { ArrowRight, Cpu, CloudUpload, Lock } from "lucide-react";
import { CATEGORIES } from "@/lib/tools/categories";
import { PLATFORM_STATS, getCategoryCount } from "@/lib/tools/registry";
import { CategoriesRail } from "@/components/home/CategoriesRail";
import { useLanguage } from "@/components/providers/LanguageProvider";

/* ------------------------------------------------------------------ */
/*  Section shell                                                      */
/* ------------------------------------------------------------------ */

export function Section({
  id,
  eyebrow,
  title,
  description,
  action,
  children,
  className,
}: {
  id?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  action?: { label: string; href: string };
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={className}>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          {eyebrow ? (
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-brand-500">
              {eyebrow}
            </p>
          ) : null}
          <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-2xl">
            {title}
          </h2>
          {description ? (
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
              {description}
            </p>
          ) : null}
        </div>
        {action ? (
          <Link
            href={action.href}
            className="group inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg px-1 py-1 text-[13px] font-medium text-[var(--text-muted)] transition-colors duration-150 hover:text-brand-500 sm:self-auto"
          >
            {action.label}
            <ArrowRight
              className="size-3.5 transition-transform duration-200 ease-[var(--ease-out-soft)] group-hover:translate-x-0.5 rtl:rotate-180 motion-reduce:translate-x-0"
              aria-hidden="true"
            />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Categories                                                         */
/* ------------------------------------------------------------------ */

export function CategoriesSection() {
  const { messages } = useLanguage();
  return (
    <Section
      id="categories"
      eyebrow={messages.home.categoriesEyebrow}
      title={messages.home.categoriesTitle}
      description={messages.home.categoriesDesc}
    >
      <CategoriesRail
        items={CATEGORIES.map((category) => ({
          slug: category.slug,
          toolCount: getCategoryCount(category.slug),
        }))}
      />
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/*  Privacy strip                                                      */
/* ------------------------------------------------------------------ */

export function PrivacyStrip() {
  const { messages, fmt } = useLanguage();

  const privacyPoints = [
    {
      icon: Cpu,
      title: messages.home.privacyDeviceTitle,
      body: fmt(messages.home.privacyDeviceBody, { browserBased: PLATFORM_STATS.browserBased }),
    },
    {
      icon: CloudUpload,
      title: messages.home.privacyUploadTitle,
      body: fmt(messages.home.privacyUploadBody, { serverBacked: PLATFORM_STATS.serverBacked }),
    },
    {
      icon: Lock,
      title: messages.home.privacyNothingTitle,
      body: messages.home.privacyNothingBody,
    },
  ] as const;

  return (
    <Section
      eyebrow={messages.home.privacyEyebrow}
      title={messages.home.privacyTitle}
      description={messages.home.privacyDesc}
    >
      <div className="stagger-grid grid gap-3 sm:grid-cols-3">
        {privacyPoints.map((point) => (
          <div
            key={point.title}
            className="panel-hover rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-5"
          >
            <span
              aria-hidden="true"
              className="grid size-9 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-brand-500"
            >
              <point.icon className="size-4" />
            </span>
            <h3 className="mt-3.5 text-[14px] font-semibold text-[var(--text-ink)]">
              {point.title}
            </h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              {point.body}
            </p>
          </div>
        ))}
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/*  Closing CTA                                                        */
/* ------------------------------------------------------------------ */

export function ClosingCta() {
  const { messages } = useLanguage();
  return (
    <section className="motion-fade-up panel-hover rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 text-center sm:p-10">
      <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-2xl">
        {messages.home.closingTitle}
      </h2>
      <p className="mx-auto mt-2.5 max-w-lg text-[14px] leading-relaxed text-[var(--text-muted)]">
        {messages.home.closingBody}
      </p>
      <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row">
        <Link
          href="/request-tool"
          className="inline-flex h-11 items-center justify-center rounded-xl bg-brand-500 px-6 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          {messages.home.requestTool}
        </Link>
        <Link
          href="/tools"
          className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line-strong)] px-6 text-sm font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          {messages.home.browseAllTools}
        </Link>
        <Link
          href="/pricing"
          className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-6 text-sm font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          {messages.home.viewPricing}
        </Link>
      </div>
    </section>
  );
}

export function DemoSection({ children }: { children: React.ReactNode }) {
  const { messages } = useLanguage();
  return (
    <Section
      id="demo"
      eyebrow={messages.home.demoEyebrow}
      title={messages.home.demoTitle}
      description={messages.home.demoDesc}
      action={{ label: messages.home.exploreAllTools, href: "/tools" }}
    >
      {children}
    </Section>
  );
}

export function RecentlyAddedSection({ children }: { children: React.ReactNode }) {
  const { messages } = useLanguage();
  return (
    <Section
      eyebrow={messages.home.recentlyAddedEyebrow}
      title={messages.home.recentlyAddedTitle}
      description={messages.home.recentlyAddedDesc}
      action={{ label: messages.home.browseEverything, href: "/tools?sort=newest" }}
    >
      {children}
    </Section>
  );
}
