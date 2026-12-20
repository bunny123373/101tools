/**
 * Shared types, starter templates, themes, and self-contained HTML generator
 * for the client-side Website Builder tool.
 */

export type SectionType =
  | "navbar"
  | "hero"
  | "features"
  | "stats"
  | "pricing"
  | "testimonials"
  | "faq"
  | "cta"
  | "contact"
  | "footer";

export type FontPairing = "sans" | "serif" | "geometric";
export type RadiusStyle = "sharp" | "rounded" | "soft";
export type ThemeMode = "light" | "dark";

export interface SiteTheme {
  mode: ThemeMode;
  accent: string;
  font: FontPairing;
  radius: RadiusStyle;
}

export interface SiteMeta {
  title: string;
  description: string;
  brand: string;
}

export interface NavLinkItem {
  label: string;
  href: string;
}

export interface FeatureItem {
  title: string;
  description: string;
}

export interface StatItem {
  value: string;
  label: string;
}

export interface PricingTier {
  name: string;
  price: string;
  period: string;
  description: string;
  features: string;
  ctaLabel: string;
  ctaHref: string;
  highlighted: boolean;
}

export interface TestimonialItem {
  quote: string;
  author: string;
  role: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface NavbarData {
  brand: string;
  links: NavLinkItem[];
  ctaLabel: string;
  ctaHref: string;
  sticky: boolean;
}

export interface HeroData {
  kicker: string;
  headline: string;
  subheadline: string;
  primaryLabel: string;
  primaryHref: string;
  secondaryLabel: string;
  secondaryHref: string;
  align: "left" | "center";
}

export interface FeaturesData {
  heading: string;
  subheading: string;
  columns: 2 | 3;
  items: FeatureItem[];
}

export interface StatsData {
  heading: string;
  items: StatItem[];
}

export interface PricingData {
  heading: string;
  subheading: string;
  tiers: PricingTier[];
}

export interface TestimonialsData {
  heading: string;
  items: TestimonialItem[];
}

export interface FaqData {
  heading: string;
  subheading: string;
  items: FaqItem[];
}

export interface CtaData {
  heading: string;
  subheading: string;
  primaryLabel: string;
  primaryHref: string;
  secondaryLabel: string;
  secondaryHref: string;
}

export interface ContactData {
  heading: string;
  subheading: string;
  email: string;
  buttonLabel: string;
}

export interface FooterData {
  brand: string;
  tagline: string;
  links: NavLinkItem[];
  copyright: string;
}

export type SectionDataMap = {
  navbar: NavbarData;
  hero: HeroData;
  features: FeaturesData;
  stats: StatsData;
  pricing: PricingData;
  testimonials: TestimonialsData;
  faq: FaqData;
  cta: CtaData;
  contact: ContactData;
  footer: FooterData;
};

export interface SiteSectionBase<T extends SectionType> {
  id: string;
  type: T;
  hidden?: boolean;
  data: SectionDataMap[T];
}

export type SiteSection = {
  [K in SectionType]: SiteSectionBase<K>;
}[SectionType];

export interface WebsiteProject {
  meta: SiteMeta;
  theme: SiteTheme;
  sections: SiteSection[];
}

export const SECTION_LABELS: Record<SectionType, string> = {
  navbar: "Navbar",
  hero: "Hero",
  features: "Features",
  stats: "Stats",
  pricing: "Pricing",
  testimonials: "Testimonials",
  faq: "FAQ",
  cta: "Call to Action",
  contact: "Contact Form",
  footer: "Footer",
};

export const THEME_PRESETS: {
  id: string;
  name: string;
  theme: SiteTheme;
}[] = [
  {
    id: "clean-crimson",
    name: "Clean Crimson",
    theme: { mode: "light", accent: "#dc2626", font: "sans", radius: "rounded" },
  },
  {
    id: "midnight-indigo",
    name: "Midnight Slate",
    theme: { mode: "dark", accent: "#38bdf8", font: "geometric", radius: "rounded" },
  },
  {
    id: "editorial-paper",
    name: "Editorial Paper",
    theme: { mode: "light", accent: "#1c1917", font: "serif", radius: "sharp" },
  },
  {
    id: "forest-pine",
    name: "Forest Pine",
    theme: { mode: "light", accent: "#047857", font: "sans", radius: "soft" },
  },
  {
    id: "warm-amber",
    name: "Warm Charcoal",
    theme: { mode: "dark", accent: "#f59e0b", font: "sans", radius: "soft" },
  },
];

let uidCounter = 1;
export function nextSectionId(type: SectionType): string {
  uidCounter += 1;
  return `${type}-${Date.now().toString(36)}-${uidCounter}`;
}

export function createDefaultSection<T extends SectionType>(type: T): SiteSectionBase<T> {
  const defaults: SectionDataMap = {
    navbar: {
      brand: "Acme Studio",
      links: [
        { label: "Features", href: "#features" },
        { label: "Pricing", href: "#pricing" },
        { label: "FAQ", href: "#faq" },
        { label: "Contact", href: "#contact" },
      ],
      ctaLabel: "Get started",
      ctaHref: "#contact",
      sticky: true,
    },
    hero: {
      kicker: "Built for speed",
      headline: "Launch a sharp, fast website without fighting code.",
      subheadline:
        "Share your story, highlight what makes you different, and turn visitors into customers with clean responsive pages.",
      primaryLabel: "Start now",
      primaryHref: "#contact",
      secondaryLabel: "See features",
      secondaryHref: "#features",
      align: "center",
    },
    features: {
      heading: "Everything you need to ship",
      subheading: "Thoughtful essentials designed to keep your message crisp on every screen.",
      columns: 3,
      items: [
        {
          title: "Fast on every device",
          description: "Zero bloated frameworks or heavy bundles. Pages load cleanly on mobile and desktop.",
        },
        {
          title: "Accessible by default",
          description: "Semantic headings, readable contrast, and keyboard-friendly interactions built in.",
        },
        {
          title: "Ready to host anywhere",
          description: "Export a single HTML file and deploy to Netlify, Vercel, Cloudflare Pages, or any server.",
        },
      ],
    },
    stats: {
      heading: "Trusted by growing teams",
      items: [
        { value: "99.9%", label: "Uptime SLA" },
        { value: "12k+", label: "Sites launched" },
        { value: "< 0.4s", label: "Typical load time" },
        { value: "4.9/5", label: "Customer rating" },
      ],
    },
    pricing: {
      heading: "Simple, transparent pricing",
      subheading: "Start free and upgrade only when your team needs more headroom.",
      tiers: [
        {
          name: "Starter",
          price: "$0",
          period: "/month",
          description: "Great for personal projects and quick landing pages.",
          features: "1 published site\nCustom domain guide\nResponsive export",
          ctaLabel: "Choose Starter",
          ctaHref: "#contact",
          highlighted: false,
        },
        {
          name: "Pro",
          price: "$19",
          period: "/month",
          description: "Built for studios, founders, and active product launches.",
          features: "Unlimited sites\nPriority email support\nTeam handoff exports\nSEO audit checklist",
          ctaLabel: "Start Pro trial",
          ctaHref: "#contact",
          highlighted: true,
        },
        {
          name: "Team",
          price: "$49",
          period: "/month",
          description: "Shared workflows and reviews for multi-brand organisations.",
          features: "Up to 10 seats\nShared component kits\nDedicated onboarding",
          ctaLabel: "Contact sales",
          ctaHref: "#contact",
          highlighted: false,
        },
      ],
    },
    testimonials: {
      heading: "What customers say",
      items: [
        {
          quote: "We went from a blank outline to a live launch page before lunch — and Lighthouse scored 100.",
          author: "Priya Nair",
          role: "Founder, Fieldnote",
        },
        {
          quote: "Clean HTML with zero lock-in meant our engineering team could plug it right into our repo.",
          author: "Daniel Brooks",
          role: "Design Lead, Northbeam",
        },
      ],
    },
    faq: {
      heading: "Frequently asked questions",
      subheading: "Straight answers before you get started.",
      items: [
        {
          question: "Do I need coding skills to customize this page?",
          answer: "No. Edit every headline, link, price, and colour visually, then download the ready-to-publish HTML.",
        },
        {
          question: "Where can I host the exported file?",
          answer: "Any static host works — GitHub Pages, Cloudflare Pages, Netlify, Vercel, or traditional web hosting.",
        },
        {
          question: "Can I add more sections later?",
          answer: "Yes. Your exported HTML uses clean semantic sections and CSS custom properties so extending it is straightforward.",
        },
      ],
    },
    cta: {
      heading: "Ready to put your page live?",
      subheading: "Export clean HTML once and own your website outright — no subscriptions required.",
      primaryLabel: "Get in touch",
      primaryHref: "#contact",
      secondaryLabel: "View pricing",
      secondaryHref: "#pricing",
    },
    contact: {
      heading: "Let's talk",
      subheading: "Tell us what you are building and we will reply within one business day.",
      email: "hello@example.com",
      buttonLabel: "Send message",
    },
    footer: {
      brand: "Acme Studio",
      tagline: "Simple tools for fast, durable websites.",
      links: [
        { label: "Features", href: "#features" },
        { label: "Pricing", href: "#pricing" },
        { label: "FAQ", href: "#faq" },
        { label: "Contact", href: "#contact" },
      ],
      copyright: "© 2026 Acme Studio. All rights reserved.",
    },
  };

  return {
    id: nextSectionId(type),
    type,
    data: JSON.parse(JSON.stringify(defaults[type])) as SectionDataMap[T],
  };
}

export interface StarterTemplate {
  id: string;
  name: string;
  summary: string;
  build: () => WebsiteProject;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: "saas",
    name: "SaaS Launch",
    summary: "Clean product page with features, metrics, pricing, FAQ, and contact.",
    build: () => ({
      meta: {
        title: "Metricly — Clear Revenue Analytics for Small Teams",
        description: "Track subscriptions, churn, and cash flow in one calm dashboard with no spreadsheet glue.",
        brand: "Metricly",
      },
      theme: { mode: "light", accent: "#dc2626", font: "sans", radius: "rounded" },
      sections: [
        {
          id: "nav-saas",
          type: "navbar",
          data: {
            brand: "Metricly",
            links: [
              { label: "Features", href: "#features" },
              { label: "Pricing", href: "#pricing" },
              { label: "FAQ", href: "#faq" },
              { label: "Contact", href: "#contact" },
            ],
            ctaLabel: "Start free",
            ctaHref: "#contact",
            sticky: true,
          },
        },
        {
          id: "hero-saas",
          type: "hero",
          data: {
            kicker: "Revenue analytics",
            headline: "Know your real growth without living in spreadsheets.",
            subheadline:
              "Connect billing in two minutes and get clear MRR, churn, and cohort charts your whole team can actually read.",
            primaryLabel: "Start 14-day trial",
            primaryHref: "#contact",
            secondaryLabel: "Explore pricing",
            secondaryHref: "#pricing",
            align: "center",
          },
        },
        {
          id: "stats-saas",
          type: "stats",
          data: {
            heading: "Built for lean software teams",
            items: [
              { value: "4,800+", label: "Active teams" },
              { value: "2 min", label: "Setup time" },
              { value: "99.98%", label: "Sync reliability" },
              { value: "$1.2B", label: "Revenue tracked" },
            ],
          },
        },
        {
          ...createDefaultSection("features"),
          id: "feat-saas",
          data: {
            heading: "Less clutter, better decisions",
            subheading: "Every metric explained in plain English so Monday meetings stay short.",
            columns: 3,
            items: [
              {
                title: "Live subscription pulse",
                description: "See upgrades, cancellations, and net revenue retention updated as invoices settle.",
              },
              {
                title: "Weekly founder digest",
                description: "One calm email every Monday summarizing what moved and which accounts need attention.",
              },
              {
                title: "Exportable board reports",
                description: "Download clean CSV or printable summaries with zero manual pivot tables.",
              },
            ],
          },
        },
        { ...createDefaultSection("pricing"), id: "price-saas" },
        { ...createDefaultSection("testimonials"), id: "test-saas" },
        { ...createDefaultSection("faq"), id: "faq-saas" },
        { ...createDefaultSection("contact"), id: "contact-saas" },
        {
          id: "foot-saas",
          type: "footer",
          data: {
            brand: "Metricly",
            tagline: "Calm subscription analytics for modern teams.",
            links: [
              { label: "Features", href: "#features" },
              { label: "Pricing", href: "#pricing" },
              { label: "FAQ", href: "#faq" },
            ],
            copyright: "© 2026 Metricly Inc. All rights reserved.",
          },
        },
      ],
    }),
  },
  {
    id: "portfolio",
    name: "Portfolio",
    summary: "Editorial personal site for designers, developers, and consultants.",
    build: () => ({
      meta: {
        title: "Maya Patel — Product Designer & Frontend Engineer",
        description: "Independent product designer helping startups turn rough ideas into crisp, fast web products.",
        brand: "Maya Patel",
      },
      theme: { mode: "light", accent: "#1c1917", font: "serif", radius: "sharp" },
      sections: [
        {
          id: "nav-port",
          type: "navbar",
          data: {
            brand: "Maya Patel",
            links: [
              { label: "Capabilities", href: "#features" },
              { label: "Testimonials", href: "#testimonials" },
              { label: "Contact", href: "#contact" },
            ],
            ctaLabel: "Book a call",
            ctaHref: "#contact",
            sticky: true,
          },
        },
        {
          id: "hero-port",
          type: "hero",
          data: {
            kicker: "Available for Q1 projects",
            headline: "Thoughtful interfaces built to last.",
            subheadline:
              "I partner with founders and engineering teams to design crisp web apps, marketing sites, and component libraries.",
            primaryLabel: "Discuss a project",
            primaryHref: "#contact",
            secondaryLabel: "How I work",
            secondaryHref: "#features",
            align: "left",
          },
        },
        {
          id: "feat-port",
          type: "features",
          data: {
            heading: "Capabilities",
            subheading: "Hands-on product design paired directly with production frontend code.",
            columns: 3,
            items: [
              {
                title: "Product Design",
                description: "User flows, interactive prototypes, and high-craft UI systems tailored to your domain.",
              },
              {
                title: "Design Engineering",
                description: "Accessible React, Next.js, and Tailwind implementation shipped straight to your repository.",
              },
              {
                title: "Launch Websites",
                description: "Fast editorial landing pages focused on clarity, mobile polish, and conversion.",
              },
            ],
          },
        },
        {
          id: "test-port",
          type: "testimonials",
          data: {
            heading: "Client notes",
            items: [
              {
                quote: "Maya replaced six weeks of design handoff friction by delivering both the visuals and the code.",
                author: "Arjun Rao",
                role: "CTO, LedgerFlow",
              },
              {
                quote: "Our onboarding completion jumped 34% in the first month after launching the redesign.",
                author: "Claire Martin",
                role: "VP Product, Harborline",
              },
            ],
          },
        },
        {
          id: "cta-port",
          type: "cta",
          data: {
            heading: "Have a launch or redesign coming up?",
            subheading: "Send a short brief and I will reply with availability and a clear fixed-scope estimate.",
            primaryLabel: "Send a brief",
            primaryHref: "#contact",
            secondaryLabel: "",
            secondaryHref: "",
          },
        },
        {
          id: "contact-port",
          type: "contact",
          data: {
            heading: "Get in touch",
            subheading: "Direct inquiries always answered within two business days.",
            email: "maya@mayapatel.studio",
            buttonLabel: "Send inquiry",
          },
        },
        {
          id: "foot-port",
          type: "footer",
          data: {
            brand: "Maya Patel",
            tagline: "Independent product designer & frontend engineer.",
            links: [
              { label: "Capabilities", href: "#features" },
              { label: "Testimonials", href: "#testimonials" },
              { label: "Contact", href: "#contact" },
            ],
            copyright: "© 2026 Maya Patel.",
          },
        },
      ],
    }),
  },
  {
    id: "cafe",
    name: "Local Business",
    summary: "Warm dark showcase for a roastery, café, studio, or agency.",
    build: () => ({
      meta: {
        title: "Roast & Kiln — Small-Batch Coffee & Bakery",
        description: "Specialty coffee roasted daily and sourdough pastries baked every morning on Oak Street.",
        brand: "Roast & Kiln",
      },
      theme: { mode: "dark", accent: "#f59e0b", font: "sans", radius: "soft" },
      sections: [
        {
          id: "nav-cafe",
          type: "navbar",
          data: {
            brand: "Roast & Kiln",
            links: [
              { label: "Highlights", href: "#features" },
              { label: "Numbers", href: "#stats" },
              { label: "Visit", href: "#contact" },
            ],
            ctaLabel: "Find us",
            ctaHref: "#contact",
            sticky: true,
          },
        },
        {
          id: "hero-cafe",
          type: "hero",
          data: {
            kicker: "Open daily · 7am – 6pm",
            headline: "Roasted fresh every morning. Baked warm on the hour.",
            subheadline:
              "Single-origin espresso, hand-poured filters, and naturally leavened pastries served in the heart of Oak Street.",
            primaryLabel: "Get directions",
            primaryHref: "#contact",
            secondaryLabel: "Explore menu",
            secondaryHref: "#features",
            align: "left",
          },
        },
        {
          id: "feat-cafe",
          type: "features",
          data: {
            heading: "House favourites",
            subheading: "Small menu, carefully sourced ingredients, zero shortcuts.",
            columns: 3,
            items: [
              {
                title: "Seasonal Espresso",
                description: "Rotating single-origin lots roasted in 12 kg batches for balanced sweetness.",
              },
              {
                title: "Country Sourdough",
                description: "36-hour cold-fermented loaves, cardamom knots, and flaky morning croissants.",
              },
              {
                title: "Home Subscriptions",
                description: "Fresh whole beans or ground bags delivered to your door every Friday morning.",
              },
            ],
          },
        },
        {
          id: "stats-cafe",
          type: "stats",
          data: {
            heading: "Crafted locally",
            items: [
              { value: "14", label: "Partner farms" },
              { value: "7:00am", label: "First bake out" },
              { value: "100%", label: "Traceable beans" },
              { value: "2019", label: "Serving Oak St" },
            ],
          },
        },
        {
          id: "contact-cafe",
          type: "contact",
          data: {
            heading: "Visit or order wholesale",
            subheading: "418 Oak Street · Questions about catering or bean subscriptions? Drop us a note.",
            email: "hello@roastandkiln.example",
            buttonLabel: "Send message",
          },
        },
        {
          id: "foot-cafe",
          type: "footer",
          data: {
            brand: "Roast & Kiln",
            tagline: "418 Oak Street · Open daily 7am to 6pm.",
            links: [
              { label: "Highlights", href: "#features" },
              { label: "Visit", href: "#contact" },
            ],
            copyright: "© 2026 Roast & Kiln.",
          },
        },
      ],
    }),
  },
  {
    id: "waitlist",
    name: "Product Waitlist",
    summary: "Focused pre-launch page to capture early-access signups quickly.",
    build: () => ({
      meta: {
        title: "Cadence — Quiet Task Planning for Makers",
        description: "Join the early-access waitlist for a calm daily planner built for deep focus.",
        brand: "Cadence",
      },
      theme: { mode: "dark", accent: "#38bdf8", font: "geometric", radius: "rounded" },
      sections: [
        {
          id: "nav-wait",
          type: "navbar",
          data: {
            brand: "Cadence",
            links: [
              { label: "Why Cadence", href: "#features" },
              { label: "FAQ", href: "#faq" },
            ],
            ctaLabel: "Join waitlist",
            ctaHref: "#contact",
            sticky: false,
          },
        },
        {
          id: "hero-wait",
          type: "hero",
          data: {
            kicker: "Private beta · Opening soon",
            headline: "Plan your day in ninety seconds. Finish what actually matters.",
            subheadline:
              "Cadence strips away noisy boards and notifications so you can focus on three clear priorities every morning.",
            primaryLabel: "Request early access",
            primaryHref: "#contact",
            secondaryLabel: "How it works",
            secondaryHref: "#features",
            align: "center",
          },
        },
        {
          id: "feat-wait",
          type: "features",
          data: {
            heading: "Designed for calm momentum",
            subheading: "No gamified streaks, no crowded calendars — just clear focus.",
            columns: 2,
            items: [
              {
                title: "Daily three-task commitment",
                description: "Start every morning by picking what moves the needle and parking everything else.",
              },
              {
                title: "Offline-first speed",
                description: "Instant keyboard navigation that works seamlessly on planes, trains, and bad Wi-Fi.",
              },
            ],
          },
        },
        {
          id: "faq-wait",
          type: "faq",
          data: {
            heading: "Waitlist FAQ",
            subheading: "Quick details before you sign up.",
            items: [
              {
                question: "When will invites go out?",
                answer: "We invite a new batch of 150 makers every Tuesday in the order people joined.",
              },
              {
                question: "Will there be a free tier?",
                answer: "Yes — personal planning stays free forever, with optional sync and team views later.",
              },
            ],
          },
        },
        {
          id: "contact-wait",
          type: "contact",
          data: {
            heading: "Reserve your spot",
            subheading: "Leave your email and a short note on what you want to plan better.",
            email: "beta@cadence.example",
            buttonLabel: "Join waitlist",
          },
        },
        {
          id: "foot-wait",
          type: "footer",
          data: {
            brand: "Cadence",
            tagline: "Quiet daily planning for focused teams.",
            links: [
              { label: "Features", href: "#features" },
              { label: "FAQ", href: "#faq" },
            ],
            copyright: "© 2026 Cadence.",
          },
        },
      ],
    }),
  },
];

