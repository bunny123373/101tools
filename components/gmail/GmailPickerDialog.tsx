"use client";

import * as React from "react";
import { Loader2, Mail, Paperclip, Search, Star, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { cn } from "@/lib/utils/cn";

interface GmailSummaryItem {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  internalDate: string;
  snippet: string;
  unread: boolean;
  starred: boolean;
}

interface GmailFullMessage extends GmailSummaryItem {
  bodyText: string;
  attachments?: { filename: string; mimeType: string; size: number; attachmentId: string }[];
}

type GmailFolderFilter = "inbox" | "starred" | "sent" | "all";

interface GmailPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelectEmail: (email: { name: string; text: string }) => void;
}

const FOLDER_TABS: { id: GmailFolderFilter; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "starred", label: "Starred" },
  { id: "sent", label: "Sent" },
  { id: "all", label: "All mail" },
];

function formatSenderName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "Unknown sender";
  const match = /^"?([^"<]+)"?\s*<[^>]+>$/.exec(trimmed);
  if (match?.[1]?.trim()) return match[1].trim();
  return trimmed.replace(/^<|>$/g, "");
}

function formatEmailDate(internalDate: string, rawDate: string): string {
  const ms = Number.parseInt(internalDate, 10);
  const d = Number.isFinite(ms) ? new Date(ms) : rawDate ? new Date(rawDate) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(d);
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(d);
}

function formatEmailForChat(msg: GmailFullMessage): string {
  const headerLines = [
    `Subject: ${msg.subject || "(No subject)"}`,
    `From: ${msg.from || "Unknown sender"}`,
    ...(msg.to ? [`To: ${msg.to}`] : []),
    ...(msg.date ? [`Date: ${msg.date}`] : []),
  ];

  if (msg.attachments && msg.attachments.length > 0) {
    const names = msg.attachments.map((att) => att.filename).filter(Boolean);
    if (names.length > 0) {
      headerLines.push(`Attachments: ${names.join(", ")}`);
    }
  }

  const body = (msg.bodyText || msg.snippet || "").trim();
  return `${headerLines.join("\n")}\n\n${body}`.trim();
}

