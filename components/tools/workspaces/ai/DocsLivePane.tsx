"use client";

import * as React from "react";
import { CalendarPlus, Download, Eye, FileText, GraduationCap, PencilLine, Printer, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";
import { CHAT_THREAD_LIMITS } from "@/lib/ai/chat-threads";
import { isQuestionPaperContent } from "@/lib/ai/chat-pdf";
import { CopyButton } from "@/components/tools/DownloadButton";
import { Textarea } from "@/components/ui/form";
import { ChatMarkdown } from "./ChatMarkdown";

const REFINE_ACTIONS = [
  {
    id: "polish",
    label: "Polish",
    instruction: "Polish the tone, clarity, and structure of this document while keeping every key fact and section.",
  },
  {
    id: "shorten",
    label: "Shorten",
    instruction: "Tighten this document to roughly half its length while preserving the essential points and takeaways.",
  },
  {
    id: "expand",
    label: "Expand",
    instruction: "Expand this document with deeper detail, concrete examples, and practical next steps.",
  },
  {
    id: "summary",
    label: "Executive summary",
    instruction: "Add a crisp executive summary section at the top of this document before the main body.",
  },
  {
    id: "actions",
    label: "Action items",
    instruction: "Add a structured action-items checklist table (Task, Owner, Priority, Target Date) at the end of this document.",
  },
] as const;

function downloadMarkdownFile(title: string, content: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeName =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 64) || "document";
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface DocsLivePaneProps {
  title: string;
  content: string;
  streaming?: boolean;
  onTitleChange: (title: string) => void;
  onContentChange: (content: string) => void;
  onDownloadDoc: (title: string, content: string) => void;
  onExportPdf?: (title: string, content: string) => void;
  onPrintDoc?: (title: string, content: string) => void;
  onSaveToGoogleDocs: (title: string, content: string) => void;
  onAddToCalendar: (title: string, content: string) => void;
  onRefine?: (instruction: string) => void;
  onClose?: () => void;
  className?: string;
}

export function DocsLivePane({
  title,
  content,
  streaming = false,
  onTitleChange,
  onContentChange,
  onDownloadDoc,
  onExportPdf,
  onPrintDoc,
  onSaveToGoogleDocs,
  onAddToCalendar,
  onRefine,
  onClose,
  className,
}: DocsLivePaneProps) {
  const [viewMode, setViewMode] = React.useState<"preview" | "edit">("preview");

  React.useEffect(() => {
    if (streaming) {
      setViewMode("preview");
    }
  }, [streaming]);

  const hasContent = content.trim().length > 0;
  const wordCount = React.useMemo(
    () => (hasContent ? content.trim().split(/\s+/).filter(Boolean).length : 0),
    [content, hasContent],
  );
  const readMinutes = Math.max(1, Math.ceil(wordCount / 220));
  const resolvedTitle = title.trim() || "Untitled document";
  const isQuestionPaper = React.useMemo(() => isQuestionPaperContent(content), [content]);

  return (
    <section
      aria-label="Live document pane"
      className={cn(
        "flex h-full min-h-0 flex-col bg-[var(--surface-card)]",
        className,
      )}
    >
      {/* Top document header */}
      <div className="flex flex-col gap-2.5 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/40 px-3.5 py-2.5 sm:px-4">
        <div className="flex items-center gap-2">
          <FileText className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
          <input
            type="text"
            value={title}
            maxLength={CHAT_THREAD_LIMITS.docTitleMax}
            onChange={(event) => onTitleChange(event.target.value)}
            placeholder="Document title"
            aria-label="Document title"
            className="min-w-0 flex-1 bg-transparent text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none sm:text-[14px]"
          />
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document pane"
              className="grid size-9 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-7"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("preview")}
              aria-pressed={viewMode === "preview"}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors sm:h-7",
                viewMode === "preview"
                  ? "bg-[var(--surface-card-2)] text-[var(--text-ink)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              )}
            >
              <Eye className="size-3.5" aria-hidden="true" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("edit")}
              aria-pressed={viewMode === "edit"}
              disabled={streaming}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50 sm:h-7",
                viewMode === "edit"
                  ? "bg-[var(--surface-card-2)] text-[var(--text-ink)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
              )}
            >
              <PencilLine className="size-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>

          <div className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
            {streaming
              ? "Drafting live…"
              : hasContent
                ? `${formatNumber(wordCount)} words · ${readMinutes} min read`
                : "Empty draft"}
          </div>
        </div>
      </div>

      {/* One-tap AI refine bar when a draft is open */}
      {hasContent && onRefine ? (
        <div
          aria-label="Refine document with AI"
          className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--surface-line)] bg-[var(--surface-canvas)]/70 px-3 py-2 [scrollbar-width:none] sm:px-4 [&::-webkit-scrollbar]:hidden"
        >
          <Sparkles className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />
          {REFINE_ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={streaming}
              onClick={() => onRefine(action.instruction)}
              className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium whitespace-nowrap text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)] disabled:opacity-45 sm:h-7"
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Document body */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {viewMode === "edit" ? (
          <div className="flex h-full min-h-[280px] flex-col p-3 sm:p-4">
            <Textarea
              value={content}
              maxLength={CHAT_THREAD_LIMITS.docContentMax}
              onChange={(event) => onContentChange(event.target.value)}
              placeholder="Write or refine your Markdown document here. Changes autosave with this thread."
              aria-label="Document Markdown editor"
              className="min-h-[260px] flex-1 resize-none border-[var(--surface-line)] bg-[var(--surface-card-2)]/30 font-mono text-base leading-relaxed text-[var(--text-ink)] sm:text-[15px]"
            />
          </div>
        ) : hasContent ? (
          <div className="mx-auto w-full max-w-[720px] px-4 py-5 sm:px-7 sm:py-6">
            <ChatMarkdown content={content} variant="docs" />
          </div>
        ) : (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center px-6 py-10 text-center">
            <div className="grid size-11 place-items-center rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)]">
              <FileText className="size-5" aria-hidden="true" />
            </div>
            <h3 className="mt-3 text-[14px] font-semibold text-[var(--text-ink)]">
              Live document pane
            </h3>
            <p className="mt-1 max-w-[300px] text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              Ask AI Chat to draft a doc, memo, or outline. It will appear here ready to edit, refine, or export.
            </p>
            <button
              type="button"
              onClick={() => setViewMode("edit")}
              className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 text-[12.5px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] sm:h-8"
            >
              <PencilLine className="size-3.5" aria-hidden="true" />
              <span>Start blank draft</span>
            </button>
          </div>
        )}
      </div>

      {/* Document export footer */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--surface-line)] bg-[var(--surface-card-2)]/35 px-3 py-2 sm:px-4">
        <CopyButton
          value={hasContent ? content : null}
          label="Copy"
          what="Document copied to clipboard"
          size="sm"
          variant="ghost"
        />
        <button
          type="button"
          disabled={!hasContent || streaming}
          onClick={() => downloadMarkdownFile(resolvedTitle, content)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] disabled:opacity-45 sm:h-8"
        >
          <Download className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          <span>.md</span>
        </button>
        <button
          type="button"
          disabled={!hasContent || streaming}
          onClick={() => onDownloadDoc(resolvedTitle, content)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] disabled:opacity-45 sm:h-8"
        >
          <Download className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
          <span>.doc</span>
        </button>
        {onExportPdf ? (
          <button
            type="button"
            disabled={!hasContent || streaming}
            onClick={() => onExportPdf(resolvedTitle, content)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-45 sm:h-8",
              isQuestionPaper
                ? "border-brand-500/50 bg-brand-500/12 text-brand-500 hover:bg-brand-500/20"
                : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
            )}
          >
            {isQuestionPaper ? (
              <GraduationCap className="size-3.5" aria-hidden="true" />
            ) : (
              <Download className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            )}
            <span>{isQuestionPaper ? "Exam PDF" : "PDF"}</span>
          </button>
        ) : null}
        {onPrintDoc ? (
          <button
            type="button"
            disabled={!hasContent || streaming}
            onClick={() => onPrintDoc(resolvedTitle, content)}
            aria-label="Print or save document as PDF"
            title="Print / Save PDF"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-45 sm:h-8"
          >
            <Printer className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Print</span>
          </button>
        ) : null}
        <button
          type="button"
          disabled={!hasContent || streaming}
          onClick={() => onAddToCalendar(resolvedTitle, content)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-45 sm:h-8"
        >
          <CalendarPlus className="size-3.5 text-brand-500" aria-hidden="true" />
          <span>Calendar</span>
        </button>
        <button
          type="button"
          disabled={!hasContent || streaming}
          onClick={() => onSaveToGoogleDocs(resolvedTitle, content)}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-[12px] font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-45 sm:h-8"
        >
          <FileText className="size-3.5" aria-hidden="true" />
          <span>Google Docs</span>
        </button>
      </div>
    </section>
  );
}
