/**
 * Site-wide configuration. Everything that is deployment-specific lives here so
 * there is exactly one place to change a URL, a name, or a social handle.
 */

function requiredUrl(value: string | undefined, fallback: string): string {
  if (value) {
    try {
      return new URL(value).origin;
    } catch {
      // Ignore a malformed override rather than crashing the whole app.
    }
  }
  return fallback;
}

/**
 * Canonical origin, used for metadata, sitemap, robots and share links.
 *
 * The fallback is the real deployment. It matters: Next.js resolves a relative
 * metadataBase against this, so a wrong value puts canonical tags, the sitemap
 * and Open Graph URLs on a domain the site is not served from — which search
 * engines then index in preference to the real one.
 */
export const SITE_URL = requiredUrl(
  process.env.NEXT_PUBLIC_SITE_URL,
  "https://120tools.netlify.app",
);

export const SITE = {
  name: "Balu Tools",
  /** App provider shown on About, Privacy, Terms, Sign-in, and Footer. */
  provider: process.env.NEXT_PUBLIC_APP_PROVIDER ?? "Balu Tools",
  /** Clear, concise statement of what this app does and why it exists. */
  purpose:
    "Balu Tools provides fast, privacy-first browser utilities for images, PDFs, video, audio, text, developer workflows, and AI tasks — with optional Google Workspace integration to help users browse Drive files, manage Gmail, schedule Calendar events, and save drafts directly inside their own Google account.",
  tagline: "Simple tools. Powerful results.",
  /** Used in the footer, hero and structured data. */
  pitch: "Everything you need. One simple toolbox.",
  description:
    "Fast, private, browser-based tools for images, PDFs, video, audio, text, AI and developers. No sign-up required.",
  url: SITE_URL,
  locale: "en",
  /** Shown in the footer. */
  copyrightYear: new Date().getFullYear(),
  contactEmail:
    process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "steveharringtone999@gmail.com",
  /** Placeholders are intentional — replace with real profiles before launch. */
  social: {
    github: process.env.NEXT_PUBLIC_SOCIAL_GITHUB ?? "https://github.com/balu-tools",
    youtube: process.env.NEXT_PUBLIC_SOCIAL_YOUTUBE ?? "https://youtube.com/@balutools",
    instagram: process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM ?? "https://instagram.com/balutools",
    x: process.env.NEXT_PUBLIC_SOCIAL_X ?? "https://x.com/balutools",
  },
  /** Max byte ceiling shown in the dropzones of local file tools. */
  limits: {
    image: 50 * 1024 * 1024,
    pdf: 100 * 1024 * 1024,
    video: 500 * 1024 * 1024,
    audio: 100 * 1024 * 1024,
    text: 10 * 1024 * 1024,
  },
} as const;

/** Absolute URL helper for canonical tags, OG images and share links. */
export function absoluteUrl(path = "/"): string {
  return new URL(path, SITE_URL).toString();
}
