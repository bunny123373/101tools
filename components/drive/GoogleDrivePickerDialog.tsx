"use client";

import * as React from "react";
import {
  ChevronRight,
  File as FileIcon,
  FileAudio,
  FileCode,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Presentation,
  Search,
  Star,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { cn } from "@/lib/utils/cn";
import type { FileCategory } from "@/lib/utils/files";
import {
  AiRequestError,
  prepareChatImage,
  type PreparedChatImage,
} from "@/components/tools/workspaces/ai/ai-client";
import {
  extractPdfTextInBrowser,
  PdfExtractError,
} from "@/components/tools/workspaces/ai/pdf-text";

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  starred?: boolean;
}

interface BreadcrumbEntry {
  id: string;
  name: string;
}

type DrivePickerFilter = "all" | "docs" | "pdf" | "image" | "audio" | "video" | "starred";

export interface SelectedDriveAttachment {
  name: string;
  kind: "google-drive" | "google-doc" | "pdf" | "image";
  text: string;
  image?: PreparedChatImage;
  pageCount?: number;
}

interface GoogleDrivePickerDialogProps {
  open: boolean;
  onClose: () => void;
  mode?: "chat" | "file";
  fileCategory?: FileCategory;
  onSelectDriveFile?: (attachment: SelectedDriveAttachment) => void;
  onSelectBrowserFile?: (file: File) => void;
}

const FOLDER_MIME = "application/vnd.google-apps.folder";
const DOC_MIME = "application/vnd.google-apps.document";
const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
const SLIDES_MIME = "application/vnd.google-apps.presentation";
const DRAWING_MIME = "application/vnd.google-apps.drawing";

const TEXT_EXT_RE =
  /\.(txt|md|markdown|csv|tsv|json|jsonl|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|cpp|h|hpp|cs|php|html|htm|css|scss|xml|svg|yaml|yml|toml|ini|env|sql|sh|bash|zsh|log)$/i;

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|oga|aac|m4a|flac|opus|webm)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|mkv|ogv|avi|m4v)$/i;

const CHAT_FILTER_TABS: { id: DrivePickerFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "docs", label: "Docs & Sheets" },
  { id: "pdf", label: "PDF" },
  { id: "image", label: "Images" },
  { id: "starred", label: "Starred" },
];

const FILE_FILTER_TABS: { id: DrivePickerFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Images" },
  { id: "pdf", label: "PDF" },
  { id: "audio", label: "Audio" },
  { id: "video", label: "Video" },
  { id: "docs", label: "Docs & Sheets" },
  { id: "starred", label: "Starred" },
];

function initialFilterForCategory(
  mode: "chat" | "file",
  fileCategory?: FileCategory,
): DrivePickerFilter {
  if (mode !== "file" || !fileCategory) return "all";
  if (fileCategory === "image") return "image";
  if (fileCategory === "pdf") return "pdf";
  if (fileCategory === "audio") return "audio";
  if (fileCategory === "video") return "video";
  return "all";
}

