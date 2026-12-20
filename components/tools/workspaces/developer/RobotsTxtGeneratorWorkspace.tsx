"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";

interface AgentRule {
  id: string;
  userAgent: string;
  allow: string;
  disallow: string;
  crawlDelay: string;
}

const PRESETS: { id: string; label: string; rules: Omit<AgentRule, "id">[] }[] = [
  {
    id: "allow-all",
    label: "Allow All",
    rules: [{ userAgent: "*", allow: "/", disallow: "", crawlDelay: "" }],
  },
  {
    id: "block-ai",
    label: "Block AI Crawlers",
    rules: [
      { userAgent: "*", allow: "/", disallow: "/admin/\n/api/", crawlDelay: "" },
      { userAgent: "GPTBot", allow: "", disallow: "/", crawlDelay: "" },
      { userAgent: "ClaudeBot", allow: "", disallow: "/", crawlDelay: "" },
      { userAgent: "CCBot", allow: "", disallow: "/", crawlDelay: "" },
      { userAgent: "Google-Extended", allow: "", disallow: "/", crawlDelay: "" },
    ],
  },
  {
    id: "ecommerce",
    label: "E-commerce",
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: "/cart/\n/checkout/\n/account/\n/search?\n/*?*sort=",
        crawlDelay: "",
      },
    ],
  },
  {
    id: "staging",
    label: "Block Staging Site",
    rules: [{ userAgent: "*", allow: "", disallow: "/", crawlDelay: "" }],
  },
];

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function RobotsTxtGeneratorWorkspace() {
  const [rules, setRules] = React.useState<AgentRule[]>([
    {
      id: "default-star",
      userAgent: "*",
      allow: "/",
      disallow: "/admin/\n/api/",
      crawlDelay: "",
    },
  ]);
  const [sitemaps, setSitemaps] = React.useState("https://example.com/sitemap.xml");

  const applyPreset = (presetId: string) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRules(preset.rules.map((r) => ({ ...r, id: makeId() })));
  };

  const addRule = () => {
    setRules((current) => [
      ...current,
      { id: makeId(), userAgent: "Googlebot", allow: "/", disallow: "", crawlDelay: "" },
    ]);
  };

  const updateRule = (id: string, patch: Partial<AgentRule>) => {
    setRules((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
  };

  const removeRule = (id: string) => {
    setRules((current) => current.filter((rule) => rule.id !== id));
  };

  const robotsTxt = React.useMemo(() => {
    const sections: string[] = [];

    for (const rule of rules) {
      const ua = rule.userAgent.trim() || "*";
      const lines = [`User-agent: ${ua}`];
      const allows = rule.allow
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const disallows = rule.disallow
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      for (const path of allows) lines.push(`Allow: ${path}`);
      if (disallows.length === 0 && allows.length === 0) {
        lines.push("Disallow:");
      } else {
        for (const path of disallows) lines.push(`Disallow: ${path}`);
      }
      if (rule.crawlDelay.trim()) {
        lines.push(`Crawl-delay: ${rule.crawlDelay.trim()}`);
      }
      sections.push(lines.join("\n"));
    }

    const sitemapLines = sitemaps
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((url) => `Sitemap: ${url}`);

    if (sitemapLines.length > 0) {
      sections.push(sitemapLines.join("\n"));
    }

    return sections.join("\n\n") + "\n";
  }, [rules, sitemaps]);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium text-[var(--text-muted)]">Presets:</span>
          {PRESETS.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => applyPreset(preset.id)}
            >
              {preset.label}
            </Button>
          ))}
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="flex flex-col gap-4">
            {rules.map((rule, index) => (
              <section
                key={rule.id}
                className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    Rule block {index + 1}
                  </h2>
                  {rules.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove rule block ${index + 1}`}
                      onClick={() => removeRule(rule.id)}
                    >
                      <Trash2 className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="User-agent">
                    {({ id }) => (
                      <Input
                        id={id}
                        value={rule.userAgent}
                        onChange={(e) => updateRule(rule.id, { userAgent: e.target.value })}
                        placeholder="*"
                        className="font-mono text-xs"
                      />
                    )}
                  </Field>
                  <Field label="Crawl-delay (seconds, optional)">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="number"
                        min={0}
                        step={1}
                        value={rule.crawlDelay}
                        onChange={(e) => updateRule(rule.id, { crawlDelay: e.target.value })}
                        placeholder="e.g. 5"
                        className="font-mono text-xs"
                      />
                    )}
                  </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Allow paths (one per line)">
                    {({ id }) => (
                      <Textarea
                        id={id}
                        rows={3}
                        value={rule.allow}
                        onChange={(e) => updateRule(rule.id, { allow: e.target.value })}
                        placeholder="/"
                        className="font-mono text-base sm:text-xs"
                      />
                    )}
                  </Field>
                  <Field label="Disallow paths (one per line)">
                    {({ id }) => (
                      <Textarea
                        id={id}
                        rows={3}
                        value={rule.disallow}
                        onChange={(e) => updateRule(rule.id, { disallow: e.target.value })}
                        placeholder={"/admin/\n/private/"}
                        className="font-mono text-base sm:text-xs"
                      />
                    )}
                  </Field>
                </div>
              </section>
            ))}

            <Button type="button" variant="secondary" onClick={addRule} className="self-start">
              <Plus className="size-4" aria-hidden="true" />
              Add user-agent block
            </Button>

            <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Sitemap URLs (one per line)">
                {({ id }) => (
                  <Textarea
                    id={id}
                    rows={2}
                    value={sitemaps}
                    onChange={(e) => setSitemaps(e.target.value)}
                    placeholder="https://example.com/sitemap.xml"
                    className="font-mono text-base sm:text-xs"
                  />
                )}
              </Field>
            </section>
          </div>

          <section className="flex flex-col gap-2.5 self-start rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 lg:sticky lg:top-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">robots.txt output</h3>
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton value={robotsTxt} label="Copy" what="robots.txt copied" />
                <DownloadButton
                  size="sm"
                  variant="secondary"
                  text={robotsTxt}
                  filename="robots.txt"
                  mime="text/plain"
                  label="Download"
                  workspaceActions={false}
                />
              </div>
            </div>
            <pre className="max-h-[28rem] overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-ink)]">
              {robotsTxt}
            </pre>
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
