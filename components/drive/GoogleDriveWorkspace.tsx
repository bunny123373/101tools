"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  HardDrive,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { useAuth } from "@/components/providers/AuthProvider";
import { setPendingAiChatHandoff } from "@/lib/ai/chat-handoff";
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

type DriveViewFilter = "all" | "folders" | "docs" | "starred";
type DriveFileTypeFilter = "all" | "pdf" | "image" | "video" | "audio";

type PendingAction =
  | { type: "trash"; file: DriveFile }
  | { type: "delete"; file: DriveFile }
  | { type: "rename"; file: DriveFile; nextName: string }
  | { type: "createFolder"; name: string }
  | { type: "upload"; files: File[] };

const FOLDER_MIME = "application/vnd.google-apps.folder";

const FILE_TYPE_OPTIONS: {
  id: DriveFileTypeFilter;
  label: string;
  pluralLabel: string;
}[] = [
  { id: "all", label: "All types", pluralLabel: "files" },
  { id: "pdf", label: "PDF", pluralLabel: "PDFs" },
  { id: "image", label: "Image", pluralLabel: "images" },
  { id: "video", label: "Video", pluralLabel: "videos" },
  { id: "audio", label: "Audio", pluralLabel: "audio files" },
];

const VIEW_TABS: { id: DriveViewFilter; label: string }[] = [
  { id: "all", label: "All items" },
  { id: "folders", label: "Folders" },
  { id: "docs", label: "Google Docs" },
  { id: "starred", label: "Starred" },
];

function matchesFileType(mimeType: string, fileType: DriveFileTypeFilter): boolean {
  if (fileType === "all") return true;
  if (fileType === "pdf") return mimeType === "application/pdf";
  if (fileType === "image") return mimeType.startsWith("image/");
  if (fileType === "video") return mimeType.startsWith("video/");
  if (fileType === "audio") return mimeType.startsWith("audio/");
  return true;
}

function getFileTypeLabel(mimeType: string): string | null {
  if (mimeType === FOLDER_MIME) return "Folder";
  if (mimeType === "application/pdf") return "PDF";
  if (mimeType.startsWith("image/")) return "Image";
  if (mimeType.startsWith("video/")) return "Video";
  if (mimeType.startsWith("audio/")) return "Audio";
  if (mimeType === "application/vnd.google-apps.document") return "Google Doc";
  if (mimeType === "application/vnd.google-apps.spreadsheet") return "Google Sheet";
  if (mimeType === "application/vnd.google-apps.presentation") return "Google Slides";
  return null;
}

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

function FileTypeFilterIcon({ type }: { type: DriveFileTypeFilter }) {
  if (type === "pdf") return <FileText className="size-3.5 shrink-0" aria-hidden="true" />;
  if (type === "image") return <FileImage className="size-3.5 shrink-0" aria-hidden="true" />;
  if (type === "video") return <FileVideo className="size-3.5 shrink-0" aria-hidden="true" />;
  if (type === "audio") return <FileAudio className="size-3.5 shrink-0" aria-hidden="true" />;
  return null;
}

