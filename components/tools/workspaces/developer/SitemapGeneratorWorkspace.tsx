"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";

type ChangeFreq = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";

interface SitemapRow {
  id: string;
  path: string;
  changefreq: ChangeFreq;
  priority: string;
  lastmod: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function normalizeUrl(base: string, path: string): string {
  const cleanPath = path.trim();
  if (/^https?:\/\//i.test(cleanPath)) return cleanPath;
  const cleanBase = base.trim().replace(/\/+$/, "");
  const formattedPath = cleanPath ? (cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`) : "/";
  return `${cleanBase}${formattedPath}`;
}

export default function SitemapGeneratorWorkspace() {
  const [today, setToday] = React.useState("");
  const [baseUrl, setBaseUrl] = React.useState("https://example.com");
  const [bulkPaths, setBulkPaths] = React.useState("");
  const [rows, setRows] = React.useState<SitemapRow[]>([
    { id: "1", path: "/", changefreq: "weekly", priority: "1.0", lastmod: "" },
    { id: "2", path: "/about", changefreq: "monthly", priority: "0.8", lastmod: "" },
    { id: "3", path: "/pricing", changefreq: "monthly", priority: "0.8", lastmod: "" },
    { id: "4", path: "/blog", changefreq: "daily", priority: "0.7", lastmod: "" },
  ]);

  React.useEffect(() => {
    const currentDate = new Date().toISOString().slice(0, 10);
    setToday(currentDate);
    setRows((current) =>
      current.map((row) => (row.lastmod ? row : { ...row, lastmod: currentDate })),
    );
  }, []);

  const addRow = () => {
    setRows((current) => [
      ...current,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        path: "/new-page",
        changefreq: "monthly",
        priority: "0.5",
        lastmod: today,
      },
    ]);
  };

  const applyBulkPaths = () => {
    const lines = bulkPaths
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const existing = new Set(rows.map((r) => r.path.trim()));
    const additions: SitemapRow[] = [];
    for (const line of lines) {
      if (existing.has(line)) continue;
      existing.add(line);
      additions.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        path: line,
        changefreq: "weekly",
        priority: line === "/" ? "1.0" : "0.7",
        lastmod: today,
      });
    }
    if (additions.length > 0) {
      setRows((current) => [...current, ...additions]);
    }
    setBulkPaths("");
  };

  const updateRow = (id: string, patch: Partial<SitemapRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removeRow = (id: string) => {
    setRows((current) => current.filter((row) => row.id !== id));
  };

  const xmlOutput = React.useMemo(() => {
    const entries = rows
      .filter((row) => row.path.trim().length > 0)
      .map((row) => {
        const loc = escapeXml(normalizeUrl(baseUrl || "https://example.com", row.path));
        const parts = [`    <loc>${loc}</loc>`];
        if (row.lastmod.trim()) parts.push(`    <lastmod>${escapeXml(row.lastmod.trim())}</lastmod>`);
        parts.push(`    <changefreq>${row.changefreq}</changefreq>`);
        parts.push(`    <priority>${row.priority}</priority>`);
        return `  <url>\n${parts.join("\n")}\n  </url>`;
      });

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries,
      "</urlset>",
    ].join("\n");
  }, [baseUrl, rows]);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="local" />

        <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 lg:grid-cols-2">
          <Field label="Base site URL" hint="Prepended to relative paths like /pricing.">
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://example.com"
              />
            )}
          </Field>

          <Field
            label="Bulk add paths (one per line)"
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!bulkPaths.trim()}
                onClick={applyBulkPaths}
              >
                Add lines
              </Button>
            }
          >
            {({ id }) => (
              <Textarea
                id={id}
                rows={2}
                value={bulkPaths}
                onChange={(e) => setBulkPaths(e.target.value)}
                placeholder={"/docs\n/contact\nhttps://example.com/blog/post-1"}
                className="text-base sm:text-[15px]"
              />
            )}
          </Field>
        </div>

        <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              URL entries ({rows.length})
            </h2>
            <Button type="button" variant="secondary" size="sm" onClick={addRow}>
              <Plus className="size-3.5" aria-hidden="true" />
              Add URL
            </Button>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--surface-line)] text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  <th className="pb-2 pr-2 font-medium">Path or URL</th>
                  <th className="pb-2 pr-2 font-medium">Change freq</th>
                  <th className="pb-2 pr-2 font-medium">Priority</th>
                  <th className="pb-2 pr-2 font-medium">Last modified</th>
                  <th className="pb-2 text-right font-medium">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--surface-line)]">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 pr-2">
                      <Input
                        value={row.path}
                        aria-label="Page path"
                        onChange={(e) => updateRow(row.id, { path: e.target.value })}
                        className="h-9 font-mono text-xs"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <Select
                        value={row.changefreq}
                        aria-label="Change frequency"
                        onChange={(e) =>
                          updateRow(row.id, { changefreq: e.target.value as ChangeFreq })
                        }
                        className="h-9 text-xs"
                      >
                        <option value="always">always</option>
                        <option value="hourly">hourly</option>
                        <option value="daily">daily</option>
                        <option value="weekly">weekly</option>
                        <option value="monthly">monthly</option>
                        <option value="yearly">yearly</option>
                        <option value="never">never</option>
                      </Select>
                    </td>
                    <td className="py-2 pr-2">
                      <Select
                        value={row.priority}
                        aria-label="Priority"
                        onChange={(e) => updateRow(row.id, { priority: e.target.value })}
                        className="h-9 font-mono text-xs"
                      >
                        {["1.0", "0.9", "0.8", "0.7", "0.6", "0.5", "0.4", "0.3", "0.2", "0.1"].map(
                          (p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ),
                        )}
                      </Select>
                    </td>
                    <td className="py-2 pr-2">
                      <Input
                        type="date"
                        value={row.lastmod}
                        aria-label="Last modified date"
                        onChange={(e) => updateRow(row.id, { lastmod: e.target.value })}
                        className="h-9 font-mono text-xs"
                      />
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${row.path}`}
                        onClick={() => removeRow(row.id)}
                      >
                        <Trash2 className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-col gap-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">sitemap.xml output</h3>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={xmlOutput} label="Copy XML" what="Sitemap XML copied" />
              <DownloadButton
                size="sm"
                variant="secondary"
                text={xmlOutput}
                filename="sitemap.xml"
                mime="application/xml"
                label="Download sitemap.xml"
                workspaceActions={false}
              />
            </div>
          </div>
          <pre className="max-h-80 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-ink)]">
            {xmlOutput}
          </pre>
        </section>
      </div>
    </ToolShell>
  );
}