/* ------------------------------------------------------------------ */
/*  Safe HTML / URL Escaping & Standalone Export Generator             */
/* ------------------------------------------------------------------ */

export function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHref(raw: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "#";
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("/") ||
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    /^tel:/i.test(trimmed)
  ) {
    return escapeHtml(trimmed);
  }
  return "#";
}

function safeColor(raw: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(raw.trim()) ? raw.trim() : "#dc2626";
}

function fontStack(pairing: FontPairing): { heading: string; body: string } {
  if (pairing === "serif") {
    return {
      heading: 'Georgia, "Times New Roman", Cambria, serif',
      body: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    };
  }
  if (pairing === "geometric") {
    return {
      heading: '"Plus Jakarta Sans", "Avenir Next", system-ui, -apple-system, sans-serif',
      body: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    };
  }
  return {
    heading: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    body: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  };
}

function radiusValue(style: RadiusStyle): string {
  if (style === "sharp") return "2px";
  if (style === "soft") return "18px";
  return "10px";
}

function contrastOnHex(hex: string): string {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.slice(0, 6);
  if (full.length !== 6) return "#ffffff";
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? "#0f172a" : "#ffffff";
}

function renderSectionHtml(section: SiteSection): string {
  if (section.hidden) return "";

  switch (section.type) {
    case "navbar": {
      const d = section.data;
      const links = d.links
        .filter((l) => l.label.trim())
        .map((l) => `<a href="${safeHref(l.href)}">${escapeHtml(l.label)}</a>`)
        .join("");
      const cta = d.ctaLabel.trim()
        ? `<a class="btn btn-primary btn-sm" href="${safeHref(d.ctaHref)}">${escapeHtml(d.ctaLabel)}</a>`
        : "";
      return `
  <header class="site-header${d.sticky ? " is-sticky" : ""}">
    <div class="container nav-inner">
      <a class="brand" href="#top">${escapeHtml(d.brand || "Brand")}</a>
      <nav class="nav-links" aria-label="Primary navigation">${links}${cta}</nav>
      <button class="nav-toggle" type="button" aria-label="Toggle menu" aria-expanded="false" onclick="toggleMobileNav(this)">
        <span></span><span></span><span></span>
      </button>
    </div>
    <div class="mobile-drawer" hidden>
      ${links}
      ${cta}
    </div>
  </header>`;
    }

    case "hero": {
      const d = section.data;
      const centered = d.align === "center";
      return `
  <section id="top" class="section hero${centered ? " hero-center" : ""}">
    <div class="container hero-inner">
      ${d.kicker.trim() ? `<p class="kicker">${escapeHtml(d.kicker)}</p>` : ""}
      <h1>${escapeHtml(d.headline)}</h1>
      ${d.subheadline.trim() ? `<p class="lead">${escapeHtml(d.subheadline)}</p>` : ""}
      <div class="actions${centered ? " actions-center" : ""}">
        ${d.primaryLabel.trim() ? `<a class="btn btn-primary" href="${safeHref(d.primaryHref)}">${escapeHtml(d.primaryLabel)}</a>` : ""}
        ${d.secondaryLabel.trim() ? `<a class="btn btn-secondary" href="${safeHref(d.secondaryHref)}">${escapeHtml(d.secondaryLabel)}</a>` : ""}
      </div>
    </div>
  </section>`;
    }

    case "features": {
      const d = section.data;
      const cards = d.items
        .filter((item) => item.title.trim() || item.description.trim())
        .map(
          (item) => `
        <article class="card">
          <h3>${escapeHtml(item.title)}</h3>
          <p>${escapeHtml(item.description)}</p>
        </article>`,
        )
        .join("");
      return `
  <section id="features" class="section">
    <div class="container">
      <div class="section-head">
        <h2>${escapeHtml(d.heading)}</h2>
        ${d.subheading.trim() ? `<p>${escapeHtml(d.subheading)}</p>` : ""}
      </div>
      <div class="grid grid-${d.columns}">${cards}</div>
    </div>
  </section>`;
    }

    case "stats": {
      const d = section.data;
      const cells = d.items
        .filter((item) => item.value.trim() || item.label.trim())
        .map(
          (item) => `
        <div class="stat">
          <strong>${escapeHtml(item.value)}</strong>
          <span>${escapeHtml(item.label)}</span>
        </div>`,
        )
        .join("");
      return `
  <section id="stats" class="section section-alt">
    <div class="container">
      ${d.heading.trim() ? `<h2 class="stats-title">${escapeHtml(d.heading)}</h2>` : ""}
      <div class="stats-grid">${cells}</div>
    </div>
  </section>`;
    }

    case "pricing": {
      const d = section.data;
      const tiers = d.tiers
        .map((tier) => {
          const lines = tier.features
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => `<li>${escapeHtml(line)}</li>`)
            .join("");
          return `
        <article class="card price-card${tier.highlighted ? " is-featured" : ""}">
          <h3>${escapeHtml(tier.name)}</h3>
          <div class="price-row">
            <strong>${escapeHtml(tier.price)}</strong>
            <span>${escapeHtml(tier.period)}</span>
          </div>
          <p class="price-desc">${escapeHtml(tier.description)}</p>
          <ul class="price-list">${lines}</ul>
          <a class="btn ${tier.highlighted ? "btn-primary" : "btn-secondary"} btn-full" href="${safeHref(tier.ctaHref)}">${escapeHtml(tier.ctaLabel)}</a>
        </article>`;
        })
        .join("");
      return `
  <section id="pricing" class="section">
    <div class="container">
      <div class="section-head">
        <h2>${escapeHtml(d.heading)}</h2>
        ${d.subheading.trim() ? `<p>${escapeHtml(d.subheading)}</p>` : ""}
      </div>
      <div class="grid grid-3">${tiers}</div>
    </div>
  </section>`;
    }

    case "testimonials": {
      const d = section.data;
      const quotes = d.items
        .filter((item) => item.quote.trim())
        .map(
          (item) => `
        <blockquote class="card quote-card">
          <p>“${escapeHtml(item.quote)}”</p>
          <footer>
            <strong>${escapeHtml(item.author)}</strong>
            ${item.role.trim() ? `<span>${escapeHtml(item.role)}</span>` : ""}
          </footer>
        </blockquote>`,
        )
        .join("");
      return `
  <section id="testimonials" class="section section-alt">
    <div class="container">
      <div class="section-head">
        <h2>${escapeHtml(d.heading)}</h2>
      </div>
      <div class="grid grid-2">${quotes}</div>
    </div>
  </section>`;
    }

    case "faq": {
      const d = section.data;
      const rows = d.items
        .filter((item) => item.question.trim())
        .map(
          (item) => `
        <details class="faq-item">
          <summary>${escapeHtml(item.question)}</summary>
          <p>${escapeHtml(item.answer)}</p>
        </details>`,
        )
        .join("");
      return `
  <section id="faq" class="section">
    <div class="container container-narrow">
      <div class="section-head">
        <h2>${escapeHtml(d.heading)}</h2>
        ${d.subheading.trim() ? `<p>${escapeHtml(d.subheading)}</p>` : ""}
      </div>
      <div class="faq-list">${rows}</div>
    </div>
  </section>`;
    }

    case "cta": {
      const d = section.data;
      return `
  <section class="section">
    <div class="container">
      <div class="cta-band">
        <div>
          <h2>${escapeHtml(d.heading)}</h2>
          ${d.subheading.trim() ? `<p>${escapeHtml(d.subheading)}</p>` : ""}
        </div>
        <div class="actions">
          ${d.primaryLabel.trim() ? `<a class="btn btn-primary" href="${safeHref(d.primaryHref)}">${escapeHtml(d.primaryLabel)}</a>` : ""}
          ${d.secondaryLabel.trim() ? `<a class="btn btn-secondary" href="${safeHref(d.secondaryHref)}">${escapeHtml(d.secondaryLabel)}</a>` : ""}
        </div>
      </div>
    </div>
  </section>`;
    }

    case "contact": {
      const d = section.data;
      return `
  <section id="contact" class="section section-alt">
    <div class="container container-narrow">
      <div class="section-head">
        <h2>${escapeHtml(d.heading)}</h2>
        ${d.subheading.trim() ? `<p>${escapeHtml(d.subheading)}</p>` : ""}
        ${d.email.trim() ? `<p class="contact-email">Direct email: <a href="mailto:${escapeHtml(d.email.trim())}">${escapeHtml(d.email.trim())}</a></p>` : ""}
      </div>
      <form class="contact-form" onsubmit="handleContactSubmit(event)">
        <div class="form-row">
          <label>Name<input type="text" name="name" placeholder="Your name" required /></label>
          <label>Email<input type="email" name="email" placeholder="you@example.com" required /></label>
        </div>
        <label>Message<textarea name="message" rows="4" placeholder="How can we help?" required></textarea></label>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">${escapeHtml(d.buttonLabel || "Send message")}</button>
          <span class="form-note" role="status" aria-live="polite"></span>
        </div>
      </form>
    </div>
  </section>`;
    }

    case "footer": {
      const d = section.data;
      const links = d.links
        .filter((l) => l.label.trim())
        .map((l) => `<a href="${safeHref(l.href)}">${escapeHtml(l.label)}</a>`)
        .join("");
      return `
  <footer class="site-footer">
    <div class="container footer-inner">
      <div>
        <div class="brand">${escapeHtml(d.brand || "Brand")}</div>
        ${d.tagline.trim() ? `<p class="footer-tagline">${escapeHtml(d.tagline)}</p>` : ""}
      </div>
      <nav class="footer-links" aria-label="Footer navigation">${links}</nav>
    </div>
    <div class="container footer-copy">${escapeHtml(d.copyright)}</div>
  </footer>`;
    }
  }
}

