"use client";

import * as React from "react";
import {
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  Search,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { useFirebase } from "@/components/providers/FirebaseProvider";
import { toast } from "@/lib/utils/toast";
import { cn } from "@/lib/utils/cn";

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  starred?: boolean;
}

interface DriveAbout {
  storageQuota?: {
    limit?: string;
    usage?: string;
    usageInDrive?: string;
  };
  user?: {
    displayName?: string;
    emailAddress?: string;
  };
}

type DriveFilter = "all" | "folders" | "images" | "pdfs" | "docs" | "starred";

type PendingAction =
  | { type: "trash"; file: DriveFile }
  | { type: "delete"; file: DriveFile }
  | { type: "rename"; file: DriveFile; nextName: string }
  | { type: "createFolder"; name: string }
  | { type: "upload"; files: File[] };

const FOLDER_MIME = "application/vnd.google-apps.folder";

const FILTER_TABS: { id: DriveFilter; label: string }[] = [
  { id: "all", label: "All files" },
  { id: "folders", label: "Folders" },
  { id: "images", label: "Images" },
  { id: "pdfs", label: "PDFs" },
  { id: "docs", label: "Google Docs" },
  { id: "starred", label: "Starred" },
];

function formatBytes(raw?: string | number): string {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = num;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatDate(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function FileTypeIcon({ mimeType }: { mimeType: string }) {
  if (mimeType === FOLDER_MIME) {
    return <Folder className="size-4 shrink-0 text-amber-500" aria-hidden="true" />;
  }
  if (mimeType.startsWith("image/")) {
    return <FileImage className="size-4 shrink-0 text-sky-500" aria-hidden="true" />;
  }
  if (mimeType === "application/vnd.google-apps.spreadsheet") {
    return <FileSpreadsheet className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />;
  }
  if (
    mimeType === "application/pdf" ||
    mimeType === "application/vnd.google-apps.document" ||
    mimeType.startsWith("text/")
  ) {
    return <FileText className="size-4 shrink-0 text-brand-500" aria-hidden="true" />;
  }
  return <File className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />;
}

export function GoogleDriveWorkspace() {
  const { user, accessToken, authReady, signingIn, signIn, clearAccessToken, logOut } =
    useFirebase();

  const [files, setFiles] = React.useState<DriveFile[]>([]);
  const [nextPageToken, setNextPageToken] = React.useState<string | null>(null);
  const [about, setAbout] = React.useState<DriveAbout | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [filter, setFilter] = React.useState<DriveFilter>("all");
  const [searchInput, setSearchInput] = React.useState("");
  const [activeSearch, setActiveSearch] = React.useState("");
  const [breadcrumbs, setBreadcrumbs] = React.useState<{ id: string; name: string }[]>([
    { id: "root", name: "My Drive" },
  ]);

  const [pendingAction, setPendingAction] = React.useState<PendingAction | null>(null);
  const [mutating, setMutating] = React.useState(false);
  const [downloadingId, setDownloadingId] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const currentFolder = breadcrumbs[breadcrumbs.length - 1] ?? { id: "root", name: "My Drive" };

  const handleAuthFailure = React.useCallback(
    (status: number) => {
      if (status === 401) {
        clearAccessToken();
        toast.info(
          "Session expired",
          "Sign in with Google again to refresh your Google Drive access.",
        );
        return true;
      }
      return false;
    },
    [clearAccessToken],
  );

  const fetchAbout = React.useCallback(
    async (token: string) => {
      try {
        const res = await fetch("/api/drive?action=about", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (handleAuthFailure(res.status)) return;
        if (!res.ok) return;
        const data = (await res.json()) as DriveAbout;
        setAbout(data);
      } catch {
        // Non-critical storage banner
      }
    },
    [handleAuthFailure],
  );

  const fetchFiles = React.useCallback(
    async (
      token: string,
      opts?: { pageToken?: string; append?: boolean; folderId?: string; q?: string; filter?: DriveFilter },
    ) => {
      const append = Boolean(opts?.append);
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const params = new URLSearchParams({
          folderId: opts?.folderId ?? currentFolder.id,
          filter: opts?.filter ?? filter,
          pageSize: "30",
        });
        const qVal = opts?.q ?? activeSearch;
        if (qVal) params.set("q", qVal);
        if (opts?.pageToken) params.set("pageToken", opts.pageToken);

        const res = await fetch(`/api/drive?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (handleAuthFailure(res.status)) return;

        const data = (await res.json()) as {
          files?: DriveFile[];
          nextPageToken?: string;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "Could not load Google Drive files.");
          return;
        }

        const nextFiles = data.files ?? [];
        setFiles((prev) => (append ? [...prev, ...nextFiles] : nextFiles));
        setNextPageToken(data.nextPageToken ?? null);
      } catch {
        setError("Network error while contacting Google Drive.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [currentFolder.id, filter, activeSearch, handleAuthFailure],
  );

  React.useEffect(() => {
    if (!accessToken) {
      setFiles([]);
      setAbout(null);
      setNextPageToken(null);
      return;
    }
    void fetchAbout(accessToken);
  }, [accessToken, fetchAbout]);

  React.useEffect(() => {
    if (!accessToken) return;
    void fetchFiles(accessToken);
  }, [accessToken, fetchFiles]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setActiveSearch(searchInput.trim());
  };

  const openFolder = (folder: DriveFile) => {
    setActiveSearch("");
    setSearchInput("");
    setFilter("all");
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const navigateBreadcrumb = (index: number) => {
    setActiveSearch("");
    setSearchInput("");
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const handleDownload = async (file: DriveFile) => {
    if (!accessToken || downloadingId) return;
    setDownloadingId(file.id);
    try {
      const params = new URLSearchParams({
        fileId: file.id,
        mimeType: file.mimeType,
        name: file.name,
      });
      const res = await fetch(`/api/drive/download?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (handleAuthFailure(res.status)) return;
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        toast.error("Download failed", data.error ?? "Could not download this file.");
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const downloadName = match?.[1] ?? file.name;

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success("Downloaded", downloadName);
    } catch {
      toast.error("Download failed", "Check your connection and try again.");
    } finally {
      setDownloadingId(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction || !accessToken || mutating) return;
    setMutating(true);

    try {
      if (pendingAction.type === "trash") {
        const res = await fetch("/api/drive", {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ fileId: pendingAction.file.id, trashed: true }),
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          toast.error("Could not move to trash", data.error ?? "Request failed.");
          return;
        }
        setFiles((prev) => prev.filter((item) => item.id !== pendingAction.file.id));
        toast.success("Moved to Trash", pendingAction.file.name);
      } else if (pendingAction.type === "delete") {
        const res = await fetch(
          `/api/drive?fileId=${encodeURIComponent(pendingAction.file.id)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          toast.error("Delete failed", data.error ?? "Request failed.");
          return;
        }
        setFiles((prev) => prev.filter((item) => item.id !== pendingAction.file.id));
        toast.success("Deleted permanently", pendingAction.file.name);
      } else if (pendingAction.type === "rename") {
        const trimmed = pendingAction.nextName.trim();
        if (!trimmed) {
          toast.error("Invalid name", "Please enter a non-empty file name.");
          return;
        }
        const res = await fetch("/api/drive", {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ fileId: pendingAction.file.id, name: trimmed }),
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { file?: DriveFile; error?: string };
        if (!res.ok) {
          toast.error("Rename failed", data.error ?? "Request failed.");
          return;
        }
        setFiles((prev) =>
          prev.map((item) =>
            item.id === pendingAction.file.id ? { ...item, name: data.file?.name ?? trimmed } : item,
          ),
        );
        toast.success("Renamed", `Updated to "${trimmed}".`);
      } else if (pendingAction.type === "createFolder") {
        const trimmed = pendingAction.name.trim();
        if (!trimmed) {
          toast.error("Invalid folder name", "Please enter a folder name.");
          return;
        }
        const res = await fetch("/api/drive", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "createFolder",
            name: trimmed,
            parentId: currentFolder.id,
          }),
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { file?: DriveFile; error?: string };
        if (!res.ok) {
          toast.error("Create folder failed", data.error ?? "Request failed.");
          return;
        }
        if (data.file) {
          setFiles((prev) => [data.file!, ...prev]);
        }
        toast.success("Folder created", trimmed);
      } else if (pendingAction.type === "upload") {
        let uploadedCount = 0;
        const uploadedFiles: DriveFile[] = [];
        for (const file of pendingAction.files) {
          const formData = new FormData();
          formData.append("file", file);
          formData.append("parentId", currentFolder.id);
          const res = await fetch("/api/drive", {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
            body: formData,
          });
          if (handleAuthFailure(res.status)) return;
          const data = (await res.json()) as { file?: DriveFile; error?: string };
          if (!res.ok) {
            toast.error(`Failed to upload ${file.name}`, data.error ?? "Upload failed.");
            continue;
          }
          if (data.file) uploadedFiles.push(data.file);
          uploadedCount += 1;
        }
        if (uploadedFiles.length > 0) {
          setFiles((prev) => [...uploadedFiles, ...prev]);
          void fetchAbout(accessToken);
        }
        if (uploadedCount > 0) {
          toast.success(
            "Uploaded to Google Drive",
            `${uploadedCount} file${uploadedCount === 1 ? "" : "s"} added to ${currentFolder.name}.`,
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

  if (!accessToken) {
    return (
      <div className="rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 text-center sm:p-10">
        <span
          aria-hidden="true"
          className="mx-auto grid size-12 place-items-center rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-brand-500"
        >
          <HardDrive className="size-6" />
        </span>
        <h2 className="mt-4 text-lg font-semibold text-[var(--text-ink)]">
          {user ? "Reconnect Google Drive" : "Connect Google Drive"}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-[var(--text-muted)]">
          {user
            ? `You are signed in as ${user.email ?? "your Google account"}. Sign in again to grant an active session token for browsing, uploading, downloading, and organizing your Google Drive files.`
            : "Sign in with Google to browse folders, search files, upload directly from your device, download or export documents, and organize your Google Drive."}
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3">
          <GoogleSignInButton
            onClick={() => void signIn({ withDrive: true })}
            loading={signingIn}
            label={user ? "Continue with Google" : "Sign in with Google"}
          />
          <p className="text-[12px] text-[var(--text-muted)]">
            Access tokens stay in memory for this tab only and are cleared when you sign out.
          </p>
        </div>
      </div>
    );
  }

  const quotaUsed = Number(about?.storageQuota?.usage ?? 0);
  const quotaLimit = Number(about?.storageQuota?.limit ?? 0);
  const quotaPct =
    quotaLimit > 0 ? Math.min(100, Math.round((quotaUsed / quotaLimit) * 100)) : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Account & Storage Summary */}
      <div className="flex flex-col gap-4 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <HardDrive className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <p className="truncate text-sm font-semibold text-[var(--text-ink)]">
              {about?.user?.displayName ?? user?.displayName ?? "Google Drive"}
            </p>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
            {about?.user?.emailAddress ?? user?.email ?? "Connected"}
            {quotaLimit > 0
              ? ` · ${formatBytes(quotaUsed)} of ${formatBytes(quotaLimit)} used (${quotaPct}%)`
              : quotaUsed > 0
                ? ` · ${formatBytes(quotaUsed)} used`
                : ""}
          </p>
          {quotaLimit > 0 ? (
            <progress
              value={quotaPct}
              max={100}
              aria-label="Google Drive storage used"
              className="mt-2 block h-1.5 w-full max-w-xs overflow-hidden rounded-full [&::-moz-progress-bar]:bg-brand-500 [&::-webkit-progress-bar]:bg-[var(--surface-card-2)] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-brand-500"
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              const selected = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (selected.length > 0) {
                setPendingAction({ type: "upload", files: selected });
              }
            }}
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            Upload
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setPendingAction({ type: "createFolder", name: "" })}
          >
            <FolderPlus className="size-3.5" aria-hidden="true" />
            New folder
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchFiles(accessToken)}
            disabled={loading}
            aria-label="Refresh files"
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

      {/* Search & Filters */}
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
              placeholder="Search files across Google Drive…"
              className="pl-9"
              aria-label="Search Google Drive files"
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
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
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

        {/* Folder Breadcrumbs */}
        {!activeSearch && filter !== "starred" ? (
          <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-xs">
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  {index > 0 ? (
                    <ChevronRight
                      className="size-3.5 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <button
                    type="button"
                    disabled={isLast}
                    onClick={() => navigateBreadcrumb(index)}
                    className={cn(
                      "rounded px-1.5 py-0.5 transition-colors",
                      isLast
                        ? "font-semibold text-[var(--text-ink)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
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

      {/* File List */}
      <div className="overflow-hidden rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--text-muted)]">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Loading Google Drive files…
          </div>
        ) : files.length === 0 ? (
          <div className="py-16 text-center">
            <p className="text-sm font-medium text-[var(--text-ink)]">No files found</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {activeSearch
                ? `No files matched "${activeSearch}".`
                : "Upload a file or create a folder to get started."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--surface-line)]">
            {files.map((file) => {
              const isFolder = file.mimeType === FOLDER_MIME;
              return (
                <li
                  key={file.id}
                  className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-card-2)]/60 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <FileTypeIcon mimeType={file.mimeType} />
                    <div className="min-w-0 flex-1">
                      {isFolder ? (
                        <button
                          type="button"
                          onClick={() => openFolder(file)}
                          className="block max-w-full truncate text-left text-sm font-medium text-[var(--text-ink)] hover:text-brand-500"
                        >
                          {file.name}
                        </button>
                      ) : (
                        <p className="truncate text-sm font-medium text-[var(--text-ink)]">
                          {file.name}
                        </p>
                      )}
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span>{isFolder ? "Folder" : formatBytes(file.size)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Modified {formatDate(file.modifiedTime)}</span>
                        {file.starred ? (
                          <span className="inline-flex items-center gap-1 text-amber-500">
                            <Star className="size-3 fill-current" aria-hidden="true" />
                            Starred
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {!isFolder ? (
                      <button
                        type="button"
                        onClick={() => void handleDownload(file)}
                        disabled={downloadingId === file.id}
                        aria-label={`Download ${file.name}`}
                        title="Download"
                        className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-50"
                      >
                        {downloadingId === file.id ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="size-4" aria-hidden="true" />
                        )}
                      </button>
                    ) : null}

                    {file.webViewLink ? (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${file.name} in Google Drive`}
                        title="Open in Google Drive"
                        className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                      </a>
                    ) : null}

                    <button
                      type="button"
                      onClick={() =>
                        setPendingAction({ type: "rename", file, nextName: file.name })
                      }
                      aria-label={`Rename ${file.name}`}
                      title="Rename"
                      className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setPendingAction({ type: "trash", file })}
                      aria-label={`Move ${file.name} to Trash`}
                      title="Move to Trash"
                      className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-brand-500"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {nextPageToken ? (
          <div className="border-t border-[var(--surface-line)] p-4 text-center">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={loadingMore}
              onClick={() =>
                void fetchFiles(accessToken, { pageToken: nextPageToken, append: true })
              }
            >
              Load more files
            </Button>
          </div>
        ) : null}
      </div>

      {/* Explicit Confirmation Modal for all mutating & destructive Drive operations */}
      {pendingAction ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3 id="drive-confirm-title" className="text-base font-semibold text-[var(--text-ink)]">
                {pendingAction.type === "trash"
                  ? "Move to Google Drive Trash?"
                  : pendingAction.type === "delete"
                    ? "Permanently delete from Google Drive?"
                    : pendingAction.type === "rename"
                      ? "Rename file in Google Drive"
                      : pendingAction.type === "createFolder"
                        ? "Create new folder in Google Drive"
                        : "Upload to Google Drive?"}
              </h3>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                disabled={mutating}
                aria-label="Close dialog"
                className="inline-flex size-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {pendingAction.type === "trash" ? (
              <div className="mt-3 space-y-3">
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  Are you sure you want to move{" "}
                  <strong className="text-[var(--text-ink)]">{pendingAction.file.name}</strong> to
                  Google Drive Trash?
                </p>
                <button
                  type="button"
                  onClick={() => setPendingAction({ type: "delete", file: pendingAction.file })}
                  className="text-xs text-brand-500 underline underline-offset-2 hover:opacity-80"
                >
                  Or permanently delete instead
                </button>
              </div>
            ) : pendingAction.type === "delete" ? (
              <p className="mt-3 text-sm leading-relaxed text-[var(--text-muted)]">
                Are you sure you want to permanently delete{" "}
                <strong className="text-[var(--text-ink)]">{pendingAction.file.name}</strong>? This
                action cannot be undone.
              </p>
            ) : pendingAction.type === "rename" ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-[var(--text-muted)]">
                  Rename{" "}
                  <strong className="text-[var(--text-ink)]">{pendingAction.file.name}</strong> in
                  Google Drive:
                </p>
                <Input
                  value={pendingAction.nextName}
                  onChange={(event) =>
                    setPendingAction({ ...pendingAction, nextName: event.target.value })
                  }
                  maxLength={255}
                  autoFocus
                  aria-label="New file name"
                />
              </div>
            ) : pendingAction.type === "createFolder" ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-[var(--text-muted)]">
                  Create a new folder inside{" "}
                  <strong className="text-[var(--text-ink)]">{currentFolder.name}</strong>:
                </p>
                <Input
                  value={pendingAction.name}
                  onChange={(event) =>
                    setPendingAction({ type: "createFolder", name: event.target.value })
                  }
                  placeholder="Folder name"
                  maxLength={200}
                  autoFocus
                  aria-label="Folder name"
                />
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  Upload{" "}
                  <strong className="text-[var(--text-ink)]">
                    {pendingAction.files.length} file
                    {pendingAction.files.length === 1 ? "" : "s"}
                  </strong>{" "}
                  to <strong className="text-[var(--text-ink)]">{currentFolder.name}</strong> in
                  Google Drive?
                </p>
                <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-2.5 text-xs text-[var(--text-muted)]">
                  {pendingAction.files.map((file, idx) => (
                    <li key={`${file.name}-${idx}`} className="flex justify-between gap-2">
                      <span className="truncate text-[var(--text-ink)]">{file.name}</span>
                      <span className="shrink-0">{formatBytes(file.size)}</span>
                    </li>
                  ))}
                </ul>
              </div>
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
                {pendingAction.type === "trash"
                  ? "Move to Trash"
                  : pendingAction.type === "delete"
                    ? "Delete permanently"
                    : pendingAction.type === "rename"
                      ? "Confirm rename"
                      : pendingAction.type === "createFolder"
                        ? "Create folder"
                        : "Confirm upload"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
