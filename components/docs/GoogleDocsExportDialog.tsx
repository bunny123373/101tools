"use client";

import * as React from "react";
import { CheckCircle2, ExternalLink, FileText, Loader2, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { toast } from "@/lib/utils/toast";

interface GoogleDocsExportDialogProps {
  open: boolean;
  onClose: () => void;
  defaultTitle: string;
  content: string;
}

export function GoogleDocsExportDialog({
  open,
  onClose,
  defaultTitle,
  content,
}: GoogleDocsExportDialogProps) {
  const { user, accessToken, signingIn, signIn, authorizedFetch } = useAuth();
  const [title, setTitle] = React.useState(defaultTitle);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [createdDoc, setCreatedDoc] = React.useState<{ title: string; url: string } | null>(null);

  React.useEffect(() => {
    if (open) {
      setTitle(defaultTitle);
      setError(null);
      setCreatedDoc(null);
    }
  }, [open, defaultTitle]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;

  const handleConfirmCreate = async () => {
    const cleanTitle = title.trim() || "AI Document";
    if (!accessToken || saving) return;

    setSaving(true);
    setError(null);
    try {
      const res = await authorizedFetch("/api/docs/export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: cleanTitle,
          content,
        }),
        invalidateOnForbidden: true,
        serviceLabel: "Google Docs",
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        title?: string;
        url?: string;
        error?: string;
      } | null;

      if (res.status === 401 || res.status === 403) {
        setError(
          data?.error ??
            "Google Docs permission expired or missing. Please sign in with Google again.",
        );
        return;
      }

      if (!res.ok || !data?.ok || !data.url) {
        setError(data?.error ?? "Could not create the Google Doc. Please try again.");
        return;
      }

      setCreatedDoc({ title: data.title ?? cleanTitle, url: data.url });
      toast.success("Saved to Google Docs", `"${data.title ?? cleanTitle}" is ready in your Drive.`);
    } catch {
      setError("Network error while exporting to Google Docs. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="docs-export-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-500">
              <FileText className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="docs-export-title"
                className="text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Save to Google Docs
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                {wordCount.toLocaleString()} words · Formatted headings, lists &amp; prose
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {createdDoc ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden="true" />
              <div className="min-w-0 text-[13px] leading-relaxed">
                <p className="font-medium text-[var(--text-ink)]">Google Doc created</p>
                <p className="mt-0.5 truncate text-[var(--text-muted)]">{createdDoc.title}</p>
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] sm:h-10"
              >
                Done
              </button>
              <a
                href={createdDoc.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white transition-colors hover:bg-brand-600 sm:h-10"
              >
                <span>Open in Google Docs</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : !accessToken ? (
          <div className="mt-5 space-y-4 text-center">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {user
                ? `Continue with Google (${user.email ?? "your account"}) to grant Google Docs access for this session.`
                : "Sign in with Google to create and open formatted documents directly in your Google Drive."}
            </p>
            {error ? (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}
            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={() => void signIn({ withWorkspace: true })}
                loading={signingIn}
                label={user ? "Continue with Google" : "Sign in with Google"}
              />
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              Confirm creating a new formatted Google Doc in{" "}
              <span className="font-medium text-[var(--text-ink)]">
                {user?.email ?? "your Google Drive"}
              </span>
              .
            </p>

            <div>
              <label
                htmlFor="docs-export-name"
                className="block text-[12px] font-medium text-[var(--text-ink)]"
              >
                Document title
              </label>
              <input
                id="docs-export-name"
                type="text"
                value={title}
                maxLength={200}
                disabled={saving}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="AI Document"
                className="mt-1.5 h-11 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3.5 text-base text-[var(--text-ink)] outline-none transition-colors focus:border-[var(--text-muted)] sm:h-10 sm:text-sm"
              />
            </div>

            {error ? (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)] disabled:opacity-40 sm:h-10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !title.trim()}
                onClick={() => void handleConfirmCreate()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-40 sm:h-10"
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Creating Doc…</span>
                  </>
                ) : (
                  <span>Create Google Doc</span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
