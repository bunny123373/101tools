"use client";

import * as React from "react";
import { Monitor, Plus, Smartphone, Trash2 } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { escapeHtml, safeHref } from "@/lib/tools/engines/website-builder";
import { cn } from "@/lib/utils/cn";

type NavLayout = "split" | "left" | "centered";
type FooterLayout = "columns" | "centered" | "minimal";
type CodeFormat = "html" | "tailwind";

interface LinkItem {
  label: string;
  href: string;
}

interface FooterColumn {
  title: string;
  links: LinkItem[];
}

function safeColor(hex: string): string {
  return /^#[0-9a-fA-F]{3,8}$/.test(hex.trim()) ? hex.trim() : "#dc2626";
}

export default function NavbarFooterBuilderWorkspace() {
  const [brand, setBrand] = React.useState("Northstar");
  const [tagline, setTagline] = React.useState("Simple web tools for teams that ship quickly.");
  const [dark, setDark] = React.useState(false);
  const [accent, setAccent] = React.useState("#dc2626");
  const [navLayout, setNavLayout] = React.useState<NavLayout>("split");
  const [sticky, setSticky] = React.useState(true);
  const [showSearch, setShowSearch] = React.useState(false);
  const [ctaLabel, setCtaLabel] = React.useState("Get started");
  const [ctaHref, setCtaHref] = React.useState("#signup");
  const [navLinks, setNavLinks] = React.useState<LinkItem[]>([
    { label: "Product", href: "#product" },
    { label: "Pricing", href: "#pricing" },
    { label: "Docs", href: "#docs" },
    { label: "About", href: "#about" },
  ]);

  const [footerLayout, setFooterLayout] = React.useState<FooterLayout>("columns");
  const [showNewsletter, setShowNewsletter] = React.useState(true);
  const [copyright, setCopyright] = React.useState("© 2026 Northstar Inc. All rights reserved.");
  const [columns, setColumns] = React.useState<FooterColumn[]>([
    {
      title: "Product",
      links: [
        { label: "Features", href: "#features" },
        { label: "Pricing", href: "#pricing" },
        { label: "Changelog", href: "#changelog" },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Documentation", href: "#docs" },
        { label: "Guides", href: "#guides" },
        { label: "Support", href: "#support" },
      ],
    },
    {
      title: "Company",
      links: [
        { label: "About", href: "#about" },
        { label: "Blog", href: "#blog" },
        { label: "Privacy", href: "#privacy" },
      ],
    },
  ]);

  const [viewport, setViewport] = React.useState<"desktop" | "mobile">("desktop");
  const [codeFormat, setCodeFormat] = React.useState<CodeFormat>("html");

  const accentHex = safeColor(accent);

  const htmlExport = React.useMemo(() => {
    const bg = dark ? "#0b0d12" : "#ffffff";
    const bgAlt = dark ? "#12151e" : "#f8fafc";
    const ink = dark ? "#f8fafc" : "#0f172a";
    const muted = dark ? "#94a3b8" : "#475569";
    const line = dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.1)";

    const linksMarkup = navLinks
      .filter((l) => l.label.trim())
      .map((l) => `<a href="${safeHref(l.href)}">${escapeHtml(l.label)}</a>`)
      .join("");
    const ctaMarkup = ctaLabel.trim()
      ? `<a class="btn-cta" href="${safeHref(ctaHref)}">${escapeHtml(ctaLabel)}</a>`
      : "";
    const searchMarkup = showSearch
      ? `<input class="nav-search" type="search" placeholder="Search…" aria-label="Search" />`
      : "";

    const navInner =
      navLayout === "left"
        ? `<div class="nav-group"><a class="brand" href="#">${escapeHtml(brand)}</a><nav class="nav-links">${linksMarkup}</nav></div><div class="nav-actions">${searchMarkup}${ctaMarkup}</div>`
        : navLayout === "centered"
          ? `<a class="brand" href="#">${escapeHtml(brand)}</a><nav class="nav-links nav-center">${linksMarkup}</nav><div class="nav-actions">${searchMarkup}${ctaMarkup}</div>`
          : `<a class="brand" href="#">${escapeHtml(brand)}</a><div class="nav-actions"><nav class="nav-links">${linksMarkup}</nav>${searchMarkup}${ctaMarkup}</div>`;

    let footerBody = "";
    if (footerLayout === "minimal") {
      footerBody = `<div class="footer-minimal">
      <a class="brand" href="#">${escapeHtml(brand)}</a>
      <nav class="footer-inline">${linksMarkup}</nav>
      <span class="copy">${escapeHtml(copyright)}</span>
    </div>`;
    } else if (footerLayout === "centered") {
      footerBody = `<div class="footer-centered">
      <a class="brand" href="#">${escapeHtml(brand)}</a>
      <p class="tagline">${escapeHtml(tagline)}</p>
      <nav class="footer-inline">${linksMarkup}</nav>
      <p class="copy">${escapeHtml(copyright)}</p>
    </div>`;
    } else {
      const colMarkup = columns
        .map(
          (col) => `<div class="footer-col">
        <h3>${escapeHtml(col.title)}</h3>
        ${col.links
          .filter((l) => l.label.trim())
          .map((l) => `<a href="${safeHref(l.href)}">${escapeHtml(l.label)}</a>`)
          .join("\n        ")}
      </div>`,
        )
        .join("\n      ");
      const newsletterMarkup = showNewsletter
        ? `<form class="newsletter" onsubmit="event.preventDefault();this.querySelector('span').textContent='Subscribed (demo)'">
          <label for="nf-email">Stay updated</label>
          <div class="newsletter-row">
            <input id="nf-email" type="email" placeholder="you@example.com" required />
            <button type="submit">Subscribe</button>
          </div>
          <span role="status" aria-live="polite"></span>
        </form>`
        : "";
      footerBody = `<div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="#">${escapeHtml(brand)}</a>
        <p class="tagline">${escapeHtml(tagline)}</p>
        ${newsletterMarkup}
      </div>
      ${colMarkup}
    </div>
    <div class="footer-bottom">${escapeHtml(copyright)}</div>`;
    }

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(brand)} — Header & Footer</title>
  <style>
    :root {
      --bg: ${bg};
      --bg-alt: ${bgAlt};
      --ink: ${ink};
      --muted: ${muted};
      --line: ${line};
      --accent: ${accentHex};
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: var(--bg-alt); color: var(--ink); min-height: 100vh; display: flex; flex-direction: column; }
    a { color: inherit; text-decoration: none; }
    .container { width: min(1140px, 100% - 2.5rem); margin-inline: auto; }
    .site-header { background: var(--bg); border-bottom: 1px solid var(--line);${sticky ? " position: sticky; top: 0; z-index: 40;" : ""} }
    .nav-bar { min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
    .nav-group, .nav-actions, .nav-links { display: flex; align-items: center; gap: 1.25rem; }
    .nav-center { margin-inline: auto; }
    .brand { font-weight: 700; font-size: 1.05rem; letter-spacing: -0.02em; white-space: nowrap; }
    .nav-links { font-size: 0.9rem; color: var(--muted); }
    .nav-links a:hover { color: var(--ink); }
    .nav-search { height: 34px; width: 170px; border: 1px solid var(--line); border-radius: 8px; padding: 0 10px; background: var(--bg-alt); color: var(--ink); font: inherit; font-size: 0.85rem; }
    .btn-cta { background: var(--accent); color: #fff; font-size: 0.86rem; font-weight: 600; padding: 8px 14px; border-radius: 8px; white-space: nowrap; }
    .btn-cta:hover { opacity: 0.92; }
    .menu-btn { display: none; width: 40px; height: 40px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--ink); cursor: pointer; align-items: center; justify-content: center; flex-direction: column; gap: 5px; }
    .menu-btn span { width: 18px; height: 1.8px; background: currentColor; border-radius: 2px; }
    .mobile-menu { display: flex; flex-direction: column; gap: 0.65rem; padding: 1rem 1.25rem 1.25rem; border-top: 1px solid var(--line); background: var(--bg); }
    .mobile-menu[hidden] { display: none; }
    .demo-main { flex: 1; padding: 4rem 0; color: var(--muted); text-align: center; font-size: 0.95rem; }
    .site-footer { background: var(--bg); border-top: 1px solid var(--line); padding: 2.5rem 0 2rem; }
    .footer-grid { display: grid; grid-template-columns: 1.5fr repeat(${Math.max(1, columns.length)}, minmax(0, 1fr)); gap: 2rem; }
    .footer-brand { display: flex; flex-direction: column; gap: 0.65rem; max-width: 300px; }
    .tagline { margin: 0; font-size: 0.9rem; color: var(--muted); line-height: 1.5; }
    .footer-col { display: flex; flex-direction: column; gap: 0.55rem; font-size: 0.88rem; color: var(--muted); }
    .footer-col h3 { margin: 0 0 0.25rem; font-size: 0.85rem; font-weight: 600; color: var(--ink); }
    .footer-col a:hover, .footer-inline a:hover { color: var(--ink); }
    .newsletter { display: flex; flex-direction: column; gap: 0.45rem; margin-top: 0.5rem; font-size: 0.82rem; font-weight: 500; }
    .newsletter-row { display: flex; gap: 0.4rem; }
    .newsletter input { flex: 1; min-width: 0; height: 36px; border: 1px solid var(--line); border-radius: 8px; padding: 0 10px; background: var(--bg-alt); color: var(--ink); font: inherit; }
    .newsletter button { height: 36px; border: 0; border-radius: 8px; background: var(--accent); color: #fff; padding: 0 12px; font-weight: 600; font-size: 0.82rem; cursor: pointer; }
    .newsletter span { color: var(--accent); font-weight: 500; }
    .footer-bottom { margin-top: 2rem; padding-top: 1.25rem; border-top: 1px solid var(--line); font-size: 0.82rem; color: var(--muted); }
    .footer-centered { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 0.9rem; }
    .footer-minimal { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; }
    .footer-inline { display: flex; flex-wrap: wrap; gap: 1.25rem; font-size: 0.88rem; color: var(--muted); }
    .copy { margin: 0; font-size: 0.82rem; color: var(--muted); }
    @media (max-width: 720px) {
      .nav-links, .nav-search, .nav-actions .btn-cta { display: none; }
      .menu-btn { display: flex; }
      .footer-grid { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 480px) {
      .footer-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="container nav-bar">
      ${navInner}
      <button class="menu-btn" type="button" aria-label="Toggle menu" aria-expanded="false" onclick="toggleNav(this)">
        <span></span><span></span><span></span>
      </button>
    </div>
    <div class="mobile-menu" hidden>
      ${linksMarkup}
      ${ctaMarkup}
    </div>
  </header>
  <main class="demo-main">
    <div class="container">Your page content goes here. Resize or switch to Mobile preview to test the menu drawer.</div>
  </main>
  <footer class="site-footer">
    <div class="container">
      ${footerBody}
    </div>
  </footer>
  <script>
    function toggleNav(btn) {
      var menu = btn.closest('header').querySelector('.mobile-menu');
      var isOpen = !menu.hasAttribute('hidden');
      if (isOpen) { menu.setAttribute('hidden', ''); btn.setAttribute('aria-expanded', 'false'); }
      else { menu.removeAttribute('hidden'); btn.setAttribute('aria-expanded', 'true'); }
    }
  </script>
</body>
</html>`;
  }, [accentHex, brand, columns, copyright, ctaHref, ctaLabel, dark, footerLayout, navLayout, navLinks, showNewsletter, showSearch, sticky, tagline]);

  const tailwindExport = React.useMemo(() => {
    const surface = dark ? "bg-slate-950 text-slate-50 border-slate-800" : "bg-white text-slate-900 border-slate-200";
    const mutedText = dark ? "text-slate-400" : "text-slate-600";
    const linkItems = navLinks
      .filter((l) => l.label.trim())
      .map((l) => `<a href="${safeHref(l.href)}" className="hover:opacity-100 transition-opacity">${escapeHtml(l.label)}</a>`)
      .join("\n      ");

    const cols = columns
      .map(
        (c) => `<div>
        <h3 className="text-sm font-semibold mb-3">${escapeHtml(c.title)}</h3>
        <ul className="space-y-2 text-sm ${mutedText}">
          ${c.links
            .filter((l) => l.label.trim())
            .map((l) => `<li><a href="${safeHref(l.href)}" className="hover:underline">${escapeHtml(l.label)}</a></li>`)
            .join("\n          ")}
        </ul>
      </div>`,
      )
      .join("\n      ");

    return `<!-- Navbar -->
<header className="${sticky ? "sticky top-0 z-40 " : ""}border-b ${surface}">
  <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
    <a href="#" className="text-base font-bold tracking-tight">${escapeHtml(brand)}</a>
    <nav className="hidden md:flex items-center gap-6 text-sm ${mutedText}">
      ${linkItems}
    </nav>
    ${ctaLabel.trim() ? `<a href="${safeHref(ctaHref)}" className="rounded-lg px-3.5 py-2 text-sm font-semibold text-white" style={{ backgroundColor: "${accentHex}" }}>${escapeHtml(ctaLabel)}</a>` : ""}
  </div>
</header>

<!-- Footer -->
<footer className="border-t ${surface}">
  <div className="mx-auto max-w-6xl px-5 py-12">
    ${
      footerLayout === "columns"
        ? `<div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-${Math.min(4, columns.length + 1)}">
      <div>
        <div className="text-base font-bold">${escapeHtml(brand)}</div>
        <p className="mt-2 text-sm ${mutedText}">${escapeHtml(tagline)}</p>
      </div>
      ${cols}
    </div>`
        : `<div className="flex flex-wrap items-center justify-between gap-4 text-sm ${mutedText}">
      <span className="font-bold ${dark ? "text-white" : "text-slate-900"}">${escapeHtml(brand)}</span>
      <nav className="flex flex-wrap gap-5">${navLinks
        .filter((l) => l.label.trim())
        .map((l) => `<a href="${safeHref(l.href)}">${escapeHtml(l.label)}</a>`)
        .join(" ")}</nav>
    </div>`
    }
    <div className="mt-10 border-t ${dark ? "border-slate-800" : "border-slate-200"} pt-6 text-xs ${mutedText}">
      ${escapeHtml(copyright)}
    </div>
  </div>
</footer>`;
  }, [accentHex, brand, columns, copyright, ctaHref, ctaLabel, dark, footerLayout, navLinks, sticky, tagline]);

  const activeCode = codeFormat === "html" ? htmlExport : tailwindExport;

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
          {/* Controls */}
          <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Navbar settings</h2>
            <Field label="Brand name">
              {({ id }) => (
                <Input id={id} value={brand} onChange={(e) => setBrand(e.target.value)} />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Navbar layout">
                {({ id }) => (
                  <Select id={id} value={navLayout} onChange={(e) => setNavLayout(e.target.value as NavLayout)}>
                    <option value="split">Split right</option>
                    <option value="left">Left links</option>
                    <option value="centered">Centered links</option>
                  </Select>
                )}
              </Field>
              <Field label="Accent colour">
                {({ id }) => (
                  <input
                    id={id}
                    type="color"
                    value={accentHex}
                    onChange={(e) => setAccent(e.target.value)}
                    className="h-10 w-full cursor-pointer rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-1"
                  />
                )}
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="CTA label">
                {({ id }) => (
                  <Input id={id} value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />
                )}
              </Field>
              <Field label="CTA URL">
                {({ id }) => (
                  <Input id={id} value={ctaHref} onChange={(e) => setCtaHref(e.target.value)} />
                )}
              </Field>
            </div>
            <div className="flex flex-wrap gap-4">
              <Checkbox checked={dark} onChange={(e) => setDark(e.target.checked)} label="Dark theme" />
              <Checkbox checked={sticky} onChange={(e) => setSticky(e.target.checked)} label="Sticky header" />
              <Checkbox checked={showSearch} onChange={(e) => setShowSearch(e.target.checked)} label="Search field" />
            </div>

            <div className="flex flex-col gap-2 border-t border-[var(--surface-line)] pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-muted)]">Navigation links</span>
                <button
                  type="button"
                  onClick={() => setNavLinks((prev) => [...prev, { label: "Link", href: "#" }])}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:underline"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  Add
                </button>
              </div>
              {navLinks.map((link, idx) => (
                <div key={idx} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5">
                  <Input
                    aria-label="Nav label"
                    value={link.label}
                    onChange={(e) =>
                      setNavLinks((prev) => prev.map((l, i) => (i === idx ? { ...l, label: e.target.value } : l)))
                    }
                  />
                  <Input
                    aria-label="Nav URL"
                    value={link.href}
                    onChange={(e) =>
                      setNavLinks((prev) => prev.map((l, i) => (i === idx ? { ...l, href: e.target.value } : l)))
                    }
                  />
                  <button
                    type="button"
                    aria-label="Remove nav link"
                    onClick={() => setNavLinks((prev) => prev.filter((_, i) => i !== idx))}
                    className="px-1.5 text-[var(--text-muted)] hover:text-brand-500"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <h2 className="border-t border-[var(--surface-line)] pt-3 text-sm font-semibold text-[var(--text-ink)]">
              Footer settings
            </h2>
            <Field label="Footer layout">
              {({ id }) => (
                <Select
                  id={id}
                  value={footerLayout}
                  onChange={(e) => setFooterLayout(e.target.value as FooterLayout)}
                >
                  <option value="columns">Multi-column</option>
                  <option value="centered">Compact centered</option>
                  <option value="minimal">Minimal bar</option>
                </Select>
              )}
            </Field>
            <Field label="Tagline">
              {({ id }) => <Input id={id} value={tagline} onChange={(e) => setTagline(e.target.value)} />}
            </Field>
            <Field label="Copyright notice">
              {({ id }) => <Input id={id} value={copyright} onChange={(e) => setCopyright(e.target.value)} />}
            </Field>
            {footerLayout === "columns" ? (
              <>
                <Checkbox checked={showNewsletter} onChange={(e) => setShowNewsletter(e.target.checked)} label="Include newsletter signup" />
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-muted)]">Footer columns</span>
                    <button
                      type="button"
                      disabled={columns.length >= 4}
                      onClick={() =>
                        setColumns((prev) => [
                          ...prev,
                          { title: "Links", links: [{ label: "Item 1", href: "#" }] },
                        ])
                      }
                      className="text-xs font-medium text-brand-500 hover:underline disabled:opacity-40"
                    >
                      + Add column
                    </button>
                  </div>
                  {columns.map((col, cIdx) => (
                    <div key={cIdx} className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2.5">
                      <div className="mb-2 flex items-center gap-1.5">
                        <Input
                          aria-label={`Column ${cIdx + 1} heading`}
                          value={col.title}
                          onChange={(e) =>
                            setColumns((prev) =>
                              prev.map((c, i) => (i === cIdx ? { ...c, title: e.target.value } : c)),
                            )
                          }
                        />
                        <button
                          type="button"
                          disabled={columns.length <= 1}
                          aria-label="Remove column"
                          onClick={() => setColumns((prev) => prev.filter((_, i) => i !== cIdx))}
                          className="p-1.5 text-[var(--text-muted)] hover:text-brand-500 disabled:opacity-30"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex flex-col gap-1">
                        {col.links.map((link, lIdx) => (
                          <div key={lIdx} className="grid grid-cols-[minmax(0,1fr)_auto] gap-1">
                            <Input
                              aria-label="Column link label"
                              value={link.label}
                              onChange={(e) =>
                                setColumns((prev) =>
                                  prev.map((c, i) =>
                                    i === cIdx
                                      ? {
                                          ...c,
                                          links: c.links.map((item, j) =>
                                            j === lIdx ? { ...item, label: e.target.value } : item,
                                          ),
                                        }
                                      : c,
                                  ),
                                )
                              }
                            />
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label="Delete column link"
                              onClick={() =>
                                setColumns((prev) =>
                                  prev.map((c, i) =>
                                    i === cIdx
                                      ? { ...c, links: c.links.filter((_, j) => j !== lIdx) }
                                      : c,
                                  ),
                                )
                              }
                            >
                              <Trash2 className="size-3" aria-hidden="true" />
                            </Button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setColumns((prev) =>
                              prev.map((c, i) =>
                                i === cIdx
                                  ? { ...c, links: [...c.links, { label: "New link", href: "#" }] }
                                  : c,
                              ),
                            )
                          }
                          className="mt-1 self-start text-[11px] font-medium text-brand-500 hover:underline"
                        >
                          + Add link
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </div>

          {/* Preview + Export */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--text-ink)]">Live preview</span>
                <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-card)] p-1">
                  <button
                    type="button"
                    onClick={() => setViewport("desktop")}
                    aria-pressed={viewport === "desktop"}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium",
                      viewport === "desktop"
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <Monitor className="size-3.5" aria-hidden="true" />
                    Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewport("mobile")}
                    aria-pressed={viewport === "mobile"}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium",
                      viewport === "mobile"
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <Smartphone className="size-3.5" aria-hidden="true" />
                    Mobile
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2">
                <div className={cn("mx-auto transition-[max-width] duration-200", viewport === "mobile" ? "max-w-[390px]" : "w-full")}>
                  <iframe
                    title="Navbar and footer preview"
                    sandbox="allow-scripts"
                    srcDoc={htmlExport}
                    className="h-[460px] w-full rounded-md border border-[var(--surface-line)] bg-white"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-card)] p-1">
                  <button
                    type="button"
                    onClick={() => setCodeFormat("html")}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium",
                      codeFormat === "html"
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    HTML + CSS
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeFormat("tailwind")}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs font-medium",
                      codeFormat === "tailwind"
                        ? "bg-[var(--surface-card-2)] text-[var(--text-ink)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    Tailwind CSS
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton
                    value={activeCode}
                    label="Copy code"
                    what={`Copied ${codeFormat === "html" ? "HTML + CSS" : "Tailwind CSS"}`}
                  />
                  <DownloadButton
                    text={htmlExport}
                    filename="navbar-footer.html"
                    mime="text/html;charset=utf-8"
                    label="Download HTML"
                    workspaceActions={false}
                    size="sm"
                  />
                </div>
              </div>
              <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-xs leading-relaxed text-[var(--text-ink)]">
                <code>{activeCode}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </ToolShell>
  );
}
