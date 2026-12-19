"use client";

import * as React from "react";
import {
  Check,
  Cloud,
  FileText,
  HardDrive,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatNumber, formatRelativeTime } from "@/lib/utils/format";
import { CHAT_THREAD_LIMITS, type SavedChatThread } from "@/lib/ai/chat-threads";
import { ConfirmDialog } from "@/components/ui/modal";

export interface ChatHistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  threads: SavedChatThread[];
  activeThreadId: string | null;
  isCloudSynced: boolean;
  syncing?: boolean;
  loading?: boolean;
  onNewChat: () => void;
  onSelectThread: (threadId: string) => void;
  onTogglePin: (threadId: string) => void;
  onRenameThread: (threadId: string, newTitle: string) => void;
  onDeleteThread: (threadId: string) => void;
}

export function ChatHistoryDrawer({
  open,
  onClose,
  threads,
  activeThreadId,
  isCloudSynced,
  syncing = false,
  loading = false,
  onNewChat,
  onSelectThread,
  onTogglePin,
  onRenameThread,
  onDeleteThread,
}: ChatHistoryDrawerProps) {
  const [query, setQuery] = React.useState("");
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draftTitle, setDraftTitle] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<SavedChatThread | null>(null);
  const renameInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (editingId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editingId]);

  const normalizedQuery = query.trim().toLowerCase();

  const filtered = React.useMemo(() => {
    if (!normalizedQuery) return threads;
    return threads.filter(
      (thread) =>
        thread.title.toLowerCase().includes(normalizedQuery) ||
        thread.preview.toLowerCase().includes(normalizedQuery) ||
        (thread.activeDocTitle?.toLowerCase().includes(normalizedQuery) ?? false),
    );
  }, [normalizedQuery, threads]);

  const pinnedThreads = React.useMemo(() => filtered.filter((t) => t.pinned), [filtered]);
  const recentThreads = React.useMemo(() => filtered.filter((t) => !t.pinned), [filtered]);

  const startRename = (thread: SavedChatThread) => {
    setEditingId(thread.id);
    setDraftTitle(thread.title);
  };

  const commitRename = () => {
    if (!editingId) return;
    const cleaned = draftTitle.trim().slice(0, CHAT_THREAD_LIMITS.titleMax);
    if (cleaned) {
      onRenameThread(editingId, cleaned);
    }
    setEditingId(null);
    setDraftTitle("");
  };

  const cancelRename = () => {
    setEditingId(null);
    setDraftTitle("");
  };

  const renderThreadRow = (thread: SavedChatThread) => {
    const isActive = thread.id === activeThreadId;
    const isEditing = editingId === thread.id;
    const timestamp = Date.parse(thread.updatedAt);

    return (
      <li key={thread.id} className="group relative">
        {isEditing ? (
          <div className="flex items-center gap-1.5 rounded-xl border border-brand-500/60 bg-[var(--surface-card)] px-2.5 py-2">
            <input
              ref={renameInputRef}
              type="text"
              value={draftTitle}
              maxLength={CHAT_THREAD_LIMITS.titleMax}
              onChange={(event) => setDraftTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitRename();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancelRename();
                }
              }}
              aria-label="Rename chat thread"
              className="min-w-0 flex-1 bg-transparent text-base text-[var(--text-ink)] outline-none sm:text-[13px]"
            />
            <button
              type="button"
              onClick={commitRename}
              aria-label="Save thread title"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-500 text-white transition-colors hover:bg-brand-600 sm:size-7"
            >
              <Check className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={cancelRename}
              aria-label="Cancel rename"
              className="grid size-9 shrink-0 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-7"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div
            className={cn(
              "flex items-start gap-2 rounded-xl border px-2.5 py-2 transition-colors",
              isActive
                ? "border-[var(--surface-line-strong)] bg-[var(--surface-card)]"
                : "border-transparent hover:border-[var(--surface-line)] hover:bg-[var(--surface-card)]/70",
            )}
          >
            <button
              type="button"
              onClick={() => {
                onSelectThread(thread.id);
              }}
              className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border",
                  isActive
                    ? "border-brand-500/35 bg-brand-500/10 text-brand-500"
                    : "border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)]",
                )}
              >
                {thread.outputStyle === "docs" ? (
                  <FileText className="size-3.5" />
                ) : (
                  <MessageSquare className="size-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium leading-snug text-[var(--text-ink)]">
                  {thread.title}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] tabular-nums">
                  <span>{formatNumber(thread.messageCount)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{thread.outputStyle === "docs" ? "Docs" : "Chat"}</span>
                  {Number.isFinite(timestamp) ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{formatRelativeTime(timestamp)}</span>
                    </>
                  ) : null}
                </span>
              </span>
            </button>

            <div
              className={cn(
                "flex shrink-0 items-center gap-0.5 transition-opacity",
                isActive ? "opacity-100" : "opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100",
              )}
            >
              <button
                type="button"
                onClick={() => onTogglePin(thread.id)}
                aria-label={thread.pinned ? `Unpin ${thread.title}` : `Pin ${thread.title}`}
                title={thread.pinned ? "Unpin" : "Pin"}
                className={cn(
                  "grid size-9 place-items-center rounded-lg transition-colors sm:size-7",
                  thread.pinned
                    ? "text-brand-500 hover:bg-brand-500/10"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                )}
              >
                <Pin className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => startRename(thread)}
                aria-label={`Rename ${thread.title}`}
                title="Rename"
                className="grid size-9 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-7"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(thread)}
                aria-label={`Delete ${thread.title}`}
                title="Delete"
                className="grid size-9 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-brand-500 sm:size-7"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </li>
    );
  };

  const panelContent = (
    <div className="flex h-full min-h-0 flex-col bg-[var(--surface-card-2)]/40">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-line)] px-3 py-2.5">
        <span className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
          Saved threads
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[12px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)] sm:h-8"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat history"
            className="grid size-9 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-8"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="border-b border-[var(--surface-line)] px-3 py-2.5">
        <label className="relative block">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter threads…"
            aria-label="Filter saved chat threads"
            className="h-10 w-full rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] pl-8 pr-3 text-base text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-[var(--surface-line-strong)] focus:outline-none sm:h-8 sm:text-[12.5px]"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 py-2.5">
        {loading && threads.length === 0 ? (
          <div className="space-y-2 px-1 py-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-xl bg-[var(--surface-card)]/70"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-2 py-8 text-center">
            <p className="text-[13px] font-medium text-[var(--text-ink)]">
              {normalizedQuery ? "No matching threads" : "No saved chats yet"}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
              {normalizedQuery
                ? "Try a different keyword or clear the filter."
                : "Send a message and your conversation will save automatically."}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {pinnedThreads.length > 0 ? (
              <section aria-label="Pinned threads">
                <h3 className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Pinned
                </h3>
                <ul className="flex flex-col gap-1">{pinnedThreads.map(renderThreadRow)}</ul>
              </section>
            ) : null}

            {recentThreads.length > 0 ? (
              <section aria-label="Recent threads">
                <h3 className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Recent
                </h3>
                <ul className="flex flex-col gap-1">{recentThreads.map(renderThreadRow)}</ul>
              </section>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--surface-line)] px-3 py-2.5 text-[11.5px] text-[var(--text-muted)]">
        {isCloudSynced ? (
          <>
            <Cloud className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />
            <span className="truncate">
              {syncing ? "Syncing to your Google account…" : "Synced to your Google account"}
            </span>
          </>
        ) : (
          <>
            <HardDrive className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Saved in this browser</span>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {open ? (
        <aside
          aria-label="Saved chat threads"
          className="hidden h-full min-h-0 w-72 shrink-0 flex-col border-r border-[var(--surface-line)] lg:flex"
        >
          {panelContent}
        </aside>
      ) : null}

      {open ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Saved chat threads"
        >
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-[1px]"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative flex h-full w-[min(320px,86vw)] flex-col border-r border-[var(--surface-line)] bg-[var(--surface-card)] pt-[var(--safe-top,0px)] pb-[var(--safe-bottom,0px)] pl-[var(--safe-left,0px)] shadow-2xl">
            {panelContent}
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteThread(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
        title="Delete chat thread?"
        message={
          deleteTarget
            ? `This permanently removes "${deleteTarget.title}" ${
                isCloudSynced ? "from this browser and your Google account." : "from this browser."
              }`
            : ""
        }
        confirmLabel="Delete thread"
        destructive
      />
    </>
  );
}
