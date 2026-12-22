"use client";

/**
 * The shared PDF-chat workspace.
 *
 * Flow:
 *  1. Drop in a PDF. Its text layer is extracted locally in the browser with
 *     pdf.js by default so the file stays on the device.
 *  2. If the PDF is a scan (image-only, no text layer) or the browser worker
 *     cannot run, the workspace automatically switches to AI Direct PDF mode
 *     (up to 20 MB), letting Gemini read scanned pages, tables, charts, and
 *     diagrams directly — with a clear, transparent notice.
 *  3. Each question sends either the extracted text OR the PDF (never both)
 *     plus up to 6 prior Q&A exchanges (12 messages), and answers render with
 *     formatted Markdown and per-turn copy buttons.
 */

import * as React from "react";
import {
  Download,
  FileQuestion,
  Info,
  MessageSquareText,
  ScanSearch,
  Send,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { WorkspaceColumns } from "@/components/tools/workspaces/shared/FileStage";
import { ProgressBar } from "@/components/tools/ProgressBar";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolEmptyState, ToolError } from "@/components/tools/states";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { TypingIndicator } from "@/components/ui/TypingIndicator";
import { SITE } from "@/lib/site";
import { toast } from "@/lib/utils/toast";
import { formatBytes, formatNumber } from "@/lib/utils/format";
import { baseName, sanitizeFilename } from "@/lib/utils/files";
import {
  AI_MAX_PDF_BYTES,
  AI_MAX_QUESTION_CHARS,
  AI_PDF_CONTEXT_CHARS,
  AI_PDF_HISTORY_TURNS,
  AI_PDF_TRANSPORT_CHARS,
  type PdfContext,
} from "@/lib/ai/schemas";
import type { Tool } from "@/lib/tools/types";
import { AiRequestError, runPdf } from "./ai-client";
import { AiCheckingState, AiSetupState, useAiStatus } from "./useAiStatus";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatPdfExportDialog } from "./ChatPdfExportDialog";
import {
  PdfExtractError,
  type PdfExtractErrorReason,
  extractPdfTextInBrowser,
} from "./pdf-text";

/** The tighter of the site-wide PDF ceiling and what the route accepts. */
const MAX_PDF_BYTES = Math.min(SITE.limits.pdf, AI_MAX_PDF_BYTES);
/** Direct AI PDF upload ceiling for scanned/visual PDFs (20 MB). */
const MAX_DIRECT_AI_PDF_BYTES = 20 * 1024 * 1024;

const STARTER_QUESTIONS = [
  "Summarize this PDF in clear bullet points.",
  "What are the key takeaways and action items?",
  "Extract important dates, numbers, and names.",
  "Explain this document in simple terms.",
] as const;

interface Turn {
  question: string;
  answer: string;
  model: string;
}

