"use client";

import * as React from "react";
import { Check, Copy, ExternalLink, Globe, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "@/lib/utils/toast";

interface FetchedPage {
  url: string;
  title: string;
  excerpt: string;
  text: string;
  charCount: number;
  durationMs: number;
}

interface UrlReaderDialogProps {
  open: boolean;
  onClose: () => void;
  onAttach?: (payload: { name: string; url: string; text: string }) => void;
  initialUrl?: string;
}

export function UrlReaderDialog({
  open,
  onClose,
  onAttach,
  initialUrl = "",
}: UrlReaderDialogProps) {
  const [url, setUrl] = React.useState(initialUrl);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<FetchedPage | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setUrl(initialUrl);
    setError(null);
    setResult(null);
    setCopied(false);
  }, [open, initialUrl]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  const handleFetch = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const cleaned = url.trim();
    if (!cleaned || loading) return;

    const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch("/api/plugins/fetch-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: candidate }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ ok: true } & FetchedPage)
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok) {
        setError(
          (data && "error" in data && data.error) ||
            "Could not extract readable text from that webpage.",
        );
        return;
      }

      setResult({
        url: data.url,
        title: data.title,
        excerpt: data.excerpt,
        text: data.text,
        charCount: data.charCount,
        durationMs: data.durationMs,
      });
    } catch {
      setError("Network error while reading that webpage. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
      toast.success("Copied webpage text");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const handleAttach = () => {
    if (!result || !onAttach) return;
    onAttach({
      name: result.title,
      url: result.url,
      text: `Source URL: ${result.url}\nTitle: ${result.title}\n\n${result.text}`,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="url-reader-dialog-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
    >
      <div className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
              <Globe className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="url-reader-dialog-title"
                className="truncate text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Read Webpage URL
              </h2>
              <p className="truncate text-[12px] text-[var(--text-muted)]">
                Extract clean readable text from any public webpage
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close webpage reader"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <form onSubmit={(event) => void handleFetch(event)} className="space-y-2">
            <label
              htmlFor="plugin-url-reader-input"
              className="block text-[12px] font-medium text-[var(--text-ink)]"
            >
              Public webpage URL
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="plugin-url-reader-input"
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://example.com/article"
                disabled={loading}
                className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3.5 text-base text-[var(--text-ink)] outline-none transition-colors focus:border-[var(--text-muted)] sm:h-10 sm:text-sm"
              />
              <button
                type="submit"
                disabled={loading || !url.trim()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-40 sm:h-10"
              >
                {loading ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Reading…</span>
                  </>
                ) : (
                  <span>Read page</span>
                )}
              </button>
            </div>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              Only public web pages are supported. Private or local network addresses are blocked.
            </p>
          </form>

          {error ? (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-500">
              {error}
            </p>
          ) : null}

          {result ? (
            <div className="space-y-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-[var(--text-ink)]">
                    {result.title}
                  </p>
                  <p className="mt-0.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                    {result.charCount.toLocaleString()} chars · {result.durationMs} ms
                  </p>
                </div>
                <a
                  href={result.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-brand-500 hover:underline"
                >
                  <span>Open</span>
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--text-ink)]">
                {result.text.slice(0, 3500)}
                {result.text.length > 3500 ? "\n\n… (full text included when copied or attached)" : ""}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-[var(--surface-line)] px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] sm:h-10"
          >
            Close
          </button>
          {result ? (
            <>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:border-[var(--surface-line-strong)] sm:h-10"
              >
                {copied ? (
                  <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                <span>{copied ? "Copied" : "Copy text"}</span>
              </button>
              {onAttach ? (
                <button
                  type="button"
                  onClick={handleAttach}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 sm:h-10"
                >
                  <Paperclip className="size-3.5" aria-hidden="true" />
                  <span>Attach to AI Chat</span>
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
