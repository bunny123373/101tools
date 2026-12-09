"use client";

import * as React from "react";
import { Check, Copy, Loader2, Paperclip, Play, Webhook, X } from "lucide-react";
import type { CustomPlugin } from "@/lib/plugins/registry";
import { toast } from "@/lib/utils/toast";

interface WebhookResult {
  status: number;
  okStatus: boolean;
  durationMs: number;
  contentType: string;
  body: string;
}

interface WebhookRunDialogProps {
  open: boolean;
  plugin: CustomPlugin | null;
  onClose: () => void;
  onAttach?: (payload: { name: string; text: string }) => void;
}

export function WebhookRunDialog({
  open,
  plugin,
  onClose,
  onAttach,
}: WebhookRunDialogProps) {
  const [input, setInput] = React.useState("");
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<WebhookResult | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setInput("");
    setError(null);
    setResult(null);
    setCopied(false);
  }, [open, plugin?.id]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !running) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, running, onClose]);

  if (!open || !plugin) return null;

  const usesInputSlot =
    Boolean(plugin.webhookBodyTemplate?.includes("{{input}}")) ||
    Boolean(plugin.webhookUrl?.includes("{{input}}"));

  const handleRun = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!plugin.webhookUrl || running) return;

    setRunning(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch("/api/plugins/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: plugin.webhookUrl,
          method: plugin.webhookMethod ?? "POST",
          headers: plugin.webhookHeaders ?? [],
          bodyTemplate: plugin.webhookBodyTemplate ?? "",
          input,
        }),
      });

      const data = (await res.json().catch(() => null)) as
        | ({ ok: true } & WebhookResult)
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok) {
        setError(
          (data && "error" in data && data.error) || "Webhook request could not be completed.",
        );
        return;
      }

      setResult({
        status: data.status,
        okStatus: data.okStatus,
        durationMs: data.durationMs,
        contentType: data.contentType,
        body: data.body,
      });
    } catch {
      setError("Network error while running that webhook.");
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.body);
      setCopied(true);
      toast.success("Copied webhook response");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const handleAttach = () => {
    if (!result || !onAttach) return;
    onAttach({
      name: `${plugin.name} response`,
      text: `Webhook Plugin: ${plugin.name}\nEndpoint: ${plugin.webhookMethod ?? "POST"} ${plugin.webhookUrl ?? ""}\nHTTP Status: ${result.status}\n\n${result.body}`,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="webhook-run-dialog-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !running) onClose();
      }}
    >
      <div className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
              <Webhook className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="webhook-run-dialog-title"
                className="truncate text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Run {plugin.name}
              </h2>
              <p className="truncate font-mono text-[11.5px] text-[var(--text-muted)]">
                {plugin.webhookMethod ?? "POST"} · {plugin.webhookUrl}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            aria-label="Close webhook runner"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {plugin.description ? (
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {plugin.description}
            </p>
          ) : null}

          <form onSubmit={(event) => void handleRun(event)} className="space-y-3">
            {usesInputSlot ? (
              <div>
                <label
                  htmlFor="webhook-run-input"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  Input value for <code className="font-mono">{"{{input}}"}</code>
                </label>
                <textarea
                  id="webhook-run-input"
                  rows={3}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  disabled={running}
                  placeholder="Enter text or query parameter to pass to this webhook…"
                  className="mt-1.5 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 py-2 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Executes via Balu Tools server with HTTPS-only protection and 10 s timeout.
              </p>
              <button
                type="submit"
                disabled={running}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 disabled:opacity-40"
              >
                {running ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Running…</span>
                  </>
                ) : (
                  <>
                    <Play className="size-3.5" aria-hidden="true" />
                    <span>Run webhook</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {error ? (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-500">
              {error}
            </p>
          ) : null}

          {result ? (
            <div className="space-y-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                <span
                  className={
                    result.okStatus
                      ? "font-semibold text-emerald-500"
                      : "font-semibold text-amber-500"
                  }
                >
                  HTTP {result.status}
                </span>
                <span className="text-[var(--text-muted)]">
                  {result.durationMs} ms · {result.contentType.split(";")[0]}
                </span>
              </div>
              <pre className="max-h-60 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--text-ink)]">
                {result.body || "(Empty response body)"}
              </pre>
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
                <span>{copied ? "Copied" : "Copy response"}</span>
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
