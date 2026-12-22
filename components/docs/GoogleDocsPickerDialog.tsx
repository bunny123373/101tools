"use client";

import * as React from "react";
import { FileText, Loader2, Search, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";

interface GoogleDocItem {
  id: string;
  name: string;
  modifiedTime: string | null;
}

interface GoogleDocsPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelectDoc: (doc: { name: string; text: string }) => void;
}

export function GoogleDocsPickerDialog({
  open,
  onClose,
  onSelectDoc,
}: GoogleDocsPickerDialogProps) {
  const { user, accessToken, signingIn, signIn, authorizedFetch } = useAuth();
  const [query, setQuery] = React.useState("");
  const [docs, setDocs] = React.useState<GoogleDocItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [readingId, setReadingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadDocs = React.useCallback(
    async (searchText: string) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const url = searchText.trim()
          ? `/api/docs/list?q=${encodeURIComponent(searchText.trim())}`
          : "/api/docs/list";
        const res = await authorizedFetch(url, {
          cache: "no-store",
          invalidateOnForbidden: true,
          serviceLabel: "Google Docs",
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          docs?: GoogleDocItem[];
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
          setError(data?.error ?? "Could not load your Google Docs.");
          return;
        }
        setDocs(data.docs ?? []);
      } catch {
        setError("Network error while loading Google Docs.");
      } finally {
        setLoading(false);
      }
    },
    [accessToken, authorizedFetch],
  );

  React.useEffect(() => {
    if (!open || !accessToken) return;
    const timer = setTimeout(() => {
      void loadDocs(query);
    }, query ? 260 : 0);
    return () => clearTimeout(timer);
  }, [open, accessToken, query, loadDocs]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !readingId) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, readingId, onClose]);

  if (!open) return null;

  const handleAttach = async (doc: GoogleDocItem) => {
    if (!accessToken || readingId) return;
    setReadingId(doc.id);
    setError(null);
    try {
      const res = await authorizedFetch(`/api/docs/read?documentId=${encodeURIComponent(doc.id)}`, {
        cache: "no-store",
        invalidateOnForbidden: true,
        serviceLabel: "Google Docs",
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        title?: string;
        text?: string;
        error?: string;
      } | null;

      if (res.status === 401 || res.status === 403) {
        setError(
          data?.error ??
            "Google Docs permission expired or missing. Please sign in with Google again.",
        );
        return;
      }
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? "Could not read that Google Doc.");
        return;
      }
      const text = (data.text ?? "").trim();
      if (!text) {
        setError("That Google Doc is empty.");
        return;
      }
      onSelectDoc({ name: `${data.title ?? doc.name}.gdoc`, text });
      onClose();
    } catch {
      setError("Network error while reading that Google Doc.");
    } finally {
      setReadingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="docs-picker-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !readingId) onClose();
      }}
    >
      <div className="flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
              <FileText className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="docs-picker-title"
                className="text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Attach from Google Docs
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Pick a document to analyze, summarize, or rewrite in AI Chat
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(readingId)}
            onClick={onClose}
            aria-label="Close Google Docs picker"
            className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {!accessToken ? (
          <div className="space-y-4 p-6 text-center">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {user
                ? `Continue with Google (${user.email ?? "your account"}) to browse and attach your Google Docs.`
                : "Sign in with Google to attach documents directly from your Google Drive."}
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
            <div className="border-b border-[var(--surface-line)] px-4 py-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search your Google Docs…"
                  className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] pr-3 pl-9 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>
            </div>

            {error ? (
              <p className="mx-4 mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}

            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-[var(--text-muted)]">
                  <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
                  <span>Loading your Google Docs…</span>
                </div>
              ) : docs.length === 0 ? (
                <p className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                  {query ? "No Google Docs match that search." : "No Google Docs found in your Drive."}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--surface-line)]/60">
                  {docs.map((doc) => {
                    const isReading = readingId === doc.id;
                    const formattedDate = doc.modifiedTime
                      ? new Intl.DateTimeFormat(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        }).format(new Date(doc.modifiedTime))
                      : null;
                    return (
                      <li key={doc.id}>
                        <button
                          type="button"
                          disabled={Boolean(readingId)}
                          onClick={() => void handleAttach(doc)}
                          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-card-2)] disabled:opacity-50"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-medium text-[var(--text-ink)]">
                              {doc.name}
                            </p>
                            {formattedDate ? (
                              <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                                Google Doc · Updated {formattedDate}
                              </p>
                            ) : null}
                          </div>
                          {isReading ? (
                            <Loader2
                              className="size-4 shrink-0 animate-spin text-brand-500"
                              aria-hidden="true"
                            />
                          ) : (
                            <span className="shrink-0 text-[12px] font-medium text-brand-500">
                              Attach
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
