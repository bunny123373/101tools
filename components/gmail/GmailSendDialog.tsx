"use client";

import * as React from "react";
import { Mail, Paperclip, Send, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { useFirebase } from "@/components/providers/FirebaseProvider";
import { toast } from "@/lib/utils/toast";

export interface GmailSendDraft {
  to: string;
  subject: string;
  body: string;
  files?: File[];
  heading?: string;
  description?: string;
}

interface GmailSendDialogProps {
  open: boolean;
  draft: GmailSendDraft | null;
  onClose: () => void;
  onSent?: (sentTo: string) => void;
}

const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024;

function formatBytes(raw: number): string {
  if (!Number.isFinite(raw) || raw <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = raw;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function GmailSendDialog({ open, draft, onClose, onSent }: GmailSendDialogProps) {
  const { user, gmailAccessToken, signingIn, signIn, clearGmailAccessToken } = useFirebase();

  const [to, setTo] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open || !draft) return;
    setTo(draft.to);
    setSubject(draft.subject);
    setBody(draft.body);
    setFiles(draft.files ?? []);
    setError(null);
  }, [open, draft]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sending, onClose]);

  if (!open || !draft) return null;

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const exceedsLimit = totalBytes > MAX_ATTACHMENT_BYTES;
  const canSend =
    Boolean(gmailAccessToken) &&
    to.trim().includes("@") &&
    subject.trim().length > 0 &&
    body.trim().length > 0 &&
    !exceedsLimit &&
    !sending;

  const handleConfirmSend = async () => {
    if (!gmailAccessToken || !canSend) return;
    setSending(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("action", "send");
      formData.append("to", to.trim());
      formData.append("subject", subject.trim());
      formData.append("body", body);
      for (const file of files) {
        formData.append("files", file);
      }

      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { Authorization: `Bearer ${gmailAccessToken}` },
        body: formData,
      });

      if (res.status === 401 || res.status === 403) {
        clearGmailAccessToken();
        setError("Your Gmail session expired. Please reconnect with Google below and confirm again.");
        toast.info("Gmail session expired", "Reconnect with Google to finish sending.");
        return;
      }

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Gmail could not send this email. Please try again.");
        return;
      }

      toast.success("Sent via Gmail", `Delivered to ${to.trim()}.`);
      onSent?.(to.trim());
      onClose();
    } catch {
      setError("Network error while contacting Gmail. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-send-dialog-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-brand-500"
            >
              <Mail className="size-4" />
            </span>
            <div className="min-w-0">
              <h3
                id="gmail-send-dialog-title"
                className="truncate text-base font-semibold text-[var(--text-ink)]"
              >
                {draft.heading ?? "Confirm & send via Gmail"}
              </h3>
              <p className="truncate text-xs text-[var(--text-muted)]">
                {draft.description ?? "Review the email below before sending from your Gmail account."}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="Close Gmail confirmation dialog"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-9"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {!gmailAccessToken ? (
            <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 text-center">
              <p className="text-[13px] font-medium text-[var(--text-ink)]">
                Connect Gmail to send this email
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
                Grant temporary Gmail permission for this tab. Nothing is sent until you click
                &ldquo;Confirm &amp; send via Gmail&rdquo; below.
              </p>
              <div className="mt-3.5 flex justify-center">
                <GoogleSignInButton
                  onClick={() => void signIn({ withGmail: true })}
                  loading={signingIn}
                  label={user ? "Continue with Google" : "Sign in with Google"}
                />
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3 py-2 text-xs text-[var(--text-muted)]">
              Sending from{" "}
              <span className="font-medium text-[var(--text-ink)]">
                {user?.email ?? "your connected Gmail account"}
              </span>
              .
            </p>
          )}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-brand-500/30 bg-brand-500/[0.06] px-3.5 py-2.5"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">{error}</p>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="gmail-dialog-to"
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              To
            </label>
            <Input
              id="gmail-dialog-to"
              type="email"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              disabled={sending}
              className="text-base sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="gmail-dialog-subject"
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Subject
            </label>
            <Input
              id="gmail-dialog-subject"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              disabled={sending}
              className="text-base sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="gmail-dialog-body"
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Message
            </label>
            <Textarea
              id="gmail-dialog-body"
              rows={7}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={sending}
              className="resize-y text-base sm:text-sm"
            />
          </div>

          {files.length > 0 ? (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                <Paperclip className="size-3.5" aria-hidden="true" />
                Attachments ({files.length} · {formatBytes(totalBytes)})
              </p>
              {exceedsLimit ? (
                <p className="text-xs text-brand-500">
                  Total attachments exceed the 18 MB Gmail limit. Remove a file to continue.
                </p>
              ) : null}
              <ul className="space-y-1.5">
                {files.map((file, idx) => (
                  <li
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-1.5 text-xs"
                  >
                    <span className="truncate text-[var(--text-ink)]">
                      {file.name}{" "}
                      <span className="text-[var(--text-muted)]">({formatBytes(file.size)})</span>
                    </span>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${file.name}`}
                      className="inline-flex size-7 items-center justify-center rounded text-[var(--text-muted)] hover:text-brand-500"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--surface-line)] px-4 py-3 sm:px-5">
          <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={sending}
            disabled={!canSend}
            onClick={() => void handleConfirmSend()}
          >
            <Send className="size-3.5" aria-hidden="true" />
            Confirm &amp; send via Gmail
          </Button>
        </div>
      </div>
    </div>
  );
}
