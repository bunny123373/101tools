"use client";

/**
 * AI Chat — full-screen multi-turn assistant with file & Google Docs
 * attachments and structured Docs-style output + 1-tap export to Google Docs.
 */

import * as React from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calendar,
  CalendarPlus,
  Check,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  Globe,
  GraduationCap,
  HardDrive,
  History,
  Image as ImageIcon,
  Info,
  Loader2,
  Mail,
  PanelRight,
  PanelRightClose,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Webhook,
  Workflow,
  X,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { Field, Textarea } from "@/components/ui/form";
import { StreamingTypingTail, TypingIndicator } from "@/components/ui/TypingIndicator";
import { GoogleDocsExportDialog } from "@/components/docs/GoogleDocsExportDialog";
import { GoogleDocsPickerDialog } from "@/components/docs/GoogleDocsPickerDialog";
import { GoogleDrivePickerDialog } from "@/components/drive/GoogleDrivePickerDialog";
import { GmailPickerDialog } from "@/components/gmail/GmailPickerDialog";
import { GoogleCalendarPickerDialog } from "@/components/calendar/GoogleCalendarPickerDialog";
import { CalendarQuickEventDialog } from "@/components/calendar/CalendarQuickEventDialog";
import { usePlugins } from "@/components/providers/PluginProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import { useAppSettings } from "@/lib/user/settings";
import { UrlReaderDialog } from "@/components/plugins/UrlReaderDialog";
import { WebhookRunDialog } from "@/components/plugins/WebhookRunDialog";
import { WorkflowMacroRunnerModal } from "@/components/plugins/WorkflowMacroRunnerModal";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { formatNumber } from "@/lib/utils/format";
import { getTool } from "@/lib/tools/registry";
import {
  AI_MAX_STREAM_CHARS,
  AI_MAX_STREAM_IMAGES_TOTAL,
  AI_MAX_STREAM_MESSAGES,
  AI_MAX_SYSTEM_CHARS,
  AI_MAX_TURN_CHARS,
  type AiAllowedImageMime,
  type GroundingSource,
} from "@/lib/ai/schemas";
import {
  CHAT_THREAD_LIMITS,
  deleteLocalChatThread,
  deriveThreadPreview,
  deriveThreadTitle,
  generateThreadId,
  loadLocalChatThreads,
  mergeThreads,
  sanitizeTitle,
  saveLocalChatThreads,
  sortThreads,
  upsertLocalChatThread,
  type SavedChatMessage,
  type SavedChatThread,
} from "@/lib/ai/chat-threads";
import { consumePendingAiChatHandoff } from "@/lib/ai/chat-handoff";
import {
  deleteChatThreadInCloud,
  listChatThreadsFromCloud,
  upsertChatThreadInCloud,
} from "@/lib/firebase/db";
import type { CustomPlugin } from "@/lib/plugins/registry";
import type { Tool } from "@/lib/tools/types";
import {
  AiRequestError,
  prepareChatImage,
  streamChatTurn,
  type PreparedChatImage,
  type StreamChatImageInput,
} from "./ai-client";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatHistoryDrawer } from "./ChatHistoryDrawer";
import { DocsLivePane } from "./DocsLivePane";
import { ChatPdfExportDialog } from "./ChatPdfExportDialog";
import {
  isQuestionPaperContent,
  isQuestionPaperRequest,
  QUESTION_PAPER_SYSTEM_INSTRUCTION,
} from "@/lib/ai/chat-pdf";
import { extractPdfTextInBrowser, PdfExtractError } from "./pdf-text";
import { AiCheckingState, AiSetupState, useAiStatus } from "./useAiStatus";
import { MissingTool } from "./MissingTool";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";

const tool = getTool("ai-chat");

const SUGGESTIONS = [
  "Create a Class 10 Science question paper (50 marks) with MCQs, short & long answers, and answer key ready for PDF",
  "Write a project proposal document with executive summary, goals, timeline, and budget table",
  "Turn my rough notes into a clean meeting brief with action items and owners",
  "Read text, tables, or handwritten notes from an attached photo or screenshot",
];

const PROMPT_TEMPLATES = [
  {
    id: "ocr",
    label: "Read text from image",
    hint: "Transcribe visible text, tables, receipts, or notes from an image",
    prefix:
      "Read the attached image carefully and transcribe all visible text, preserving headings, lists, and tables:\n\n",
  },
  {
    id: "doc",
    label: "Full document",
    hint: "Structured document with title, summary, and sections",
    prefix: "Write a well-structured document covering:\n\n",
  },
  {
    id: "summarize",
    label: "Summarize attachment",
    hint: "Executive summary + key takeaways from attached file",
    prefix: "Summarize the attached document into an executive brief with key points:\n\n",
  },
  {
    id: "sop",
    label: "Step-by-step guide",
    hint: "Clear numbered procedure ready for Google Docs",
    prefix: "Write a clear step-by-step SOP document for:\n\n",
  },
  {
    id: "reply",
    label: "Draft email reply",
    hint: "Write a clear reply to an attached Gmail message",
    prefix:
      "Read the attached email carefully and draft a clear, polite reply addressing every point:\n\n",
  },
  {
    id: "schedule",
    label: "Plan & schedule",
    hint: "Review attached Google Calendar events, find free slots, or build a meeting agenda",
    prefix:
      "Review my attached Google Calendar schedule, highlight priorities or conflicts, and suggest a clear action plan:\n\n",
  },
  {
    id: "question-paper",
    label: "Question paper (PDF)",
    hint: "Formatted exam paper with sections, marks, and separate answer key ready to export as PDF",
    prefix:
      "Create a print-ready educational question paper with MCQs, short answers, long answers, marks per question, and a separate answer key for:\n\n",
  },
  {
    id: "rewrite",
    label: "Polish & format",
    hint: "Clean up a draft into publication-ready prose",
    prefix: "Rewrite and structure this into a polished document:\n\n",
  },
] as const;

const DOCS_STYLE_INSTRUCTION = [
  "Format your response like a clean, publication-ready Google Doc:",
  "- Start with a clear top-level document title using `# Title`.",
  "- Follow with a brief 2-3 sentence overview or executive summary when appropriate.",
  "- Organize details under clear `##` and `###` section headings.",
  "- Use concise bullet lists, numbered steps, or Markdown tables where they improve scannability.",
  "- Avoid chatty filler like 'Sure! Here is...' before the title — begin directly with the document.",
].join("\n");

/** The composer grows to this height, then scrolls internally. */
const MAX_COMPOSER_ROWS = 8;
/**
 * Must equal `MAX_COMPOSER_ROWS * lineHeight + padding` (8 * 24 + 24).
 */
const MAX_COMPOSER_PX = MAX_COMPOSER_ROWS * 24 + 24;

const MAX_ATTACHMENT_CHARS = 14_000;
const MAX_ATTACHMENTS = 3;

const IMAGE_FILE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || IMAGE_FILE_EXTENSION_RE.test(file.name);
}

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

type OutputStyle = "docs" | "chat";

type ChatAttachmentKind =
  | "pdf"
  | "text"
  | "image"
  | "google-doc"
  | "google-drive"
  | "gmail"
  | "calendar"
  | "url"
  | "webhook";

interface ChatAttachment {
  id: string;
  name: string;
  kind: ChatAttachmentKind;
  text: string;
  truncated?: boolean;
  image?: PreparedChatImage;
}

function formatAttachmentSourceLabel(kind: ChatAttachmentKind): string {
  switch (kind) {
    case "google-doc":
      return "Google Doc";
    case "google-drive":
      return "Google Drive file";
    case "gmail":
      return "Gmail email";
    case "calendar":
      return "Google Calendar";
    case "url":
      return "Webpage";
    case "webhook":
      return "Webhook response";
    default:
      return kind.toUpperCase();
  }
}

