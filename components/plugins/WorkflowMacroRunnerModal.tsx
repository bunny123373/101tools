"use client";

import * as React from "react";
import {
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  Play,
  Workflow,
  X,
} from "lucide-react";
import { WORKFLOW_MACROS, type WorkflowMacro } from "@/lib/plugins/registry";
import { runChat } from "@/components/tools/workspaces/ai/ai-client";
import { GoogleDocsExportDialog } from "@/components/docs/GoogleDocsExportDialog";
import { CalendarQuickEventDialog } from "@/components/calendar/CalendarQuickEventDialog";
import { GoogleCalendarPickerDialog } from "@/components/calendar/GoogleCalendarPickerDialog";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";

interface WorkflowMacroRunnerModalProps {
  open: boolean;
  initialMacroId?: WorkflowMacro["id"];
  onClose: () => void;
}

function cleanLocalNotes(raw: string): { text: string; removedLines: number } {
  const seen = new Set<string>();
  const kept: string[] = [];
  let removed = 0;

  for (const line of raw.replace(/\r\n/g, "\n").split("\n")) {
    const normalized = line.replace(/[ \t]+/g, " ").trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    kept.push(normalized);
  }

  return { text: kept.join("\n"), removedLines: removed };
}

function profileJsonPayload(raw: string): { summary: string; pretty: string } {
  const parsed = JSON.parse(raw) as unknown;
  const pretty = JSON.stringify(parsed, null, 2);

  if (Array.isArray(parsed)) {
    const sampleKeys = new Set<string>();
    for (const item of parsed.slice(0, 25)) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        for (const key of Object.keys(item as Record<string, unknown>)) {
          sampleKeys.add(key);
        }
      }
    }
    const keysLine = sampleKeys.size > 0 ? [...sampleKeys].slice(0, 16).join(", ") : "(primitives)";
    return {
      summary: `Array with ${parsed.length} items · Detected fields: ${keysLine}`,
      pretty: pretty.slice(0, 14_000),
    };
  }

  if (parsed && typeof parsed === "object") {
    const keys = Object.keys(parsed as Record<string, unknown>);
    return {
      summary: `JSON object with ${keys.length} top-level keys (${keys.slice(0, 16).join(", ")})`,
      pretty: pretty.slice(0, 14_000),
    };
  }

  return {
    summary: `JSON primitive (${typeof parsed})`,
    pretty: pretty.slice(0, 14_000),
  };
}

