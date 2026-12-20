"use client";

import * as React from "react";
import { Check, Copy, Download, Loader2, Play, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";

type HttpMethod = "GET" | "POST";

interface EndpointPreset {
  id: string;
  method: HttpMethod;
  path: string;
  label: string;
  summary: string;
  defaultQuery?: string;
  defaultPathParam?: string;
  pathParamLabel?: string;
  defaultBody?: string;
}

const PRESETS: EndpointPreset[] = [
  {
    id: "stats",
    method: "GET",
    path: "/api/stats",
    label: "Catalogue Stats",
    summary: "Total tools, categories, processing breakdown, AI status, and anonymous open counts.",
  },
  {
    id: "categories",
    method: "GET",
    path: "/api/categories",
    label: "Categories",
    summary: "All tool categories with live counts, ready counts, and featured tools.",
  },
  {
    id: "tools-list",
    method: "GET",
    path: "/api/tools",
    label: "List / Search Tools",
    summary: "Filter the full registry by category, search query, status, or limit.",
    defaultQuery: "category=image&limit=5",
  },
  {
    id: "tool-detail",
    method: "GET",
    path: "/api/tools/{id}",
    label: "Get Tool by ID",
    summary: "Full metadata, privacy mode, and related tools for one registry item.",
    defaultPathParam: "ai-chat",
    pathParamLabel: "Tool ID or slug",
  },
  {
    id: "builder-list",
    method: "GET",
    path: "/api/tools/builder",
    label: "Builder Templates",
    summary: "List experimental tool builder templates.",
  },
  {
    id: "builder-post",
    method: "POST",
    path: "/api/tools/builder",
    label: "Match Tool Template",
    summary: "Map a plain-language description onto an existing tool template.",
    defaultBody: JSON.stringify(
      { description: "Compress PNG images for faster web pages without losing sharpness" },
      null,
      2,
    ),
  },
  {
    id: "health",
    method: "GET",
    path: "/api/health",
    label: "Health Check",
    summary: "Liveness probe and configuration presence flags (never secret values).",
  },
  {
    id: "openapi",
    method: "GET",
    path: "/api/openapi.json",
    label: "OpenAPI 3.1 Spec",
    summary: "Machine-readable schema for importing into Postman, Insomnia, or SDK tools.",
  },
];

const METHOD_STYLE: Record<HttpMethod, string> = {
  GET: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
  POST: "border-sky-500/30 bg-sky-500/10 text-sky-500",
};

export function ApiExplorer() {
  const [selectedId, setSelectedId] = React.useState(PRESETS[0]!.id);
  const preset = React.useMemo(
    () => PRESETS.find((item) => item.id === selectedId) ?? PRESETS[0]!,
    [selectedId],
  );

  const [pathParam, setPathParam] = React.useState(preset.defaultPathParam ?? "");
  const [queryString, setQueryString] = React.useState(preset.defaultQuery ?? "");
  const [bodyText, setBodyText] = React.useState(preset.defaultBody ?? "");
  const [loading, setLoading] = React.useState(false);
  const [copiedCurl, setCopiedCurl] = React.useState(false);
  const [copiedJson, setCopiedJson] = React.useState(false);
  const [result, setResult] = React.useState<{
    status: number;
    ok: boolean;
    durationMs: number;
    rateLimitRemaining: string | null;
    rateLimitLimit: string | null;
    json: string;
  } | null>(null);

  const handleSelectPreset = (nextId: string) => {
    const next = PRESETS.find((item) => item.id === nextId) ?? PRESETS[0]!;
    setSelectedId(next.id);
    setPathParam(next.defaultPathParam ?? "");
    setQueryString(next.defaultQuery ?? "");
    setBodyText(next.defaultBody ?? "");
    setResult(null);
  };

  const resolvedPath = React.useMemo(() => {
    let target = preset.path;
    if (target.includes("{id}")) {
      const safeId = encodeURIComponent(pathParam.trim() || "ai-chat");
      target = target.replace("{id}", safeId);
    }
    const cleanQuery = queryString.trim().replace(/^\?+/, "");
    return cleanQuery ? `${target}?${cleanQuery}` : target;
  }, [pathParam, preset.path, queryString]);

  const curlCommand = React.useMemo(() => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://your-domain";
    const fullUrl = `${origin}${resolvedPath}`;
    if (preset.method === "POST") {
      const singleLine = bodyText.replace(/\s+/g, " ").trim().replace(/'/g, "'\\''");
      return `curl -X POST "${fullUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '${singleLine}'`;
    }
    return `curl "${fullUrl}"`;
  }, [bodyText, preset.method, resolvedPath]);

  const runRequest = async () => {
    if (loading) return;
    setLoading(true);
    const started = performance.now();
    try {
      const init: RequestInit = {
        method: preset.method,
        headers:
          preset.method === "POST"
            ? { "Content-Type": "application/json", Accept: "application/json" }
            : { Accept: "application/json" },
      };
      if (preset.method === "POST") {
        init.body = bodyText;
      }

      const response = await fetch(resolvedPath, init);
      const durationMs = Math.max(1, Math.round(performance.now() - started));
      const rawText = await response.text();
      let pretty = rawText;
      try {
        pretty = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        // Keep raw response if not valid JSON.
      }

      setResult({
        status: response.status,
        ok: response.ok,
        durationMs,
        rateLimitRemaining: response.headers.get("x-ratelimit-remaining"),
        rateLimitLimit: response.headers.get("x-ratelimit-limit"),
        json: pretty,
      });
    } catch {
      toast.error("Request failed", "Could not reach this API endpoint.");
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (value: string, target: "curl" | "json") => {
    try {
      await navigator.clipboard.writeText(value);
      if (target === "curl") {
        setCopiedCurl(true);
        window.setTimeout(() => setCopiedCurl(false), 1800);
      } else {
        setCopiedJson(true);
        window.setTimeout(() => setCopiedJson(false), 1800);
      }
      toast.copied(target === "curl" ? "cURL command copied" : "JSON response copied");
    } catch {
      toast.error("Couldn't copy", "Your browser blocked clipboard access.");
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--surface-line)] pb-4">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
            Interactive API Explorer
          </h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
            Run live requests against this deployment and inspect responses, latency, and rate-limit headers.
          </p>
        </div>
        <a
          href="/api/openapi.json"
          download="balu-tools-openapi.json"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[12px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] sm:h-8"
        >
          <Download className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          <span>OpenAPI JSON</span>
        </a>
      </div>

      <div className="mt-4 grid gap-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,240px)_1fr]">
          <Field label="Endpoint">
            {({ id }) => (
              <Select
                id={id}
                value={selectedId}
                onChange={(event) => handleSelectPreset(event.target.value)}
              >
                {PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.method} · {item.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          <div className="flex flex-col justify-end gap-1.5">
            <span className="text-[12px] font-medium text-[var(--text-muted)]">Request URL</span>
            <div className="flex min-h-[40px] items-center gap-2 overflow-x-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-1.5">
              <span
                className={cn(
                  "shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold",
                  METHOD_STYLE[preset.method],
                )}
              >
                {preset.method}
              </span>
              <code className="whitespace-nowrap font-mono text-[12.5px] text-[var(--text-ink)]">
                {resolvedPath}
              </code>
            </div>
          </div>
        </div>

        <p className="text-[12.5px] text-[var(--text-muted)]">{preset.summary}</p>

        {preset.path.includes("{id}") ? (
          <Field label={preset.pathParamLabel ?? "ID"}>
            {({ id }) => (
              <Input
                id={id}
                value={pathParam}
                onChange={(event) => setPathParam(event.target.value)}
                placeholder="ai-chat"
                className="font-mono text-base sm:text-[13px]"
              />
            )}
          </Field>
        ) : null}

        {preset.method === "GET" && preset.id === "tools-list" ? (
          <Field
            label="Query string"
            hint="Supports category=, q=, status= (stable, beta, setup-required), and limit= (max 200)."
          >
            {({ id, describedBy }) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={queryString}
                onChange={(event) => setQueryString(event.target.value)}
                placeholder="category=image&limit=5"
                className="font-mono text-base sm:text-[13px]"
              />
            )}
          </Field>
        ) : null}

        {preset.method === "POST" ? (
          <Field label="JSON body">
            {({ id }) => (
              <Textarea
                id={id}
                rows={4}
                value={bodyText}
                onChange={(event) => setBodyText(event.target.value)}
                className="font-mono text-base sm:text-[12.5px]"
              />
            )}
          </Field>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={loading}
            onClick={() => void runRequest()}
          >
            {loading ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="size-3.5" aria-hidden="true" />
            )}
            Send request
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void copyText(curlCommand, "curl")}
          >
            {copiedCurl ? (
              <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            Copy cURL
          </Button>
          {result ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setResult(null)}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Clear
            </Button>
          ) : null}
        </div>

        {result ? (
          <div className="overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-canvas)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3.5 py-2 text-[12px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                <span
                  className={cn(
                    "font-semibold",
                    result.ok ? "text-emerald-500" : "text-brand-500",
                  )}
                >
                  HTTP {result.status}
                </span>
                <span className="text-[var(--text-muted)]">{result.durationMs} ms</span>
                {result.rateLimitRemaining !== null && result.rateLimitLimit !== null ? (
                  <span className="text-[var(--text-muted)]">
                    Rate limit: {result.rateLimitRemaining}/{result.rateLimitLimit}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => void copyText(result.json, "json")}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--surface-line)] bg-[var(--surface-card)] px-2 text-[11.5px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)]"
              >
                {copiedJson ? (
                  <Check className="size-3 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
                <span>Copy JSON</span>
              </button>
            </div>
            <pre className="max-h-[420px] overflow-auto p-4 font-mono text-[12px] leading-relaxed text-[var(--text-ink)]">
              {result.json}
            </pre>
          </div>
        ) : null}
      </div>
    </div>
  );
}
