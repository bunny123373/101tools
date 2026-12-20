"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Globe, Info, Search, ShieldCheck } from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";
import { ToolEmptyState, ToolError, Notice } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { CopyButton } from "@/components/tools/DownloadButton";
import { formatBytes } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

interface SpeedCheckResponse {
  ok: true;
  url: string;
  status: number;
  statusText: string;
  contentType: string;
  ttfbMs: number;
  totalMs: number;
  bytes: number;
  truncated: boolean;
  score: number;
  https: boolean;
  assets: {
    scripts: number;
    stylesheets: number;
    images: number;
  };
  seo: {
    hasTitle: boolean;
    hasMetaDesc: boolean;
    hasViewport: boolean;
  };
  headers: {
    contentEncoding: string;
    cacheControl: string;
    server: string;
    hsts: boolean;
    csp: boolean;
    xContentTypeOptions: string;
    location: string | null;
  };
  recommendations: {
    severity: "good" | "warn" | "info";
    title: string;
    detail: string;
  }[];
}

function scoreTone(score: number): { stroke: string; text: string; label: string } {
  if (score >= 85) return { stroke: "stroke-emerald-500", text: "text-emerald-500", label: "Fast" };
  if (score >= 60) return { stroke: "stroke-amber-500", text: "text-amber-500", label: "Moderate" };
  return { stroke: "stroke-rose-500", text: "text-rose-500", label: "Needs work" };
}

function ScoreGauge({ score }: { score: number }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;
  const tone = scoreTone(clamped);

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative grid size-28 place-items-center">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            strokeWidth="8"
            className="stroke-[var(--surface-line)]"
          />
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className={cn("transition-[stroke-dashoffset] duration-500", tone.stroke)}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={cn("font-mono text-2xl font-bold tabular-nums", tone.text)}>
            {clamped}
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">/ 100</span>
        </div>
      </div>
      <span className={cn("text-xs font-medium", tone.text)}>{tone.label}</span>
    </div>
  );
}