export default function AiPdfChatPanel({ tool }: { tool: Tool }) {
  const status = useAiStatus();
  const [pdfTarget, setPdfTarget] = React.useState<{ title: string; content: string } | null>(null);

  const [file, setFile] = React.useState<File | null>(null);
  const [documentText, setDocumentText] = React.useState<string | null>(null);
  const [pageCount, setPageCount] = React.useState<number | null>(null);
  const [extracting, setExtracting] = React.useState(false);
  const [extractError, setExtractError] = React.useState<string | null>(null);
  const [extractErrorReason, setExtractErrorReason] = React.useState<PdfExtractErrorReason | null>(
    null,
  );
  const [serverMode, setServerMode] = React.useState(false);
  const [autoFallbackReason, setAutoFallbackReason] =
    React.useState<PdfExtractErrorReason | null>(null);

  const [question, setQuestion] = React.useState("");
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [context, setContext] = React.useState<PdfContext | null>(null);
  const [model, setModel] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const conversationEndRef = React.useRef<HTMLDivElement | null>(null);

  const ready = status.state === "ready";
  const disabled = busy || !ready || extracting;

  const useServerExtraction = serverMode;

  React.useEffect(() => {
    if (!file || useServerExtraction) return;
    let active = true;

    setExtracting(true);
    setExtractError(null);
    setExtractErrorReason(null);
    setDocumentText(null);
    setPageCount(null);
    setContext(null);

    void extractPdfTextInBrowser(file)
      .then((result) => {
        if (!active) return;
        setDocumentText(result.text);
        setPageCount(result.pageCount);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        const reason: PdfExtractErrorReason =
          caught instanceof PdfExtractError ? caught.reason : "corrupt";
        const message =
          caught instanceof PdfExtractError
            ? caught.message
            : "That PDF could not be read in the browser.";

        if (caught instanceof PdfExtractError && caught.pageCount !== null) {
          setPageCount(caught.pageCount);
        }

        // Automatically switch scanned PDFs or browser-worker failures to
        // direct server / AI PDF reading so the user can ask questions right away.
        if (
          (reason === "scanned" || reason === "worker") &&
          file.size <= MAX_DIRECT_AI_PDF_BYTES
        ) {
          setAutoFallbackReason(reason);
          setServerMode(true);
          setExtractError(null);
          setExtractErrorReason(null);
          return;
        }

        setExtractErrorReason(reason);
        setExtractError(message);
      })
      .finally(() => {
        if (active) setExtracting(false);
      });

    return () => {
      active = false;
    };
  }, [file, useServerExtraction]);

  React.useEffect(() => {
    if (turns.length > 0) {
      conversationEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [turns.length]);

  const documentReady = useServerExtraction ? file !== null : documentText !== null;
  const totalCharacters = documentText?.length ?? 0;
  /** Longer than the transport ceiling, so the upload is a clamped excerpt. */
  const overTransport = !useServerExtraction && totalCharacters > AI_PDF_TRANSPORT_CHARS;
  const tooLarge = !useServerExtraction && totalCharacters > AI_PDF_CONTEXT_CHARS;

  const history = React.useMemo(
    () =>
      turns.slice(-AI_PDF_HISTORY_TURNS).flatMap((turn) => [
        { role: "user" as const, content: turn.question },
        { role: "assistant" as const, content: turn.answer },
      ]),
    [turns],
  );

  const ask = async (overrideQuestion?: string) => {
    const trimmed = (overrideQuestion ?? question).trim();
    if (!ready || busy || !documentReady || !trimmed) return;

    setBusy(true);
    setError(null);

    try {
      const response = await runPdf({
        ...(file ? { fileName: file.name } : {}),
        ...(useServerExtraction && file
          ? { file }
          : documentText
            ? { text: documentText }
            : {}),
        question: trimmed,
        history,
      });
      setTurns((current) => [
        ...current,
        { question: trimmed, answer: response.output, model: response.model },
      ]);
      setContext(response.context);
      if (response.context.pageCount !== null) {
        setPageCount(response.context.pageCount);
      }
      setModel(response.model);
      setQuestion("");
      toast.processingComplete("Answered", `Written by ${response.model}.`);
    } catch (caught) {
      const message =
        caught instanceof AiRequestError
          ? caught.message
          : "Something went wrong on the way to the model. Try again in a moment.";
      setError(message);
      toast.error("Could not answer question", message);
    } finally {
      setBusy(false);
    }
  };

  const resetFileState = () => {
    setFile(null);
    setDocumentText(null);
    setPageCount(null);
    setContext(null);
    setTurns([]);
    setError(null);
    setExtractError(null);
    setExtractErrorReason(null);
    setServerMode(false);
    setAutoFallbackReason(null);
  };

  const transcript = turns
    .map(
      (turn) =>
        `## ${turn.question}\n\n${turn.answer}\n\n<!-- answered by ${turn.model} -->`,
    )
    .join("\n\n");

  const contextSourceLabel =
    context?.source === "gemini-pdf"
      ? "AI direct PDF"
      : context?.source === "server-extracted"
        ? "our server"
        : "your browser";

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="ai" detailed />
        <AiUsageStrip />

        {status.state === "checking" ? (
          <AiCheckingState />
        ) : status.state === "unavailable" ? (
          <AiSetupState tool={tool} reason={status.reason} />
        ) : (
          <WorkspaceColumns
            left={
              <>
                <FileDropzone
                  category="pdf"
                  maxBytes={MAX_PDF_BYTES}
                  files={file ? [file] : []}
                  onAdd={(files) => {
                    setFile(files[0] ?? null);
                    setDocumentText(null);
                    setPageCount(null);
                    setTurns([]);
                    setContext(null);
                    setError(null);
                    setExtractError(null);
                    setExtractErrorReason(null);
                    setServerMode(false);
                    setAutoFallbackReason(null);
                  }}
                  {...(file
                    ? {
                        onRemove: resetFileState,
                        onClear: resetFileState,
                        renderMeta: () =>
                          extracting
                            ? "Reading the document…"
                            : useServerExtraction
                              ? `${formatBytes(file.size)}${pageCount !== null ? ` · ${formatNumber(pageCount)} pages` : ""} · AI direct PDF mode`
                              : pageCount !== null
                                ? `${formatNumber(pageCount)} pages · ${formatNumber(totalCharacters)} characters extracted`
                                : null,
                      }
                    : {})}
                  label="Drop a PDF here"
                  hint={`Text-based or scanned PDF, up to ${formatBytes(MAX_PDF_BYTES)}. Text PDFs are read locally in your browser; scans use AI direct PDF reading.`}
                  disabled={busy}
                />

                {extracting ? (
                  <ProgressBar
                    stage="processing"
                    percent={null}
                    caption="Reading the document's text layer in your browser."
                  />
                ) : null}

                {extractError ? (
                  <ToolError
                    title="Could not read this PDF in your browser."
                    detail={extractError}
                  >
                    {!serverMode &&
                    extractErrorReason !== "encrypted" &&
                    extractErrorReason !== "too-large" &&
                    file &&
                    file.size <= MAX_DIRECT_AI_PDF_BYTES ? (
                      <div className="flex flex-col items-center gap-2">
                        <p className="max-w-md text-[13px] leading-relaxed text-[var(--text-muted)]">
                          You can let our server and AI read the PDF directly (supports scanned pages,
                          tables, and diagrams). The file is processed for this request only and not
                          stored.
                        </p>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setExtractError(null);
                            setExtractErrorReason(null);
                            setServerMode(true);
                          }}
                        >
                          <ScanSearch className="size-4" aria-hidden="true" />
                          Read PDF directly with AI
                        </Button>
                      </div>
                    ) : null}
                  </ToolError>
                ) : null}

                {useServerExtraction && file ? (
                  <Notice
                    tone={autoFallbackReason === "scanned" ? "info" : "warning"}
                    icon={
                      autoFallbackReason === "scanned" ? (
                        <ScanSearch className="size-4" />
                      ) : (
                        <TriangleAlert className="size-4" />
                      )
                    }
                    title={
                      autoFallbackReason === "scanned"
                        ? "Scanned PDF detected — AI direct reading is active."
                        : "AI direct PDF mode is active."
                    }
                  >
                    {autoFallbackReason === "scanned"
                      ? "This PDF has no selectable text layer, so the PDF is sent directly to our server and AI to read the pages visually (including scans, tables, and diagrams) for each question. It is not stored."
                      : "The PDF file itself is sent to our server for each question (processed in memory and not stored). If it is a scan or has complex tables, AI reads the pages directly."}{" "}
                    {autoFallbackReason !== "scanned" ? (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto p-0 align-baseline"
                        onClick={() => {
                          setAutoFallbackReason(null);
                          setServerMode(false);
                        }}
                      >
                        Switch back to local text mode
                      </Button>
                    ) : null}
                  </Notice>
                ) : null}

                {documentReady && !useServerExtraction ? (
                  <div className="flex flex-col gap-2">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Readout
                        label="Sent to the model"
                        value={`${formatNumber(Math.min(totalCharacters, AI_PDF_CONTEXT_CHARS))} chars`}
                      />
                      <Readout
                        label="Document size"
                        value={`${formatNumber(totalCharacters)} chars`}
                        tone={tooLarge ? "warning" : "default"}
                      />
                      <Readout
                        label="Pages read"
                        value={pageCount === null ? "—" : formatNumber(pageCount)}
                      />
                    </div>
                    {file && file.size <= MAX_DIRECT_AI_PDF_BYTES ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 px-3.5 py-2 text-[12px] text-[var(--text-muted)]">
                        <span>Reading text locally in your browser. Have charts or scanned pages?</span>
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto shrink-0 p-0 text-[12px]"
                          onClick={() => {
                            setAutoFallbackReason(null);
                            setServerMode(true);
                          }}
                        >
                          Use AI visual PDF mode
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {overTransport ? (
                  <Notice
                    tone="warning"
                    icon={<TriangleAlert className="size-4" />}
                    title="Only an excerpt is uploaded."
                  >
                    This document is {formatNumber(totalCharacters)} characters long, so only the first{" "}
                    {formatNumber(AI_PDF_TRANSPORT_CHARS)} are uploaded with your question — uploading
                    the rest would cost time and bandwidth for text the model would never see. Answers
                    about the remainder of the document will not be reliable.
                  </Notice>
                ) : null}

                {tooLarge ? (
                  <Notice
                    tone="warning"
                    icon={<TriangleAlert className="size-4" />}
                    title="This document is long."
                  >
                    Only the first {formatNumber(AI_PDF_CONTEXT_CHARS)} characters will be sent out of{" "}
                    {formatNumber(totalCharacters)} available. Answers about the rest of the document
                    may be incomplete, and the model is told to say so.
                  </Notice>
                ) : null}

                {documentReady ? (
                  <div className="flex flex-col gap-4">
                    {turns.length === 0 ? (
                      <div className="flex flex-col gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
                          <Sparkles className="size-3.5" aria-hidden="true" />
                          Quick prompts
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {STARTER_QUESTIONS.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              disabled={disabled}
                              onClick={() => void ask(prompt)}
                              className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-1.5 text-left text-[12.5px] text-[var(--text-ink)] transition-colors hover:border-brand-500/40 hover:bg-[var(--surface-card)] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <Field
                      label="Ask a question"
                      hint={
                        useServerExtraction
                          ? "Answered strictly from this PDF. Ask about specific sections, tables, or pages."
                          : "Answered from this document's text only. Ask about a specific section when you can."
                      }
                    >
                      {({ id, describedBy }) => (
                        <Textarea
                          id={id}
                          aria-describedby={describedBy}
                          rows={3}
                          disabled={disabled}
                          maxLength={AI_MAX_QUESTION_CHARS}
                          placeholder="What are the key findings, dates, or terms in this document?"
                          value={question}
                          onChange={(event) => setQuestion(event.target.value)}
                          onKeyDown={(event) => {
                            if (
                              event.key === "Enter" &&
                              (!event.shiftKey || event.metaKey || event.ctrlKey)
                            ) {
                              event.preventDefault();
                              void ask();
                            }
                          }}
                          className="resize-y"
                        />
                      )}
                    </Field>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        variant="primary"
                        size="lg"
                        onClick={() => void ask()}
                        loading={busy}
                        disabled={disabled || !question.trim()}
                      >
                        <Send className="size-4" aria-hidden="true" />
                        {tool.actionLabel ?? "Ask question"}
                      </Button>
                      {turns.length > 0 ? (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setTurns([]);
                            setContext(null);
                            setError(null);
                          }}
                        >
                          Clear conversation
                        </Button>
                      ) : null}
                      <span className="text-xs text-[var(--text-muted)]">
                        Enter to ask · Shift + Enter for new line
                      </span>
                    </div>
                  </div>
                ) : null}

                {error ? (
                  <ToolError title="That question could not be answered." detail={error} />
                ) : null}

                <Notice
                  tone="info"
                  icon={<Info className="size-4" />}
                  title={model ? `Answers come from ${model}.` : "Grounded answers from your PDF."}
                >
                  For text PDFs, only the extracted text is sent. For scanned PDFs or AI visual mode,
                  the PDF pages are read directly so tables, charts, and scans are understood. The model
                  is instructed to say when an answer is not in the document — verify critical details
                  against the original file.
                </Notice>
              </>
            }
            right={
              <>
                {busy ? (
                  <div className="flex flex-col gap-2">
                    <TypingIndicator
                      label={
                        useServerExtraction
                          ? "Reading PDF pages and writing answer"
                          : "Reading document and typing answer"
                      }
                      size="sm"
                      surface="bubble"
                      className="w-fit"
                    />
                  </div>
                ) : null}

                {turns.length > 0 ? (
                  <section className="flex flex-col gap-3" aria-label="Conversation">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[var(--text-ink)]">Conversation</h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <CopyButton
                          value={transcript}
                          label="Copy conversation"
                          what="Conversation copied to clipboard"
                        />
                        <DownloadButton
                          size="sm"
                          variant="secondary"
                          text={transcript}
                          filename={`${sanitizeFilename(baseName(file?.name ?? "document"))}-chat.md`}
                          mime="text/markdown;charset=utf-8"
                          label="Download .md"
                        />
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() =>
                            setPdfTarget({
                              title: `${baseName(file?.name ?? "Document")} — AI Q&A`,
                              content: transcript,
                            })
                          }
                        >
                          <Download className="size-3.5" aria-hidden="true" />
                          Download PDF
                        </Button>
                      </div>
                    </div>

                    <ol className="flex flex-col gap-3">
                      {turns.map((turn, index) => (
                        <li
                          key={`${turn.question}-${index}`}
                          className="rounded-[10px] border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="flex items-start gap-2 text-[13.5px] font-medium text-[var(--text-ink)]">
                              <MessageSquareText
                                className="mt-0.5 size-3.5 shrink-0 text-[var(--text-muted)]"
                                aria-hidden="true"
                              />
                              {turn.question}
                            </p>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setPdfTarget({
                                    title: turn.question.slice(0, 80) || `${baseName(file?.name ?? "Document")} — Answer`,
                                    content: turn.answer,
                                  })
                                }
                              >
                                <Download className="size-3.5" aria-hidden="true" />
                                PDF
                              </Button>
                              <CopyButton
                                value={turn.answer}
                                label="Copy"
                                what="Answer copied to clipboard"
                              />
                            </div>
                          </div>
                          <div
                            role="region"
                            aria-label="Answer"
                            className="mt-2.5 pl-6 text-[13.5px] leading-relaxed text-[var(--text-ink)]"
                          >
                            <ChatMarkdown content={turn.answer} className="text-[13.5px] sm:text-[14px]" />
                          </div>
                          <p className="mt-2.5 pl-6 font-mono text-[11px] text-[var(--text-muted)]">
                            answered by {turn.model}
                          </p>
                        </li>
                      ))}
                    </ol>
                    <div ref={conversationEndRef} />

                    {context ? (
                      context.source === "gemini-pdf" ? (
                        <dl className="grid gap-2 sm:grid-cols-3">
                          <Readout label="Reading mode" value="AI direct PDF" tone="success" />
                          <Readout
                            label="Pages"
                            value={context.pageCount !== null ? formatNumber(context.pageCount) : "Full PDF"}
                          />
                          <Readout label="Truncated" value="No" tone="success" />
                        </dl>
                      ) : (
                        <dl className="grid gap-2 sm:grid-cols-2">
                          <Readout label="Characters sent" value={formatNumber(context.characters)} />
                          <Readout
                            label="Document had"
                            value={formatNumber(context.totalCharacters)}
                            tone={context.truncated ? "warning" : "default"}
                          />
                          <Readout
                            label="Truncated"
                            value={context.truncated ? "Yes — visibly" : "No"}
                            tone={context.truncated ? "warning" : "success"}
                          />
                          <Readout label="Read by" value={contextSourceLabel} />
                        </dl>
                      )
                    ) : null}
                  </section>
                ) : !busy ? (
                  <div className="rounded-[10px] border border-[var(--surface-line)]">
                    {!documentReady && !extracting && !extractError ? (
                      <ToolEmptyState
                        title="Drop a PDF to get started."
                        icon={<FileQuestion className="size-5" />}
                        description="Works with both text-based PDFs (extracted privately in your browser) and scanned PDFs (read directly by AI)."
                      />
                    ) : (
                      <ToolEmptyState
                        title="Ready for questions."
                        icon={<MessageSquareText className="size-5" />}
                        description="Pick a starter prompt or ask a question on the left to inspect answers side by side with document stats."
                      />
                    )}
                  </div>
                ) : null}
              </>
            }
          />
        )}
      </div>

      <ChatPdfExportDialog
        open={pdfTarget !== null}
        onClose={() => setPdfTarget(null)}
        title={pdfTarget?.title ?? ""}
        content={pdfTarget?.content ?? ""}
      />
    </ToolShell>
  );
}

function Readout({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "success" | "warning";
}) {
  return (
    <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3.5 py-3">
      <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-[var(--text-muted)]">
        {label}
      </dt>
      <dd
        className={`mt-1 font-mono text-[15px] font-semibold tabular-nums ${
          tone === "success"
            ? "text-emerald-500"
            : tone === "warning"
              ? "text-amber-500"
              : "text-[var(--text-ink)]"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