function FileTypeIcon({ mimeType }: { mimeType: string }) {
  if (mimeType === FOLDER_MIME) {
    return <Folder className="size-4 shrink-0 text-amber-500" aria-hidden="true" />;
  }
  if (mimeType.startsWith("image/")) {
    return <FileImage className="size-4 shrink-0 text-sky-500" aria-hidden="true" />;
  }
  if (mimeType.startsWith("video/")) {
    return <FileVideo className="size-4 shrink-0 text-violet-500" aria-hidden="true" />;
  }
  if (mimeType.startsWith("audio/")) {
    return <FileAudio className="size-4 shrink-0 text-teal-500" aria-hidden="true" />;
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
  const { user, accessToken, authReady, signingIn, signIn, authorizedFetch, logOut } = useAuth();
  const router = useRouter();

  const askAiAboutFile = (file: DriveFile) => {
    const typeLabel = getFileTypeLabel(file.mimeType) ?? file.mimeType;
    const details = [
      `File: ${file.name}`,
      `Type: ${typeLabel}`,
      file.size ? `Size: ${formatBytes(file.size)}` : null,
      file.modifiedTime ? `Modified: ${new Date(file.modifiedTime).toLocaleDateString()}` : null,
      file.webViewLink ? `Drive link: ${file.webViewLink}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    setPendingAiChatHandoff({
      prompt: `Help me work with this Google Drive file (outline key questions, a summary template, or next steps). You can also attach the full file with the Drive button if needed:\n\n${details}`,
      outputStyle: "docs",
      autoOpenDocs: true,
      sourceLabel: "Google Drive",
    });
    router.push("/tools/ai/chat");
  };

  const [files, setFiles] = React.useState<DriveFile[]>([]);
  const [nextPageToken, setNextPageToken] = React.useState<string | null>(null);
  const [about, setAbout] = React.useState<DriveAbout | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [filter, setFilter] = React.useState<DriveViewFilter>("all");
  const [fileType, setFileType] = React.useState<DriveFileTypeFilter>("all");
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
  const activeFileTypeMeta =
    FILE_TYPE_OPTIONS.find((option) => option.id === fileType) ?? FILE_TYPE_OPTIONS[0];

  const handleSelectFileType = (nextType: DriveFileTypeFilter) => {
    setFileType(nextType);
    if (nextType !== "all" && (filter === "folders" || filter === "docs")) {
      setFilter("all");
    }
  };

  const handleSelectView = (nextView: DriveViewFilter) => {
    setFilter(nextView);
    if (nextView === "all" || nextView === "folders" || nextView === "docs") {
      setFileType("all");
    }
  };

  const handleAuthFailure = React.useCallback((status: number) => status === 401, []);

  const fetchAbout = React.useCallback(async () => {
    try {
      const res = await authorizedFetch("/api/drive?action=about", {
        serviceLabel: "Google Drive",
      });
      if (handleAuthFailure(res.status)) return;
      if (!res.ok) return;
      const data = (await res.json()) as DriveAbout;
      setAbout(data);
    } catch {
      // Non-critical storage banner
    }
  }, [authorizedFetch, handleAuthFailure]);

  const fetchFiles = React.useCallback(
    async (
      token: string,
      opts?: {
        pageToken?: string;
        append?: boolean;
        folderId?: string;
        q?: string;
        filter?: DriveViewFilter;
        fileType?: DriveFileTypeFilter;
      },
    ) => {
      const append = Boolean(opts?.append);
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const nextFilter = opts?.filter ?? filter;
        const nextFileType = opts?.fileType ?? fileType;
        const params = new URLSearchParams({
          folderId: opts?.folderId ?? currentFolder.id,
          filter: nextFilter,
          pageSize: "30",
        });
        if (nextFileType !== "all") {
          params.set("fileType", nextFileType);
        }
        const qVal = opts?.q ?? activeSearch;
        if (qVal) params.set("q", qVal);
        if (opts?.pageToken) params.set("pageToken", opts.pageToken);

        const res = await authorizedFetch(`/api/drive?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          serviceLabel: "Google Drive",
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
    [currentFolder.id, filter, fileType, activeSearch, authorizedFetch, handleAuthFailure],
  );

  React.useEffect(() => {
    if (!accessToken) {
      setFiles([]);
      setAbout(null);
      setNextPageToken(null);
      return;
    }
    void fetchAbout();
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
      const res = await authorizedFetch(`/api/drive/download?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        serviceLabel: "Google Drive",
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
        const res = await authorizedFetch("/api/drive", {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ fileId: pendingAction.file.id, trashed: true }),
          serviceLabel: "Google Drive",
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
        const res = await authorizedFetch(
          `/api/drive?fileId=${encodeURIComponent(pendingAction.file.id)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${accessToken}` },
            serviceLabel: "Google Drive",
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
        const res = await authorizedFetch("/api/drive", {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ fileId: pendingAction.file.id, name: trimmed }),
          serviceLabel: "Google Drive",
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
        const res = await authorizedFetch("/api/drive", {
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
          serviceLabel: "Google Drive",
        });
        if (handleAuthFailure(res.status)) return;
        const data = (await res.json()) as { file?: DriveFile; error?: string };
        if (!res.ok) {
          toast.error("Create folder failed", data.error ?? "Request failed.");
          return;
        }
        if (data.file && fileType === "all" && filter !== "docs" && filter !== "starred") {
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
          const res = await authorizedFetch("/api/drive", {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
            body: formData,
            serviceLabel: "Google Drive",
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
          const visibleUploads = uploadedFiles.filter(
            (item) =>
              filter !== "folders" &&
              filter !== "starred" &&
              matchesFileType(item.mimeType, fileType),
          );
          if (visibleUploads.length > 0) {
            setFiles((prev) => [...visibleUploads, ...prev]);
          }
          void fetchAbout();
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
          {user ? "Sync Google Workspace" : "Connect Google Drive & Gmail"}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-[var(--text-muted)]">
          {user
            ? `You are signed in as ${user.email ?? "your Google account"}. Continue once to sync Drive, Gmail, Calendar, and Docs across all tabs.`
            : "Sign in with Google once to connect both Google Drive and Gmail—browse folders, upload or export files, and email processed files seamlessly."}
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3">
          <GoogleSignInButton
            onClick={() => void signIn({ withWorkspace: true })}
            loading={signingIn}
            label={user ? "Continue with Google" : "Sign in with Google"}
          />
          <p className="text-[12px] text-[var(--text-muted)]">
            One sign-in activates Google Drive, Gmail, Docs, and cloud sync across the app.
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
          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <span>Connected session</span>
            <span aria-hidden="true">·</span>
            <Link
              href="/gmail"
              className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-[var(--text-ink)] transition-colors hover:text-brand-500"
            >
              <Mail className="size-3.5 text-brand-500" aria-hidden="true" />
              Open Gmail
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

        {/* File Type & Scope Filters */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Filter by file type"
            className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-1"
          >
            <span className="px-2 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
              File type
            </span>
            {FILE_TYPE_OPTIONS.map((option) => {
              const active = fileType === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectFileType(option.id)}
                  className={cn(
                    "inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                    active
                      ? "bg-brand-500 text-white shadow-xs"
                      : "text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)]",
                  )}
                >
                  <FileTypeFilterIcon type={option.id} />
                  {option.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Filter by view"
            className="flex flex-wrap items-center gap-1.5"
          >
            {VIEW_TABS.map((tab) => {
              const active = filter === tab.id && (tab.id !== "all" || fileType === "all");
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectView(tab.id)}
                  className={cn(
                    "inline-flex min-h-[34px] items-center rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                    active
                      ? "bg-[var(--text-ink)] text-[var(--surface-bg)]"
                      : "border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Folder Breadcrumbs & Active Filter Summary */}
        {(!activeSearch && filter !== "starred") || fileType !== "all" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-line)] pt-2.5 text-xs">
            {!activeSearch && filter !== "starred" ? (
              <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1">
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
                          "rounded px-1.5 py-0.5 whitespace-nowrap transition-colors",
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
            ) : (
              <span className="text-[var(--text-muted)]">
                {activeSearch ? `Search results for "${activeSearch}"` : "Starred"}
              </span>
            )}

            <div className="flex items-center gap-2 text-[var(--text-muted)] tabular-nums">
              {!loading ? (
                <span>
                  {files.length} {files.length === 1 ? "item" : "items"}
                  {fileType !== "all" ? ` · ${activeFileTypeMeta.label}` : ""}
                </span>
              ) : null}
              {fileType !== "all" ? (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setFileType("all")}
                    className="font-medium text-brand-500 whitespace-nowrap hover:underline"
                  >
                    Clear type filter
                  </button>
                </>
              ) : null}
            </div>
          </div>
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
          <div className="px-4 py-16 text-center">
            <p className="text-sm font-medium text-[var(--text-ink)]">
              {fileType !== "all"
                ? `No ${activeFileTypeMeta.label} files found`
                : "No files found"}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {fileType !== "all"
                ? activeSearch
                  ? `No ${activeFileTypeMeta.pluralLabel} matched "${activeSearch}".`
                  : filter === "starred"
                    ? `No starred ${activeFileTypeMeta.pluralLabel} found.`
                    : `No ${activeFileTypeMeta.pluralLabel} inside ${currentFolder.name}.`
                : activeSearch
                  ? `No files matched "${activeSearch}".`
                  : "Upload a file or create a folder to get started."}
            </p>
            {fileType !== "all" ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setFileType("all")}
                >
                  Show all file types
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--surface-line)]">
            {files.map((file) => {
              const isFolder = file.mimeType === FOLDER_MIME;
              const typeLabel = getFileTypeLabel(file.mimeType);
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
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                        {typeLabel ? (
                          <>
                            <span>{typeLabel}</span>
                            {!isFolder ? <span aria-hidden="true">·</span> : null}
                          </>
                        ) : null}
                        {!isFolder ? <span>{formatBytes(file.size)}</span> : null}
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
                        onClick={() => askAiAboutFile(file)}
                        aria-label={`Ask AI about ${file.name}`}
                        title="Open in AI Chat"
                        className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-brand-500"
                      >
                        <Sparkles className="size-4" aria-hidden="true" />
                      </button>
                    ) : null}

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
