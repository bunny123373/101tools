"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Bug,
  Download,
  FileText,
  HardDrive,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { useAuth } from "@/components/providers/AuthProvider";
import { SITE } from "@/lib/site";
import { setPendingAiChatHandoff } from "@/lib/ai/chat-handoff";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

interface GmailSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  internalDate: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  unread: boolean;
  starred: boolean;
}

interface GmailAttachment {
  filename: string;
  mimeType: string;
  size: number;
  attachmentId: string;
}

interface GmailMessageDetail extends GmailSummary {
  messageIdHeader: string;
  replyTo: string;
  bodyText: string;
  attachments: GmailAttachment[];
}

interface GmailProfile {
  emailAddress?: string;
  messagesTotal?: number;
  threadsTotal?: number;
}

type GmailFolder = "inbox" | "attachments" | "starred" | "sent" | "drafts";

interface ComposeDraft {
  to: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  files: File[];
}

type PendingAction =
  | { type: "send"; draft: ComposeDraft }
  | { type: "saveDraft"; draft: ComposeDraft }
  | { type: "trash"; message: GmailSummary }
  | { type: "delete"; message: GmailSummary }
  | { type: "archive"; message: GmailSummary }
  | { type: "markRead"; message: GmailSummary }
  | { type: "markUnread"; message: GmailSummary }
  | { type: "star"; message: GmailSummary }
  | { type: "unstar"; message: GmailSummary };

const FOLDER_TABS: { id: GmailFolder; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "attachments", label: "Attachments" },
  { id: "starred", label: "Starred" },
  { id: "sent", label: "Sent" },
  { id: "drafts", label: "Drafts" },
];

interface QuickEmailTemplate {
  id: "request-tool" | "report-bug" | "send-file";
  label: string;
  to: string;
  subject: string;
  body: string;
}

const QUICK_TEMPLATES: QuickEmailTemplate[] = [
  {
    id: "request-tool",
    label: "Request a tool",
    to: SITE.contactEmail,
    subject: "[Balu Tools] Tool Request: ",
    body: [
      "Tool name: ",
      "Category (PDF / Image / Audio / Dev / Text / Math / AI): ",
      "",
      "What it should do:",
      "",
      "Why it would help:",
      "",
    ].join("\n"),
  },
  {
    id: "report-bug",
    label: "Report a bug",
    to: SITE.contactEmail,
    subject: "[Balu Tools] Bug Report: ",
    body: [
      "Tool link or name: ",
      "Browser & device: ",
      "File type / size (if applicable): ",
      "",
      "What happened:",
      "",
      "What I expected:",
      "",
    ].join("\n"),
  },
  {
    id: "send-file",
    label: "Email processed file",
    to: "",
    subject: "Processed file from Balu Tools",
    body: "Hi,\n\nPlease find the processed file attached.\n",
  },
];