export function generateWebsiteHtml(project: WebsiteProject): string {
  const accent = safeColor(project.theme.accent);
  const onAccent = contrastOnHex(accent);
  const dark = project.theme.mode === "dark";
  const fonts = fontStack(project.theme.font);
  const radius = radiusValue(project.theme.radius);

  const bg = dark ? "#0b0d12" : "#ffffff";
  const bgAlt = dark ? "#12151d" : "#f8fafc";
  const surface = dark ? "#161a24" : "#ffffff";
  const ink = dark ? "#f8fafc" : "#0f172a";
  const muted = dark ? "#94a3b8" : "#475569";
  const line = dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.1)";

  const bodyHtml = project.sections.map(renderSectionHtml).filter(Boolean).join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(project.meta.title || project.meta.brand || "My Website")}</title>
  <meta name="description" content="${escapeHtml(project.meta.description || "")}" />
  <style>
    :root {
      --bg: ${bg};
      --bg-alt: ${bgAlt};
      --surface: ${surface};
      --ink: ${ink};
      --muted: ${muted};
      --line: ${line};
      --accent: ${accent};
      --on-accent: ${onAccent};
      --radius: ${radius};
      --font-heading: ${fonts.heading};
      --font-body: ${fonts.body};
    }
    *, *::before, *::after { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--font-body);
      font-size: 16px;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    h1, h2, h3 {
      font-family: var(--font-heading);
      line-height: 1.15;
      letter-spacing: -0.025em;
      margin: 0;
    }
    p { margin: 0; color: var(--muted); }
    a { color: inherit; text-decoration: none; }
    .container { width: min(1120px, 100% - 2.5rem); margin-inline: auto; }
    .container-narrow { width: min(720px, 100% - 2.5rem); margin-inline: auto; }
    .section { padding: clamp(3.25rem, 6vw, 5.5rem) 0; }
    .section-alt { background: var(--bg-alt); border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
    .section-head { margin-bottom: 2.25rem; display: flex; flex-direction: column; gap: 0.65rem; max-width: 640px; }
    .section-head h2 { font-size: clamp(1.6rem, 3vw, 2.3rem); }
    .site-header { background: var(--bg); border-bottom: 1px solid var(--line); }
    .site-header.is-sticky { position: sticky; top: 0; z-index: 40; backdrop-filter: blur(10px); }
    .nav-inner { display: flex; align-items: center; justify-content: space-between; min-height: 68px; gap: 1rem; }
    .brand { font-family: var(--font-heading); font-weight: 700; font-size: 1.05rem; letter-spacing: -0.02em; }
    .nav-links { display: flex; align-items: center; gap: 1.5rem; font-size: 0.92rem; color: var(--muted); }
    .nav-links a:hover { color: var(--ink); }
    .nav-toggle { display: none; width: 40px; height: 40px; border: 1px solid var(--line); border-radius: var(--radius); background: transparent; color: var(--ink); cursor: pointer; flex-direction: column; align-items: center; justify-content: center; gap: 5px; }
    .nav-toggle span { width: 18px; height: 1.8px; background: currentColor; border-radius: 2px; }
    .mobile-drawer { display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem 1.25rem 1.25rem; border-top: 1px solid var(--line); background: var(--bg); }
    .mobile-drawer[hidden] { display: none; }
    .mobile-drawer a { padding: 0.35rem 0; font-size: 0.95rem; }
    .hero { padding: clamp(4rem, 9vw, 7rem) 0; }
    .hero-inner { display: flex; flex-direction: column; gap: 1.25rem; max-width: 780px; }
    .hero-center .hero-inner { align-items: center; text-align: center; margin-inline: auto; }
    .kicker { font-size: 0.88rem; font-weight: 600; color: var(--accent); letter-spacing: 0.01em; }
    .hero h1 { font-size: clamp(2.15rem, 5vw, 3.6rem); text-wrap: balance; }
    .lead { font-size: clamp(1.05rem, 2vw, 1.25rem); max-width: 62ch; }
    .actions { display: flex; flex-wrap: wrap; gap: 0.75rem; padding-top: 0.5rem; }
    .actions-center { justify-content: center; }
    .btn { display: inline-flex; align-items: center; justify-content: center; padding: 0.72rem 1.3rem; border-radius: var(--radius); font-weight: 600; font-size: 0.95rem; border: 1px solid transparent; cursor: pointer; transition: opacity 0.15s ease, transform 0.15s ease; }
    .btn:hover { opacity: 0.9; }
    .btn-sm { padding: 0.45rem 0.95rem; font-size: 0.86rem; }
    .btn-full { width: 100%; }
    .btn-primary { background: var(--accent); color: var(--on-accent); }
    .btn-secondary { background: var(--surface); color: var(--ink); border-color: var(--line); }
    .grid { display: grid; gap: 1.25rem; }
    .grid-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .grid-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 1.5rem; display: flex; flex-direction: column; gap: 0.65rem; }
    .card h3 { font-size: 1.1rem; }
    .card p { font-size: 0.95rem; }
    .stats-title { font-size: 1.1rem; color: var(--muted); font-weight: 500; margin-bottom: 1.5rem; }
    .stats-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1.5rem; }
    .stat { display: flex; flex-direction: column; gap: 0.25rem; }
    .stat strong { font-family: var(--font-heading); font-size: clamp(1.75rem, 3vw, 2.35rem); font-variant-numeric: tabular-nums; }
    .stat span { font-size: 0.9rem; color: var(--muted); }
    .price-card.is-featured { border-color: var(--accent); box-shadow: 0 12px 32px -18px var(--accent); }
    .price-row { display: flex; align-items: baseline; gap: 0.25rem; margin-top: 0.25rem; }
    .price-row strong { font-family: var(--font-heading); font-size: 2rem; font-variant-numeric: tabular-nums; }
    .price-row span { font-size: 0.9rem; color: var(--muted); }
    .price-list { margin: 0.5rem 0 1rem; padding-left: 1.2rem; display: flex; flex-direction: column; gap: 0.4rem; color: var(--muted); font-size: 0.92rem; flex: 1; }
    .quote-card { margin: 0; justify-content: space-between; gap: 1.25rem; }
    .quote-card p { color: var(--ink); font-size: 1.02rem; }
    .quote-card footer { display: flex; flex-direction: column; font-size: 0.88rem; }
    .quote-card footer span { color: var(--muted); }
    .faq-list { display: flex; flex-direction: column; border-top: 1px solid var(--line); }
    .faq-item { border-bottom: 1px solid var(--line); padding: 1.1rem 0; }
    .faq-item summary { cursor: pointer; font-weight: 600; list-style: none; display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
    .faq-item summary::-webkit-details-marker { display: none; }
    .faq-item summary::after { content: "+"; font-size: 1.25rem; color: var(--muted); font-weight: 400; }
    .faq-item[open] summary::after { content: "−"; }
    .faq-item p { padding-top: 0.65rem; font-size: 0.95rem; }
    .cta-band { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1.5rem; padding: clamp(1.75rem, 4vw, 3rem); border-radius: var(--radius); border: 1px solid var(--line); background: var(--bg-alt); }
    .cta-band h2 { font-size: clamp(1.45rem, 3vw, 2rem); margin-bottom: 0.4rem; }
    .contact-email a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
    .contact-form { display: flex; flex-direction: column; gap: 1rem; }
    .form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
    .contact-form label { display: flex; flex-direction: column; gap: 0.35rem; font-size: 0.88rem; font-weight: 500; }
    .contact-form input, .contact-form textarea { width: 100%; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); color: var(--ink); padding: 0.68rem 0.85rem; font: inherit; }
    .contact-form input:focus, .contact-form textarea:focus { outline: 2px solid var(--accent); outline-offset: 1px; border-color: transparent; }
    .form-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.9rem; }
    .form-note { font-size: 0.88rem; color: var(--accent); }
    .site-footer { border-top: 1px solid var(--line); padding: 2.5rem 0 2rem; background: var(--bg); }
    .footer-inner { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1.5rem; }
    .footer-tagline { font-size: 0.9rem; margin-top: 0.35rem; }
    .footer-links { display: flex; flex-wrap: wrap; gap: 1.25rem; font-size: 0.9rem; color: var(--muted); }
    .footer-links a:hover { color: var(--ink); }
    .footer-copy { margin-top: 2rem; padding-top: 1.25rem; border-top: 1px solid var(--line); font-size: 0.82rem; color: var(--muted); }
    @media (max-width: 900px) {
      .grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 680px) {
      .nav-links { display: none; }
      .nav-toggle { display: flex; }
      .grid-2, .grid-3, .form-row { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
${bodyHtml}
  <script>
    function toggleMobileNav(btn) {
      var drawer = btn.closest('header').querySelector('.mobile-drawer');
      if (!drawer) return;
      var open = !drawer.hasAttribute('hidden');
      if (open) { drawer.setAttribute('hidden', ''); btn.setAttribute('aria-expanded', 'false'); }
      else { drawer.removeAttribute('hidden'); btn.setAttribute('aria-expanded', 'true'); }
    }
    function handleContactSubmit(event) {
      event.preventDefault();
      var note = event.target.querySelector('.form-note');
      if (note) note.textContent = 'Demo form — connect your form endpoint (Formspree, Resend, or API) before publishing.';
    }
  </script>
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/*  Sanitizer for AI-Generated WebsiteProject JSON                     */
/* ------------------------------------------------------------------ */

const VALID_SECTION_TYPES = new Set<SectionType>([
  "navbar",
  "hero",
  "features",
  "stats",
  "pricing",
  "testimonials",
  "faq",
  "cta",
  "contact",
  "footer",
]);

function asStr(v: unknown, fallback = "", maxLen = 400): string {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, maxLen) : fallback;
}

function asObj(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function sanitizeLinks(raw: unknown, fallback: NavLinkItem[]): NavLinkItem[] {
  const list = asArr(raw)
    .map((item) => {
      const o = asObj(item);
      const label = asStr(o.label, "", 40);
      if (!label) return null;
      return { label, href: asStr(o.href, "#", 200) };
    })
    .filter((item): item is NavLinkItem => item !== null)
    .slice(0, 8);
  return list.length > 0 ? list : fallback;
}

export function sanitizeWebsiteProject(raw: unknown): WebsiteProject | null {
  const root = asObj(raw);
  const metaRaw = asObj(root.meta);
  const themeRaw = asObj(root.theme);
  const rawSections = asArr(root.sections);

  if (rawSections.length === 0) return null;

  const brand = asStr(metaRaw.brand, "My Website", 80);
  const meta: SiteMeta = {
    brand,
    title: asStr(metaRaw.title, `${brand} — Official Website`, 120),
    description: asStr(metaRaw.description, "", 240),
  };

  const mode: ThemeMode = themeRaw.mode === "dark" ? "dark" : "light";
  const font: FontPairing =
    themeRaw.font === "serif" || themeRaw.font === "geometric" ? themeRaw.font : "sans";
  const radius: RadiusStyle =
    themeRaw.radius === "sharp" || themeRaw.radius === "soft" ? themeRaw.radius : "rounded";
  const accent = safeColor(asStr(themeRaw.accent, "#dc2626", 16));
  const theme: SiteTheme = { mode, accent, font, radius };

  const sections: SiteSection[] = [];
  for (const entry of rawSections.slice(0, 14)) {
    const obj = asObj(entry);
    const type = obj.type as SectionType;
    if (!VALID_SECTION_TYPES.has(type)) continue;
    const d = asObj(obj.data);
    const id = nextSectionId(type);

    switch (type) {
      case "navbar": {
        const def = createDefaultSection("navbar").data;
        sections.push({
          id,
          type,
          data: {
            brand: asStr(d.brand, brand, 80),
            links: sanitizeLinks(d.links, def.links),
            ctaLabel: asStr(d.ctaLabel, def.ctaLabel, 40),
            ctaHref: asStr(d.ctaHref, "#contact", 200),
            sticky: d.sticky !== false,
          },
        });
        break;
      }
      case "hero": {
        const def = createDefaultSection("hero").data;
        sections.push({
          id,
          type,
          data: {
            kicker: asStr(d.kicker, "", 80),
            headline: asStr(d.headline, def.headline, 180),
            subheadline: asStr(d.subheadline, def.subheadline, 360),
            primaryLabel: asStr(d.primaryLabel, def.primaryLabel, 40),
            primaryHref: asStr(d.primaryHref, "#contact", 200),
            secondaryLabel: asStr(d.secondaryLabel, "", 40),
            secondaryHref: asStr(d.secondaryHref, "#features", 200),
            align: d.align === "left" ? "left" : "center",
          },
        });
        break;
      }
      case "features": {
        const def = createDefaultSection("features").data;
        const items = asArr(d.items)
          .map((item) => {
            const o = asObj(item);
            const title = asStr(o.title, "", 80);
            const description = asStr(o.description, "", 280);
            return title || description ? { title, description } : null;
          })
          .filter((item): item is FeatureItem => item !== null)
          .slice(0, 8);
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 120),
            subheading: asStr(d.subheading, "", 260),
            columns: Number(d.columns) === 2 ? 2 : 3,
            items: items.length > 0 ? items : def.items,
          },
        });
        break;
      }
      case "stats": {
        const def = createDefaultSection("stats").data;
        const items = asArr(d.items)
          .map((item) => {
            const o = asObj(item);
            const value = asStr(o.value, "", 32);
            const label = asStr(o.label, "", 60);
            return value || label ? { value, label } : null;
          })
          .filter((item): item is StatItem => item !== null)
          .slice(0, 6);
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 120),
            items: items.length > 0 ? items : def.items,
          },
        });
        break;
      }
      case "pricing": {
        const def = createDefaultSection("pricing").data;
        const tiers = asArr(d.tiers)
          .map((item) => {
            const o = asObj(item);
            const name = asStr(o.name, "", 50);
            if (!name) return null;
            const rawFeatures = Array.isArray(o.features)
              ? o.features.filter((f): f is string => typeof f === "string").join("\n")
              : asStr(o.features, "", 600);
            return {
              name,
              price: asStr(o.price, "$0", 24),
              period: asStr(o.period, "/month", 24),
              description: asStr(o.description, "", 180),
              features: rawFeatures,
              ctaLabel: asStr(o.ctaLabel, "Get started", 40),
              ctaHref: asStr(o.ctaHref, "#contact", 200),
              highlighted: Boolean(o.highlighted),
            };
          })
          .filter((item): item is PricingTier => item !== null)
          .slice(0, 4);
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 120),
            subheading: asStr(d.subheading, "", 240),
            tiers: tiers.length > 0 ? tiers : def.tiers,
          },
        });
        break;
      }
      case "testimonials": {
        const def = createDefaultSection("testimonials").data;
        const items = asArr(d.items)
          .map((item) => {
            const o = asObj(item);
            const quote = asStr(o.quote, "", 320);
            if (!quote) return null;
            return {
              quote,
              author: asStr(o.author, "Customer", 60),
              role: asStr(o.role, "", 80),
            };
          })
          .filter((item): item is TestimonialItem => item !== null)
          .slice(0, 6);
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 120),
            items: items.length > 0 ? items : def.items,
          },
        });
        break;
      }
      case "faq": {
        const def = createDefaultSection("faq").data;
        const items = asArr(d.items)
          .map((item) => {
            const o = asObj(item);
            const question = asStr(o.question, "", 160);
            const answer = asStr(o.answer, "", 420);
            return question && answer ? { question, answer } : null;
          })
          .filter((item): item is FaqItem => item !== null)
          .slice(0, 8);
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 120),
            subheading: asStr(d.subheading, "", 220),
            items: items.length > 0 ? items : def.items,
          },
        });
        break;
      }
      case "cta": {
        const def = createDefaultSection("cta").data;
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 140),
            subheading: asStr(d.subheading, "", 260),
            primaryLabel: asStr(d.primaryLabel, def.primaryLabel, 40),
            primaryHref: asStr(d.primaryHref, "#contact", 200),
            secondaryLabel: asStr(d.secondaryLabel, "", 40),
            secondaryHref: asStr(d.secondaryHref, "#pricing", 200),
          },
        });
        break;
      }
      case "contact": {
        const def = createDefaultSection("contact").data;
        sections.push({
          id,
          type,
          data: {
            heading: asStr(d.heading, def.heading, 120),
            subheading: asStr(d.subheading, "", 260),
            email: asStr(d.email, def.email, 120),
            buttonLabel: asStr(d.buttonLabel, def.buttonLabel, 40),
          },
        });
        break;
      }
      case "footer": {
        const def = createDefaultSection("footer").data;
        sections.push({
          id,
          type,
          data: {
            brand: asStr(d.brand, brand, 80),
            tagline: asStr(d.tagline, "", 160),
            links: sanitizeLinks(d.links, def.links),
            copyright: asStr(d.copyright, `© 2026 ${brand}. All rights reserved.`, 140),
          },
        });
        break;
      }
    }
  }

  if (sections.length === 0) return null;
  return { meta, theme, sections };
}
