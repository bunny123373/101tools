"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { cn } from "@/lib/utils/cn";

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function safeDisplayHost(url: string): string {
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).host;
  } catch {
    return url || "example.com";
  }
}

export default function MetaTagsGeneratorWorkspace() {
  const [title, setTitle] = React.useState("Balu Tools — Fast, Private Browser Utilities");
  const [description, setDescription] = React.useState(
    "Edit PDFs, compress images, convert audio and video, and build with AI right in your browser.",
  );
  const [canonicalUrl, setCanonicalUrl] = React.useState("https://example.com/");
  const [siteName, setSiteName] = React.useState("Balu Tools");
  const [keywords, setKeywords] = React.useState("pdf tools, image compressor, audio converter");
  const [author, setAuthor] = React.useState("");
  const [ogImage, setOgImage] = React.useState("https://example.com/og-image.png");
  const [ogType, setOgType] = React.useState("website");
  const [twitterCard, setTwitterCard] = React.useState("summary_large_image");
  const [twitterHandle, setTwitterHandle] = React.useState("");
  const [themeColor, setThemeColor] = React.useState("#ef4444");
  const [robotsIndex, setRobotsIndex] = React.useState(true);
  const [robotsFollow, setRobotsFollow] = React.useState(true);
  const [includeViewport, setIncludeViewport] = React.useState(true);

  const generatedHtml = React.useMemo(() => {
    const lines: string[] = [];
    if (includeViewport) {
      lines.push('<meta charset="UTF-8" />');
      lines.push('<meta name="viewport" content="width=device-width, initial-scale=1.0" />');
    }
    if (title.trim()) lines.push(`<title>${escapeAttr(title.trim())}</title>`);
    if (description.trim()) {
      lines.push(`<meta name="description" content="${escapeAttr(description.trim())}" />`);
    }
    if (keywords.trim()) {
      lines.push(`<meta name="keywords" content="${escapeAttr(keywords.trim())}" />`);
    }
    if (author.trim()) {
      lines.push(`<meta name="author" content="${escapeAttr(author.trim())}" />`);
    }
    lines.push(
      `<meta name="robots" content="${robotsIndex ? "index" : "noindex"}, ${robotsFollow ? "follow" : "nofollow"}" />`,
    );
    if (themeColor.trim()) {
      lines.push(`<meta name="theme-color" content="${escapeAttr(themeColor.trim())}" />`);
    }
    if (canonicalUrl.trim()) {
      lines.push(`<link rel="canonical" href="${escapeAttr(canonicalUrl.trim())}" />`);
    }

    lines.push("");
    lines.push("<!-- Open Graph / Social -->");
    lines.push(`<meta property="og:type" content="${escapeAttr(ogType)}" />`);
    if (siteName.trim()) {
      lines.push(`<meta property="og:site_name" content="${escapeAttr(siteName.trim())}" />`);
    }
    if (title.trim()) lines.push(`<meta property="og:title" content="${escapeAttr(title.trim())}" />`);
    if (description.trim()) {
      lines.push(`<meta property="og:description" content="${escapeAttr(description.trim())}" />`);
    }
    if (canonicalUrl.trim()) {
      lines.push(`<meta property="og:url" content="${escapeAttr(canonicalUrl.trim())}" />`);
    }
    if (ogImage.trim()) {
      lines.push(`<meta property="og:image" content="${escapeAttr(ogImage.trim())}" />`);
    }

    lines.push("");
    lines.push("<!-- Twitter / X -->");
    lines.push(`<meta name="twitter:card" content="${escapeAttr(twitterCard)}" />`);
    if (twitterHandle.trim()) {
      const handle = twitterHandle.trim().startsWith("@")
        ? twitterHandle.trim()
        : `@${twitterHandle.trim()}`;
      lines.push(`<meta name="twitter:site" content="${escapeAttr(handle)}" />`);
    }
    if (title.trim()) lines.push(`<meta name="twitter:title" content="${escapeAttr(title.trim())}" />`);
    if (description.trim()) {
      lines.push(`<meta name="twitter:description" content="${escapeAttr(description.trim())}" />`);
    }
    if (ogImage.trim()) {
      lines.push(`<meta name="twitter:image" content="${escapeAttr(ogImage.trim())}" />`);
    }

    return lines.join("\n");
  }, [
    author,
    canonicalUrl,
    description,
    includeViewport,
    keywords,
    ogImage,
    ogType,
    robotsFollow,
    robotsIndex,
    siteName,
    themeColor,
    title,
    twitterCard,
    twitterHandle,
  ]);

  const titleLen = title.trim().length;
  const descLen = description.trim().length;

  const resetAll = () => {
    setTitle("");
    setDescription("");
    setCanonicalUrl("");
    setSiteName("");
    setKeywords("");
    setAuthor("");
    setOgImage("");
    setTwitterHandle("");
    setRobotsIndex(true);
    setRobotsFollow(true);
    setIncludeViewport(true);
  };

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        <div className="grid gap-5 lg:grid-cols-2">
          <div className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">Page & SEO metadata</h2>
              <Button type="button" variant="ghost" size="sm" onClick={resetAll}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Clear
              </Button>
            </div>

            <Field
              label="Page title"
              action={
                <span
                  className={cn(
                    "font-mono text-[11px] tabular-nums",
                    titleLen > 60 ? "text-amber-500" : "text-[var(--text-muted)]",
                  )}
                >
                  {titleLen} / 60
                </span>
              }
            >
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Your page title"
                />
              )}
            </Field>

            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-line)]">
              <div
                className={cn(
                  "h-full transition-all",
                  titleLen > 60 ? "bg-amber-500" : "bg-emerald-500",
                )}
                style={{ width: `${Math.min(100, (titleLen / 60) * 100)}%` }}
              />
            </div>

            <Field
              label="Meta description"
              action={
                <span
                  className={cn(
                    "font-mono text-[11px] tabular-nums",
                    descLen > 160 ? "text-amber-500" : "text-[var(--text-muted)]",
                  )}
                >
                  {descLen} / 160
                </span>
              }
            >
              {({ id, describedBy }) => (
                <Textarea
                  id={id}
                  aria-describedby={describedBy}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Summarize the page in 1–2 concise sentences"
                  className="text-base sm:text-[15px]"
                />
              )}
            </Field>

            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-line)]">
              <div
                className={cn(
                  "h-full transition-all",
                  descLen > 160 ? "bg-amber-500" : "bg-emerald-500",
                )}
                style={{ width: `${Math.min(100, (descLen / 160) * 100)}%` }}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Canonical URL">
                {({ id }) => (
                  <Input
                    id={id}
                    value={canonicalUrl}
                    onChange={(e) => setCanonicalUrl(e.target.value)}
                    placeholder="https://example.com/page"
                  />
                )}
              </Field>
              <Field label="Site name">
                {({ id }) => (
                  <Input
                    id={id}
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    placeholder="Acme Corp"
                  />
                )}
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Open Graph image URL">
                {({ id }) => (
                  <Input
                    id={id}
                    value={ogImage}
                    onChange={(e) => setOgImage(e.target.value)}
                    placeholder="https://example.com/og.png"
                  />
                )}
              </Field>
              <Field label="Theme color">
                {({ id }) => (
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(themeColor) ? themeColor : "#ef4444"}
                      onChange={(e) => setThemeColor(e.target.value)}
                      className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-1"
                      aria-label="Theme color picker"
                    />
                    <Input id={id} value={themeColor} onChange={(e) => setThemeColor(e.target.value)} />
                  </div>
                )}
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="OG type">
                {({ id }) => (
                  <Select id={id} value={ogType} onChange={(e) => setOgType(e.target.value)}>
                    <option value="website">website</option>
                    <option value="article">article</option>
                    <option value="product">product</option>
                    <option value="profile">profile</option>
                  </Select>
                )}
              </Field>
              <Field label="Twitter card">
                {({ id }) => (
                  <Select id={id} value={twitterCard} onChange={(e) => setTwitterCard(e.target.value)}>
                    <option value="summary_large_image">Large image</option>
                    <option value="summary">Summary</option>
                  </Select>
                )}
              </Field>
              <Field label="X / Twitter handle">
                {({ id }) => (
                  <Input
                    id={id}
                    value={twitterHandle}
                    onChange={(e) => setTwitterHandle(e.target.value)}
                    placeholder="@brand"
                  />
                )}
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Keywords (optional)">
                {({ id }) => (
                  <Input
                    id={id}
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
                    placeholder="seo, tools, web"
                  />
                )}
              </Field>
              <Field label="Author (optional)">
                {({ id }) => (
                  <Input
                    id={id}
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="Jane Doe"
                  />
                )}
              </Field>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <Checkbox
                label="Allow indexing"
                checked={robotsIndex}
                onChange={(e) => setRobotsIndex(e.target.checked)}
              />
              <Checkbox
                label="Follow links"
                checked={robotsFollow}
                onChange={(e) => setRobotsFollow(e.target.checked)}
              />
              <Checkbox
                label="Charset & viewport"
                checked={includeViewport}
                onChange={(e) => setIncludeViewport(e.target.checked)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Search snippet preview
              </h3>
              <div className="mt-3 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
                <p className="truncate text-xs text-[var(--text-muted)]">
                  {canonicalUrl.trim() || "https://example.com"}
                </p>
                <p className="mt-1 line-clamp-1 text-[17px] font-medium text-sky-500">
                  {title.trim() || "Page title"}
                </p>
                <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {description.trim() || "Your meta description appears here in search results."}
                </p>
              </div>
            </section>

            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Social share card preview
              </h3>
              <div className="mt-3 overflow-hidden rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)]">
                <div className="grid aspect-[1.91/1] place-items-center border-b border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 text-center">
                  <span className="truncate font-mono text-xs text-[var(--text-muted)]">
                    {ogImage.trim() || "No og:image URL provided"}
                  </span>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                    {safeDisplayHost(canonicalUrl)}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-sm font-semibold text-[var(--text-ink)]">
                    {title.trim() || "Page title"}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-muted)]">
                    {description.trim() || "Social card description preview."}
                  </p>
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">Generated HTML tags</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton value={generatedHtml} label="Copy HTML" what="Meta tags copied" />
                  <DownloadButton
                    size="sm"
                    variant="secondary"
                    text={generatedHtml}
                    filename="meta-tags.html"
                    mime="text/html"
                    label="Download .html"
                    workspaceActions={false}
                  />
                </div>
              </div>
              <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-ink)]">
                {generatedHtml}
              </pre>
            </section>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}
