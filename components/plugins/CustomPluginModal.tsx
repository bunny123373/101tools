"use client";

import * as React from "react";
import { Loader2, Play, Sparkles, Webhook, X } from "lucide-react";
import {
  PLUGIN_LIMITS,
  sanitizeSlashCommand,
  sanitizeWebhookHeaders,
  type CustomPlugin,
  type CustomPluginDraft,
  type CustomPluginKind,
  type CustomPluginOutputStyle,
  type WebhookMethod,
} from "@/lib/plugins/registry";
import { cn } from "@/lib/utils/cn";

interface CustomPluginModalProps {
  open: boolean;
  editingPlugin?: CustomPlugin | null;
  onClose: () => void;
  onSave: (draft: CustomPluginDraft, existingId?: string) => Promise<void>;
}

interface TestOutcome {
  status: number;
  okStatus: boolean;
  durationMs: number;
  body: string;
}

export function CustomPluginModal({
  open,
  editingPlugin,
  onClose,
  onSave,
}: CustomPluginModalProps) {
  const [kind, setKind] = React.useState<CustomPluginKind>("prompt");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [slashCommand, setSlashCommand] = React.useState("");
  const [promptInstruction, setPromptInstruction] = React.useState("");
  const [outputStyle, setOutputStyle] = React.useState<CustomPluginOutputStyle>("chat");
  const [webhookUrl, setWebhookUrl] = React.useState("");
  const [webhookMethod, setWebhookMethod] = React.useState<WebhookMethod>("POST");
  const [webhookHeadersText, setWebhookHeadersText] = React.useState("");
  const [webhookBodyTemplate, setWebhookBodyTemplate] = React.useState('{"query": "{{input}}"}');
  const [testInput, setTestInput] = React.useState("Hello from Balu Tools");
  const [testing, setTesting] = React.useState(false);
  const [testOutcome, setTestOutcome] = React.useState<TestOutcome | null>(null);
  const [testError, setTestError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    if (editingPlugin) {
      setKind(editingPlugin.kind);
      setName(editingPlugin.name);
      setDescription(editingPlugin.description);
      setSlashCommand(editingPlugin.slashCommand ?? "");
      setPromptInstruction(editingPlugin.promptInstruction ?? "");
      setOutputStyle(editingPlugin.outputStyle ?? "chat");
      setWebhookUrl(editingPlugin.webhookUrl ?? "");
      setWebhookMethod(editingPlugin.webhookMethod ?? "POST");
      setWebhookHeadersText((editingPlugin.webhookHeaders ?? []).join("\n"));
      setWebhookBodyTemplate(editingPlugin.webhookBodyTemplate ?? '{"query": "{{input}}"}');
    } else {
      setKind("prompt");
      setName("");
      setDescription("");
      setSlashCommand("");
      setPromptInstruction("");
      setOutputStyle("chat");
      setWebhookUrl("");
      setWebhookMethod("POST");
      setWebhookHeadersText("");
      setWebhookBodyTemplate('{"query": "{{input}}"}');
    }
    setTestInput("Hello from Balu Tools");
    setTestOutcome(null);
    setTestError(null);
    setError(null);
  }, [open, editingPlugin]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !testing) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, saving, testing, onClose]);

  if (!open) return null;

  const parsedHeaders = sanitizeWebhookHeaders(
    webhookHeadersText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );

  const normalizedSlash = sanitizeSlashCommand(slashCommand);

  const handleTestWebhook = async () => {
    const cleanUrl = webhookUrl.trim();
    if (!/^https:\/\/.+$/i.test(cleanUrl)) {
      setTestError("Enter a valid https:// endpoint URL before testing.");
      return;
    }

    setTesting(true);
    setTestError(null);
    setTestOutcome(null);
    try {
      const res = await fetch("/api/plugins/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: cleanUrl,
          method: webhookMethod,
          headers: parsedHeaders,
          bodyTemplate: webhookMethod === "POST" ? webhookBodyTemplate : "",
          input: testInput,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ ok: true } & TestOutcome)
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok) {
        setTestError(
          (data && "error" in data && data.error) || "Test request failed.",
        );
        return;
      }
      setTestOutcome({
        status: data.status,
        okStatus: data.okStatus,
        durationMs: data.durationMs,
        body: data.body,
      });
    } catch {
      setTestError("Network error while testing endpoint.");
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;

    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError("Plugin name must be at least 2 characters.");
      return;
    }

    if (kind === "prompt" && promptInstruction.trim().length < 5) {
      setError("Add a prompt instruction so AI Chat knows how to apply this plugin.");
      return;
    }

    if (kind === "webhook" && !/^https:\/\/.+$/i.test(webhookUrl.trim())) {
      setError("Webhook URL must start with https://");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const draft: CustomPluginDraft = {
        name: cleanName.slice(0, PLUGIN_LIMITS.nameMax),
        description: description.trim().slice(0, PLUGIN_LIMITS.descriptionMax),
        kind,
        enabled: editingPlugin ? editingPlugin.enabled : true,
        ...(kind === "prompt"
          ? {
              slashCommand: normalizedSlash || undefined,
              promptInstruction: promptInstruction.trim().slice(0, PLUGIN_LIMITS.promptInstructionMax),
              outputStyle,
            }
          : {
              webhookUrl: webhookUrl.trim().slice(0, PLUGIN_LIMITS.webhookUrlMax),
              webhookMethod,
              webhookHeaders: parsedHeaders,
              webhookBodyTemplate:
                webhookMethod === "POST"
                  ? webhookBodyTemplate.trim().slice(0, PLUGIN_LIMITS.webhookBodyTemplateMax)
                  : undefined,
            }),
      };

      await onSave(draft, editingPlugin?.id);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save plugin.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-plugin-modal-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving && !testing) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5 sm:px-5">
          <div>
            <h2
              id="custom-plugin-modal-title"
              className="text-[15px] font-semibold text-[var(--text-ink)]"
            >
              {editingPlugin ? "Edit Custom Plugin" : "Create Custom Plugin"}
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Build a reusable AI skill prompt or connect a custom HTTPS API webhook
            </p>
          </div>
          <button
            type="button"
            disabled={saving || testing}
            onClick={onClose}
            aria-label="Close plugin builder"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {/* Kind switcher */}
            <div>
              <span className="block text-[12px] font-medium text-[var(--text-ink)]">
                Plugin type
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setKind("prompt")}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    kind === "prompt"
                      ? "border-brand-500 bg-brand-500/10 text-[var(--text-ink)]"
                      : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <Sparkles className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">Prompt / Skill</p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      Slash command &amp; AI instruction
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setKind("webhook")}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    kind === "webhook"
                      ? "border-brand-500 bg-brand-500/10 text-[var(--text-ink)]"
                      : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <Webhook className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">Webhook / API</p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      HTTPS GET or POST endpoint
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Common fields */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="custom-plugin-name"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  Plugin name
                </label>
                <input
                  id="custom-plugin-name"
                  type="text"
                  value={name}
                  maxLength={PLUGIN_LIMITS.nameMax}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={kind === "prompt" ? "Release Notes Writer" : "Weather Lookup API"}
                  className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="custom-plugin-description"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  Short description
                </label>
                <input
                  id="custom-plugin-description"
                  type="text"
                  value={description}
                  maxLength={PLUGIN_LIMITS.descriptionMax}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="What does this plugin help you accomplish?"
                  className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>
            </div>

            {kind === "prompt" ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="custom-plugin-slash"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      Slash command (optional)
                    </label>
                    <input
                      id="custom-plugin-slash"
                      type="text"
                      value={slashCommand}
                      maxLength={PLUGIN_LIMITS.slashCommandMax + 1}
                      onChange={(event) => setSlashCommand(event.target.value)}
                      placeholder="/release-notes"
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    />
                    {normalizedSlash ? (
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        Trigger in AI Chat with <code className="font-mono">/{normalizedSlash}</code>
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label
                      htmlFor="custom-plugin-style"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      Output preference
                    </label>
                    <select
                      id="custom-plugin-style"
                      value={outputStyle}
                      onChange={(event) =>
                        setOutputStyle(event.target.value === "docs" ? "docs" : "chat")
                      }
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    >
                      <option value="chat">Conversational chat reply</option>
                      <option value="docs">Structured document (Docs-ready)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="custom-plugin-instruction"
                    className="block text-[12px] font-medium text-[var(--text-ink)]"
                  >
                    Prompt instructions
                  </label>
                  <textarea
                    id="custom-plugin-instruction"
                    rows={5}
                    value={promptInstruction}
                    maxLength={PLUGIN_LIMITS.promptInstructionMax}
                    onChange={(event) => setPromptInstruction(event.target.value)}
                    placeholder="Example: Whenever I share commit messages or bullet points, write clean user-facing release notes grouped under New Features, Improvements, and Fixes."
                    className="mt-1 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 py-2 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                  />
                  <p className="mt-1 text-right text-[11px] tabular-nums text-[var(--text-muted)]">
                    {promptInstruction.length.toLocaleString()} /{" "}
                    {PLUGIN_LIMITS.promptInstructionMax.toLocaleString()}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-[110px_minmax(0,1fr)]">
                  <div>
                    <label
                      htmlFor="custom-plugin-method"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      Method
                    </label>
                    <select
                      id="custom-plugin-method"
                      value={webhookMethod}
                      onChange={(event) =>
                        setWebhookMethod(event.target.value === "GET" ? "GET" : "POST")
                      }
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 font-mono text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    >
                      <option value="POST">POST</option>
                      <option value="GET">GET</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="custom-plugin-url"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      HTTPS Endpoint URL
                    </label>
                    <input
                      id="custom-plugin-url"
                      type="url"
                      value={webhookUrl}
                      maxLength={PLUGIN_LIMITS.webhookUrlMax}
                      onChange={(event) => setWebhookUrl(event.target.value)}
                      placeholder="https://api.example.com/v1/hook"
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 font-mono text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="custom-plugin-headers"
                    className="block text-[12px] font-medium text-[var(--text-ink)]"
                  >
                    Optional headers (one <code className="font-mono">Key: Value</code> per line, max 6)
                  </label>
                  <textarea
                    id="custom-plugin-headers"
                    rows={2}
                    value={webhookHeadersText}
                    onChange={(event) => setWebhookHeadersText(event.target.value)}
                    placeholder="Accept: application/json"
                    className="mt-1 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2 font-mono text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                  />
                </div>

                {webhookMethod === "POST" ? (
                  <div>
                    <label
                      htmlFor="custom-plugin-body"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      Body template (use <code className="font-mono">{"{{input}}"}</code> for user text)
                    </label>
                    <textarea
                      id="custom-plugin-body"
                      rows={3}
                      value={webhookBodyTemplate}
                      maxLength={PLUGIN_LIMITS.webhookBodyTemplateMax}
                      onChange={(event) => setWebhookBodyTemplate(event.target.value)}
                      className="mt-1 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2 font-mono text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    />
                  </div>
                ) : null}

                {/* Test endpoint panel */}
                <div className="space-y-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[var(--text-ink)]">
                      Test endpoint
                    </span>
                    <button
                      type="button"
                      disabled={testing || !webhookUrl.trim()}
                      onClick={() => void handleTestWebhook()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-3 text-[12px] font-medium text-[var(--text-ink)] hover:border-brand-500 disabled:opacity-40"
                    >
                      {testing ? (
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Play className="size-3.5 text-brand-500" aria-hidden="true" />
                      )}
                      <span>{testing ? "Testing…" : "Send test request"}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={testInput}
                    onChange={(event) => setTestInput(event.target.value)}
                    placeholder="Sample {{input}} value for test"
                    aria-label="Sample input for webhook test"
                    className="h-9 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-xs"
                  />
                  {testError ? (
                    <p className="text-[12px] text-amber-500">{testError}</p>
                  ) : null}
                  {testOutcome ? (
                    <div className="space-y-1.5">
                      <p className="text-[11.5px] tabular-nums text-[var(--text-muted)]">
                        <span
                          className={
                            testOutcome.okStatus
                              ? "font-semibold text-emerald-500"
                              : "font-semibold text-amber-500"
                          }
                        >
                          HTTP {testOutcome.status}
                        </span>{" "}
                        · {testOutcome.durationMs} ms
                      </p>
                      <pre className="max-h-32 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-2.5 font-mono text-[11px] whitespace-pre-wrap text-[var(--text-ink)]">
                        {testOutcome.body.slice(0, 1200) || "(Empty response)"}
                      </pre>
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            {error ? (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse gap-2 border-t border-[var(--surface-line)] px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] disabled:opacity-40 sm:h-10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || name.trim().length < 2}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 disabled:opacity-40 sm:h-10"
            >
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Saving…</span>
                </>
              ) : (
                <span>{editingPlugin ? "Save changes" : "Create plugin"}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
