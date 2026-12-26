import type { Metadata } from "next";
import Link from "next/link";
import { PageShell, Prose, Callout, PageCta } from "@/components/layout/PageShell";
import { PLATFORM_STATS, TOOL_COUNT } from "@/lib/tools/registry";
import { SITE } from "@/lib/site";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: clampDescription(
    "How Balu Tools handles your data: local browser processing, temporary server uploads, no file storage, and the small amount of data we do keep.",
  ),
  alternates: { canonical: "/privacy" },
};

const LAST_UPDATED = "2026-12-22";

export default function PrivacyPage() {
  return (
    <PageShell
      title="Privacy policy"
      description="What happens to your files, what we store, and what we don't."
      eyebrow="Legal"
    >
      <Prose>
        <p className="text-[13px] text-[var(--text-ink-dim)]">Last updated: {LAST_UPDATED}</p>

        <Callout tone="info" title="App provider & purpose">
          <p>
            <strong>App provider:</strong> {SITE.provider} ({SITE.url.replace(/^https?:\/\//, "")}) ·{" "}
            <a href={`mailto:${SITE.contactEmail}`} className="underline underline-offset-2">
              {SITE.contactEmail}
            </a>
          </p>
          <p className="mt-1.5">
            <strong>App purpose:</strong> {SITE.purpose}
          </p>
        </Callout>

        <h2>The short version</h2>
        <ul>
          <li>
            <strong>{PLATFORM_STATS.browserBased} of our {TOOL_COUNT} tools never send your file
            anywhere.</strong> They run in your browser tab. This is not a marketing line — those
            tools have no upload code path at all.
          </li>
          <li>
            <strong>We do not store your files.</strong> Not the uploads, not the output, not a
            copy for &ldquo;convenience&rdquo;. There is no file database to breach.
          </li>
          <li>
            <strong>Your preferences live in your browser.</strong> Favourites, recently used tools,
            history and settings are in localStorage on your device.
          </li>
          <li>
            <strong>We do not sell your personal data or files.</strong> Free-tier pages may display
            clearly labeled Google AdSense ads when enabled by the deployment operator; active Pro
            and Business plans are ad-free.
          </li>
        </ul>

        <h2>Where your files actually go</h2>
        <p>
          Every tool declares a <strong>processing mode</strong>, and that declaration is displayed
          on the tool page and in the site footer. There are three:
        </p>

        <h3>1. Processed locally in your browser</h3>
        <p>
          The file is read with the browser&apos;s own APIs — <code>FileReader</code>,{" "}
          <code>createImageBitmap</code>, <code>AudioContext</code>, <code>crypto.subtle</code> — and
          the result is handed back to you as a download. It is never transmitted. Closing or
          refreshing the tab discards it.
        </p>

        <h3>2. Temporarily uploaded for processing</h3>
        <p>
          A few operations genuinely cannot run in a browser. These tools send the file to our
          processing API, do the work, stream the result back, and{" "}
          <strong>delete the temporary copy as soon as the request completes</strong> — including
          on the error path. Files are stored in a temporary location that is never served publicly
          and expires on a short timer as a second line of defence.
        </p>
        <Callout tone="warning" title="This mode means the file leaves your device">
          We are telling you this plainly because &ldquo;runs in your browser&rdquo; is a meaningful
          privacy property and we will not blur it. If a tool on this site says &ldquo;temporarily
          uploaded&rdquo;, your file is on our server for the duration of the request.
        </Callout>

        <h3>3. Sent to the AI provider</h3>
        <p>
          The AI tools forward your prompt to whichever model provider the operator of this
          deployment has configured. Your text or image goes to that provider, under their terms,
          for the length of the request. We do not store prompts, we do not use them for training,
          and we do not log their contents. API credentials are read on the server and are never
          sent to a browser.
        </p>

        <h2>What we store on your device</h2>
        <p>
          Balu Tools uses <code>localStorage</code> for the following. It never leaves your browser
          and is never sent to us:
        </p>
        <ul>
          <li>
            <strong>Favourites</strong> — the ids of tools you saved, with a timestamp.
          </li>
          <li>
            <strong>Recently used</strong> — the last 20 tools you opened, with timestamps and open
            counts.
          </li>
          <li>
            <strong>Processing history</strong> — up to 100 records containing the tool, the file{" "}
            <em>name</em>, the file count, input and output byte sizes, the outcome and the
            timestamp. <strong>Never the file contents</strong>, and never the text you typed into a
            text tool.
          </li>
          <li>
            <strong>Usage counters</strong> — how many times you opened each tool, used to rank
            your own &ldquo;trending&rdquo; list.
          </li>
          <li>
            <strong>Preferences</strong> — theme, notification settings.
          </li>
        </ul>
        <p>
          You can delete all of it at any time from{" "}
          <Link href="/dashboard">Dashboard → Settings</Link>, or by clearing site data in your browser.
        </p>

        <h2>What we collect server-side</h2>
        <p>
          Our hosting provider keeps short-lived request logs containing an IP address, timestamp,
          requested route, and status code for reliability and abuse prevention.
        </p>

        <h2>Optional Google Sign-In &amp; cloud sync</h2>
        <p>
          You can use Balu Tools without signing in. If you choose to sign in with Google, we store
          your basic profile (name, email, photo), synced favourites, AI usage counts, and any
          rewarded-ad AI credits in Firebase Firestore so your preferences follow you across
          devices. Google Drive, Gmail, Calendar, and Docs access is only requested if you
          explicitly choose to connect those features — solely to browse/save files, read or send
          mail, manage calendar events, and export Docs at your direction.
        </p>
        <p>
          Balu Tools&apos; use and transfer of information received from Google APIs adheres to the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-500 underline underline-offset-2"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>

        <h2>Analytics</h2>
        <p>
          Anonymous aggregated usage counters are{" "}
          <strong>off unless the operator of this deployment explicitly enables them</strong>. When
          enabled, we receive a single object mapping tool id to open count, with no identifiers,
          no file names, no input content and no cookies. If you would rather send nothing, leave
          the toggle off in{" "}
          <Link href="/dashboard">Dashboard → Settings</Link> — and note that a default installation
          sends nothing regardless.
        </p>

        <h2>Cookies</h2>
        <p>
          Balu Tools itself stores preferences in <code>localStorage</code> rather than setting
          first-party advertising cookies. When Google AdSense is enabled on this deployment, Google
          and its partners may use cookies or local identifiers to serve and measure ads — you can
          manage or opt out of personalized ads at{" "}
          <a
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-500 underline underline-offset-2"
          >
            Google Ads Settings
          </a>
          .
        </p>

        <h2>Third parties</h2>
        <ul>
          <li>
            <strong>Your hosting provider</strong> — serves the site and its static assets, and
            necessarily sees the requests.
          </li>
          <li>
            <strong>Your AI provider</strong> — receives AI tool input, as described above. Which
            provider is in use is named on each AI tool page.
          </li>
          <li>
            <strong>Payment provider</strong> — only if you subscribe. Handled entirely by the
            provider&apos;s hosted checkout; card details never touch our servers.
          </li>
          <li>
            <strong>Google AdSense &amp; rewarded ads</strong> — displays clearly labeled ads on
            free-tier pages and optional rewarded ads that grant bonus AI credits. Google may use
            cookies as described in{" "}
            <a
              href="https://policies.google.com/technologies/ads"
              target="_blank"
              rel="noopener noreferrer"
              className="text-brand-500 underline underline-offset-2"
            >
              Google&apos;s advertising policy
            </a>
            .
          </li>
        </ul>
        <p>
          We do not use social pixels, session-replay tools, or browser fingerprinting.
        </p>

        <h2>Children</h2>
        <p>
          Balu Tools is a general-audience utility site and collects no personal information from
          anyone, of any age.
        </p>

        <h2>Your rights &amp; contact</h2>
        <p>
          You can clear local browser data anytime from{" "}
          <Link href="/dashboard">Dashboard → Settings</Link>. To request access to or deletion of
          synced account data, contact us via our <Link href="/contact">contact page</Link> or
          email{" "}
          <a href={`mailto:${SITE.contactEmail}`} className="font-mono text-[13px] underline underline-offset-2">
            {SITE.contactEmail}
          </a>
          . We respond within 30 days.
        </p>

        <h2>Changes</h2>
        <p>
          If this policy changes materially we will update the date at the top of this page. We
          will not retroactively weaken a commitment made in a previous version.
        </p>
      </Prose>

      <PageCta title="Questions about privacy?" body="Send us a message and we will answer plainly." />
    </PageShell>
  );
}