function AttachmentKindIcon({ kind }: { kind: ChatAttachmentKind }) {
  if (kind === "image") {
    return <ImageIcon className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  if (kind === "google-drive") {
    return <HardDrive className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  if (kind === "gmail") {
    return <Mail className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  if (kind === "calendar") {
    return <Calendar className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  if (kind === "url") {
    return <Globe className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  if (kind === "webhook") {
    return <Webhook className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  return <FileText className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />;
}

interface MessageAttachmentDisplay {
  name: string;
  kind: ChatAttachment["kind"];
  previewUrl?: string;
  width?: number;
  height?: number;
}

interface Message {
  id: number;
  role: "user" | "assistant";
  /** Text displayed to the visitor in the transcript. */
  content: string;
  /** Full prompt sent to the model (includes attached file excerpts for user turns). */
  modelContent?: string;
  /** Attachment metadata and image thumbnails shown on user turns. */
  attachments?: MessageAttachmentDisplay[];
  /** Multimodal image payloads sent to the model on this user turn. */
  images?: (StreamChatImageInput & { previewUrl?: string; width?: number; height?: number; bytes?: number })[];
  /** Output style active when this assistant turn was created. */
  style?: OutputStyle;
  /** Grounded web sources returned when Live Web Search or URL Context ran. */
  sources?: GroundingSource[];
  /** True while this reply is still arriving. */
  streaming?: boolean;
  /** Set when the visitor stopped a reply early. */
  stopped?: boolean;
  /** Set when a reply failed. The partial text is kept and shown. */
  failed?: string;
}

let nextId = 0;

function inferDocumentTitle(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const heading = /^#{1,3}\s+(.+)$/.exec(trimmed);
    if (heading?.[1]) {
      return heading[1].replace(/[*_`]/g, "").trim().slice(0, 120);
    }
    const clean = trimmed.replace(/[*_`>#-]/g, "").trim();
    if (clean) return clean.slice(0, 80);
  }
  return "AI Document";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function markdownToPrintableDocHtml(title: string, markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const bodyParts: string[] = [];
  let inList: "ul" | "ol" | null = null;

  const closeList = () => {
    if (inList) {
      bodyParts.push(`</${inList}>`);
      inList = null;
    }
  };

  const formatInline = (text: string) =>
    escapeHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const h = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (h) {
      closeList();
      const level = h[1]?.length ?? 2;
      bodyParts.push(`<h${level}>${formatInline(h[2] ?? "")}</h${level}>`);
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      if (inList !== "ul") {
        closeList();
        inList = "ul";
        bodyParts.push("<ul>");
      }
      bodyParts.push(`<li>${formatInline(trimmed.replace(/^[-*•]\s+/, ""))}</li>`);
      continue;
    }
    if (/^\d+[.)]\s+/.test(trimmed)) {
      if (inList !== "ol") {
        closeList();
        inList = "ol";
        bodyParts.push("<ol>");
      }
      bodyParts.push(`<li>${formatInline(trimmed.replace(/^\d+[.)]\s+/, ""))}</li>`);
      continue;
    }
    closeList();
    bodyParts.push(`<p>${formatInline(trimmed)}</p>`);
  }
  closeList();

  return [
    "<!DOCTYPE html>",
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    "<style>body{font-family:Calibri,Arial,sans-serif;line-height:1.6;color:#111;max-width:740px;margin:24px auto;}h1{font-size:22pt;border-bottom:1px solid #ddd;padding-bottom:6px;}h2{font-size:15pt;margin-top:18px;}h3{font-size:12.5pt;margin-top:14px;}code{font-family:Consolas,monospace;background:#f4f4f5;padding:1px 4px;border-radius:3px;}</style>",
    "</head>",
    `<body>${bodyParts.join("\n")}</body>`,
    "</html>",
  ].join("\n");
}

function downloadAsDocFile(title: string, markdown: string): void {
  const html = markdownToPrintableDocHtml(title, markdown);
  const blob = new Blob([html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeName =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "ai-document";
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}.doc`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printDocumentAsPdf(title: string, markdown: string): void {
  const html = markdownToPrintableDocHtml(title, markdown);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.srcdoc = html;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      toast.error("Print failed", "Try downloading .doc or copying the document instead.");
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  };
  document.body.appendChild(iframe);
}

export default function AiChatWorkspace() {
  if (!tool) return <MissingTool id="ai-chat" />;
  return <ChatInterface tool={tool} />;
}

function ChatInterface({ tool }: { tool: Tool }) {
  const status = useAiStatus();
  const { user, authReady } = useAuth();
  const {
    settings: appSettings,
    hydrated: appSettingsHydrated,
    update: updateAppSettings,
  } = useAppSettings();
  const isCloudSynced = Boolean(
    appSettings.cloudSyncChatThreads && authReady && user && user.emailVerified,
  );
  const {
    builtins,
    customPlugins,
    isBuiltinEnabled,
    toggleBuiltin,
    toggleCustomPlugin,
    enabledPromptPlugins,
    enabledWebhookPlugins,
    activePluginCount,
  } = usePlugins();

  const [messages, setMessages] = React.useState<Message[]>([]);
  const [threads, setThreads] = React.useState<SavedChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = React.useState<string | null>(null);
  const [threadsLoading, setThreadsLoading] = React.useState(false);
  const [syncingThreads, setSyncingThreads] = React.useState(false);
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [docPaneOpen, setDocPaneOpen] = React.useState(false);
  const [mobileView, setMobileView] = React.useState<"chat" | "doc">("chat");
  const [activeDocTitle, setActiveDocTitle] = React.useState("");
  const [activeDocContent, setActiveDocContent] = React.useState("");
  const [editingMessageId, setEditingMessageId] = React.useState<number | null>(null);
  const [editingDraft, setEditingDraft] = React.useState("");
  const [input, setInput] = React.useState("");
  const [attachments, setAttachments] = React.useState<ChatAttachment[]>([]);
  const [attaching, setAttaching] = React.useState(false);
  const [showAttachMenu, setShowAttachMenu] = React.useState(false);
  const [showPluginsMenu, setShowPluginsMenu] = React.useState(false);
  const [docsPickerOpen, setDocsPickerOpen] = React.useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = React.useState(false);
  const [gmailPickerOpen, setGmailPickerOpen] = React.useState(false);
  const [calendarPickerOpen, setCalendarPickerOpen] = React.useState(false);
  const [urlReaderOpen, setUrlReaderOpen] = React.useState(false);
  const [macroRunnerOpen, setMacroRunnerOpen] = React.useState(false);
  const [runningWebhook, setRunningWebhook] = React.useState<CustomPlugin | null>(null);
  const [exportTarget, setExportTarget] = React.useState<{ title: string; content: string } | null>(
    null,
  );
  const [pdfTarget, setPdfTarget] = React.useState<{ title: string; content: string } | null>(null);
  const [calendarTarget, setCalendarTarget] = React.useState<{
    title: string;
    content: string;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = React.useState<{ src: string; name: string } | null>(
    null,
  );
  const [dragActive, setDragActive] = React.useState(false);

  const [outputStyle, setOutputStyle] = React.useState<OutputStyle>("docs");
  const appliedInitialStyleRef = React.useRef(false);

  React.useEffect(() => {
    if (!appSettingsHydrated || appliedInitialStyleRef.current) return;
    appliedInitialStyleRef.current = true;

    const handoff = consumePendingAiChatHandoff();
    if (handoff) {
      setInput(handoff.prompt);
      if (handoff.outputStyle) {
        setOutputStyle(handoff.outputStyle);
      }
      if (handoff.autoOpenDocs && typeof window !== "undefined" && window.innerWidth >= 1024) {
        setDocPaneOpen(true);
      }
      if (handoff.sourceLabel) {
        toast.info(`Loaded from ${handoff.sourceLabel}`, "Review the prompt and press Enter to send.");
      }
      window.setTimeout(() => textareaRef.current?.focus(), 80);
      return;
    }

    if (messagesRef.current.length === 0 && !activeThreadIdRef.current) {
      setOutputStyle(appSettings.defaultChatStyle);
      if (appSettings.defaultChatPersona.trim()) {
        setPersona(appSettings.defaultChatPersona);
      }
      setTemperature(appSettings.defaultChatTemperature);
    }
  }, [
    appSettings.defaultChatPersona,
    appSettings.defaultChatStyle,
    appSettings.defaultChatTemperature,
    appSettingsHydrated,
  ]);
  const [persona, setPersona] = React.useState("");
  const [showSettings, setShowSettings] = React.useState(false);
  const [showTemplates, setShowTemplates] = React.useState(false);
  const [templateIndex, setTemplateIndex] = React.useState(0);
  const [temperature, setTemperature] = React.useState(0.7);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = React.useState(false);

  const webSearchEnabled = isBuiltinEnabled("web-search");
  const urlReaderEnabled = isBuiltinEnabled("url-reader");
  const workspaceActionsEnabled = isBuiltinEnabled("workspace-actions");
  const workflowMacrosEnabled = isBuiltinEnabled("workflow-macros");

  const ready = status.state === "ready";
  const abortRef = React.useRef<AbortController | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const endRef = React.useRef<HTMLDivElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const composerRef = React.useRef<HTMLDivElement | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  const dragDepthRef = React.useRef(0);
  const prevBusyRef = React.useRef(false);
  const lastSavedSignatureRef = React.useRef("");
  const docSaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeThreadIdRef = React.useRef<string | null>(null);
  const threadsRef = React.useRef<SavedChatThread[]>([]);
  const outputStyleRef = React.useRef<OutputStyle>("docs");
  const messagesRef = React.useRef<Message[]>([]);
  const activeDocTitleRef = React.useRef("");
  const activeDocContentRef = React.useRef("");

  React.useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);
  React.useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);
  React.useEffect(() => {
    outputStyleRef.current = outputStyle;
  }, [outputStyle]);
  React.useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  React.useEffect(() => {
    activeDocTitleRef.current = activeDocTitle;
  }, [activeDocTitle]);
  React.useEffect(() => {
    activeDocContentRef.current = activeDocContent;
  }, [activeDocContent]);

  const toSavedMessages = React.useCallback((list: Message[]): SavedChatMessage[] => {
    return list
      .filter((msg) => !msg.streaming)
      .map((msg) => {
        const saved: SavedChatMessage = {
          id: msg.id,
          role: msg.role,
          content: msg.content,
          ...(msg.style ? { style: msg.style } : {}),
          ...(msg.sources && msg.sources.length > 0 ? { sources: msg.sources } : {}),
          ...(msg.stopped ? { stopped: true } : {}),
          ...(msg.failed ? { failed: msg.failed } : {}),
          ...(msg.attachments && msg.attachments.length > 0
            ? {
                attachments: msg.attachments.map((att) => ({
                  name: att.name,
                  kind: att.kind,
                })),
              }
            : {}),
        };
        return saved;
      });
  }, []);

  const persistThread = React.useCallback(
    async (opts?: {
      id?: string | null;
      messages?: Message[];
      outputStyle?: OutputStyle;
      docTitle?: string;
      docContent?: string;
      pinned?: boolean;
      titleOverride?: string;
      force?: boolean;
    }) => {
      const targetMessages = toSavedMessages(opts?.messages ?? messagesRef.current);
      const docContent = (opts?.docContent ?? activeDocContentRef.current).slice(
        0,
        CHAT_THREAD_LIMITS.docContentMax,
      );
      const docTitle = (opts?.docTitle ?? activeDocTitleRef.current).trim().slice(
        0,
        CHAT_THREAD_LIMITS.docTitleMax,
      );
      const style = opts?.outputStyle ?? outputStyleRef.current;

      if (targetMessages.length === 0 && docContent.trim().length === 0) return null;

      const currentId = opts?.id ?? activeThreadIdRef.current;
      const threadId = currentId ?? generateThreadId();
      const existing = threadsRef.current.find((t) => t.id === threadId);
      const nowIso = new Date().toISOString();
      const title = opts?.titleOverride
        ? sanitizeTitle(opts.titleOverride)
        : existing?.title
          ? existing.title
          : deriveThreadTitle(targetMessages, docTitle || undefined);
      const preview = deriveThreadPreview(targetMessages);
      const pinned = opts?.pinned ?? existing?.pinned ?? false;

      const signature = JSON.stringify({
        id: threadId,
        title,
        style,
        pinned,
        docTitle,
        docContent,
        count: targetMessages.length,
        last: targetMessages[targetMessages.length - 1]?.content ?? "",
        lastFailed: targetMessages[targetMessages.length - 1]?.failed ?? "",
      });

      if (!opts?.force && signature === lastSavedSignatureRef.current) {
        return existing ?? null;
      }
      lastSavedSignatureRef.current = signature;

      const nextThread: SavedChatThread = {
        id: threadId,
        title,
        outputStyle: style,
        preview,
        ...(docTitle ? { activeDocTitle: docTitle } : {}),
        ...(docContent.trim().length > 0 ? { activeDocContent: docContent } : {}),
        messages: targetMessages,
        messageCount: targetMessages.length,
        pinned,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      activeThreadIdRef.current = threadId;
      setActiveThreadId(threadId);
      const nextThreads = upsertLocalChatThread(threadsRef.current, nextThread);
      threadsRef.current = nextThreads;
      setThreads(nextThreads);

      if (isCloudSynced && user) {
        setSyncingThreads(true);
        try {
          await upsertChatThreadInCloud(user, nextThread);
        } catch {
          // Local copy is already persisted; avoid blocking chat flow on transient sync errors.
        } finally {
          setSyncingThreads(false);
        }
      }

      return nextThread;
    },
    [isCloudSynced, toSavedMessages, user],
  );

  // Hydrate saved threads immediately from localStorage on mount.
  React.useEffect(() => {
    const local = loadLocalChatThreads();
    if (local.length > 0) {
      setThreads(local);
    }
  }, []);

  // Merge cloud threads when signed in with a verified Google account and upload local-only/newer threads.
  React.useEffect(() => {
    if (!isCloudSynced || !user) return;
    let cancelled = false;
    setThreadsLoading(true);
    void (async () => {
      try {
        const cloud = await listChatThreadsFromCloud(user);
        if (cancelled || !cloud) return;

        const local = threadsRef.current.length > 0 ? threadsRef.current : loadLocalChatThreads();
        const cloudById = new Map(cloud.map((thread) => [thread.id, thread]));
        const toUpload = local
          .filter((thread) => {
            const remote = cloudById.get(thread.id);
            if (!remote) return true;
            return (Date.parse(thread.updatedAt) || 0) > (Date.parse(remote.updatedAt) || 0);
          })
          .slice(0, 10);

        const merged = mergeThreads(local, cloud);
        saveLocalChatThreads(merged);
        threadsRef.current = merged;
        if (!cancelled) {
          setThreads(merged);
        }

        if (toUpload.length > 0 && !cancelled) {
          setSyncingThreads(true);
          try {
            await Promise.allSettled(
              toUpload.map((thread) => upsertChatThreadInCloud(user, thread)),
            );
          } finally {
            if (!cancelled) setSyncingThreads(false);
          }
        }
      } catch {
        // Keep local threads usable if cloud fetch fails.
      } finally {
        if (!cancelled) setThreadsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isCloudSynced, user]);

  // Save completed turns and update the live Docs pane only when streaming settles.
  React.useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (!wasBusy || busy) return;

    const settledMessages = messagesRef.current;
    if (settledMessages.length === 0) return;

    const lastAssistant = [...settledMessages]
      .reverse()
      .find((m) => m.role === "assistant" && !m.streaming && m.content.trim().length > 0);

    let nextDocTitle = activeDocTitleRef.current;
    let nextDocContent = activeDocContentRef.current;
    const activeStyle = outputStyleRef.current;

    if (lastAssistant && (lastAssistant.style ?? activeStyle) === "docs") {
      nextDocContent = lastAssistant.content.slice(0, CHAT_THREAD_LIMITS.docContentMax);
      nextDocTitle = inferDocumentTitle(nextDocContent).slice(0, CHAT_THREAD_LIMITS.docTitleMax);
      setActiveDocTitle(nextDocTitle);
      setActiveDocContent(nextDocContent);
      if (
        appSettings.autoOpenDocsPane &&
        typeof window !== "undefined" &&
        window.matchMedia("(min-width: 1024px)").matches
      ) {
        setDocPaneOpen(true);
      }
    }

    void persistThread({
      messages: settledMessages,
      outputStyle: activeStyle,
      docTitle: nextDocTitle,
      docContent: nextDocContent,
    });
  }, [appSettings.autoOpenDocsPane, busy, persistThread]);

  // Debounced save for manual edits inside the live Docs pane.
  React.useEffect(() => {
    if (busy) return;
    if (!activeThreadIdRef.current && activeDocContent.trim().length === 0) return;
    if (docSaveTimerRef.current) clearTimeout(docSaveTimerRef.current);
    docSaveTimerRef.current = setTimeout(() => {
      void persistThread({
        docTitle: activeDocTitle,
        docContent: activeDocContent,
      });
    }, 1200);
    return () => {
      if (docSaveTimerRef.current) {
        clearTimeout(docSaveTimerRef.current);
        docSaveTimerRef.current = null;
      }
    };
  }, [activeDocContent, activeDocTitle, busy, persistThread]);

  /** The settled turns, which is what gets resent. A streaming turn is excluded. */
  const transcript = React.useMemo(
    () =>
      messages
        .filter((message) => !message.streaming && (message.modelContent ?? message.content).trim().length > 0)
        .map((message) => ({
          role: message.role,
          content: message.modelContent ?? message.content,
        })),
    [messages],
  );

  const characters = transcript.reduce((sum, turn) => sum + turn.content.length, 0);
  const messagesUsed = transcript.length;
  const hasUserTurn = messages.some((message) => message.role === "user");
  const nearMessageLimit = messagesUsed >= AI_MAX_STREAM_MESSAGES - 8;
  const nearCharLimit = characters >= AI_MAX_STREAM_CHARS * 0.8;
  const overBudget = characters > AI_MAX_STREAM_CHARS || messagesUsed >= AI_MAX_STREAM_MESSAGES;
  const canSend =
    ready &&
    !busy &&
    !attaching &&
    (input.trim().length > 0 || attachments.length > 0) &&
    !overBudget;

  /* -- follow the reply inside the full-screen scroll container ------------ */
  const pinnedRef = React.useRef(true);

  const handleTranscriptScroll = React.useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distance = container.scrollHeight - (container.scrollTop + container.clientHeight);
    pinnedRef.current = distance < 140;
    setShowJumpToLatest(distance > 220);
  }, []);

  React.useEffect(() => {
    if (!pinnedRef.current) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    } else {
      endRef.current?.scrollIntoView({ block: "end" });
    }
  }, [messages]);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  /* -- composer auto-grow ------------------------------------------------- */

  React.useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_COMPOSER_PX)}px`;
  }, [input]);

  /* -- file attachment handling ------------------------------------------- */

  const addAttachment = React.useCallback((next: Omit<ChatAttachment, "id">) => {
    const clampedText =
      next.text.length > MAX_ATTACHMENT_CHARS
        ? next.text.slice(0, MAX_ATTACHMENT_CHARS)
        : next.text;
    const truncated = next.text.length > MAX_ATTACHMENT_CHARS;
    setAttachments((current) => {
      if (current.length >= MAX_ATTACHMENTS) {
        toast.info("Attachment limit reached", `You can attach up to ${MAX_ATTACHMENTS} files per message.`);
        return current;
      }
      return [
        ...current,
        {
          ...next,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: clampedText,
          truncated,
        },
      ];
    });
  }, []);

  const handleLocalFiles = React.useCallback(
    async (fileList: FileList | File[] | null) => {
      if (!fileList || fileList.length === 0) return;
      const remainingSlots = MAX_ATTACHMENTS - attachments.length;
      if (remainingSlots <= 0) {
        toast.info(
          "Attachment limit reached",
          `You can attach up to ${MAX_ATTACHMENTS} files per message.`,
        );
        return;
      }

      setShowAttachMenu(false);
      setAttaching(true);
      setError(null);

      try {
        const files = Array.from(fileList).slice(0, remainingSlots);
        for (const file of files) {
          const lowerName = file.name.toLowerCase();
          const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");

          if (isPdf) {
            try {
              const extracted = await extractPdfTextInBrowser(file);
              addAttachment({
                name: file.name,
                kind: "pdf",
                text: extracted.text,
              });
              toast.success(
                "PDF attached",
                `${file.name} (${extracted.pageCount} pages read locally).`,
              );
            } catch (caught) {
              const detail =
                caught instanceof PdfExtractError
                  ? caught.message
                  : `Could not read ${file.name}.`;
              toast.error("PDF could not be read", detail);
            }
            continue;
          }

          if (isImageFile(file)) {
            try {
              const prepared = await prepareChatImage(file);
              const displayName =
                file.name && file.name.trim().length > 0
                  ? file.name
                  : `image-${Date.now()}.${prepared.mime.split("/")[1] ?? "png"}`;
              addAttachment({
                name: displayName,
                kind: "image",
                text: "",
                image: prepared,
              });
              toast.success("Image attached", `${displayName} ready for AI to read.`);
            } catch (caught) {
              const detail =
                caught instanceof AiRequestError
                  ? caught.message
                  : `Could not prepare ${file.name || "image"}.`;
              toast.error("Image could not be attached", detail);
            }
            continue;
          }

          // Plain text / code / markdown / CSV / JSON
          if (file.size > 4 * 1024 * 1024) {
            toast.error("File too large", `${file.name} is over 4 MB. Attach a smaller text file.`);
            continue;
          }
          const rawText = (await file.text()).trim();
          if (!rawText) {
            toast.error("Empty file", `${file.name} has no readable text.`);
            continue;
          }
          addAttachment({
            name: file.name,
            kind: "text",
            text: rawText,
          });
          toast.success("File attached", `${file.name} added to your message.`);
        }
      } finally {
        setAttaching(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
        if (imageInputRef.current) imageInputRef.current.value = "";
      }
    },
    [addAttachment, attachments.length],
  );

  const handlePaste = React.useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = event.clipboardData?.items;
      if (!items || items.length === 0) return;

      const pastedImages: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
            const file = new File(
              [blob],
              blob.name && blob.name !== "image.png"
                ? blob.name
                : `pasted-image-${pastedImages.length + 1}.${ext}`,
              { type: blob.type || "image/png" },
            );
            pastedImages.push(file);
          }
        }
      }

      if (pastedImages.length > 0) {
        event.preventDefault();
        void handleLocalFiles(pastedImages);
      }
    },
    [handleLocalFiles],
  );

  const handleDragEnter = React.useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (!ready || busy || overBudget) return;
      if (!Array.from(event.dataTransfer.types).includes("Files")) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragActive(true);
    },
    [busy, overBudget, ready],
  );

  const handleDragOver = React.useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      if (!ready || busy || overBudget) return;
      if (!Array.from(event.dataTransfer.types).includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    [busy, overBudget, ready],
  );

  const handleDragLeave = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  }, []);

  const handleDrop = React.useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragActive(false);
      if (!ready || busy || overBudget) return;
      const files = event.dataTransfer.files;
      if (files && files.length > 0) {
        void handleLocalFiles(files);
      }
    },
    [busy, handleLocalFiles, overBudget, ready],
  );

  React.useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxImage(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxImage]);

  const anyComposerMenuOpen =
    showAttachMenu || showPluginsMenu || showSettings || showTemplates;

  React.useEffect(() => {
    if (!anyComposerMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || composerRef.current?.contains(target)) return;
      setShowAttachMenu(false);
      setShowPluginsMenu(false);
      setShowSettings(false);
      setShowTemplates(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowAttachMenu(false);
        setShowPluginsMenu(false);
        setShowSettings(false);
        setShowTemplates(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anyComposerMenuOpen]);

  /* -- send --------------------------------------------------------------- */

  const send = React.useCallback(
    async (
      history: Message[],
      displayText: string,
      attachedFiles: ChatAttachment[] = [],
      activeStyle: OutputStyle = outputStyle,
    ) => {
      const controller = new AbortController();
      abortRef.current = controller;

      const imageAttachments = attachedFiles.filter(
        (att): att is ChatAttachment & { image: PreparedChatImage } =>
          att.kind === "image" && Boolean(att.image),
      );
      const textAttachments = attachedFiles.filter((att) => att.kind !== "image");
      const hasOnlyImages = imageAttachments.length > 0 && textAttachments.length === 0;
      const hasOnlyEmails =
        textAttachments.length > 0 &&
        imageAttachments.length === 0 &&
        textAttachments.every((att) => att.kind === "gmail");
      const hasOnlyCalendar =
        textAttachments.length > 0 &&
        imageAttachments.length === 0 &&
        textAttachments.every((att) => att.kind === "calendar");

      const userPromptText =
        displayText.trim() ||
        (hasOnlyImages
          ? activeStyle === "docs"
            ? "Read and analyze the attached image(s). Transcribe any visible text accurately and organize the key information into a structured document."
            : "Read and analyze the attached image(s), transcribe any visible text accurately, and explain the key details."
          : hasOnlyEmails
            ? "Summarize the attached email, highlight any action items or deadlines, and suggest a clear reply."
            : hasOnlyCalendar
              ? "Review the attached calendar schedule, highlight key meetings or conflicts, and suggest a clear plan."
              : activeStyle === "docs"
                ? "Analyze the attached file(s) and create a structured document summary."
                : "Analyze the attached file(s) and explain the key points.");

      let combinedModelContent = userPromptText;
      if (textAttachments.length > 0) {
        const attachmentBlock = textAttachments
          .map(
            (att) =>
              `--- Attached ${formatAttachmentSourceLabel(att.kind)}: ${att.name}${att.truncated ? " (excerpt)" : ""} ---\n${att.text}`,
          )
          .join("\n\n");
        combinedModelContent = `${userPromptText}\n\n${attachmentBlock}`.slice(
          0,
          AI_MAX_TURN_CHARS,
        );
      }

      const userImages =
        imageAttachments.length > 0
          ? imageAttachments.map((att) => ({
              mime: att.image.mime,
              base64: att.image.base64,
              name: att.name,
              previewUrl: att.image.previewUrl,
              width: att.image.width,
              height: att.image.height,
              bytes: att.image.bytes,
            }))
          : undefined;

      const userMessage: Message = {
        id: (nextId += 1),
        role: "user",
        content: userPromptText,
        modelContent: combinedModelContent,
        attachments:
          attachedFiles.length > 0
            ? attachedFiles.map((att) => ({
                name: att.name,
                kind: att.kind,
                ...(att.image
                  ? {
                      previewUrl: att.image.previewUrl,
                      width: att.image.width,
                      height: att.image.height,
                    }
                  : {}),
              }))
            : undefined,
        ...(userImages ? { images: userImages } : {}),
      };

      const replyId = (nextId += 1);
      const replyMessage: Message = {
        id: replyId,
        role: "assistant",
        content: "",
        style: activeStyle,
        streaming: true,
      };

      const base = history.filter((message) => message.id !== replyId);
      setMessages([...base, userMessage, replyMessage]);
      setBusy(true);
      setError(null);

      // Keep multimodal images on the most recent turns within the per-request image cap
      // so follow-up questions about images always work without exceeding payload limits.
      const settledTurns = [...base, userMessage].filter(
        (message) => !message.streaming && (message.modelContent ?? message.content).trim().length > 0,
      );
      let imageBudgetRemaining = AI_MAX_STREAM_IMAGES_TOTAL;
      const imagesByMessageId = new Map<number, StreamChatImageInput[]>();
      for (let idx = settledTurns.length - 1; idx >= 0; idx -= 1) {
        const turn = settledTurns[idx]!;
        if (turn.role !== "user" || !turn.images || turn.images.length === 0) continue;
        if (imageBudgetRemaining <= 0) break;
        const kept = turn.images.slice(0, imageBudgetRemaining).map((img) => ({
          mime: img.mime,
          base64: img.base64,
          ...(img.name ? { name: img.name } : {}),
        }));
        imagesByMessageId.set(turn.id, kept);
        imageBudgetRemaining -= kept.length;
      }

      const outgoing = settledTurns.map((message) => {
        const turnImages = imagesByMessageId.get(message.id);
        return {
          role: message.role,
          content: message.modelContent ?? message.content,
          ...(turnImages && turnImages.length > 0 ? { images: turnImages } : {}),
        };
      });

      const systemParts: string[] = [];
      if (isQuestionPaperRequest(userPromptText)) {
        systemParts.push(QUESTION_PAPER_SYSTEM_INSTRUCTION);
      }
      if (activeStyle === "docs") systemParts.push(DOCS_STYLE_INSTRUCTION);
      if (persona.trim()) systemParts.push(persona.trim());
      if (enabledPromptPlugins.length > 0) {
        const pluginNotes = enabledPromptPlugins
          .filter((plugin) => plugin.promptInstruction && plugin.promptInstruction.trim().length > 0)
          .slice(0, 4)
          .map((plugin) => `- ${plugin.name}: ${plugin.promptInstruction!.trim().slice(0, 600)}`)
          .join("\n");
        if (pluginNotes) {
          systemParts.push(`Active user plugins:\n${pluginNotes}`);
        }
      }
      const mergedSystem = systemParts.join("\n\n").slice(0, AI_MAX_SYSTEM_CHARS);

      try {
        await streamChatTurn(
          {
            messages: outgoing,
            ...(mergedSystem ? { system: mergedSystem } : {}),
            temperature,
            plugins: {
              webSearch: webSearchEnabled,
              urlContext: urlReaderEnabled,
            },
            signal: controller.signal,
          },
          (delta) => {
            setMessages((current) =>
              current.map((message) =>
                message.id === replyId ? { ...message, content: message.content + delta } : message,
              ),
            );
          },
          (sources) => {
            if (sources.length === 0) return;
            setMessages((current) =>
              current.map((message) =>
                message.id === replyId ? { ...message, sources } : message,
              ),
            );
          },
        );
        setMessages((current) =>
          current.map((message) =>
            message.id === replyId ? { ...message, streaming: false } : message,
          ),
        );
      } catch (caught) {
        if (controller.signal.aborted) {
          setMessages((current) =>
            current.map((message) =>
              message.id === replyId ? { ...message, streaming: false, stopped: true } : message,
            ),
          );
          return;
        }
        const detail =
          caught instanceof AiRequestError
            ? caught.message
            : "Something went wrong on the way to the model. Try again in a moment.";
        setError(detail);
        toast.error("The model could not be reached", detail);
        setMessages((current) =>
          current.map((message) =>
            message.id === replyId ? { ...message, streaming: false, failed: detail } : message,
          ),
        );
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [enabledPromptPlugins, outputStyle, persona, temperature, urlReaderEnabled, webSearchEnabled],
  );

  const onSend = () => {
    if (!canSend) return;
    const text = input.trim();
    const currentAttachments = [...attachments];
    setInput("");
    setAttachments([]);
    setShowAttachMenu(false);
    setShowPluginsMenu(false);
    setShowTemplates(false);
    pinnedRef.current = true;
    void send(messages, text, currentAttachments, outputStyle);
  };

  const onStop = React.useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const onRegenerate = () => {
    const lastUser = [...messages].reverse().find((message) => message.role === "user");
    if (!lastUser || busy) return;
    const cut = messages.indexOf(lastUser);
    pinnedRef.current = true;

    const reusedAttachments: ChatAttachment[] = [];
    if (lastUser.images && lastUser.images.length > 0) {
      lastUser.images.forEach((img, idx) => {
        reusedAttachments.push({
          id: `reused-img-${idx}`,
          name: img.name ?? `Image ${idx + 1}`,
          kind: "image",
          text: "",
          image: {
            mime: img.mime as AiAllowedImageMime,
            base64: img.base64,
            previewUrl: img.previewUrl ?? `data:${img.mime};base64,${img.base64}`,
            width: img.width,
            height: img.height,
            bytes: img.bytes ?? Math.floor((img.base64.length * 3) / 4),
          },
        });
      });
    }
    if (lastUser.modelContent && lastUser.modelContent !== lastUser.content) {
      const nonImageMeta = lastUser.attachments?.find((att) => att.kind !== "image");
      reusedAttachments.push({
        id: "reused-text",
        name: nonImageMeta?.name ?? "Attachment",
        kind: nonImageMeta?.kind ?? "text",
        text: lastUser.modelContent.slice(lastUser.content.length).trim(),
      });
    }
    void send(messages.slice(0, cut), lastUser.content, reusedAttachments, outputStyle);
  };

  const onClear = React.useCallback(() => {
    abortRef.current?.abort();
    if (docSaveTimerRef.current) {
      clearTimeout(docSaveTimerRef.current);
      docSaveTimerRef.current = null;
    }
    setMessages([]);
    setAttachments([]);
    setError(null);
    setActiveThreadId(null);
    activeThreadIdRef.current = null;
    setActiveDocTitle("");
    setActiveDocContent("");
    setMobileView("chat");
    setEditingMessageId(null);
    setEditingDraft("");
    lastSavedSignatureRef.current = "";
    pinnedRef.current = true;
  }, []);

  const onSelectThread = React.useCallback((threadId: string) => {
    const target = threadsRef.current.find((item) => item.id === threadId);
    if (!target) return;
    abortRef.current?.abort();
    if (docSaveTimerRef.current) {
      clearTimeout(docSaveTimerRef.current);
      docSaveTimerRef.current = null;
    }
    const maxId = target.messages.reduce((max, msg) => Math.max(max, msg.id), 0);
    if (maxId >= nextId) nextId = maxId + 1;

    const restored: Message[] = target.messages.map((msg) => ({
      id: msg.id,
      role: msg.role,
      content: msg.content,
      ...(msg.style ? { style: msg.style } : {}),
      ...(msg.sources ? { sources: msg.sources } : {}),
      ...(msg.stopped ? { stopped: true } : {}),
      ...(msg.failed ? { failed: msg.failed } : {}),
      ...(msg.attachments
        ? {
            attachments: msg.attachments.map((att) => ({
              name: att.name,
              kind: att.kind as ChatAttachment["kind"],
            })),
          }
        : {}),
    }));

    setMessages(restored);
    setAttachments([]);
    setError(null);
    setOutputStyle(target.outputStyle);
    setActiveThreadId(target.id);
    activeThreadIdRef.current = target.id;
    const docTitle = target.activeDocTitle ?? "";
    const docContent = target.activeDocContent ?? "";
    setActiveDocTitle(docTitle);
    setActiveDocContent(docContent);
    setMobileView("chat");
    setEditingMessageId(null);
    setEditingDraft("");
    if (
      target.outputStyle === "docs" &&
      docContent.trim().length > 0 &&
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches
    ) {
      setDocPaneOpen(true);
    }
    lastSavedSignatureRef.current = JSON.stringify({
      id: target.id,
      title: target.title,
      style: target.outputStyle,
      pinned: target.pinned,
      docTitle: docTitle.trim(),
      docContent,
      count: target.messages.length,
      last: target.messages[target.messages.length - 1]?.content ?? "",
      lastFailed: target.messages[target.messages.length - 1]?.failed ?? "",
    });
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
    pinnedRef.current = true;
  }, []);

  const onTogglePinThread = React.useCallback(
    async (threadId: string) => {
      const target = threadsRef.current.find((item) => item.id === threadId);
      if (!target) return;
      const updated: SavedChatThread = {
        ...target,
        pinned: !target.pinned,
        updatedAt: new Date().toISOString(),
      };
      const next = sortThreads([updated, ...threadsRef.current.filter((item) => item.id !== threadId)]);
      saveLocalChatThreads(next);
      threadsRef.current = next;
      setThreads(next);
      if (isCloudSynced && user) {
        try {
          await upsertChatThreadInCloud(user, updated);
        } catch {
          // Keep local pin state intact.
        }
      }
    },
    [isCloudSynced, user],
  );

  const onRenameThread = React.useCallback(
    async (threadId: string, newTitle: string) => {
      const target = threadsRef.current.find((item) => item.id === threadId);
      if (!target) return;
      const cleaned = sanitizeTitle(newTitle);
      const updated: SavedChatThread = {
        ...target,
        title: cleaned,
        updatedAt: new Date().toISOString(),
      };
      const next = sortThreads([updated, ...threadsRef.current.filter((item) => item.id !== threadId)]);
      saveLocalChatThreads(next);
      threadsRef.current = next;
      setThreads(next);
      if (threadId === activeThreadIdRef.current) {
        lastSavedSignatureRef.current = "";
      }
      if (isCloudSynced && user) {
        try {
          await upsertChatThreadInCloud(user, updated);
        } catch {
          // Keep local rename intact.
        }
      }
    },
    [isCloudSynced, user],
  );

  const onDeleteThread = React.useCallback(
    async (threadId: string) => {
      const next = deleteLocalChatThread(threadsRef.current, threadId);
      threadsRef.current = next;
      setThreads(next);
      if (activeThreadIdRef.current === threadId) {
        onClear();
      }
      if (isCloudSynced && user) {
        try {
          await deleteChatThreadInCloud(user, threadId);
        } catch {
          // Already removed locally.
        }
      }
      toast.success("Thread deleted");
    },
    [isCloudSynced, onClear, user],
  );

  const onOpenDocInPane = React.useCallback((title: string, content: string) => {
    setOutputStyle("docs");
    setActiveDocTitle(title.slice(0, CHAT_THREAD_LIMITS.docTitleMax));
    setActiveDocContent(content.slice(0, CHAT_THREAD_LIMITS.docContentMax));
    setDocPaneOpen(true);
    setMobileView("doc");
  }, []);

  const onRefineActiveDoc = React.useCallback(
    (instruction: string) => {
      if (!ready || busy || overBudget) return;
      const docContent = activeDocContentRef.current.trim();
      if (!docContent) return;
      const docTitle = activeDocTitleRef.current.trim() || inferDocumentTitle(docContent);
      const prompt = `${instruction}\n\nDocument title: ${docTitle}\n\nCurrent document:\n${docContent}\n\nReturn only the full updated Markdown document.`;
      pinnedRef.current = true;
      setOutputStyle("docs");
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setMobileView("chat");
      }
      void send(messagesRef.current, prompt, [], "docs");
    },
    [busy, overBudget, ready, send],
  );

  const onStartEditMessage = React.useCallback((message: Message) => {
    if (busy) return;
    setEditingMessageId(message.id);
    setEditingDraft(message.content);
  }, [busy]);

  const onCancelEditMessage = React.useCallback(() => {
    setEditingMessageId(null);
    setEditingDraft("");
  }, []);

  const onSubmitEditMessage = React.useCallback(
    (messageId: number) => {
      if (!ready || busy) return;
      const nextText = editingDraft.trim();
      if (!nextText) return;
      const cut = messagesRef.current.findIndex((msg) => msg.id === messageId);
      if (cut === -1) return;
      const target = messagesRef.current[cut]!;
      const reusedAttachments: ChatAttachment[] = [];
      if (target.images && target.images.length > 0) {
        target.images.forEach((img, idx) => {
          reusedAttachments.push({
            id: `edited-img-${idx}`,
            name: img.name ?? `Image ${idx + 1}`,
            kind: "image",
            text: "",
            image: {
              mime: img.mime as AiAllowedImageMime,
              base64: img.base64,
              previewUrl: img.previewUrl ?? `data:${img.mime};base64,${img.base64}`,
              width: img.width,
              height: img.height,
              bytes: img.bytes ?? Math.floor((img.base64.length * 3) / 4),
            },
          });
        });
      }
      if (target.modelContent && target.modelContent !== target.content) {
        const nonImageMeta = target.attachments?.find((att) => att.kind !== "image");
        reusedAttachments.push({
          id: "edited-text",
          name: nonImageMeta?.name ?? "Attachment",
          kind: nonImageMeta?.kind ?? "text",
          text: target.modelContent.slice(target.content.length).trim(),
        });
      }
      setEditingMessageId(null);
      setEditingDraft("");
      pinnedRef.current = true;
      void send(
        messagesRef.current.slice(0, cut),
        nextText,
        reusedAttachments,
        outputStyleRef.current,
      );
    },
    [busy, editingDraft, ready, send],
  );

  // Power-user keyboard shortcuts for saved threads, new chat, and Docs pane.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      if (event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        setHistoryOpen((open) => !open);
      } else if (event.shiftKey && event.key.toLowerCase() === "o") {
        if (busy) return;
        event.preventDefault();
        onClear();
        requestAnimationFrame(() => textareaRef.current?.focus());
      } else if (!event.shiftKey && event.key === ".") {
        if (outputStyleRef.current !== "docs" || !ready) return;
        event.preventDefault();
        setDocPaneOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClear, ready]);

  const markdown = React.useMemo(
    () =>
      messages
        .filter((message) => message.content.trim().length > 0)
        .map((message) =>
          message.role === "user"
            ? `**You:**\n\n${message.content}`
            : `**Assistant:**\n\n${message.content}`,
        )
        .join("\n\n---\n\n"),
    [messages],
  );

  const empty = messages.length === 0;

  // Inline `/` slash-template picker in the full-page chat bar
  const trimmedStart = input.trimStart();
  const isSlashTyped =
    trimmedStart.startsWith("/") && !trimmedStart.includes("\n") && trimmedStart.length <= 24;
  const slashQuery = isSlashTyped ? trimmedStart.slice(1).trim().toLowerCase() : "";
  const templateMenuOpen = (isSlashTyped || showTemplates) && ready && !busy && !overBudget;

  const combinedTemplates = React.useMemo(() => {
    const customItems = enabledPromptPlugins.map((plugin) => ({
      id: plugin.slashCommand || plugin.id.slice(0, 14),
      label: plugin.name,
      hint: plugin.description || "Custom prompt plugin",
      prefix: `Apply the "${plugin.name}" plugin instructions to the following:\n\n`,
      preferredStyle: plugin.outputStyle,
      isCustom: true,
    }));
    const builtinItems = PROMPT_TEMPLATES.map((item) => ({
      id: item.id,
      label: item.label,
      hint: item.hint,
      prefix: item.prefix,
      preferredStyle: undefined as OutputStyle | undefined,
      isCustom: false,
    }));
    return [...customItems, ...builtinItems];
  }, [enabledPromptPlugins]);

  const matchingTemplates = React.useMemo(() => {
    if (!slashQuery) return combinedTemplates;
    return combinedTemplates.filter(
      (item) =>
        item.label.toLowerCase().includes(slashQuery) ||
        item.id.toLowerCase().includes(slashQuery) ||
        item.hint.toLowerCase().includes(slashQuery),
    );
  }, [combinedTemplates, slashQuery]);

  React.useEffect(() => {
    setTemplateIndex(0);
  }, [slashQuery, templateMenuOpen]);

  const applyTemplate = React.useCallback((prefix: string, preferredStyle?: OutputStyle) => {
    setShowTemplates(false);
    if (preferredStyle) setOutputStyle(preferredStyle);
    setInput(prefix);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const hasCustomSettings = persona.trim().length > 0 || Math.abs(temperature - 0.7) > 0.01;

  return (
    // `overflow-visible` deliberately overrides ToolShell's `flush`
    // `overflow-hidden`, while `fullScreen` renders an edge-to-edge full-screen
    // chat canvas with nothing below it.
    <ToolShell flush className="overflow-visible" fullScreen>
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
        <ChatHistoryDrawer
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          threads={threads}
          activeThreadId={activeThreadId}
          isCloudSynced={isCloudSynced}
          syncing={syncingThreads}
          loading={threadsLoading}
          onNewChat={onClear}
          onSelectThread={onSelectThread}
          onTogglePin={(id) => void onTogglePinThread(id)}
          onRenameThread={(id, title) => void onRenameThread(id, title)}
          onDeleteThread={(id) => void onDeleteThread(id)}
        />

        <div
          className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
        {dragActive ? (
          <div className="animate-dropzone-pop pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brand-500 bg-[var(--surface-canvas)]/90 backdrop-blur-sm ring-4 ring-brand-500/15 motion-reduce:animate-none">
            <div className="animate-dropzone-pop flex flex-col items-center gap-2 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-4 text-center shadow-lg motion-reduce:animate-none">
              <span className="animate-dropzone-icon grid size-11 place-items-center rounded-xl border border-brand-500/35 bg-brand-500/12 text-brand-500 motion-reduce:animate-none">
                <ImageIcon className="size-5" aria-hidden="true" />
              </span>
              <p className="text-[14px] font-semibold text-[var(--text-ink)]">
                Drop image or file to read in AI Chat
              </p>
              <p className="text-[12px] text-[var(--text-muted)]">
                PNG, JPG, WebP, GIF, PDF, or text files (up to {MAX_ATTACHMENTS})
              </p>
            </div>
          </div>
        ) : null}
        {/* Compact full-screen chat bar */}
        <div className="shrink-0 border-b border-[var(--surface-line)] bg-[var(--surface-canvas)] py-1.5 pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] sm:px-6">
          <div className="mx-auto flex w-full max-w-[1180px] items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => setHistoryOpen((open) => !open)}
                aria-expanded={historyOpen}
                aria-label={historyOpen ? "Hide saved threads" : "Show saved threads"}
                title="Saved threads"
                className={cn(
                  "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors sm:h-9",
                  historyOpen
                    ? "bg-[var(--surface-card-2)] text-[var(--text-ink)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                )}
              >
                <History className="size-4" aria-hidden="true" />
                {threads.length > 0 ? (
                  <span className="hidden text-[11.5px] tabular-nums sm:inline">
                    {formatNumber(threads.length)}
                  </span>
                ) : null}
              </button>
              <Link
                href="/tools/ai"
                aria-label="Back to AI tools"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-9"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Link>
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-ink)] sm:text-[15px]">
                  AI Chat
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              {/* Interactive Docs / Chat output style switcher */}
              <div
                role="group"
                aria-label="Output style"
                className="inline-flex items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setOutputStyle("docs")}
                  aria-pressed={outputStyle === "docs"}
                  className={cn(
                    "inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium whitespace-nowrap transition-colors sm:h-7 sm:px-2.5",
                    outputStyle === "docs"
                      ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <FileText className="size-3.5 text-brand-500" aria-hidden="true" />
                  <span>Docs</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOutputStyle("chat");
                    setMobileView("chat");
                  }}
                  aria-pressed={outputStyle === "chat"}
                  className={cn(
                    "inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium whitespace-nowrap transition-colors sm:h-7 sm:px-2.5",
                    outputStyle === "chat"
                      ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  Chat
                </button>
              </div>

              {outputStyle === "docs" && ready ? (
                <button
                  type="button"
                  onClick={() => setDocPaneOpen((open) => !open)}
                  aria-pressed={docPaneOpen}
                  aria-label={docPaneOpen ? "Hide document pane" : "Show document pane"}
                  title={docPaneOpen ? "Hide document pane" : "Open live document pane"}
                  className={cn(
                    "hidden h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors lg:inline-flex",
                    docPaneOpen
                      ? "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] text-[var(--text-ink)]"
                      : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {docPaneOpen ? (
                    <PanelRightClose className="size-3.5" aria-hidden="true" />
                  ) : (
                    <PanelRight className="size-3.5" aria-hidden="true" />
                  )}
                  <span>Pane</span>
                </button>
              ) : null}

              {messages.length > 0 ? (
                <>
                  <div className="hidden sm:flex sm:items-center sm:gap-1">
                    <CopyButton
                      value={markdown}
                      label="Copy"
                      what="Conversation copied to clipboard"
                      size="sm"
                      variant="ghost"
                    />
                    <DownloadButton
                      size="sm"
                      variant="ghost"
                      text={markdown}
                      filename="ai-chat.md"
                      mime="text/markdown;charset=utf-8"
                      label="Export .md"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={onClear}
                    disabled={busy}
                    aria-label="Start a new chat"
                    title="New chat"
                    className="inline-flex size-9 shrink-0 items-center justify-center gap-1 rounded-lg text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40 sm:h-8 sm:w-auto sm:px-2.5"
                  >
                    <Plus className="size-4 sm:size-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">New</span>
                  </button>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Mobile Chat / Doc switcher when Docs mode is active */}
        {outputStyle === "docs" && ready ? (
          <div className="shrink-0 border-b border-[var(--surface-line)] bg-[var(--surface-canvas)] px-3 py-1.5 lg:hidden">
            <div
              role="tablist"
              aria-label="Docs workspace view"
              className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileView === "chat"}
                onClick={() => setMobileView("chat")}
                className={cn(
                  "h-9 rounded-md text-[12.5px] font-medium transition-colors",
                  mobileView === "chat"
                    ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-sm"
                    : "text-[var(--text-muted)]",
                )}
              >
                Chat
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileView === "doc"}
                onClick={() => setMobileView("doc")}
                className={cn(
                  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md text-[12.5px] font-medium transition-colors",
                  mobileView === "doc"
                    ? "bg-[var(--surface-card)] text-[var(--text-ink)] shadow-sm"
                    : "text-[var(--text-muted)]",
                )}
              >
                <FileText className="size-3.5 text-brand-500" aria-hidden="true" />
                <span>Document</span>
              </button>
            </div>
          </div>
        ) : null}

        {status.state === "checking" ? (
          <div className="flex flex-1 items-center justify-center p-4 sm:p-6">
            <AiCheckingState />
          </div>
        ) : status.state === "unavailable" ? (
          <div className="mx-auto w-full max-w-2xl flex-1 overflow-y-auto p-4 sm:p-6">
            <AiSetupState tool={tool} reason={status.reason} />
          </div>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div
              className={cn(
                "relative min-h-0 min-w-0 flex-1 flex-col",
                outputStyle === "docs" && mobileView === "doc" ? "hidden lg:flex" : "flex",
              )}
            >
            <div className="shrink-0 border-b border-[var(--surface-line)] bg-[var(--surface-canvas)]/95 px-3 py-1.5 pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] sm:px-6">
              <div className="mx-auto w-full max-w-[1180px]">
                <AiUsageStrip compact className="rounded-lg border-0 bg-transparent px-0 py-0" />
              </div>
            </div>
            {/* Full-screen scrollable response transcript ------------------- */}
            <div
              ref={scrollContainerRef}
              onScroll={handleTranscriptScroll}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {error ? (
                <div className="mx-auto mt-3 w-full max-w-[820px] pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] sm:px-6">
                  <ToolError title="That message could not be sent." detail={error} />
                </div>
              ) : null}

              {empty ? (
                <div className="mx-auto flex min-h-full w-full max-w-[780px] flex-col items-center justify-center px-4 py-6 text-center sm:px-6">
                  <h2 className="text-[26px] font-semibold tracking-tight text-[var(--text-ink)] sm:text-[32px]">
                    {outputStyle === "docs" ? "What would you like to draft?" : "How can I help?"}
                  </h2>
                  <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[var(--text-muted)]">
                    Attach PDFs, images, webpages, Google Drive files, Gmail emails, or Google
                    Calendar schedules. Save replies straight to Docs or Calendar in one tap.
                  </p>
                  {workspaceActionsEnabled ? (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDrivePickerOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                      >
                        <HardDrive className="size-3.5 text-brand-500" aria-hidden="true" />
                        <span>Drive</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGmailPickerOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                      >
                        <Mail className="size-3.5 text-brand-500" aria-hidden="true" />
                        <span>Gmail</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCalendarPickerOpen(true)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                      >
                        <Calendar className="size-3.5 text-brand-500" aria-hidden="true" />
                        <span>Calendar</span>
                      </button>
                      {urlReaderEnabled ? (
                        <button
                          type="button"
                          onClick={() => setUrlReaderOpen(true)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                        >
                          <Globe className="size-3.5 text-brand-500" aria-hidden="true" />
                          <span>Read URL</span>
                        </button>
                      ) : null}
                      {workflowMacrosEnabled ? (
                        <button
                          type="button"
                          onClick={() => setMacroRunnerOpen(true)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                        >
                          <Workflow className="size-3.5 text-brand-500" aria-hidden="true" />
                          <span>Macros</span>
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <ul className="mt-6 grid w-full grid-cols-1 gap-2 text-left sm:mt-7 sm:grid-cols-2">
                    {SUGGESTIONS.map((suggestion) => (
                      <li key={suggestion} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (ready && !busy && !overBudget) {
                              pinnedRef.current = true;
                              void send(messages, suggestion, [], outputStyle);
                            } else {
                              setInput(suggestion);
                              textareaRef.current?.focus();
                            }
                          }}
                          className="flex min-h-[48px] w-full items-center rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 py-2.5 text-left text-[13px] leading-snug text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] active:scale-[0.99]"
                        >
                          {suggestion}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <ol className="mx-auto w-full max-w-[820px] min-w-0 pt-2.5 pb-6 pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] sm:px-6 sm:pt-5 sm:pb-8">
                  {messages.map((message, index) => {
                    const isLastAssistant =
                      message.role === "assistant" && index === messages.length - 1;
                    return (
                      <li
                        key={message.id}
                        className={cn(
                          "min-w-0 py-3 sm:py-4",
                          message.role === "user" && "flex flex-col items-end gap-1.5",
                        )}
                      >
                        {message.role === "user" ? (
                          <>
                            {message.attachments && message.attachments.length > 0 ? (
                              <div className="flex max-w-[92%] flex-col items-end gap-1.5 sm:max-w-[78%]">
                                {message.attachments.some(
                                  (att) => att.kind === "image" && Boolean(att.previewUrl),
                                ) ? (
                                  <div className="flex flex-wrap justify-end gap-2">
                                    {message.attachments
                                      .filter(
                                        (att): att is MessageAttachmentDisplay & { previewUrl: string } =>
                                          att.kind === "image" && Boolean(att.previewUrl),
                                      )
                                      .map((att, attIdx) => (
                                        <button
                                          key={`${att.name}-img-${attIdx}`}
                                          type="button"
                                          onClick={() =>
                                            setLightboxImage({
                                              src: att.previewUrl,
                                              name: att.name,
                                            })
                                          }
                                          aria-label={`View attached image ${att.name}`}
                                          className="group relative overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-sm transition-transform hover:border-brand-500 active:scale-[0.99]"
                                        >
                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                          <img
                                            src={att.previewUrl}
                                            alt={att.name}
                                            referrerPolicy="no-referrer"
                                            className="block max-h-48 max-w-[min(220px,78vw)] object-cover sm:max-h-56 sm:max-w-[280px]"
                                          />
                                          <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/55 px-2.5 py-1 text-left text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                                            {att.name}
                                          </span>
                                        </button>
                                      ))}
                                  </div>
                                ) : null}
                                {message.attachments.some(
                                  (att) => att.kind !== "image" || !att.previewUrl,
                                ) ? (
                                  <div className="flex flex-wrap justify-end gap-1.5">
                                    {message.attachments
                                      .filter((att) => att.kind !== "image" || !att.previewUrl)
                                      .map((att, attIdx) => (
                                        <span
                                          key={`${att.name}-${attIdx}`}
                                          className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 py-1 text-[12px] text-[var(--text-muted)]"
                                        >
                                          <AttachmentKindIcon kind={att.kind} />
                                          <span className="truncate">{att.name}</span>
                                        </span>
                                      ))}
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                            {editingMessageId === message.id ? (
                              <div className="flex w-full max-w-[92%] flex-col gap-2 rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] p-2.5 sm:max-w-[82%] sm:p-3">
                                <Textarea
                                  value={editingDraft}
                                  maxLength={AI_MAX_TURN_CHARS}
                                  onChange={(event) => setEditingDraft(event.target.value)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Escape") {
                                      event.preventDefault();
                                      onCancelEditMessage();
                                    } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                                      event.preventDefault();
                                      onSubmitEditMessage(message.id);
                                    }
                                  }}
                                  aria-label="Edit message"
                                  className="min-h-[84px] resize-y border-[var(--surface-line)] bg-[var(--surface-card-2)]/40 text-base leading-relaxed text-[var(--text-ink)] sm:text-[15px]"
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={onCancelEditMessage}
                                    className="inline-flex h-9 items-center rounded-lg px-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!editingDraft.trim() || busy || !ready}
                                    onClick={() => onSubmitEditMessage(message.id)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-[12px] font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-45 sm:h-8"
                                  >
                                    <Check className="size-3.5" aria-hidden="true" />
                                    <span>Save &amp; resend</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="group flex max-w-[92%] flex-col items-end gap-1 sm:max-w-[78%]">
                                <div className="max-w-full whitespace-pre-wrap break-words rounded-[20px] bg-[var(--surface-card-2)] px-3.5 py-2.5 text-[14.5px] leading-relaxed text-[var(--text-ink)] [overflow-wrap:anywhere] sm:px-4 sm:text-[15px]">
                                  {message.content}
                                </div>
                                <div className="flex items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                                  <CopyButton
                                    value={message.content}
                                    label=""
                                    what="Message copied to clipboard"
                                    size="sm"
                                    variant="ghost"
                                    className="size-9 px-0 sm:size-7"
                                  />
                                  <button
                                    type="button"
                                    disabled={busy || !ready}
                                    onClick={() => onStartEditMessage(message)}
                                    aria-label="Edit and resend message"
                                    title="Edit and resend"
                                    className="grid size-9 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40 sm:size-7"
                                  >
                                    <Pencil className="size-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </>
                        ) : (
                          <AssistantMessage
                            content={message.content}
                            style={message.style ?? outputStyle}
                            sources={message.sources}
                            streaming={message.streaming === true}
                            stopped={message.stopped === true}
                            failed={message.failed}
                            onRegenerate={
                              isLastAssistant && !busy && hasUserTurn ? onRegenerate : undefined
                            }
                            onSaveToGoogleDocs={(title, content) =>
                              setExportTarget({ title, content })
                            }
                            onExportPdf={(title, content) => setPdfTarget({ title, content })}
                            onAddToCalendar={(title, content) =>
                              setCalendarTarget({ title, content })
                            }
                            onOpenInPane={onOpenDocInPane}
                          />
                        )}
                      </li>
                    );
                  })}
                  <div ref={endRef} className="h-1" />
                </ol>
              )}
            </div>

            {/* Bottom pinned composer — nothing sits beneath it ------------- */}
            <div className="relative shrink-0 bg-[var(--surface-canvas)] pt-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-gradient-to-t from-[var(--surface-canvas)] to-transparent"
              />
              <div
                ref={composerRef}
                className="mx-auto w-full max-w-[820px] pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] pb-[max(0.625rem,var(--safe-bottom))] sm:px-6 sm:pb-4"
              >
                {nearMessageLimit || nearCharLimit ? (
                  <Notice
                    tone="warning"
                    icon={<Info className="size-4" />}
                    title="This conversation is getting long."
                    className="mb-2"
                  >
                    {formatNumber(messagesUsed)} of {AI_MAX_STREAM_MESSAGES} messages and{" "}
                    {formatNumber(characters)} of {formatNumber(AI_MAX_STREAM_CHARS)} characters
                    are in use. Starting a new chat keeps everything within the model&apos;s
                    context.
                  </Notice>
                ) : null}

                <div className="relative">
                {showJumpToLatest && !empty && !anyComposerMenuOpen && !templateMenuOpen ? (
                  <div className="pointer-events-none absolute inset-x-0 bottom-full z-20 mb-2.5 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        pinnedRef.current = true;
                        setShowJumpToLatest(false);
                        const container = scrollContainerRef.current;
                        if (container) {
                          container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
                        } else {
                          endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                        }
                      }}
                      className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-3.5 text-[12px] font-medium text-[var(--text-ink)] shadow-md transition-colors hover:border-brand-500 active:scale-95"
                    >
                      <ArrowDown className="size-3.5 text-brand-500" aria-hidden="true" />
                      <span>Jump to latest</span>
                    </button>
                  </div>
                ) : null}

                {/* Unified `+` Add & Tools Popover */}
                {showAttachMenu ? (
                  <div
                    role="menu"
                    aria-label="Add files, integrations, plugins, or settings"
                    className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-[min(56dvh,30rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3.5 py-2">
                      <span className="text-[12px] font-semibold text-[var(--text-ink)]">
                        Add to chat
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAttachMenu(false)}
                        aria-label="Close add menu"
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-7"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="grid gap-1 p-1.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          imageInputRef.current?.click();
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <ImageIcon className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Attach image
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            Read text, tables, or photos
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          fileInputRef.current?.click();
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <FileUp className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Upload file
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            PDF, TXT, Markdown, CSV, JSON
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setDrivePickerOpen(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <HardDrive className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Google Drive
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            Docs, Sheets, PDFs &amp; images
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setGmailPickerOpen(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <Mail className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Gmail
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            Attach an email to read or reply
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setCalendarPickerOpen(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <Calendar className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Google Calendar
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            Attach schedule or a meeting
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setDocsPickerOpen(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <FileText className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Google Docs
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            Quick pick recent Google Docs
                          </p>
                        </div>
                      </button>

                      {urlReaderEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAttachMenu(false);
                            setUrlReaderOpen(true);
                          }}
                          className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                            <Globe className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                              Read webpage URL
                            </p>
                            <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                              Fetch clean text from any public URL
                            </p>
                          </div>
                        </button>
                      ) : null}

                      {enabledWebhookPlugins.map((plugin) => (
                        <button
                          key={plugin.id}
                          type="button"
                          onClick={() => {
                            setShowAttachMenu(false);
                            setRunningWebhook(plugin);
                          }}
                          className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                            <Webhook className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[var(--text-ink)]">
                              {plugin.name}
                            </p>
                            <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                              Run custom webhook &amp; attach response
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>

                    <div className="border-t border-[var(--surface-line)] px-3.5 pt-2.5 pb-1">
                      <span className="text-[11px] font-medium text-[var(--text-muted)]">
                        Tools &amp; controls
                      </span>
                    </div>
                    <div className="grid gap-1 p-1.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setShowPluginsMenu(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <Puzzle className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Plugins
                          </p>
                          <p className="truncate text-[11.5px] tabular-nums text-[var(--text-muted)]">
                            {activePluginCount > 0
                              ? `${activePluginCount} active · Web search & skills`
                              : "Web search, URLs & custom skills"}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setShowTemplates(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <Sparkles className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Prompt templates
                          </p>
                          <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                            Slash commands &amp; writing presets
                          </p>
                        </div>
                      </button>

                      {workflowMacrosEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowAttachMenu(false);
                            setMacroRunnerOpen(true);
                          }}
                          className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                            <Workflow className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                              Workflow macros
                            </p>
                            <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                              Run chained Balu Tools pipelines
                            </p>
                          </div>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          setShowSettings(true);
                        }}
                        className="flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-card-2)] text-brand-500">
                          <Settings2 className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                            Chat settings
                          </p>
                          <p className="truncate text-[11.5px] tabular-nums text-[var(--text-muted)]">
                            Persona &amp; creativity ({temperature.toFixed(1)})
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Inline Plugins Switcher Popover */}
                {showPluginsMenu ? (
                  <div className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-[min(56dvh,28rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-xl">
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/95 px-3.5 py-2 backdrop-blur-xs">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPluginsMenu(false);
                            setShowAttachMenu(true);
                          }}
                          aria-label="Back to add menu"
                          className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-7"
                        >
                          <ArrowLeft className="size-3.5" aria-hidden="true" />
                        </button>
                        <span className="text-[12px] font-semibold text-[var(--text-ink)]">
                          Active Plugins
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link
                          href="/plugins"
                          className="text-[11.5px] font-medium text-brand-500 hover:underline"
                        >
                          Plugin Hub
                        </Link>
                        <button
                          type="button"
                          onClick={() => setShowPluginsMenu(false)}
                          aria-label="Close plugins menu"
                          className="inline-flex size-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-7"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--surface-line)]">
                      {builtins.map((plugin) => {
                        const enabled = isBuiltinEnabled(plugin.id);
                        return (
                          <div
                            key={plugin.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-[var(--text-ink)]">
                                {plugin.name}
                              </p>
                              <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                                {plugin.tagline}
                              </p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              aria-label={`Toggle ${plugin.name}`}
                              onClick={() => void toggleBuiltin(plugin.id)}
                              className={cn(
                                "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors before:absolute before:-inset-2 before:content-['']",
                                enabled
                                  ? "border-brand-500 bg-brand-500"
                                  : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]",
                              )}
                            >
                              <span
                                className={cn(
                                  "inline-block size-3.5 rounded-full bg-white transition-transform",
                                  enabled ? "translate-x-4" : "translate-x-0.5",
                                )}
                              />
                            </button>
                          </div>
                        );
                      })}

                      {customPlugins.length > 0 ? (
                        <div className="bg-[var(--surface-card-2)]/30 px-3.5 py-2">
                          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                            Your Custom Plugins
                          </p>
                          <div className="space-y-2">
                            {customPlugins.map((plugin) => (
                              <div
                                key={plugin.id}
                                className="flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-[12.5px] font-medium text-[var(--text-ink)]">
                                    {plugin.name}
                                  </p>
                                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                                    {plugin.kind === "webhook"
                                      ? `Webhook · ${plugin.webhookMethod ?? "POST"}`
                                      : `Prompt${plugin.slashCommand ? ` · /${plugin.slashCommand}` : ""}`}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  {plugin.kind === "webhook" && plugin.enabled ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setShowPluginsMenu(false);
                                        setRunningWebhook(plugin);
                                      }}
                                      className="text-[11.5px] font-medium text-brand-500 hover:underline"
                                    >
                                      Run
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={plugin.enabled}
                                    aria-label={`Toggle ${plugin.name}`}
                                    onClick={() => void toggleCustomPlugin(plugin.id)}
                                    className={cn(
                                      "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors before:absolute before:-inset-2 before:content-['']",
                                      plugin.enabled
                                        ? "border-brand-500 bg-brand-500"
                                        : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]",
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        "inline-block size-3.5 rounded-full bg-white transition-transform",
                                        plugin.enabled ? "translate-x-4" : "translate-x-0.5",
                                      )}
                                    />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {showSettings ? (
                  <div className="absolute inset-x-0 bottom-full z-30 mb-2 flex max-h-[min(54dvh,26rem)] flex-col gap-3.5 overflow-y-auto overscroll-contain rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] p-3.5 shadow-xl sm:p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setShowSettings(false);
                            setShowAttachMenu(true);
                          }}
                          aria-label="Back to add menu"
                          className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-7"
                        >
                          <ArrowLeft className="size-3.5" aria-hidden="true" />
                        </button>
                        <span className="text-[12px] font-semibold text-[var(--text-ink)]">
                          Chat settings
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSettings(false)}
                        aria-label="Close chat settings"
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-7"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <Field
                      label="Persona"
                      hint="Saved automatically in this browser and prefilled on future chats."
                    >
                      {({ id, describedBy }) => (
                        <Textarea
                          id={id}
                          aria-describedby={describedBy}
                          rows={2}
                          value={persona}
                          maxLength={2000}
                          disabled={busy}
                          placeholder="Be terse. Answer in Spanish. Explain like I'm new to this."
                          onChange={(event) => {
                            const next = event.target.value;
                            setPersona(next);
                            updateAppSettings({ defaultChatPersona: next });
                          }}
                          // Same iOS zoom reason as the composer: the shared
                          // control is `text-sm` (14px), so 16px on a phone.
                          className="resize-y text-base sm:text-sm"
                        />
                      )}
                    </Field>

                    <div className="flex flex-col gap-2">
                      <label
                        htmlFor="ai-chat-temperature"
                        className="flex items-baseline justify-between gap-3 text-[13px] font-medium text-[var(--text-ink)]"
                      >
                        <span>Creativity</span>
                        <span className="font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
                          {temperature.toFixed(1)}
                        </span>
                      </label>
                      <input
                        id="ai-chat-temperature"
                        type="range"
                        min={0}
                        max={2}
                        step={0.1}
                        value={temperature}
                        disabled={busy}
                        onChange={(event) => {
                          const next = Number(event.target.value);
                          setTemperature(next);
                          updateAppSettings({ defaultChatTemperature: next });
                        }}
                        className="w-full accent-brand-500"
                      />
                      <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                        {temperatureLabel(temperature)}
                      </p>
                    </div>

                    <div className="space-y-2 border-t border-[var(--surface-line)] pt-3">
                      <label className="flex cursor-pointer items-center justify-between gap-3 text-[12.5px] text-[var(--text-ink)]">
                        <span>Send message on Enter</span>
                        <input
                          type="checkbox"
                          checked={appSettings.chatEnterToSend}
                          onChange={(event) =>
                            updateAppSettings({ chatEnterToSend: event.target.checked })
                          }
                          className="size-4 accent-brand-500"
                        />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between gap-3 text-[12.5px] text-[var(--text-ink)]">
                        <span>Auto-open Docs pane on desktop</span>
                        <input
                          type="checkbox"
                          checked={appSettings.autoOpenDocsPane}
                          onChange={(event) =>
                            updateAppSettings({ autoOpenDocsPane: event.target.checked })
                          }
                          className="size-4 accent-brand-500"
                        />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between gap-3 text-[12.5px] text-[var(--text-ink)]">
                        <span>Sync chats to Google account</span>
                        <input
                          type="checkbox"
                          checked={appSettings.cloudSyncChatThreads}
                          onChange={(event) =>
                            updateAppSettings({ cloudSyncChatThreads: event.target.checked })
                          }
                          className="size-4 accent-brand-500"
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[var(--surface-line)] pt-2.5 text-[11.5px] text-[var(--text-muted)]">
                      <span>Saved automatically in browser storage</span>
                      {hasCustomSettings ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPersona("");
                            setTemperature(0.7);
                            updateAppSettings({
                              defaultChatPersona: "",
                              defaultChatTemperature: 0.7,
                            });
                          }}
                          className="font-medium text-brand-500 hover:underline"
                        >
                          Reset defaults
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {/* Inline `/` Slash-Template Picker */}
                {templateMenuOpen ? (
                  <div
                    role="listbox"
                    aria-label="Prompt templates"
                    className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-[min(48dvh,24rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-xl"
                  >
                    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/95 px-3.5 py-2 backdrop-blur-xs">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                        {slashQuery ? `Templates matching "/${slashQuery}"` : "Prompt templates"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTemplates(false);
                          if (trimmedStart === "/") setInput("");
                        }}
                        aria-label="Close prompt templates"
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-7"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {matchingTemplates.length === 0 ? (
                      <p className="px-3.5 py-3 text-[12.5px] text-[var(--text-muted)]">
                        No matching template — press Enter to send your message directly.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[var(--surface-line)]">
                        {matchingTemplates.map((item, idx) => {
                          const active = idx === templateIndex;
                          return (
                            <li key={item.id} role="option" aria-selected={active}>
                              <button
                                type="button"
                                onMouseEnter={() => setTemplateIndex(idx)}
                                onClick={() => applyTemplate(item.prefix, item.preferredStyle)}
                                className={cn(
                                  "flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors",
                                  active
                                    ? "bg-[var(--surface-card-2)]"
                                    : "hover:bg-[var(--surface-card-2)]/60",
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                                    {item.label}
                                  </p>
                                  <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                                    {item.hint}
                                  </p>
                                </div>
                                <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                                  /{item.id}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : null}

                {/* Hidden file inputs for device files & images */}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.txt,.md,.csv,.json,.js,.ts,.tsx,.jsx,.py,.html,.css,.xml,.yaml,.yml,.log,image/*"
                  onChange={(event) => void handleLocalFiles(event.target.files)}
                  className="hidden"
                />
                <input
                  ref={imageInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={(event) => void handleLocalFiles(event.target.files)}
                  className="hidden"
                />

                <div
                  className={cn(
                    "overflow-hidden rounded-[22px] border bg-[var(--surface-card)] shadow-md shadow-black/5 transition-colors dark:shadow-black/25 sm:rounded-[26px]",
                    "focus-within:border-[var(--text-muted)]",
                    overBudget ? "border-amber-500/50" : "border-[var(--surface-line-strong)]",
                  )}
                >
                  {/* Staged attachments strip (single horizontal row on phones, wraps on sm+) */}
                  {attachments.length > 0 || attaching ? (
                    <div className="scrollbar-none flex flex-nowrap items-center gap-2 overflow-x-auto border-b border-[var(--surface-line)] px-3 py-2 sm:flex-wrap sm:px-3.5 sm:py-2.5">
                      {attachments.map((att) =>
                        att.kind === "image" && att.image ? (
                          <div
                            key={att.id}
                            className="group relative flex shrink-0 items-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-1.5 pr-1.5 sm:pr-2"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  src: att.image!.previewUrl,
                                  name: att.name,
                                })
                              }
                              aria-label={`Preview ${att.name}`}
                              className="relative size-10 shrink-0 overflow-hidden rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] sm:size-12"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={att.image.previewUrl}
                                alt={att.name}
                                referrerPolicy="no-referrer"
                                className="size-full object-cover"
                              />
                            </button>
                            <div className="min-w-0 max-w-[110px] sm:max-w-[180px]">
                              <p className="truncate text-[12px] font-medium text-[var(--text-ink)]">
                                {att.name}
                              </p>
                              <p className="truncate text-[11px] tabular-nums text-[var(--text-muted)]">
                                {att.image.width && att.image.height
                                  ? `${att.image.width}×${att.image.height} · `
                                  : ""}
                                {formatBytesCompact(att.image.bytes)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((current) =>
                                  current.filter((item) => item.id !== att.id),
                                )
                              }
                              aria-label={`Remove ${att.name}`}
                              className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-7"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <span
                            key={att.id}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] py-1 pr-1.5 pl-2.5 text-[12px] text-[var(--text-ink)]"
                          >
                            <AttachmentKindIcon kind={att.kind} />
                            <span className="max-w-[130px] truncate sm:max-w-[220px]">
                              {att.name}
                            </span>
                            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                              {formatNumber(att.text.length)} ch
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((current) =>
                                  current.filter((item) => item.id !== att.id),
                                )
                              }
                              aria-label={`Remove ${att.name}`}
                              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-6"
                            >
                              <X className="size-3.5 sm:size-3" aria-hidden="true" />
                            </button>
                          </span>
                        ),
                      )}
                      {attaching ? (
                        <span className="inline-flex shrink-0 items-center gap-1.5 px-2 py-1 text-[12px] text-[var(--text-muted)]">
                          <Loader2 className="size-3.5 animate-spin text-brand-500" aria-hidden="true" />
                          <span>Preparing…</span>
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  <label htmlFor="ai-chat-input" className="sr-only">
                    Your message
                  </label>
                  <Textarea
                    id="ai-chat-input"
                    ref={textareaRef}
                    rows={1}
                    value={input}
                    disabled={!ready || overBudget}
                    maxLength={AI_MAX_TURN_CHARS}
                    placeholder={
                      outputStyle === "docs"
                        ? "Ask to write a document, or attach an image / file…"
                        : "Ask anything — attach an image, file, or type /"
                    }
                    onPaste={handlePaste}
                    onChange={(event) => {
                      const next = event.target.value;
                      setInput(next);
                      if (!next.trimStart().startsWith("/") && showTemplates) {
                        setShowTemplates(false);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (templateMenuOpen && matchingTemplates.length > 0) {
                        if (event.key === "ArrowDown") {
                          event.preventDefault();
                          setTemplateIndex((c) => (c + 1) % matchingTemplates.length);
                          return;
                        }
                        if (event.key === "ArrowUp") {
                          event.preventDefault();
                          setTemplateIndex(
                            (c) => (c - 1 + matchingTemplates.length) % matchingTemplates.length,
                          );
                          return;
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setShowTemplates(false);
                          if (trimmedStart === "/") setInput("");
                          return;
                        }
                        if (
                          (event.key === "Enter" || event.key === "Tab") &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          const chosen = matchingTemplates[templateIndex];
                          if (chosen) {
                            event.preventDefault();
                            applyTemplate(chosen.prefix, chosen.preferredStyle);
                            return;
                          }
                        }
                      }

                      const isSendCombo = appSettings.chatEnterToSend
                        ? event.key === "Enter" && !event.shiftKey
                        : event.key === "Enter" && (event.metaKey || event.ctrlKey);
                      if (isSendCombo && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        onSend();
                      }
                    }}
                    // 16px on a phone for the iOS zoom reason; 15px from `sm` up.
                    // Extra empty min-height on narrow phones keeps the two-line placeholder unclipped.
                    className={cn(
                      "max-h-[216px] w-full resize-none rounded-none border-0 border-transparent bg-transparent px-3.5 pt-3 pb-1.5 text-base leading-6 shadow-none hover:border-transparent focus:border-transparent focus:outline-none focus:ring-0 focus:ring-transparent focus:ring-offset-0 focus:shadow-none sm:min-h-[52px] sm:px-4 sm:pt-3.5 sm:pb-2 sm:text-[15px]",
                      input.length === 0 ? "min-h-[68px]" : "min-h-[48px]",
                    )}
                  />

                  <div className="flex min-w-0 items-center justify-between gap-2 px-2 pb-2 sm:px-2.5 sm:pb-2.5">
                    <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (anyComposerMenuOpen) {
                            setShowAttachMenu(false);
                            setShowPluginsMenu(false);
                            setShowTemplates(false);
                            setShowSettings(false);
                          } else {
                            setShowAttachMenu(true);
                          }
                        }}
                        disabled={!ready || busy || attaching || overBudget}
                        aria-expanded={anyComposerMenuOpen}
                        aria-label={
                          anyComposerMenuOpen
                            ? "Close add menu"
                            : "Add files, integrations, plugins, or settings"
                        }
                        title="Add files, integrations, plugins, or settings"
                        className={cn(
                          "grid size-10 shrink-0 place-items-center rounded-full border transition-colors duration-150 disabled:opacity-40 sm:size-8",
                          anyComposerMenuOpen
                            ? "border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--surface-card)]"
                            : "border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]/70 text-[var(--text-ink)] hover:border-[var(--text-muted)] hover:bg-[var(--surface-card-2)]",
                        )}
                      >
                        <Plus
                          className={cn(
                            "size-[18px] transition-transform duration-150 sm:size-4",
                            anyComposerMenuOpen && "rotate-45",
                          )}
                          strokeWidth={2.25}
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        disabled={!ready || busy || attaching || overBudget}
                        aria-label="Attach an image"
                        title="Attach an image"
                        className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:cursor-not-allowed disabled:opacity-40 sm:size-8"
                      >
                        <ImageIcon className="size-[18px] sm:size-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={!ready || busy || attaching || overBudget}
                        aria-label="Attach a file"
                        title="Attach a file (PDF, TXT, Markdown, CSV, JSON)"
                        className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:cursor-not-allowed disabled:opacity-40 sm:size-8"
                      >
                        <FileUp className="size-[18px] sm:size-4" aria-hidden="true" />
                      </button>

                      <span className="hidden min-w-0 truncate pl-1 text-[12px] text-[var(--text-muted)] sm:inline">
                        {hasCustomSettings
                          ? `${persona.trim() ? "Custom persona · " : ""}Creativity ${temperature.toFixed(1)}`
                          : webSearchEnabled
                            ? `Live Web Search · ${activePluginCount} active`
                            : outputStyle === "docs"
                              ? "Docs style output"
                              : "Standard chat"}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {input.length > 0 ? (
                        <span
                          className={cn(
                            "pr-1 text-[11px] whitespace-nowrap tabular-nums",
                            input.length > AI_MAX_TURN_CHARS * 0.9
                              ? "text-amber-500"
                              : "text-[var(--text-muted)]",
                          )}
                        >
                          {formatNumber(input.length)}
                        </span>
                      ) : null}

                      {messages.length > 0 ? (
                        <div className="hidden sm:flex sm:items-center sm:gap-1">
                          <IconAction
                            label="Regenerate the last reply"
                            onClick={onRegenerate}
                            disabled={busy || !hasUserTurn}
                            icon={<RefreshCw className="size-4" aria-hidden="true" />}
                          />
                          <IconAction
                            label="Clear the conversation"
                            onClick={onClear}
                            disabled={busy}
                            icon={<Trash2 className="size-4" aria-hidden="true" />}
                          />
                        </div>
                      ) : null}

                      {busy ? (
                        <button
                          type="button"
                          onClick={onStop}
                          aria-label="Stop generating"
                          title="Stop generating"
                          className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--text-ink)] text-[var(--surface-card)] transition-all hover:opacity-85 active:scale-95 sm:size-8"
                        >
                          <Square className="size-3" fill="currentColor" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onSend}
                          disabled={!canSend}
                          aria-label="Send message"
                          title={appSettings.chatEnterToSend ? "Send (Enter)" : "Send (Ctrl/Cmd+Enter)"}
                          className={cn(
                            "grid size-10 shrink-0 place-items-center rounded-full transition-all active:scale-95 sm:size-8",
                            canSend
                              ? "bg-[var(--text-ink)] text-[var(--surface-card)] hover:opacity-85"
                              : "cursor-not-allowed bg-[var(--surface-line)] text-[var(--text-muted)]",
                          )}
                        >
                          <ArrowUp className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                </div>
              </div>
            </div>
            </div>

            {outputStyle === "docs" ? (
              <DocsLivePane
                title={activeDocTitle}
                content={activeDocContent}
                streaming={busy}
                onTitleChange={setActiveDocTitle}
                onContentChange={setActiveDocContent}
                onDownloadDoc={downloadAsDocFile}
                onExportPdf={(title, content) => setPdfTarget({ title, content })}
                onPrintDoc={printDocumentAsPdf}
                onSaveToGoogleDocs={(title, content) => setExportTarget({ title, content })}
                onAddToCalendar={(title, content) => setCalendarTarget({ title, content })}
                onRefine={ready && !busy && !overBudget ? onRefineActiveDoc : undefined}
                onClose={() => {
                  setDocPaneOpen(false);
                  setMobileView("chat");
                }}
                className={cn(
                  "min-h-0 min-w-0 flex-col",
                  mobileView === "doc" ? "flex flex-1 lg:flex-none" : "hidden",
                  docPaneOpen
                    ? "lg:flex lg:w-[46%] xl:w-[48%] lg:border-l lg:border-[var(--surface-line)]"
                    : "lg:hidden",
                )}
              />
            ) : null}
          </div>
        )}
        </div>
      </div>

      {/* Google Docs Export Confirmation Dialog */}
      <GoogleDocsExportDialog
        open={Boolean(exportTarget)}
        onClose={() => setExportTarget(null)}
        defaultTitle={exportTarget?.title ?? "AI Document"}
        content={exportTarget?.content ?? ""}
      />

      {/* Print-ready PDF Export Dialog (Question Paper & Standard Doc) */}
      <ChatPdfExportDialog
        open={Boolean(pdfTarget)}
        onClose={() => setPdfTarget(null)}
        title={pdfTarget?.title ?? "Question Paper"}
        content={pdfTarget?.content ?? ""}
      />

      {/* Attach existing Google Doc Dialog */}
      <GoogleDocsPickerDialog
        open={docsPickerOpen}
        onClose={() => setDocsPickerOpen(false)}
        onSelectDoc={({ name, text }) => {
          addAttachment({
            name,
            kind: "google-doc",
            text,
          });
          toast.success("Google Doc attached", `${name} added to your message.`);
        }}
      />

      {/* Attach file from Google Drive Dialog */}
      <GoogleDrivePickerDialog
        open={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        onSelectDriveFile={(selected) => {
          addAttachment({
            name: selected.name,
            kind: selected.kind,
            text: selected.text,
            ...(selected.image ? { image: selected.image } : {}),
          });
          if (selected.kind === "image") {
            toast.success("Drive image attached", `${selected.name} ready for AI to read.`);
          } else if (selected.kind === "pdf" && selected.pageCount) {
            toast.success(
              "Drive PDF attached",
              `${selected.name} (${selected.pageCount} pages read locally).`,
            );
          } else {
            toast.success("Google Drive file attached", `${selected.name} added to your message.`);
          }
        }}
      />

      {/* Attach email from Gmail Dialog */}
      <GmailPickerDialog
        open={gmailPickerOpen}
        onClose={() => setGmailPickerOpen(false)}
        onSelectEmail={({ name, text }) => {
          addAttachment({
            name,
            kind: "gmail",
            text,
          });
          toast.success("Gmail email attached", `${name} added to your message.`);
        }}
      />

      {/* Attach schedule or event from Google Calendar Dialog */}
      <GoogleCalendarPickerDialog
        open={calendarPickerOpen}
        onClose={() => setCalendarPickerOpen(false)}
        onSelectCalendar={({ name, text }) => {
          addAttachment({
            name,
            kind: "calendar",
            text,
          });
          toast.success("Google Calendar attached", `${name} added to your message.`);
        }}
      />

      {/* Quick Create Google Calendar Event Dialog */}
      <CalendarQuickEventDialog
        open={Boolean(calendarTarget)}
        onClose={() => setCalendarTarget(null)}
        defaultTitle={calendarTarget?.title ?? "Scheduled Event"}
        defaultDescription={calendarTarget?.content ?? ""}
      />

      {/* Webpage & URL Reader Plugin Dialog */}
      <UrlReaderDialog
        open={urlReaderOpen}
        onClose={() => setUrlReaderOpen(false)}
        onAttach={({ name, text }) => {
          addAttachment({
            name,
            kind: "url",
            text,
          });
          toast.success("Webpage attached", `${name} added to your message.`);
        }}
      />

      {/* Chained Workflow Macros Runner Modal */}
      <WorkflowMacroRunnerModal
        open={macroRunnerOpen}
        onClose={() => setMacroRunnerOpen(false)}
      />

      {/* Custom Webhook Plugin Runner Modal */}
      <WebhookRunDialog
        open={Boolean(runningWebhook)}
        plugin={runningWebhook}
        onClose={() => setRunningWebhook(null)}
        onAttach={({ name, text }) => {
          addAttachment({
            name,
            kind: "webhook",
            text,
          });
          toast.success("Webhook output attached", `${name} added to your message.`);
        }}
      />

      {/* Full-size attached image preview lightbox */}
      {lightboxImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Image preview: ${lightboxImage.name}`}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="relative flex max-h-[90vh] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-2.5">
              <span className="truncate text-[13px] font-medium text-[var(--text-ink)]">
                {lightboxImage.name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                aria-label="Close image preview"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--surface-canvas)] p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxImage.src}
                alt={lightboxImage.name}
                referrerPolicy="no-referrer"
                className="max-h-[78vh] max-w-[86vw] rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      ) : null}
    </ToolShell>
  );
}

/** A circular ghost button for the composer's secondary actions. */
function IconAction({
  label,
  onClick,
  disabled,
  icon,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent sm:size-8"
    >
      {icon}
    </button>
  );
}

function AssistantMessage({
  content,
  style,
  sources,
  streaming,
  stopped,
  failed,
  onRegenerate,
  onSaveToGoogleDocs,
  onExportPdf,
  onAddToCalendar,
  onOpenInPane,
}: {
  content: string;
  style: OutputStyle;
  sources?: GroundingSource[];
  streaming: boolean;
  stopped: boolean;
  failed?: string;
  onRegenerate?: () => void;
  onSaveToGoogleDocs: (title: string, content: string) => void;
  onExportPdf: (title: string, content: string) => void;
  onAddToCalendar: (title: string, content: string) => void;
  onOpenInPane?: (title: string, content: string) => void;
}) {
  const empty = content.length === 0;
  const isDocs = style === "docs";
  const docTitle = React.useMemo(() => inferDocumentTitle(content), [content]);
  const isQuestionPaper = React.useMemo(() => isQuestionPaperContent(content), [content]);
  const wordCount = React.useMemo(
    () => (content.trim() ? content.trim().split(/\s+/).length : 0),
    [content],
  );
  const readMinutes = Math.max(1, Math.ceil(wordCount / 220));

  const sourcesStrip =
    sources && sources.length > 0 ? (
      <div className="mt-4 border-t border-[var(--surface-line)] pt-3">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
          <Search className="size-3 text-brand-500" aria-hidden="true" />
          <span>Web Sources</span>
        </p>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
          {sources.map((src) => (
            <li key={src.uri} className="min-w-0">
              <a
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-[260px] items-center gap-1 text-[12px] text-[var(--text-muted)] underline-offset-2 transition-colors hover:text-brand-500 hover:underline"
              >
                <span className="truncate">{src.title}</span>
                <ExternalLink className="size-3 shrink-0 opacity-70" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  const body = (
    <>
      <div
        className="min-w-0 max-w-full"
        role="region"
        aria-label={isDocs ? "Document output" : "Assistant reply"}
        aria-busy={streaming}
      >
        {empty && streaming ? (
          <TypingIndicator
            label={isDocs ? "Drafting document" : "Typing"}
            surface={isDocs ? "plain" : "bubble"}
          />
        ) : (
          <ChatMarkdown content={content} variant={isDocs ? "docs" : "chat"} />
        )}
      </div>
      {streaming && !empty ? <StreamingTypingTail /> : null}
      {sourcesStrip}
      {stopped ? (
        <p className="mt-2 text-[12px] text-[var(--text-muted)]">
          Stopped early — this is only what arrived.
        </p>
      ) : null}
      {failed ? <p className="mt-2 text-[12px] text-amber-500">{failed}</p> : null}
    </>
  );

  if (isDocs) {
    return (
      <article className="min-w-0 max-w-full overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-sm">
        {/* Clean Document Header Strip */}
        <div className="flex flex-col gap-2.5 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/55 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <FileText className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[var(--text-ink)]">
                {empty ? "New Document" : docTitle}
              </p>
              {!empty ? (
                <p className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                  {formatNumber(wordCount)} words · {readMinutes} min read
                </p>
              ) : streaming ? (
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Drafting…
                </p>
              ) : null}
            </div>
          </div>

          {!streaming && !empty ? (
            <div className="flex w-full shrink-0 flex-wrap items-center gap-1.5 sm:w-auto">
              <button
                type="button"
                onClick={() => onExportPdf(docTitle, content)}
                className={cn(
                  "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors sm:h-8 sm:flex-initial",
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
              <button
                type="button"
                onClick={() => downloadAsDocFile(docTitle, content)}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] sm:h-8 sm:flex-initial"
              >
                <Download className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span>.doc</span>
              </button>
              <button
                type="button"
                onClick={() => onSaveToGoogleDocs(docTitle, content)}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 text-[12px] font-medium text-white transition-colors hover:bg-brand-600 sm:h-8 sm:flex-initial"
              >
                <FileText className="size-3.5" aria-hidden="true" />
                <span className="truncate">Google Docs</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* Document Page Body */}
        <div className="min-w-0 max-w-full px-3.5 py-4 sm:px-8 sm:py-7">{body}</div>

        {/* Document Footer Actions */}
        {!streaming && !empty ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--surface-line)] bg-[var(--surface-card-2)]/35 px-3.5 py-2 sm:px-6">
            {onOpenInPane ? (
              <button
                type="button"
                onClick={() => onOpenInPane(docTitle, content)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
              >
                <PanelRight className="size-3.5 text-brand-500" aria-hidden="true" />
                <span>Open in pane</span>
              </button>
            ) : null}
            <CopyButton
              value={content}
              label="Copy text"
              what="Document copied to clipboard"
              size="sm"
              variant="ghost"
            />
            <button
              type="button"
              onClick={() => onAddToCalendar(docTitle, content)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
            >
              <CalendarPlus className="size-3.5 text-brand-500" aria-hidden="true" />
              <span>Add to Calendar</span>
            </button>
            {onRegenerate ? (
              <button
                type="button"
                onClick={onRegenerate}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Regenerate</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <div className="min-w-0 max-w-full">
      {body}
      {!streaming && !empty ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <CopyButton
            value={content}
            label="Copy reply"
            what="Reply copied to clipboard"
            size="sm"
            variant="ghost"
          />
          <button
            type="button"
            onClick={() => onExportPdf(docTitle, content)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors sm:h-8",
              isQuestionPaper
                ? "border border-brand-500/45 bg-brand-500/10 text-brand-500 hover:bg-brand-500/20"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
            )}
          >
            {isQuestionPaper ? (
              <GraduationCap className="size-3.5" aria-hidden="true" />
            ) : (
              <Download className="size-3.5 text-brand-500" aria-hidden="true" />
            )}
            <span>{isQuestionPaper ? "Download Exam PDF" : "Download PDF"}</span>
          </button>
          <button
            type="button"
            onClick={() => onSaveToGoogleDocs(docTitle, content)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
          >
            <FileText className="size-3.5 text-brand-500" aria-hidden="true" />
            <span>Save to Docs</span>
          </button>
          <button
            type="button"
            onClick={() => onAddToCalendar(docTitle, content)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
          >
            <CalendarPlus className="size-3.5 text-brand-500" aria-hidden="true" />
            <span>Add to Calendar</span>
          </button>
          {onRegenerate ? (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function temperatureLabel(value: number): string {
  if (value < 0.3) return "Deterministic — the same question gets the same answer.";
  if (value < 0.8) return "Balanced. Reasonable variety without wandering off.";
  if (value < 1.3) return "Expressive — more variation, more risk of drifting.";
  return "Very high. Expect surprising answers and more of them that are wrong.";
}