function isSupportedInChat(file: DriveFileItem): boolean {
  const mime = (file.mimeType ?? "").toLowerCase();
  if (mime === FOLDER_MIME) return true;
  if (mime === DOC_MIME || mime === SHEET_MIME || mime === SLIDES_MIME || mime === DRAWING_MIME) {
    return true;
  }
  if (mime === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return true;
  if (mime.startsWith("image/") && mime !== "image/svg+xml") return true;
  if (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml") {
    return true;
  }
  return TEXT_EXT_RE.test(file.name);
}

function getFileTypeLabel(file: DriveFileItem): string {
  const mime = (file.mimeType ?? "").toLowerCase();
  if (mime === FOLDER_MIME) return "Folder";
  if (mime === DOC_MIME) return "Google Doc";
  if (mime === SHEET_MIME) return "Google Sheet";
  if (mime === SLIDES_MIME) return "Google Slides";
  if (mime === DRAWING_MIME) return "Google Drawing";
  if (mime === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return "PDF";
  if (mime.startsWith("image/")) return "Image";
  if (mime.startsWith("audio/") || AUDIO_EXT_RE.test(file.name)) return "Audio";
  if (mime.startsWith("video/") || VIDEO_EXT_RE.test(file.name)) return "Video";
  if (mime.startsWith("text/") || TEXT_EXT_RE.test(file.name)) return "Text";
  return "File";
}

function formatFileSize(sizeStr?: string): string | null {
  if (!sizeStr) return null;
  const bytes = Number.parseInt(sizeStr, 10);
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function base64ToFile(base64: string, name: string, mimeType: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], name, { type: mimeType });
}

function DriveFileIcon({ file }: { file: DriveFileItem }) {
  const mime = (file.mimeType ?? "").toLowerCase();
  if (mime === FOLDER_MIME) {
    return <Folder className="size-4 shrink-0 text-amber-500" aria-hidden="true" />;
  }
  if (mime === DOC_MIME) {
    return <FileText className="size-4 shrink-0 text-blue-500" aria-hidden="true" />;
  }
  if (mime === SHEET_MIME) {
    return <FileSpreadsheet className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />;
  }
  if (mime === SLIDES_MIME) {
    return <Presentation className="size-4 shrink-0 text-amber-500" aria-hidden="true" />;
  }
  if (mime === DRAWING_MIME || mime.startsWith("image/")) {
    return <ImageIcon className="size-4 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  if (mime.startsWith("audio/") || AUDIO_EXT_RE.test(file.name)) {
    return <FileAudio className="size-4 shrink-0 text-cyan-500" aria-hidden="true" />;
  }
  if (mime.startsWith("video/") || VIDEO_EXT_RE.test(file.name)) {
    return <FileVideo className="size-4 shrink-0 text-purple-500" aria-hidden="true" />;
  }
  if (mime === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    return <FileText className="size-4 shrink-0 text-rose-500" aria-hidden="true" />;
  }
  if (mime.startsWith("text/") || TEXT_EXT_RE.test(file.name)) {
    return <FileCode className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />;
  }
  return <FileIcon className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />;
}

export function GoogleDrivePickerDialog({
  open,
  onClose,
  mode = "chat",
  fileCategory,
  onSelectDriveFile,
  onSelectBrowserFile,
}: GoogleDrivePickerDialogProps) {
  const { user, accessToken, signingIn, signIn, authorizedFetch } = useAuth();
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<DrivePickerFilter>(() =>
    initialFilterForCategory(mode, fileCategory),
  );
  const [breadcrumbs, setBreadcrumbs] = React.useState<BreadcrumbEntry[]>([
    { id: "root", name: "My Drive" },
  ]);
  const [files, setFiles] = React.useState<DriveFileItem[]>([]);
  const [nextPageToken, setNextPageToken] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [readingId, setReadingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] ?? { id: "root", name: "My Drive" };
  const isSearching = query.trim().length > 0;

  const loadFiles = React.useCallback(
    async (opts: {
      folderId: string;
      searchText: string;
      activeFilter: DrivePickerFilter;
      pageToken?: string;
      append?: boolean;
    }) => {
      if (!accessToken) return;
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({ pageSize: "30" });
        const trimmed = opts.searchText.trim();
        if (trimmed) {
          params.set("q", trimmed);
        } else if (opts.activeFilter === "starred") {
          params.set("filter", "starred");
        } else {
          params.set("folderId", opts.folderId);
        }

        if (opts.activeFilter === "docs") {
          params.set("filter", "docs");
        } else if (opts.activeFilter === "pdf") {
          params.set("fileType", "pdf");
        } else if (opts.activeFilter === "image") {
          params.set("fileType", "image");
        } else if (opts.activeFilter === "audio") {
          params.set("fileType", "audio");
        } else if (opts.activeFilter === "video") {
          params.set("fileType", "video");
        }

        if (opts.pageToken) {
          params.set("pageToken", opts.pageToken);
        }

        const res = await authorizedFetch(`/api/drive?${params.toString()}`, {
          cache: "no-store",
          invalidateOnForbidden: true,
          serviceLabel: "Google Drive",
        });
        const data = (await res.json().catch(() => null)) as {
          files?: DriveFileItem[];
          nextPageToken?: string;
          error?: string;
        } | null;

        if (res.status === 401 || res.status === 403) {
          setError(
            data?.error ??
              "Google Drive permission expired or missing. Please sign in with Google again.",
          );
          return;
        }
        if (!res.ok) {
          setError(data?.error ?? "Could not load your Google Drive files.");
          return;
        }

        const nextItems = Array.isArray(data?.files) ? data.files : [];
        setFiles((prev) => (opts.append ? [...prev, ...nextItems] : nextItems));
        setNextPageToken(data?.nextPageToken ?? null);
      } catch {
        setError("Network error while loading Google Drive files.");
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
      void loadFiles({
        folderId: currentFolder.id,
        searchText: query,
        activeFilter: filter,
      });
    }, query ? 260 : 0);
    return () => clearTimeout(timer);
  }, [open, accessToken, currentFolder.id, query, filter, loadFiles]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !readingId) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, readingId, onClose]);

  if (!open) return null;

  const handleOpenFolder = (folder: DriveFileItem) => {
    if (readingId) return;
    setQuery("");
    if (filter === "starred") setFilter("all");
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleAttachFile = async (file: DriveFileItem) => {
    if (!accessToken || readingId) return;
    if (file.mimeType === FOLDER_MIME) {
      handleOpenFolder(file);
      return;
    }
    if (mode === "chat" && !isSupportedInChat(file)) {
      setError("AI Chat can read Google Docs, Sheets, Slides, PDFs, images, and text/code files.");
      return;
    }

    setReadingId(file.id);
    setError(null);
    try {
      const contentUrl =
        mode === "file"
          ? `/api/drive/content?fileId=${encodeURIComponent(file.id)}&mode=file`
          : `/api/drive/content?fileId=${encodeURIComponent(file.id)}`;
      const res = await authorizedFetch(contentUrl, {
        cache: "no-store",
        invalidateOnForbidden: true,
        serviceLabel: "Google Drive",
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        kind?: "google-doc" | "google-drive" | "image" | "pdf" | "file";
        name?: string;
        mimeType?: string;
        text?: string;
        base64?: string;
        error?: string;
      } | null;

      if (res.status === 401 || res.status === 403) {
        setError(
          data?.error ??
            "Google Drive permission expired or missing. Please sign in with Google again.",
        );
        return;
      }
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "Could not read that file from Google Drive.");
        return;
      }

      const displayName = data.name ?? file.name;

      if (mode === "file") {
        if (!data.base64) {
          setError("Could not download file contents from Google Drive.");
          return;
        }
        const browserFile = base64ToFile(
          data.base64,
          displayName,
          data.mimeType || file.mimeType || "application/octet-stream",
        );
        onSelectBrowserFile?.(browserFile);
        onClose();
        return;
      }

      if (data.kind === "image" && data.base64) {
        const imageFile = base64ToFile(data.base64, displayName, data.mimeType || "image/png");
        try {
          const prepared = await prepareChatImage(imageFile);
          onSelectDriveFile?.({
            name: displayName,
            kind: "image",
            text: "",
            image: prepared,
          });
          onClose();
        } catch (caught) {
          setError(
            caught instanceof AiRequestError
              ? caught.message
              : "Could not prepare that image from Google Drive.",
          );
        }
        return;
      }

      if (data.kind === "pdf" && data.base64) {
        const pdfFile = base64ToFile(data.base64, displayName, "application/pdf");
        try {
          const extracted = await extractPdfTextInBrowser(pdfFile);
          onSelectDriveFile?.({
            name: displayName,
            kind: "pdf",
            text: extracted.text,
            pageCount: extracted.pageCount,
          });
          onClose();
        } catch (caught) {
          setError(
            caught instanceof PdfExtractError
              ? caught.message
              : "Could not read text from that PDF.",
          );
        }
        return;
      }

      const text = (data.text ?? "").trim();
      if (!text) {
        setError("That Google Drive file has no readable text.");
        return;
      }

      onSelectDriveFile?.({
        name: displayName,
        kind: data.kind === "google-doc" ? "google-doc" : "google-drive",
        text,
      });
      onClose();
    } catch {
      setError("Network error while reading that Google Drive file.");
    } finally {
      setReadingId(null);
    }
  };

  const tabs = mode === "file" ? FILE_FILTER_TABS : CHAT_FILTER_TABS;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-picker-title"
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
              <HardDrive className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="drive-picker-title"
                className="truncate text-[15px] font-semibold text-[var(--text-ink)]"
              >
                {mode === "file" ? "Import from Google Drive" : "Attach from Google Drive"}
              </h2>
              <p className="truncate text-[12px] text-[var(--text-muted)]">
                {mode === "file"
                  ? "Choose a file from Drive to open directly in this tool"
                  : "Docs, Sheets, Slides, PDFs, images, and text files"}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(readingId)}
            onClick={onClose}
            aria-label="Close Google Drive picker"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {!accessToken ? (
          <div className="space-y-4 p-6 text-center">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {user
                ? `Continue with Google (${user.email ?? "your account"}) to browse and ${mode === "file" ? "import" : "attach"} files directly from your Google Drive.`
                : `Sign in with Google to ${mode === "file" ? "import" : "attach"} files directly from your Google Drive.`}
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
            {/* Search & filter bar */}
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
                  placeholder="Search across your Google Drive…"
                  className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] pr-3 pl-9 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>

              <div
                role="tablist"
                aria-label="Filter Drive files"
                className="scrollbar-none flex items-center gap-1 overflow-x-auto"
              >
                {tabs.map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(tab.id)}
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

              {/* Breadcrumbs (visible when browsing folders) */}
              {!isSearching && filter !== "starred" ? (
                <nav
                  aria-label="Drive folder path"
                  className="scrollbar-none flex items-center gap-1 overflow-x-auto text-[12px] text-[var(--text-muted)]"
                >
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <React.Fragment key={crumb.id}>
                        {idx > 0 ? (
                          <ChevronRight className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                        ) : null}
                        <button
                          type="button"
                          disabled={isLast || Boolean(readingId)}
                          onClick={() => setBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                          className={cn(
                            "max-w-[160px] shrink-0 truncate rounded-md px-1.5 py-0.5 transition-colors",
                            isLast
                              ? "font-semibold text-[var(--text-ink)]"
                              : "hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                          )}
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </nav>
              ) : null}
            </div>

            {error ? (
              <p className="mx-4 mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}

            {/* File list */}
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--text-muted)]">
                  <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
                  <span>Loading your Drive files…</span>
                </div>
              ) : files.length === 0 ? (
                <p className="py-12 text-center text-[13px] text-[var(--text-muted)]">
                  {isSearching
                    ? "No Google Drive files match that search."
                    : "No files in this view."}
                </p>
              ) : (
                <>
                  <ul className="divide-y divide-[var(--surface-line)]/60">
                    {files.map((file) => {
                      const isFolder = file.mimeType === FOLDER_MIME;
                      const supported = mode === "file" ? true : isSupportedInChat(file);
                      const isReading = readingId === file.id;
                      const sizeLabel = formatFileSize(file.size);
                      const dateLabel = file.modifiedTime
                        ? new Intl.DateTimeFormat(undefined, {
                            month: "short",
                            day: "numeric",
                          }).format(new Date(file.modifiedTime))
                        : null;
                      const metaParts = [getFileTypeLabel(file), sizeLabel, dateLabel].filter(
                        Boolean,
                      );

                      return (
                        <li key={file.id}>
                          <button
                            type="button"
                            disabled={Boolean(readingId) || !supported}
                            onClick={() => void handleAttachFile(file)}
                            className={cn(
                              "flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                              supported
                                ? "hover:bg-[var(--surface-card-2)] disabled:opacity-50"
                                : "cursor-not-allowed opacity-45",
                            )}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <DriveFileIcon file={file} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13.5px] font-medium text-[var(--text-ink)]">
                                  {file.name}
                                </p>
                                <p className="mt-0.5 truncate text-[11.5px] tabular-nums text-[var(--text-muted)]">
                                  {metaParts.join(" · ")}
                                </p>
                              </div>
                            </div>

                            {isReading ? (
                              <Loader2
                                className="size-4 shrink-0 animate-spin text-brand-500"
                                aria-hidden="true"
                              />
                            ) : isFolder ? (
                              <ChevronRight
                                className="size-4 shrink-0 text-[var(--text-muted)]"
                                aria-hidden="true"
                              />
                            ) : supported ? (
                              <span className="shrink-0 text-[12px] font-medium text-brand-500">
                                {mode === "file" ? "Import" : "Attach"}
                              </span>
                            ) : (
                              <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                                Unsupported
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
                          void loadFiles({
                            folderId: currentFolder.id,
                            searchText: query,
                            activeFilter: filter,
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