export function GmailPickerDialog({ open, onClose, onSelectEmail }: GmailPickerDialogProps) {
  const { user, accessToken, signingIn, signIn, authorizedFetch } = useAuth();
  const [query, setQuery] = React.useState("");
  const [folder, setFolder] = React.useState<GmailFolderFilter>("inbox");
  const [messages, setMessages] = React.useState<GmailSummaryItem[]>([]);
  const [nextPageToken, setNextPageToken] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [readingId, setReadingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadMessages = React.useCallback(
    async (opts: {
      activeFolder: GmailFolderFilter;
      searchText: string;
      pageToken?: string;
      append?: boolean;
    }) => {
      if (!accessToken) return;
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          folder: opts.activeFolder,
          maxResults: "20",
        });
        if (opts.searchText.trim()) {
          params.set("q", opts.searchText.trim());
        }
        if (opts.pageToken) {
          params.set("pageToken", opts.pageToken);
        }

        const res = await authorizedFetch(`/api/gmail?${params.toString()}`, {
          cache: "no-store",
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        });
        const data = (await res.json().catch(() => null)) as {
          messages?: GmailSummaryItem[];
          nextPageToken?: string | null;
          error?: string;
        } | null;

        if (res.status === 401 || res.status === 403) {
          setError(
            data?.error ??
              "Gmail permission expired or missing. Please sign in with Google again.",
          );
          return;
        }
        if (!res.ok) {
          setError(data?.error ?? "Could not load your Gmail messages.");
          return;
        }

        const nextItems = Array.isArray(data?.messages) ? data.messages : [];
        setMessages((prev) => (opts.append ? [...prev, ...nextItems] : nextItems));
        setNextPageToken(data?.nextPageToken ?? null);
      } catch {
        setError("Network error while loading Gmail messages.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [accessToken, authorizedFetch],
  );

  React.useEffect(() => {
    if (!open || !accessToken) return;
    const timer = setTimeout(() => {
      void loadMessages({ activeFolder: folder, searchText: query });
    }, query ? 280 : 0);
    return () => clearTimeout(timer);
  }, [open, accessToken, folder, query, loadMessages]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !readingId) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, readingId, onClose]);

  if (!open) return null;

  const handleAttachEmail = async (item: GmailSummaryItem) => {
    if (!accessToken || readingId) return;
    setReadingId(item.id);
    setError(null);
    try {
      const res = await authorizedFetch(
        `/api/gmail?action=message&id=${encodeURIComponent(item.id)}`,
        {
          cache: "no-store",
          invalidateOnForbidden: true,
          serviceLabel: "Gmail",
        },
      );
      const data = (await res.json().catch(() => null)) as {
        message?: GmailFullMessage;
        error?: string;
      } | null;

      if (res.status === 401 || res.status === 403) {
        setError(
          data?.error ??
            "Gmail permission expired or missing. Please sign in with Google again.",
        );
        return;
      }
      if (!res.ok || !data?.message) {
        setError(data?.error ?? "Could not read that email.");
        return;
      }

      const formatted = formatEmailForChat(data.message);
      if (!formatted) {
        setError("That email has no readable text.");
        return;
      }

      const cleanSubject = (data.message.subject || item.subject || "Email").trim();
      onSelectEmail({
        name: cleanSubject.slice(0, 80),
        text: formatted,
      });
      onClose();
    } catch {
      setError("Network error while reading that email.");
    } finally {
      setReadingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-picker-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !readingId) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
              <Mail className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="gmail-picker-title"
                className="truncate text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Attach from Gmail
              </h2>
              <p className="truncate text-[12px] text-[var(--text-muted)]">
                Pick an email to summarize, extract action items, or draft a reply
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(readingId)}
            onClick={onClose}
            aria-label="Close Gmail picker"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {!accessToken ? (
          <div className="space-y-4 p-6 text-center">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {user
                ? `Continue with Google (${user.email ?? "your account"}) to browse and attach emails directly from Gmail.`
                : "Sign in with Google to attach emails directly from your Gmail inbox."}
            </p>
            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={() => void signIn({ withWorkspace: true })}
                loading={signingIn}
                label={user ? "Continue with Google" : "Sign in with Google"}
              />
            </div>
          </div>
        ) : (
          <>
            {/* Search & folder tabs */}
            <div className="space-y-2.5 border-b border-[var(--surface-line)] px-4 py-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search Gmail (sender, subject, keyword)…"
                  className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] pr-3 pl-9 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>

              <div
                role="tablist"
                aria-label="Filter Gmail folders"
                className="scrollbar-none flex items-center gap-1 overflow-x-auto"
              >
                {FOLDER_TABS.map((tab) => {
                  const active = folder === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFolder(tab.id)}
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors",
                        active
                          ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                          : "bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                      )}
                    >
                      {tab.id === "starred" ? (
                        <Star className="size-3" aria-hidden="true" />
                      ) : null}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error ? (
              <p className="mx-4 mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}

            {/* Message list */}
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--text-muted)]">
                  <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
                  <span>Loading your Gmail messages…</span>
                </div>
              ) : messages.length === 0 ? (
                <p className="py-12 text-center text-[13px] text-[var(--text-muted)]">
                  {query.trim()
                    ? "No emails match that search."
                    : "No emails found in this folder."}
                </p>
              ) : (
                <>
                  <ul className="divide-y divide-[var(--surface-line)]/60">
                    {messages.map((item) => {
                      const isReading = readingId === item.id;
                      const sender = formatSenderName(item.from);
                      const dateText = formatEmailDate(item.internalDate, item.date);

                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            disabled={Boolean(readingId)}
                            onClick={() => void handleAttachEmail(item)}
                            className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-card-2)] disabled:opacity-50"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={cn(
                                    "flex min-w-0 items-center gap-1.5 truncate text-[12.5px]",
                                    item.unread
                                      ? "font-semibold text-[var(--text-ink)]"
                                      : "font-medium text-[var(--text-muted)]",
                                  )}
                                >
                                  {item.unread ? (
                                    <span
                                      className="size-1.5 shrink-0 rounded-full bg-brand-500"
                                      aria-label="Unread"
                                    />
                                  ) : null}
                                  <span className="truncate">{sender}</span>
                                </span>
                                {dateText ? (
                                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">
                                    {dateText}
                                  </span>
                                ) : null}
                              </div>
                              <p
                                className={cn(
                                  "mt-0.5 truncate text-[13.5px] text-[var(--text-ink)]",
                                  item.unread ? "font-semibold" : "font-medium",
                                )}
                              >
                                {item.subject}
                              </p>
                              {item.snippet ? (
                                <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                                  {item.snippet}
                                </p>
                              ) : null}
                            </div>

                            {isReading ? (
                              <Loader2
                                className="size-4 shrink-0 animate-spin text-brand-500"
                                aria-hidden="true"
                              />
                            ) : (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-brand-500">
                                <Paperclip className="size-3.5" aria-hidden="true" />
                                <span>Attach</span>
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {nextPageToken ? (
                    <div className="mt-2 flex justify-center pb-1">
                      <button
                        type="button"
                        disabled={loadingMore || Boolean(readingId)}
                        onClick={() =>
                          void loadMessages({
                            activeFolder: folder,
                            searchText: query,
                            pageToken: nextPageToken,
                            append: true,
                          })
                        }
                        className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 text-[12px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] disabled:opacity-50"
                      >
                        {loadingMore ? (
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                        ) : null}
                        <span>{loadingMore ? "Loading…" : "Load more"}</span>
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
