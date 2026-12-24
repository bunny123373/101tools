import type { Metadata } from "next";
import { CATEGORIES, TOOL_COUNT, getNewTools, getPopularTools } from "@/lib/tools/registry";
import { getResolvedStatusMap } from "@/lib/tools/runtime";
import { SITE } from "@/lib/site";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";
import { Hero } from "@/components/home/Hero";
import { CategoriesSection, ClosingCta, PrivacyStrip, Section } from "@/components/home/Sections";
import { InstallPrompt, TrendingRail } from "@/components/home/YourToolsRail";
import { QuickLaunchStrip } from "@/components/home/QuickLaunchStrip";
import { HomeDemoVideo } from "@/components/home/HomeDemoVideo";
import { ToolShowcaseSlider } from "@/components/home/ToolShowcaseSlider";
import { ToolCard } from "@/components/tools/ToolCard";
import { FreeTierAdSlot } from "@/components/billing/FreeTierAdSlot";
import { JsonLd } from "@/components/layout/JsonLd";

export const metadata: Metadata = {
  title: `${SITE.name} — ${SITE.pitch}`,
  description: `${TOOL_COUNT} fast, private, browser-based tools for images, PDFs, video, audio, text, AI and developers. No sign-up, no upload for most tools.`,
  alternates: { canonical: "/" },
};

/** Revalidate hourly; the registry only changes on deploy. */
export const revalidate = 3600;

export default function HomePage() {
  const popular = getPopularTools(12);
  const newest = getNewTools(10);
  const statusMap = getResolvedStatusMap([...popular, ...newest]);

  return (
    <>
      <JsonLd data={websiteJsonLd()} />
      <JsonLd data={organizationJsonLd()} />

      <Hero />

      <div className="mx-auto flex max-w-[1400px] flex-col gap-12 px-4 py-10 sm:px-6 sm:py-12 lg:gap-16 lg:px-8">
        <QuickLaunchStrip />
        <CategoriesSection />

        <Section
          id="demo"
          eyebrow="Demo"
          title="See Balu Tools in action"
          description="A quick walkthrough of image compression, PDF merging, developer formatting, and Ask AI with Workspace sync."
          action={{ label: "Explore all tools", href: "/tools" }}
        >
          <HomeDemoVideo />
        </Section>

        <ToolShowcaseSlider popular={popular} newest={newest} statusMap={statusMap} />

        <TrendingRail />

        <Section
          eyebrow="New"
          title="Recently added"
          description="The newest additions to the toolbox."
          action={{ label: "Browse everything", href: "/tools?sort=newest" }}
        >
          <div className="stagger-grid grid-auto-fill-tools grid gap-2.5 sm:gap-3">
            {newest.slice(0, 6).map((tool) => (
              <ToolCard key={tool.id} tool={tool} status={statusMap[tool.id]} variant="dense" />
            ))}
          </div>
        </Section>

        <FreeTierAdSlot placement="home" />

        <div className="flex flex-col gap-4">
          <InstallPrompt />
          <PrivacyStrip />
        </div>

        <ClosingCta />
      </div>

      <JsonLd
        data={CATEGORIES.map((category) => ({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: category.name,
          description: category.description,
          url: `${SITE.url}${category.route}`,
          isPartOf: { "@id": `${SITE.url}/#website` },
        }))}
      />
    </>
  );
}