function formatBytes(raw?: number): string {
  if (!raw || !Number.isFinite(raw) || raw <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = raw;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatMessageDate(internalDate?: string, fallback?: string): string {
  const ms = Number(internalDate);
  const date = Number.isFinite(ms) && ms > 0 ? new Date(ms) : fallback ? new Date(fallback) : null;
  if (!date || Number.isNaN(date.getTime())) return fallback || "—";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return new Intl.DateTimeFormat(
    undefined,
    sameDay
      ? { hour: "numeric", minute: "2-digit" }
      : {
          month: "short",
          day: "numeric",
          year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
        },
  ).format(date);
}

function parseSenderName(from: string): string {
  const trimmed = from.trim();
  const angleIdx = trimmed.indexOf("<");
  if (angleIdx > 0) {
    const name = trimmed.slice(0, angleIdx).replace(/^["']|["']$/g, "").trim();
    if (name) return name;
  }
  return trimmed.replace(/^<|>$/g, "") || "Unknown";
}

function extractEmailAddress(header: string): string {
  const match = header.match(/<([^>]+)>/);
  if (match?.[1]) return match[1].trim();
  return header.trim();
}

function suggestedToolForAttachment(attachment: GmailAttachment): { label: string; href: string } | null {
  const mime = attachment.mimeType.toLowerCase();
  const name = attachment.filename.toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) {
    return { label: "Compress PDF", href: "/tools/pdf/compress" };
  }
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif)$/.test(name)) {
    return { label: "Compress Image", href: "/tools/image/compress" };
  }
  if (mime.startsWith("audio/") || /\.(mp3|wav|m4a|ogg)$/.test(name)) {
    return { label: "Audio Converter", href: "/tools/audio/converter" };
  }
  if (mime === "application/json" || name.endsWith(".json")) {
    return { label: "JSON Formatter", href: "/tools/dev/json-formatter" };
  }
  return null;
}

export function GmailWorkspace() {
  const {
    user,
    gmailAccessToken,
    authReady,
    signingIn,
    signIn,
    authorizedFetch,
    logOut,
  } = useAuth();
  const router = useRouter();

  const sendEmailToAiChat = (msg: GmailMessageDetail, mode: "reply" | "summary") => {
    const bodyExcerpt = (msg.bodyText || msg.snippet || "").trim().slice(0, 8000);
    const prompt =
      mode === "reply"
        ? `Draft a clear, polite reply to the email below addressing every point:\n\nFrom: ${msg.from}\nSubject: ${msg.subject}\nDate: ${msg.date}\n\n${bodyExcerpt}`
        : `Summarize the email below into a crisp executive brief with key points and action items:\n\nFrom: ${msg.from}\nSubject: ${msg.subject}\nDate: ${msg.date}\n\n${bodyExcerpt}`;
    setPendingAiChatHandoff({
      prompt,
      outputStyle: mode === "summary" ? "docs" : "chat",
      autoOpenDocs: mode === "summary",
      sourceLabel: "Gmail",
    });
    router.push("/tools/ai/chat");
  };

  const [profile, setProfile] = React.useState<GmailProfile | null>(null);
  const [messages, setMessages] = React.useState<GmailSummary[]>([]);
  const [nextPageToken, setNextPageToken] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [folder, setFolder] = React.useState<GmailFolder>("inbox");
  const [searchInput, setSearchInput] = React.useState("");
  const [activeSearch, setActiveSearch] = React.useState("");

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [downloadingKey, setDownloadingKey] = React.useState<string | null>(null);

  const [composeOpen, setComposeOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<ComposeDraft>({
    to: "",
    subject: "",
    body: "",
    files: [],
  });
  const [pendingAction, setPendingAction] = React.useState<PendingAction | null>(null);
  const [mutating, setMutating] = React.useState(false);

  const attachmentInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleAuthFailure = React.useCallback((status: number) => status === 401, []);

  const fetchProfile = React.useCallback(
    async (token: string) => {
      try {
        const res = await authorizedFetch("/api/gmail?action=profile", {
          headers: { Authorization: `Bearer ${token}` },
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        });
        if (handleAuthFailure(res.status)) return;
        if (!res.ok) return;
        const data = (await res.json()) as GmailProfile;
        setProfile(data);
      } catch {
        // Non-critical profile summary
      }
    },
    [authorizedFetch, handleAuthFailure],
  );

  const fetchMessages = React.useCallback(
    async (
      token: string,
      opts?: { pageToken?: string; append?: boolean; folder?: GmailFolder; q?: string },
    ) => {
      const append = Boolean(opts?.append);
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          folder: opts?.folder ?? folder,
          maxResults: "20",
        });
        const qVal = opts?.q ?? activeSearch;
        if (qVal) params.set("q", qVal);
        if (opts?.pageToken) params.set("pageToken", opts.pageToken);

        const res = await authorizedFetch(`/api/gmail?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        });
        if (handleAuthFailure(res.status)) return;

        const data = (await res.json()) as {
          messages?: GmailSummary[];
          nextPageToken?: string | null;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "Could not load Gmail messages.");
          return;
        }

        const nextList = data.messages ?? [];
        setMessages((prev) => (append ? [...prev, ...nextList] : nextList));
        setNextPageToken(data.nextPageToken ?? null);
      } catch {
        setError("Network error while contacting Gmail.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [folder, activeSearch, authorizedFetch, handleAuthFailure],
  );

  const loadMessageDetail = React.useCallback(
    async (token: string, id: string) => {
      setSelectedId(id);
      setLoadingDetail(true);
      try {
        const res = await authorizedFetch(`/api/gmail?action=message&id=${encodeURIComponent(id)}`, {
          headers: { Authorization: `Bearer ${token}` },
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { message?: GmailMessageDetail; error?: string };
        if (!res.ok || !data.message) {
          toast.error("Could not open email", data.error ?? "Request failed.");
          return;
        }
        setDetail(data.message);
      } catch {
        toast.error("Could not open email", "Check your connection and try again.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [authorizedFetch, handleAuthFailure],
  );

  React.useEffect(() => {
    if (!gmailAccessToken) {
      setProfile(null);
      setMessages([]);
      setDetail(null);
      setSelectedId(null);
      setNextPageToken(null);
      return;
    }
    void fetchProfile(gmailAccessToken);
  }, [gmailAccessToken, fetchProfile]);

  React.useEffect(() => {
    if (!gmailAccessToken) return;
    setSelectedId(null);
    setDetail(null);
    void fetchMessages(gmailAccessToken);
  }, [gmailAccessToken, fetchMessages]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const openCompose = (initial?: Partial<ComposeDraft>) => {
    setDraft({
      to: initial?.to ?? "",
      subject: initial?.subject ?? "",
      body: initial?.body ?? "",
      threadId: initial?.threadId,
      inReplyTo: initial?.inReplyTo,
      files: initial?.files ?? [],
    });
    setComposeOpen(true);
  };

  const openReply = (msg: GmailMessageDetail) => {
    const replyTarget = extractEmailAddress(msg.replyTo || msg.from);
    const subj = /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`;
    openCompose({
      to: replyTarget,
      subject: subj,
      body: "",
      threadId: msg.threadId,
      inReplyTo: msg.messageIdHeader || undefined,
    });
  };

  const handleDownloadAttachment = async (messageId: string, attachment: GmailAttachment) => {
    if (!gmailAccessToken || downloadingKey) return;
    const key = `${messageId}:${attachment.attachmentId}`;
    setDownloadingKey(key);
    try {
      const params = new URLSearchParams({
        messageId,
        attachmentId: attachment.attachmentId,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
      });
      const res = await authorizedFetch(`/api/gmail/attachment?${params.toString()}`, {
        headers: { Authorization: `Bearer ${gmailAccessToken}` },
        invalidateOnForbidden: true,
        serviceLabel: "Gmail",
      });
      if (handleAuthFailure(res.status)) return;
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error("Download failed", data.error ?? "Could not download attachment.");
        return;
      }

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = attachment.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success("Attachment saved", `${attachment.filename} is ready to use with Balu Tools.`);
    } catch {
      toast.error("Download failed", "Check your connection and try again.");
    } finally {
      setDownloadingKey(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction || !gmailAccessToken || mutating) return;
    setMutating(true);

    try {
      if (pendingAction.type === "send" || pendingAction.type === "saveDraft") {
        const d = pendingAction.draft;
        const formData = new FormData();
        formData.append("action", pendingAction.type === "send" ? "send" : "draft");
        formData.append("to", d.to.trim());
        formData.append("subject", d.subject.trim());
        formData.append("body", d.body);
        if (d.threadId) formData.append("threadId", d.threadId);
        if (d.inReplyTo) formData.append("inReplyTo", d.inReplyTo);
        for (const file of d.files) {
          formData.append("files", file);
        }

        const res = await authorizedFetch("/api/gmail", {
          method: "POST",
          headers: { Authorization: `Bearer ${gmailAccessToken}` },
          body: formData,
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          toast.error(
            pendingAction.type === "send" ? "Send failed" : "Draft save failed",
            data.error ?? "Request failed.",
          );
          return;
        }
        toast.success(
          pendingAction.type === "send" ? "Email sent" : "Draft saved",
          pendingAction.type === "send"
            ? `Delivered to ${d.to.trim()}.`
            : "Saved to your Gmail Drafts folder.",
        );
        setComposeOpen(false);
        setDraft({ to: "", subject: "", body: "", files: [] });
        if (folder === "sent" || folder === "drafts") {
          void fetchMessages(gmailAccessToken);
        }
      } else if (pendingAction.type === "delete") {
        const res = await authorizedFetch(
          `/api/gmail?id=${encodeURIComponent(pendingAction.message.id)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${gmailAccessToken}` },
            invalidateOnForbidden: true,
            serviceLabel: "Gmail",
          },
        );
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          toast.error("Delete failed", data.error ?? "Request failed.");
          return;
        }
        setMessages((prev) => prev.filter((item) => item.id !== pendingAction.message.id));
        if (selectedId === pendingAction.message.id) {
          setSelectedId(null);
          setDetail(null);
        }
        toast.success("Deleted permanently", pendingAction.message.subject);
      } else {
        const res = await authorizedFetch("/api/gmail", {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${gmailAccessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            id: pendingAction.message.id,
            action: pendingAction.type,
          }),
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          toast.error("Update failed", data.error ?? "Request failed.");
          return;
        }

        const msgId = pendingAction.message.id;
        if (pendingAction.type === "trash" || pendingAction.type === "archive") {
          setMessages((prev) => prev.filter((item) => item.id !== msgId));
          if (selectedId === msgId) {
            setSelectedId(null);
            setDetail(null);
          }
          toast.success(
            pendingAction.type === "trash" ? "Moved to Trash" : "Archived",
            pendingAction.message.subject,
          );
        } else {
          const unreadUpdate =
            pendingAction.type === "markRead"
              ? false
              : pendingAction.type === "markUnread"
                ? true
                : undefined;
          const starUpdate =
            pendingAction.type === "star"
              ? true
              : pendingAction.type === "unstar"
                ? false
                : undefined;

          setMessages((prev) =>
            prev.map((item) =>
              item.id === msgId
                ? {
                    ...item,
                    unread: unreadUpdate !== undefined ? unreadUpdate : item.unread,
                    starred: starUpdate !== undefined ? starUpdate : item.starred,
                  }
                : item,
            ),
          );
          setDetail((prev) =>
            prev && prev.id === msgId
              ? {
                  ...prev,
                  unread: unreadUpdate !== undefined ? unreadUpdate : prev.unread,
                  starred: starUpdate !== undefined ? starUpdate : prev.starred,
                }
              : prev,
          );
          toast.success(
            pendingAction.type === "markRead"
              ? "Marked as read"
              : pendingAction.type === "markUnread"
                ? "Marked as unread"
                : pendingAction.type === "star"
                  ? "Starred"
                  : "Removed star",
            pendingAction.message.subject,
          );
        }
      }

      setPendingAction(null);
    } catch {
      toast.error("Operation failed", "Check your connection and try again.");
    } finally {
      setMutating(false);
    }
  };

  if (!authReady) {
    return (
      <div className="h-72 animate-pulse rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]" />
    );
  }

  if (!gmailAccessToken) {
    return (
      <div className="space-y-5">
        <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 text-center sm:p-10">
          <span
            aria-hidden="true"
            className="mx-auto grid size-12 place-items-center rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-brand-500"
          >
            <Mail className="size-6" />
          </span>
          <h2 className="mt-4 text-lg font-semibold text-[var(--text-ink)]">
            {user ? "Sync Google Workspace" : "Connect Gmail & Google Drive"}
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-[14px] leading-relaxed text-[var(--text-muted)]">
            Sign in with Google once to connect both Gmail and Google Drive—read and search your
            inbox, grab emailed PDFs or images for Balu Tools, and send finished files or replies
            directly.
          </p>
          <div className="mt-6 flex flex-col items-center justify-center gap-3">
            <GoogleSignInButton
              onClick={() => void signIn({ withWorkspace: true })}
              loading={signingIn}
              label={user ? "Continue with Google" : "Sign in with Google"}
            />
            <p className="text-[12px] text-[var(--text-muted)]">
              One sign-in activates Gmail, Google Drive, Docs, and cloud sync — every send or delete
              still asks for your confirmation first.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
            <Paperclip className="size-4 text-brand-500" aria-hidden="true" />
            <h3 className="mt-2.5 text-sm font-semibold text-[var(--text-ink)]">
              Grab emailed attachments
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Filter straight to emails with PDFs, images, or audio attachments and save them in one
              tap to edit or compress in Balu Tools.
            </p>
          </div>
          <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
            <Send className="size-4 text-brand-500" aria-hidden="true" />
            <h3 className="mt-2.5 text-sm font-semibold text-[var(--text-ink)]">
              Send processed files
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Attach compressed PDFs, resized photos, or converted documents and email them directly
              from your Gmail address with confirmation before sending.
            </p>
          </div>
          <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
            <Wrench className="size-4 text-brand-500" aria-hidden="true" />
            <h3 className="mt-2.5 text-sm font-semibold text-[var(--text-ink)]">
              Tool requests &amp; bug reports
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
              Send pre-formatted tool requests, status follow-ups, or bug reports with screenshots
              straight from Gmail in one tap.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Account Summary & Primary Actions */}
      <div className="flex flex-col gap-4 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Mail className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
              {profile?.emailAddress ?? user?.email ?? "Gmail"}
            </p>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
            {typeof profile?.messagesTotal === "number"
              ? `${profile.messagesTotal.toLocaleString()} messages · ${
                  profile.threadsTotal?.toLocaleString() ?? "—"
                } threads`
              : "Connected to Gmail"}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <span>Connected session</span>
            <span aria-hidden="true">·</span>
            <Link
              href="/drive"
              className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-[var(--text-ink)] transition-colors hover:text-brand-500"
            >
              <HardDrive className="size-3.5 text-brand-500" aria-hidden="true" />
              Open Google Drive
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              href="/tools/ai/chat"
              className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-[var(--text-ink)] transition-colors hover:text-brand-500"
            >
              <FileText className="size-3.5 text-brand-500" aria-hidden="true" />
              AI Chat &amp; Docs
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="primary" size="sm" onClick={() => openCompose()}>
            <PenSquare className="size-3.5" aria-hidden="true" />
            Compose
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchMessages(gmailAccessToken)}
            disabled={loading}
            aria-label="Refresh inbox"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden="true" />
            Refresh
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => void logOut()}>
            <LogOut className="size-3.5" aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </div>

      {/* Quick Balu Tools Purpose Templates */}
      <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3 sm:px-5">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
          Quick compose
        </span>
        {QUICK_TEMPLATES.map((tpl) => {
          const Icon =
            tpl.id === "request-tool" ? Wrench : tpl.id === "report-bug" ? Bug : Paperclip;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() =>
                openCompose({
                  to: tpl.to,
                  subject: tpl.subject,
                  body: tpl.body,
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-brand-500 hover:text-brand-500 sm:h-8"
            >
              <Icon className="size-3.5 text-brand-500" aria-hidden="true" />
              {tpl.label}
            </button>
          );
        })}
      </div>

      {/* Search & Folder Filters */}
      <div className="flex flex-col gap-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-5">
        <form onSubmit={handleSearchSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search Gmail (e.g. has:attachment, from:invoice, is:unread)…"
              className="pl-9 text-base sm:text-sm"
              aria-label="Search Gmail messages"
            />
          </div>
          <Button type="submit" variant="secondary" size="md">
            Search
          </Button>
          {activeSearch ? (
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => {
                setSearchInput("");
                setActiveSearch("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {FOLDER_TABS.map((tab) => {
            const active = folder === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFolder(tab.id)}
                className={cn(
                  "h-9 rounded-lg px-3 text-xs font-medium transition-colors sm:h-8",
                  active
                    ? "bg-brand-500 text-white"
                    : "border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error Alert */}
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-brand-500/30 bg-brand-500/[0.06] px-4 py-3"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
          <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">{error}</p>
        </div>
      ) : null}

      {/* Master-Detail Inbox + Reader */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div
          className={cn(
            "overflow-hidden rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] lg:col-span-5",
            selectedId ? "hidden lg:block" : "block",
          )}
        >
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--text-muted)]">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading Gmail messages…
            </div>
          ) : messages.length === 0 ? (
            <div className="px-4 py-16 text-center">
              <p className="text-sm font-medium text-[var(--text-ink)]">No emails found</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {activeSearch
                  ? `No messages matched "${activeSearch}".`
                  : "This folder is empty right now."}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--surface-line)]">
              {messages.map((msg) => {
                const active = selectedId === msg.id;
                return (
                  <li key={msg.id}>
                    <button
                      type="button"
                      onClick={() => void loadMessageDetail(gmailAccessToken, msg.id)}
                      className={cn(
                        "flex w-full flex-col gap-1 px-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-card-2)]/70",
                        active && "bg-[var(--surface-card-2)]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "min-w-0 truncate text-[13px]",
                            msg.unread
                              ? "font-semibold text-[var(--text-ink)]"
                              : "font-medium text-[var(--text-ink)]/85",
                          )}
                        >
                          {parseSenderName(msg.from)}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {msg.starred ? (
                            <Star
                              className="size-3.5 fill-amber-500 text-amber-500"
                              aria-label="Starred"
                            />
                          ) : null}
                          <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                            {formatMessageDate(msg.internalDate, msg.date)}
                          </span>
                        </div>
                      </div>
                      <p
                        className={cn(
                          "truncate text-[13px]",
                          msg.unread
                            ? "font-semibold text-[var(--text-ink)]"
                            : "text-[var(--text-ink)]/90",
                        )}
                      >
                        {msg.subject}
                      </p>
                      <p className="line-clamp-2 text-[12px] leading-snug text-[var(--text-muted)]">
                        {msg.snippet}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {nextPageToken ? (
            <div className="border-t border-[var(--surface-line)] p-3 text-center">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={loadingMore}
                onClick={() =>
                  void fetchMessages(gmailAccessToken, {
                    pageToken: nextPageToken,
                    append: true,
                  })
                }
              >
                Load more emails
              </Button>
            </div>
          ) : null}
        </div>

        <div
          className={cn(
            "overflow-hidden rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] lg:col-span-7",
            selectedId ? "block" : "hidden lg:block",
          )}
        >
          {!selectedId ? (
            <div className="flex h-full min-h-[20rem] flex-col items-center justify-center px-6 py-16 text-center">
              <MailOpen className="size-8 text-[var(--text-muted)]/60" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-[var(--text-ink)]">
                Select an email to read
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
                Open any message to view its contents, download attachments for Balu Tools, or
                reply.
              </p>
            </div>
          ) : loadingDetail || !detail ? (
            <div className="flex min-h-[20rem] items-center justify-center gap-2 py-16 text-sm text-[var(--text-muted)]">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Opening email…
            </div>
          ) : (
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center gap-1 border-b border-[var(--surface-line)] px-3 py-2.5 sm:px-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                  }}
                  aria-label="Back to email list"
                  className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] lg:hidden"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </button>

                <Button type="button" variant="secondary" size="sm" onClick={() => openReply(detail)}>
                  <Reply className="size-3.5" aria-hidden="true" />
                  Reply
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => sendEmailToAiChat(detail, "reply")}
                  title="Draft a reply inside AI Chat"
                >
                  <Sparkles className="size-3.5 text-brand-500" aria-hidden="true" />
                  <span className="hidden sm:inline">Draft in AI</span>
                  <span className="sm:hidden">AI Reply</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => sendEmailToAiChat(detail, "summary")}
                  title="Summarize this email in AI Chat Docs mode"
                >
                  <FileText className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <span className="hidden sm:inline">Summarize</span>
                </Button>

                <div className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAction({
                        type: detail.starred ? "unstar" : "star",
                        message: detail,
                      })
                    }
                    aria-label={detail.starred ? "Remove star" : "Star email"}
                    title={detail.starred ? "Remove star" : "Star"}
                    className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-amber-500 sm:size-9"
                  >
                    <Star
                      className={cn("size-4", detail.starred && "fill-amber-500 text-amber-500")}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setPendingAction({
                        type: detail.unread ? "markRead" : "markUnread",
                        message: detail,
                      })
                    }
                    aria-label={detail.unread ? "Mark as read" : "Mark as unread"}
                    title={detail.unread ? "Mark as read" : "Mark as unread"}
                    className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-9"
                  >
                    {detail.unread ? (
                      <MailOpen className="size-4" aria-hidden="true" />
                    ) : (
                      <Mail className="size-4" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingAction({ type: "archive", message: detail })}
                    aria-label="Archive email"
                    title="Archive"
                    className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-9"
                  >
                    <Archive className="size-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingAction({ type: "trash", message: detail })}
                    aria-label="Move email to Trash"
                    title="Move to Trash"
                    className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-brand-500 sm:size-9"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="border-b border-[var(--surface-line)] px-4 py-4 sm:px-5">
                <h2 className="break-words text-base font-semibold leading-snug text-[var(--text-ink)] sm:text-lg">
                  {detail.subject}
                </h2>
                <div className="mt-2 space-y-0.5 text-xs text-[var(--text-muted)]">
                  <p className="break-words">
                    <span className="font-medium text-[var(--text-ink)]">From:</span> {detail.from}
                  </p>
                  {detail.to ? (
                    <p className="break-words">
                      <span className="font-medium text-[var(--text-ink)]">To:</span> {detail.to}
                    </p>
                  ) : null}
                  <p>{formatMessageDate(detail.internalDate, detail.date)}</p>
                </div>
              </div>

              {detail.attachments.length > 0 ? (
                <div className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 px-4 py-3 sm:px-5">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    <Paperclip className="size-3.5" aria-hidden="true" />
                    Attachments ({detail.attachments.length})
                  </p>
                  <ul className="flex flex-col gap-2">
                    {detail.attachments.map((att) => {
                      const key = `${detail.id}:${att.attachmentId}`;
                      const suggested = suggestedToolForAttachment(att);
                      return (
                        <li
                          key={key}
                          className="flex flex-col gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FileText
                              className="size-4 shrink-0 text-brand-500"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-[var(--text-ink)]">
                                {att.filename}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {formatBytes(att.size)}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              loading={downloadingKey === key}
                              onClick={() => void handleDownloadAttachment(detail.id, att)}
                            >
                              <Download className="size-3.5" aria-hidden="true" />
                              Download
                            </Button>
                            {suggested ? (
                              <Link
                                href={suggested.href}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--surface-line)] px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                              >
                                {suggested.label}
                                <ArrowUpRight className="size-3" aria-hidden="true" />
                              </Link>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              <div className="max-h-[34rem] overflow-y-auto px-4 py-4 sm:px-5">
                <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[var(--text-ink)] [overflow-wrap:anywhere]">
                  {detail.bodyText || "(Empty message body)"}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Compose / Reply Modal */}
      {composeOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-compose-title"
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
        >
          <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--surface-line)] px-4 py-3.5 sm:px-5">
              <h3
                id="gmail-compose-title"
                className="text-base font-semibold text-[var(--text-ink)]"
              >
                {draft.threadId ? "Reply via Gmail" : "New email"}
              </h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                aria-label="Close compose window"
                className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
              <div>
                <label
                  htmlFor="gmail-to"
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  To
                </label>
                <Input
                  id="gmail-to"
                  type="email"
                  value={draft.to}
                  onChange={(event) => setDraft((prev) => ({ ...prev, to: event.target.value }))}
                  placeholder="recipient@example.com"
                  className="text-base sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="gmail-subject"
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Subject
                </label>
                <Input
                  id="gmail-subject"
                  value={draft.subject}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, subject: event.target.value }))
                  }
                  placeholder="Subject"
                  className="text-base sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="gmail-body"
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Message
                </label>
                <Textarea
                  id="gmail-body"
                  rows={7}
                  value={draft.body}
                  onChange={(event) => setDraft((prev) => ({ ...prev, body: event.target.value }))}
                  placeholder="Write your email…"
                  className="resize-y text-base sm:text-sm"
                />
              </div>

              <div>
                <input
                  ref={attachmentInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    const picked = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    if (picked.length > 0) {
                      setDraft((prev) => ({ ...prev, files: [...prev.files, ...picked] }));
                    }
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => attachmentInputRef.current?.click()}
                  >
                    <Paperclip className="size-3.5" aria-hidden="true" />
                    Attach files
                  </Button>
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    Attach PDFs, images, or converted files (up to 18 MB total)
                  </span>
                </div>

                {draft.files.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {draft.files.map((file, idx) => (
                      <li
                        key={`${file.name}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-1.5 text-xs"
                      >
                        <span className="truncate text-[var(--text-ink)]">
                          {file.name}{" "}
                          <span className="text-[var(--text-muted)]">
                            ({formatBytes(file.size)})
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              files: prev.files.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label={`Remove ${file.name}`}
                          className="inline-flex size-6 items-center justify-center rounded text-[var(--text-muted)] hover:text-brand-500"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--surface-line)] px-4 py-3 sm:px-5">
              <Button type="button" variant="ghost" size="sm" onClick={() => setComposeOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setPendingAction({ type: "saveDraft", draft })}
              >
                Save draft
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!draft.to.trim().includes("@")}
                onClick={() => setPendingAction({ type: "send", draft })}
              >
                <Send className="size-3.5" aria-hidden="true" />
                Send email
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Explicit Confirmation Modal for ALL mutating & destructive Gmail operations */}
      {pendingAction ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3 id="gmail-confirm-title" className="text-base font-semibold text-[var(--text-ink)]">
                {pendingAction.type === "send"
                  ? "Send this email via Gmail?"
                  : pendingAction.type === "saveDraft"
                    ? "Save this email as a Gmail draft?"
                    : pendingAction.type === "trash"
                      ? "Move email to Trash?"
                      : pendingAction.type === "delete"
                        ? "Permanently delete this email?"
                        : pendingAction.type === "archive"
                          ? "Archive this email?"
                          : pendingAction.type === "markRead"
                            ? "Mark email as read?"
                            : pendingAction.type === "markUnread"
                              ? "Mark email as unread?"
                              : pendingAction.type === "star"
                                ? "Star this email?"
                                : "Remove star from email?"}
              </h3>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                disabled={mutating}
                aria-label="Close confirmation dialog"
                className="inline-flex size-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {pendingAction.type === "send" || pendingAction.type === "saveDraft" ? (
              <div className="mt-3 space-y-2 text-sm text-[var(--text-muted)]">
                <p className="break-words">
                  <strong className="text-[var(--text-ink)]">To:</strong>{" "}
                  {pendingAction.draft.to.trim() || "(None)"}
                </p>
                <p className="break-words">
                  <strong className="text-[var(--text-ink)]">Subject:</strong>{" "}
                  {pendingAction.draft.subject.trim() || "(No subject)"}
                </p>
                {pendingAction.draft.files.length > 0 ? (
                  <p>
                    <strong className="text-[var(--text-ink)]">Attachments:</strong>{" "}
                    {pendingAction.draft.files.map((f) => f.name).join(", ")}
                  </p>
                ) : null}
                {pendingAction.draft.body.trim() ? (
                  <p className="line-clamp-3 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-2.5 text-xs">
                    {pendingAction.draft.body.trim()}
                  </p>
                ) : null}
              </div>
            ) : pendingAction.type === "trash" ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  Move{" "}
                  <strong className="text-[var(--text-ink)]">{pendingAction.message.subject}</strong>{" "}
                  to Gmail Trash?
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setPendingAction({ type: "delete", message: pendingAction.message })
                  }
                  className="text-xs text-brand-500 underline underline-offset-2 hover:opacity-80"
                >
                  Or permanently delete instead
                </button>
              </div>
            ) : pendingAction.type === "delete" ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">
                Permanently delete{" "}
                <strong className="text-[var(--text-ink)]">{pendingAction.message.subject}</strong>?
                This action cannot be undone.
              </p>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">
                Confirm updating{" "}
                <strong className="text-[var(--text-ink)]">{pendingAction.message.subject}</strong>{" "}
                in your Gmail account?
              </p>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={mutating}
                onClick={() => setPendingAction(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={mutating}
                onClick={() => void executeConfirmedAction()}
              >
                {pendingAction.type === "send"
                  ? "Confirm & send"
                  : pendingAction.type === "saveDraft"
                    ? "Save draft"
                    : pendingAction.type === "trash"
                      ? "Move to Trash"
                      : pendingAction.type === "delete"
                        ? "Delete permanently"
                        : "Confirm"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