export default function WebsiteSpeedCheckerWorkspace() {
  const [urlInput, setUrlInput] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<SpeedCheckResponse | null>(null);

  const runCheck = async (target?: string) => {
    const value = (target ?? urlInput).trim();
    if (!value) {
      setError("Enter a website URL to run a live check.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/tools/speed-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value }),
      });
      const data = (await response.json()) as SpeedCheckResponse | { ok: false; error?: string };
      if (!response.ok || !data.ok) {
        setError(("error" in data && data.error) || "Could not check that website.");
        return;
      }
      setResult(data);
    } catch {
      setError("Network error while running the speed check.");
    } finally {
      setLoading(false);
    }
  };

  const reportSummary = React.useMemo(() => {
    if (!result) return null;
    return [
      `Website Speed Report: ${result.url}`,
      `Score: ${result.score}/100`,
      `Status: ${result.status} ${result.statusText}`,
      `TTFB: ${result.ttfbMs} ms`,
      `Total Download Time: ${result.totalMs} ms`,
      `HTML/Body Size: ${formatBytes(result.bytes)}${result.truncated ? " (capped at 2 MB)" : ""}`,
      `Compression: ${result.headers.contentEncoding}`,
      `Cache-Control: ${result.headers.cacheControl}`,
      `Assets: ${result.assets.scripts} scripts, ${result.assets.stylesheets} stylesheets, ${result.assets.images} images`,
      `SEO: title=${result.seo.hasTitle}, metaDesc=${result.seo.hasMetaDesc}, viewport=${result.seo.hasViewport}`,
      "",
      "Recommendations:",
      ...result.recommendations.map((r) => `- [${r.severity.toUpperCase()}] ${r.title}: ${r.detail}`),
    ].join("\n");
  }, [result]);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runCheck();
          }}
          className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 sm:flex-row sm:items-end"
        >
          <Field
            label="Website URL"
            hint="Enter any public http:// or https:// address. Private and local IPs are blocked."
            className="min-w-0 flex-1"
          >
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                type="text"
                inputMode="url"
                placeholder="https://example.com"
                value={urlInput}
                onChange={(event) => setUrlInput(event.target.value)}
                disabled={loading}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={loading} className="min-h-[42px] shrink-0">
            <Search className="size-4" aria-hidden="true" />
            Check speed
          </Button>
        </form>

        <Notice tone="info" icon={<Info className="size-4" />}>
          This server-side probe measures real TTFB, response time, HTML transfer size, headers, compression,
          and basic SEO tags. It does not execute client-side JavaScript or simulate Core Web Vitals.
        </Notice>

        {error ? (
          <ToolError title="Speed check failed" detail={error} onRetry={() => void runCheck()} />
        ) : null}

        {!loading && !result && !error ? (
          <div className="rounded-xl border border-[var(--surface-line)]">
            <ToolEmptyState
              icon={<Globe className="size-5" aria-hidden="true" />}
              title="Test any public website"
              description="Inspect live response speed, HTTP headers, compression, asset counts, and SEO essentials."
              className="py-12"
            />
          </div>
        ) : null}

        {result ? (
          <div className="flex flex-col gap-5">
            <section className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-5 md:grid-cols-[auto_1fr] md:items-center">
              <ScoreGauge score={result.score} />
              <div className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate font-mono text-sm font-semibold text-[var(--text-ink)]">
                      {result.url}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      HTTP {result.status} {result.statusText || ""} · {result.https ? "HTTPS" : "HTTP"}
                      {result.headers.location ? ` · redirects to ${result.headers.location}` : ""}
                    </p>
                  </div>
                  <CopyButton value={reportSummary} label="Copy report" what="Speed report copied" />
                </div>

                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5">
                    <dt className="text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">TTFB</dt>
                    <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[var(--text-ink)]">
                      {result.ttfbMs} ms
                    </dd>
                  </div>
                  <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5">
                    <dt className="text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">Total time</dt>
                    <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[var(--text-ink)]">
                      {result.totalMs} ms
                    </dd>
                  </div>
                  <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5">
                    <dt className="text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">Body size</dt>
                    <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[var(--text-ink)]">
                      {formatBytes(result.bytes)}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5">
                    <dt className="text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">Status</dt>
                    <dd
                      className={cn(
                        "mt-1 font-mono text-base font-semibold tabular-nums",
                        result.status >= 400 ? "text-rose-500" : "text-emerald-500",
                      )}
                    >
                      {result.status}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">Detected assets & SEO</h3>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="min-w-0 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2.5 text-center sm:p-3">
                    <p className="font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
                      {result.assets.scripts}
                    </p>
                    <p className="truncate text-[10.5px] text-[var(--text-muted)] sm:text-[11px]">Scripts</p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2.5 text-center sm:p-3">
                    <p className="font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
                      {result.assets.stylesheets}
                    </p>
                    <p className="truncate text-[10.5px] text-[var(--text-muted)] sm:text-[11px]">Stylesheets</p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2.5 text-center sm:p-3">
                    <p className="font-mono text-lg font-semibold tabular-nums text-[var(--text-ink)]">
                      {result.assets.images}
                    </p>
                    <p className="truncate text-[10.5px] text-[var(--text-muted)] sm:text-[11px]">Images</p>
                  </div>
                </div>

                <ul className="mt-3 flex flex-col gap-2 text-xs">
                  {[
                    { label: "HTML <title> tag", ok: result.seo.hasTitle },
                    { label: "Meta description tag", ok: result.seo.hasMetaDesc },
                    { label: "Mobile viewport meta tag", ok: result.seo.hasViewport },
                  ].map((item) => (
                    <li
                      key={item.label}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2"
                    >
                      <span className="min-w-0 text-[var(--text-ink)]">{item.label}</span>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 font-medium",
                          item.ok ? "text-emerald-500" : "text-amber-500",
                        )}
                      >
                        {item.ok ? (
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="size-3.5" aria-hidden="true" />
                        )}
                        {item.ok ? "Found" : "Missing"}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                  <ShieldCheck className="size-4 text-[var(--text-muted)]" aria-hidden="true" />
                  Response & security headers
                </h3>
                <dl className="mt-3 divide-y divide-[var(--surface-line)] text-xs">
                  {[
                    ["Content-Type", result.contentType || "not set"],
                    ["Content-Encoding", result.headers.contentEncoding],
                    ["Cache-Control", result.headers.cacheControl],
                    ["Server", result.headers.server],
                    ["HSTS", result.headers.hsts ? "Enabled" : "Not set"],
                    ["CSP", result.headers.csp ? "Enabled" : "Not set"],
                    ["X-Content-Type-Options", result.headers.xContentTypeOptions],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3 py-2">
                      <dt className="shrink-0 text-[var(--text-muted)]">{k}</dt>
                      <dd className="min-w-0 break-all text-right font-mono text-[var(--text-ink)]">{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>

            {result.recommendations.length > 0 ? (
              <section className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">Recommendations</h3>
                <ul className="mt-3 flex flex-col gap-2">
                  {result.recommendations.map((rec, index) => (
                    <li
                      key={`${rec.title}-${index}`}
                      className="flex items-start gap-2.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5 text-xs"
                    >
                      {rec.severity === "good" ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                      ) : rec.severity === "warn" ? (
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden="true" />
                      ) : (
                        <Info className="mt-0.5 size-4 shrink-0 text-sky-500" aria-hidden="true" />
                      )}
                      <div>
                        <p className="font-medium text-[var(--text-ink)]">{rec.title}</p>
                        <p className="mt-0.5 leading-relaxed text-[var(--text-muted)]">{rec.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToolShell>
  );
}