export function WorkflowMacroRunnerModal({
  open,
  initialMacroId,
  onClose,
}: WorkflowMacroRunnerModalProps) {
  const [selectedId, setSelectedId] = React.useState<WorkflowMacro["id"]>(
    initialMacroId ?? WORKFLOW_MACROS[0]!.id,
  );
  const [inputValue, setInputValue] = React.useState("");
  const [calendarContext, setCalendarContext] = React.useState<{
    name: string;
    text: string;
  } | null>(null);
  const [activeStep, setActiveStep] = React.useState<number>(-1);
  const [stepNote, setStepNote] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [output, setOutput] = React.useState<string | null>(null);
  const [outputTitle, setOutputTitle] = React.useState<string>("");
  const [copied, setCopied] = React.useState(false);

  const [calendarPickerOpen, setCalendarPickerOpen] = React.useState(false);
  const [docsExportOpen, setDocsExportOpen] = React.useState(false);
  const [calendarExportOpen, setCalendarExportOpen] = React.useState(false);

  const macro =
    WORKFLOW_MACROS.find((item) => item.id === selectedId) ?? WORKFLOW_MACROS[0]!;

  React.useEffect(() => {
    if (!open) return;
    if (initialMacroId) {
      setSelectedId(initialMacroId);
    }
    setInputValue("");
    setCalendarContext(null);
    setActiveStep(-1);
    setStepNote(null);
    setError(null);
    setOutput(null);
    setCopied(false);
  }, [open, initialMacroId]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !running && !calendarPickerOpen && !docsExportOpen && !calendarExportOpen) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, running, calendarPickerOpen, docsExportOpen, calendarExportOpen, onClose]);

  if (!open) return null;

  const handleSelectMacro = (id: WorkflowMacro["id"]) => {
    if (running) return;
    setSelectedId(id);
    setInputValue("");
    setCalendarContext(null);
    setActiveStep(-1);
    setStepNote(null);
    setError(null);
    setOutput(null);
  };

  const handleRunMacro = async (event: React.FormEvent) => {
    event.preventDefault();
    if (running) return;

    setRunning(true);
    setError(null);
    setOutput(null);
    setActiveStep(0);
    setStepNote(null);

    try {
      let preparedPrompt = "";
      let resolvedTitle = macro.defaultOutputTitle;

      if (macro.inputKind === "url") {
        const rawUrl = inputValue.trim();
        if (!rawUrl) {
          throw new Error("Enter a public webpage URL to research.");
        }
        const candidate = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        const res = await fetch("/api/plugins/fetch-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: candidate }),
        });
        const data = (await res.json().catch(() => null)) as
          | { ok: true; title: string; url: string; text: string; charCount: number }
          | { ok: false; error?: string }
          | null;

        if (!res.ok || !data || !data.ok) {
          throw new Error(
            (data && "error" in data && data.error) || "Could not read that webpage.",
          );
        }
        setStepNote(`Extracted ${data.charCount.toLocaleString()} characters from "${data.title}"`);
        resolvedTitle = `Brief — ${data.title}`.slice(0, 120);
        preparedPrompt = `Webpage Title: ${data.title}\nURL: ${data.url}\n\nExtracted Content:\n${data.text}`;
      } else if (macro.inputKind === "text") {
        if (inputValue.trim().length < 10) {
          throw new Error("Paste at least a few lines of rough notes to organize.");
        }
        const cleaned = cleanLocalNotes(inputValue);
        setStepNote(
          cleaned.removedLines > 0
            ? `Normalized notes locally and removed ${cleaned.removedLines} duplicate line${cleaned.removedLines === 1 ? "" : "s"}`
            : "Normalized whitespace and structure locally",
        );
        preparedPrompt = `Cleaned Notes:\n${cleaned.text}`;
      } else if (macro.inputKind === "json") {
        if (!inputValue.trim()) {
          throw new Error("Paste a valid JSON array or object to analyze.");
        }
        let profiled: { summary: string; pretty: string };
        try {
          profiled = profileJsonPayload(inputValue);
        } catch {
          throw new Error("That input is not valid JSON. Check brackets, quotes, and commas.");
        }
        setStepNote(profiled.summary);
        preparedPrompt = `JSON Profile: ${profiled.summary}\n\nFormatted JSON Data:\n${profiled.pretty}`;
      } else if (macro.inputKind === "calendar") {
        if (!calendarContext && inputValue.trim().length < 5) {
          throw new Error("Pick an upcoming Google Calendar event or enter meeting details below.");
        }
        setStepNote(
          calendarContext
            ? `Loaded "${calendarContext.name}" from Google Calendar`
            : "Prepared manual meeting context",
        );
        resolvedTitle = calendarContext
          ? `Prep — ${calendarContext.name}`.slice(0, 120)
          : macro.defaultOutputTitle;
        preparedPrompt = [
          calendarContext ? `Calendar Event:\n${calendarContext.text}` : "",
          inputValue.trim() ? `Additional Context & Goals:\n${inputValue.trim()}` : "",
        ]
          .filter(Boolean)
          .join("\n\n");
      }

      setActiveStep(1);
      const chatResult = await runChat({
        task: macro.aiTask,
        prompt: preparedPrompt.slice(0, 28_000),
        options: { format: "markdown" },
        extraInstructions: macro.systemInstruction,
      });

      setActiveStep(2);
      setOutputTitle(resolvedTitle);
      setOutput(chatResult.output);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Workflow macro failed. Try again.");
      setActiveStep(-1);
    } finally {
      setRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      toast.success("Copied workflow output");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-macro-runner-title"
        className="fixed inset-0 z-[85] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
        onClick={(event) => {
          if (event.target === event.currentTarget && !running) onClose();
        }}
      >
        <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
                <Workflow className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="workflow-macro-runner-title"
                  className="truncate text-[15px] font-semibold text-[var(--text-ink)]"
                >
                  Chained Workflow Macros
                </h2>
                <p className="truncate text-[12px] text-[var(--text-muted)]">
                  Run multi-step Balu Tools + Gemini pipelines and export to Docs or Calendar
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={running}
              onClick={onClose}
              aria-label="Close workflow runner"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* Recipe selector */}
          <div className="scrollbar-none flex items-center gap-1.5 overflow-x-auto border-b border-[var(--surface-line)] px-4 py-2.5 sm:px-5">
            {WORKFLOW_MACROS.map((item) => {
              const active = item.id === macro.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={running}
                  onClick={() => handleSelectMacro(item.id)}
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-[12px] font-medium transition-colors",
                    active
                      ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                      : "bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {item.name}
                </button>
              );
            })}
          </div>

          {/* Body */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {macro.description}
            </p>

            {/* Pipeline step tracker */}
            <ol className="grid gap-2 sm:grid-cols-3">
              {macro.steps.map((stepLabel, idx) => {
                const isDone = activeStep > idx || (activeStep === 2 && idx === 2 && Boolean(output));
                const isActive = running && activeStep === idx;
                return (
                  <li
                    key={stepLabel}
                    className={cn(
                      "flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px] transition-colors",
                      isDone
                        ? "border-emerald-500/30 bg-emerald-500/[0.06] text-[var(--text-ink)]"
                        : isActive
                          ? "border-brand-500/50 bg-brand-500/[0.06] text-[var(--text-ink)]"
                          : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/40 text-[var(--text-muted)]",
                    )}
                  >
                    {isDone ? (
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
                    ) : isActive ? (
                      <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-brand-500" aria-hidden="true" />
                    ) : (
                      <span className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                        {idx + 1}.
                      </span>
                    )}
                    <span className="leading-snug">{stepLabel}</span>
                  </li>
                );
              })}
            </ol>

            {/* Input form */}
            <form onSubmit={(event) => void handleRunMacro(event)} className="space-y-3">
              {macro.inputKind === "calendar" ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-[var(--text-ink)]">
                      {calendarContext
                        ? `Selected: ${calendarContext.name}`
                        : "Pick an upcoming event from Google Calendar"}
                    </p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      {calendarContext
                        ? "Event schedule, guests, and notes loaded for prep"
                        : "Optional — you can also type meeting details manually below"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => setCalendarPickerOpen(true)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-3 text-[12px] font-medium text-[var(--text-ink)] hover:border-brand-500"
                  >
                    <Calendar className="size-3.5 text-brand-500" aria-hidden="true" />
                    <span>{calendarContext ? "Change event" : "Pick from Calendar"}</span>
                  </button>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="macro-runner-input"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  {macro.inputLabel}
                </label>
                {macro.inputKind === "url" ? (
                  <input
                    id="macro-runner-input"
                    type="url"
                    value={inputValue}
                    onChange={(event) => setInputValue(event.target.value)}
                    disabled={running}
                    placeholder={macro.inputPlaceholder}
                    className="mt-1.5 h-11 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3.5 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:h-10 sm:text-sm"
                  />
                ) : (
                  <textarea
                    id="macro-runner-input"
                    rows={macro.inputKind === "calendar" ? 3 : 5}
                    value={inputValue}
                    onChange={(event) => setInputValue(event.target.value)}
                    disabled={running}
                    placeholder={macro.inputPlaceholder}
                    className={cn(
                      "mt-1.5 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3.5 py-2.5 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm",
                      macro.inputKind === "json" && "font-mono",
                    )}
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                {stepNote ? (
                  <p className="truncate text-[12px] text-[var(--text-muted)]">{stepNote}</p>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={running}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 disabled:opacity-40"
                >
                  {running ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      <span>Running workflow…</span>
                    </>
                  ) : (
                    <>
                      <Play className="size-3.5" aria-hidden="true" />
                      <span>Run macro</span>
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

            {output ? (
              <div className="space-y-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                    {outputTitle}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] hover:border-[var(--surface-line-strong)]"
                    >
                      {copied ? (
                        <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
                      ) : (
                        <Copy className="size-3.5" aria-hidden="true" />
                      )}
                      <span>{copied ? "Copied" : "Copy"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDocsExportOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] hover:border-brand-500"
                    >
                      <FileText className="size-3.5 text-brand-500" aria-hidden="true" />
                      <span>Save to Docs</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarExportOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] hover:border-brand-500"
                    >
                      <CalendarPlus className="size-3.5 text-brand-500" aria-hidden="true" />
                      <span>Add to Calendar</span>
                    </button>
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5 text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--text-ink)]">
                  {output}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <GoogleCalendarPickerDialog
        open={calendarPickerOpen}
        onClose={() => setCalendarPickerOpen(false)}
        onSelectCalendar={(payload) => setCalendarContext(payload)}
      />

      <GoogleDocsExportDialog
        open={docsExportOpen}
        onClose={() => setDocsExportOpen(false)}
        defaultTitle={outputTitle || macro.defaultOutputTitle}
        content={output ?? ""}
      />

      <CalendarQuickEventDialog
        open={calendarExportOpen}
        onClose={() => setCalendarExportOpen(false)}
        defaultTitle={outputTitle || macro.defaultOutputTitle}
        defaultDescription={output ?? ""}
      />
    </>
  );
}
