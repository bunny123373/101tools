"use client";

import * as React from "react";
import { CheckCircle2, Cloud, LogIn, Mail, Paperclip, Send, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SITE } from "@/lib/site";
import { toast } from "@/lib/utils/toast";
import { useFirebase } from "@/components/providers/FirebaseProvider";
import { createContactMessageInFirestore } from "@/lib/firebase/db";
import { GmailSendDialog, type GmailSendDraft } from "@/components/gmail/GmailSendDialog";

interface FieldErrors {
  [field: string]: string | undefined;
}

type Status = "idle" | "submitting" | "success" | "error";

export function ContactForm() {
  const { user, authReady, signingIn, signIn } = useFirebase();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [context, setContext] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [attachments, setAttachments] = React.useState<File[]>([]);

  const [status, setStatus] = React.useState<Status>("idle");
  const [errorMessage, setErrorMessage] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [ephemeral, setEphemeral] = React.useState(false);
  const [gmailDraft, setGmailDraft] = React.useState<GmailSendDraft | null>(null);
  const [emailedViaGmail, setEmailedViaGmail] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (user?.displayName && !name) setName(user.displayName);
    if (user?.email && !email) setEmail(user.email);
  }, [user?.displayName, user?.email, name, email]);

  const validateFields = (): boolean => {
    const fieldErrors: FieldErrors = {};
    if (name.trim().length < 1) fieldErrors.name = "Please enter your name.";
    if (email.trim().length < 3 || !email.includes("@")) {
      fieldErrors.email = "Please enter a valid email address.";
    }
    if (message.trim().length < 5) {
      fieldErrors.message = "Please enter a message (at least 5 characters).";
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      setStatus("error");
      setErrorMessage("Please fix the highlighted fields before sending.");
      return false;
    }
    setErrors({});
    setErrorMessage("");
    return true;
  };

  const buildContactEmailDraft = (): GmailSendDraft => {
    const lines = [
      `From: ${name.trim()} <${email.trim()}>`,
      ...(context.trim() ? [`Context: ${context.trim()}`] : []),
      "",
      "Message:",
      message.trim(),
      "",
      "— Sent via Balu Tools (Contact & Bug Report)",
    ];
    return {
      to: SITE.contactEmail,
      subject: `[Balu Tools] Contact from ${name.trim()}`,
      body: lines.join("\n"),
      files: attachments,
      heading: "Send message via Gmail",
      description: `Review your message and attachments before sending to ${SITE.contactEmail}.`,
    };
  };

  const openGmailForForm = () => {
    if (!validateFields()) return;
    setGmailDraft(buildContactEmailDraft());
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (status === "submitting") return;
    if (website.trim().length > 0) return;
    if (!validateFields()) return;

    setStatus("submitting");
    setErrors({});
    setErrorMessage("");

    try {
      if (user && user.emailVerified) {
        await createContactMessageInFirestore(user, { name, email, message, context });
        setEphemeral(false);
        setStatus("success");
        toast.success("Message saved", "Stored in Firebase Firestore.");
        return;
      }

      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, message, context, website }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        destination?: string;
        /** Where the message actually went, which may differ from the store. */
        mail?: "sent" | "not-configured" | "failed";
        error?: { message?: string; fields?: FieldErrors };
      };

      if (!response.ok || !payload.ok) {
        setStatus("error");
        if (payload.error?.fields) setErrors(payload.error.fields);
        setErrorMessage(payload.error?.message ?? "We couldn't send that. Please try again.");
        return;
      }

      if (payload.mail !== "sent" && payload.destination === "memory") {
        setEphemeral(true);
      }
      setStatus("success");
      toast.success("Message sent", "Thanks for getting in touch.");
    } catch {
      setStatus("error");
      setErrorMessage("We couldn't save your message right now. Check your connection and try again.");
    }
  };

  const content =
    status === "success" ? (
      <div className="rounded-[14px] border border-emerald-500/30 bg-emerald-500/[0.05] p-6 text-center">
        <span
          aria-hidden="true"
          className="mx-auto grid size-11 place-items-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
        >
          <CheckCircle2 className="size-5" />
        </span>
        <h2 className="mt-4 text-base font-semibold text-[var(--text-ink)]">Message sent</h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-[var(--text-muted)]">
          {ephemeral
            ? "You weren't signed in, so this message was held in memory rather than saved to Firestore. Sign in with Google next time to store it permanently."
            : "Saved permanently in Firebase Firestore. Thanks for getting in touch—we read everything and usually reply within a few days."}
        </p>
        {emailedViaGmail ? (
          <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Also emailed directly to {SITE.contactEmail} via Gmail.
          </p>
        ) : null}
        <div className="mt-5 flex flex-col items-stretch justify-center gap-2 sm:flex-row sm:flex-wrap">
          {!emailedViaGmail ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setGmailDraft(buildContactEmailDraft())}
            >
              <Mail className="size-3.5" aria-hidden="true" />
              Also email via Gmail
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setMessage("");
              setContext("");
              setAttachments([]);
              setStatus("idle");
              setEphemeral(false);
              setEmailedViaGmail(false);
            }}
          >
            Send another
          </Button>
        </div>
      </div>
    ) : (
      <div className="flex flex-col gap-5">
        {authReady && !user ? (
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <Cloud className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
              <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                Sign in with Google to save your message directly to Firebase Firestore, or send via
                Gmail with screenshots attached.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={signingIn}
              onClick={() => void signIn()}
              className="shrink-0"
            >
              <LogIn className="size-3.5" aria-hidden="true" />
              Sign in with Google
            </Button>
          </div>
        ) : null}

        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          {status === "error" ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-brand-500/30 bg-brand-500/[0.06] px-3.5 py-3"
            >
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-500" />
              <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">{errorMessage}</p>
            </div>
          ) : null}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Name" error={errors.name}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  maxLength={120}
                  required
                  invalid={invalid}
                  aria-describedby={describedBy}
                  disabled={status === "submitting"}
                />
              )}
            </Field>

            <Field label="Email" error={errors.email}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  maxLength={254}
                  required
                  invalid={invalid}
                  aria-describedby={describedBy}
                  disabled={status === "submitting"}
                />
              )}
            </Field>
          </div>

          <Field
            label="Message"
            error={errors.message}
            hint="Bug reports, feedback, or anything else on your mind."
          >
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                rows={6}
                maxLength={4000}
                required
                invalid={invalid}
                aria-describedby={describedBy}
                disabled={status === "submitting"}
              />
            )}
          </Field>

          <Field
            label="What were you doing?"
            hint="Optional. Very helpful for bug reports."
            error={errors.context}
          >
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                value={context}
                onChange={(event) => setContext(event.target.value)}
                placeholder="e.g. Compressing a 40 MB PNG on Firefox 141"
                maxLength={500}
                invalid={invalid}
                aria-describedby={describedBy}
                disabled={status === "submitting"}
              />
            )}
          </Field>

          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (picked.length > 0) {
                  setAttachments((prev) => [...prev, ...picked]);
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={status === "submitting"}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="size-3.5" aria-hidden="true" />
                Attach screenshot / file (Gmail)
              </Button>
              <span className="text-[12px] text-[var(--text-muted)]">
                Optional · included when sending via Gmail (up to 18 MB).
              </span>
            </div>
            {attachments.length > 0 ? (
              <ul className="space-y-1.5">
                {attachments.map((file, idx) => (
                  <li
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-1.5 text-xs"
                  >
                    <span className="truncate text-[var(--text-ink)]">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${file.name}`}
                      className="inline-flex size-7 items-center justify-center rounded text-[var(--text-muted)] hover:text-brand-500"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
            <label htmlFor="contact-website">Leave this field empty</label>
            <input
              id="contact-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-3 border-t border-[var(--surface-line)] pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
              Save to Firestore or send directly from your Gmail (always confirmed first).
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button
                type="button"
                variant="secondary"
                disabled={status === "submitting"}
                onClick={openGmailForForm}
              >
                <Mail className="size-4" aria-hidden="true" />
                Send via Gmail
              </Button>
              <Button type="submit" variant="primary" loading={status === "submitting"}>
                <Send className="size-4" aria-hidden="true" />
                Send Message
              </Button>
            </div>
          </div>
        </form>
      </div>
    );

  return (
    <>
      {content}
      <GmailSendDialog
        open={Boolean(gmailDraft)}
        draft={gmailDraft}
        onClose={() => setGmailDraft(null)}
        onSent={() => {
          setEmailedViaGmail(true);
          if (status !== "success") {
            setStatus("success");
            setEphemeral(false);
          }
        }}
      />
    </>
  );
}
