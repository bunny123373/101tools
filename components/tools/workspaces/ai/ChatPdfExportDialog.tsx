"use client";

import * as React from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { toast } from "@/lib/utils/toast";
import {
  downloadChatPdf,
  generateChatPdfBytes,
  hasAnswerKeySection,
  parseQuestionPaperMeta,
  type QuestionPaperPdfOptions,
} from "@/lib/ai/chat-pdf";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { cn } from "@/lib/utils/cn";

export interface ChatPdfExportDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  content: string;
}

interface PdfPreviewState {
  url: string;
  pages: number;
  sizeBytes: number;
}

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
}

export function ChatPdfExportDialog({
  open,
  onClose,
  title,
  content,
}: ChatPdfExportDialogProps) {
  const [opts, setOpts] = React.useState<QuestionPaperPdfOptions>(() =>
    parseQuestionPaperMeta(title, content),
  );
  const [generating, setGenerating] = React.useState(false);
  const [mobileTab, setMobileTab] = React.useState<"options" | "preview">("options");

  const [preview, setPreview] = React.useState<PdfPreviewState | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState(false);
  const [previewTick, setPreviewTick] = React.useState(0);

  const previewUrlRef = React.useRef<string | null>(null);
  const generationIdRef = React.useRef(0);

  const hasAnswerKey = React.useMemo(() => hasAnswerKeySection(content), [content]);

  const revokePreviewUrl = React.useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    if (!open) {
      generationIdRef.current += 1;
      revokePreviewUrl();
      setPreview(null);
      setPreviewError(false);
      setPreviewLoading(false);
      return;
    }
    setOpts(parseQuestionPaperMeta(title, content));
    setMobileTab("options");
  }, [open, title, content, revokePreviewUrl]);

  React.useEffect(() => {
    return () => {
      generationIdRef.current += 1;
      revokePreviewUrl();
    };
  }, [revokePreviewUrl]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Debounced live PDF preview generation in the browser.
  React.useEffect(() => {
    if (!open) return;

    const requestId = ++generationIdRef.current;
    setPreviewLoading(true);
    setPreviewError(false);

    const timer = window.setTimeout(async () => {
      try {
        const normalized: QuestionPaperPdfOptions = {
          ...opts,
          title: opts.title.trim() || "Balu Tools Document",
        };
        const { bytes, pages } = await generateChatPdfBytes(content, normalized);
        if (requestId !== generationIdRef.current) return;

        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy], { type: "application/pdf" });
        const nextUrl = URL.createObjectURL(blob);

        revokePreviewUrl();
        previewUrlRef.current = nextUrl;
        setPreview({ url: nextUrl, pages, sizeBytes: bytes.byteLength });
        setPreviewError(false);
      } catch {
        if (requestId !== generationIdRef.current) return;
        setPreviewError(true);
      } finally {
        if (requestId === generationIdRef.current) {
          setPreviewLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, content, opts, previewTick, revokePreviewUrl]);

  if (!open) return null;

  const handleDownload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (generating) return;
    setGenerating(true);
    try {
      const result = await downloadChatPdf(content, {
        ...opts,
        title: opts.title.trim() || "Balu Tools Document",
      });
      toast.success(
        `Downloaded ${result.filename} (${result.pages} ${result.pages === 1 ? "page" : "pages"})`,
      );
      onClose();
    } catch {
      toast.error("Could not generate the PDF right now. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-pdf-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-xs sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 px-5 py-3.5">
          <div className="min-w-0">
            <h2
              id="chat-pdf-dialog-title"
              className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-ink)]"
            >
              {opts.layout === "exam" ? (
                <GraduationCap className="size-4 text-brand-500" aria-hidden="true" />
              ) : (
                <FileText className="size-4 text-brand-500" aria-hidden="true" />
              )}
              Export print-ready PDF
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Live browser-rendered A4 preview updates as you customize headers and options.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF export dialog"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile view toggle */}
        <div className="grid shrink-0 grid-cols-2 gap-1.5 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/30 p-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab("options")}
            aria-pressed={mobileTab === "options"}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-medium transition-colors",
              mobileTab === "options"
                ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-xs ring-1 ring-[var(--surface-line-strong)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
            )}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            Options
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("preview")}
            aria-pressed={mobileTab === "preview"}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-medium transition-colors",
              mobileTab === "preview"
                ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-xs ring-1 ring-[var(--surface-line-strong)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
            )}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            Preview
            {preview ? (
              <span className="ml-0.5 rounded bg-brand-500/15 px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-brand-500">
                {preview.pages}p
              </span>
            ) : null}
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleDownload}
          className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]"
        >
          {/* Left: Form options */}
          <div
            className={cn(
              "flex min-h-0 flex-col justify-between overflow-y-auto border-[var(--surface-line)] lg:border-r",
              mobileTab !== "options" && "hidden lg:flex",
            )}
          >
            <div className="space-y-4 p-5">
              {/* Layout selector */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOpts((prev) => ({ ...prev, layout: "exam" }))}
                  aria-pressed={opts.layout === "exam"}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[12.5px] font-medium transition-colors",
                    opts.layout === "exam"
                      ? "border-brand-500/60 bg-brand-500/10 text-[var(--text-ink)]"
                      : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/40 text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <GraduationCap className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                  Question paper
                </button>
                <button
                  type="button"
                  onClick={() => setOpts((prev) => ({ ...prev, layout: "document" }))}
                  aria-pressed={opts.layout === "document"}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[12.5px] font-medium transition-colors",
                    opts.layout === "document"
                      ? "border-brand-500/60 bg-brand-500/10 text-[var(--text-ink)]"
                      : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/40 text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <FileText className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                  Standard doc
                </button>
              </div>

              <Field label={opts.layout === "exam" ? "Exam / Paper title" : "Document title"}>
                {({ id }) => (
                  <Input
                    id={id}
                    value={opts.title}
                    onChange={(e) => setOpts((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="Midterm Examination"
                    required
                  />
                )}
              </Field>

              {opts.layout === "exam" ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                    <Field label="School / Institution">
                      {({ id }) => (
                        <Input
                          id={id}
                          value={opts.institution}
                          onChange={(e) =>
                            setOpts((prev) => ({ ...prev, institution: e.target.value }))
                          }
                          placeholder="Greenfield High School"
                        />
                      )}
                    </Field>
                    <Field label="Subject">
                      {({ id }) => (
                        <Input
                          id={id}
                          value={opts.subject}
                          onChange={(e) => setOpts((prev) => ({ ...prev, subject: e.target.value }))}
                          placeholder="e.g. Science"
                        />
                      )}
                    </Field>
                    <Field label="Class / Grade">
                      {({ id }) => (
                        <Input
                          id={id}
                          value={opts.grade}
                          onChange={(e) => setOpts((prev) => ({ ...prev, grade: e.target.value }))}
                          placeholder="e.g. Grade 10"
                        />
                      )}
                    </Field>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Time">
                        {({ id }) => (
                          <Input
                            id={id}
                            value={opts.duration}
                            onChange={(e) =>
                              setOpts((prev) => ({ ...prev, duration: e.target.value }))
                            }
                            placeholder="2 hours"
                          />
                        )}
                      </Field>
                      <Field label="Marks">
                        {({ id }) => (
                          <Input
                            id={id}
                            value={opts.maxMarks}
                            onChange={(e) =>
                              setOpts((prev) => ({ ...prev, maxMarks: e.target.value }))
                            }
                            placeholder="80"
                          />
                        )}
                      </Field>
                    </div>
                  </div>

                  <div className="space-y-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/45 p-3">
                    <label className="flex cursor-pointer items-center justify-between gap-3 text-[12.5px] text-[var(--text-ink)]">
                      <span>Include Student Name / Roll No. / Date line</span>
                      <input
                        type="checkbox"
                        checked={opts.includeStudentStrip}
                        onChange={(e) =>
                          setOpts((prev) => ({ ...prev, includeStudentStrip: e.target.checked }))
                        }
                        className="size-4 accent-brand-500"
                      />
                    </label>

                    {hasAnswerKey ? (
                      <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-[var(--surface-line)]/70 pt-2 text-[12.5px] text-[var(--text-ink)]">
                        <span>Include Answer Key on separate final page</span>
                        <input
                          type="checkbox"
                          checked={opts.includeAnswerKey}
                          onChange={(e) =>
                            setOpts((prev) => ({ ...prev, includeAnswerKey: e.target.checked }))
                          }
                          className="size-4 accent-brand-500"
                        />
                      </label>
                    ) : null}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  <Field label="Organization (optional)">
                    {({ id }) => (
                      <Input
                        id={id}
                        value={opts.institution}
                        onChange={(e) =>
                          setOpts((prev) => ({ ...prev, institution: e.target.value }))
                        }
                        placeholder="Optional header line"
                      />
                    )}
                  </Field>
                  <Field label="Subtitle / Topic (optional)">
                    {({ id }) => (
                      <Input
                        id={id}
                        value={opts.subject}
                        onChange={(e) => setOpts((prev) => ({ ...prev, subject: e.target.value }))}
                        placeholder="Optional subtitle"
                      />
                    )}
                  </Field>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--surface-line)] bg-[var(--surface-card-2)]/30 px-5 py-3.5">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={generating}>
                <Download className="size-3.5" aria-hidden="true" />
                Download PDF
              </Button>
            </div>
          </div>

          {/* Right: Live PDF preview */}
          <div
            className={cn(
              "flex min-h-[420px] flex-col bg-[var(--surface-card-2)]/40 lg:min-h-[540px]",
              mobileTab !== "preview" && "hidden lg:flex",
            )}
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--surface-line)] bg-[var(--surface-card)]/80 px-4 py-2.5">
              <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                <Eye className="size-3.5 text-brand-500" aria-hidden="true" />
                <span className="font-medium text-[var(--text-ink)]">Live Preview</span>
                {preview ? (
                  <span className="font-mono text-[11px] tabular-nums">
                    {preview.pages} {preview.pages === 1 ? "page" : "pages"} · A4 ·{" "}
                    {formatKb(preview.sizeBytes)}
                  </span>
                ) : null}
                {previewLoading ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-brand-500">
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    Updating…
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewTick((t) => t + 1)}
                  disabled={previewLoading}
                  title="Refresh preview"
                  aria-label="Refresh PDF preview"
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)] disabled:opacity-50"
                >
                  <RefreshCw className={cn("size-3", previewLoading && "animate-spin")} aria-hidden="true" />
                  Refresh
                </button>
                {preview ? (
                  <a
                    href={preview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
                  >
                    <ExternalLink className="size-3" aria-hidden="true" />
                    Open
                  </a>
                ) : null}
              </div>
            </div>

            <div className="relative flex-1 overflow-hidden p-3">
              {previewError ? (
                <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--surface-line-strong)] bg-[var(--surface-card)]/60 p-6 text-center">
                  <AlertCircle className="size-6 text-amber-500" aria-hidden="true" />
                  <p className="text-[13px] font-medium text-[var(--text-ink)]">
                    Could not render the PDF preview
                  </p>
                  <p className="max-w-xs text-[12px] text-[var(--text-muted)]">
                    You can retry generating the preview or download the PDF directly.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPreviewTick((t) => t + 1)}
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    Retry preview
                  </Button>
                </div>
              ) : preview ? (
                <iframe
                  key={preview.url}
                  src={`${preview.url}#toolbar=0&navpanes=0&view=FitH`}
                  title="Live PDF preview"
                  className={cn(
                    "h-full min-h-[380px] w-full rounded-xl border border-[var(--surface-line)] bg-white shadow-sm transition-opacity duration-200 lg:min-h-[470px]",
                    previewLoading ? "opacity-65" : "opacity-100",
                  )}
                />
              ) : (
                <div className="flex h-full min-h-[300px] flex-col items-center justify-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]/60 text-[var(--text-muted)]">
                  <Loader2 className="size-5 animate-spin text-brand-500" aria-hidden="true" />
                  <p className="text-[12.5px]">Rendering A4 PDF preview…</p>
                </div>
              )}
            </div>

            {/* Mobile footer download bar inside preview tab */}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--surface-line)] bg-[var(--surface-card)]/70 px-4 py-3 lg:hidden">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={generating}>
                <Download className="size-3.5" aria-hidden="true" />
                Download PDF
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
