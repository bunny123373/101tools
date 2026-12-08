"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Cloud, LogIn, Mail, Send, Trash2, TriangleAlert } from "lucide-react";
import { TOOL_CATEGORIES } from "@/lib/validations/schemas";
import { CATEGORIES } from "@/lib/tools/categories";
import { SITE } from "@/lib/site";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/tools/states";
import { useFirebase } from "@/components/providers/FirebaseProvider";
import {
  createToolRequestInFirestore,
  deleteToolRequestInFirestore,
  listToolRequestsFromFirestore,
  updateToolRequestStatusInFirestore,
  type CloudRequestStatus,
  type CloudToolRequest,
} from "@/lib/firebase/db";
import { GmailSendDialog, type GmailSendDraft } from "@/components/gmail/GmailSendDialog";
import { toast } from "@/lib/utils/toast";

interface FieldErrors {
  [field: string]: string | undefined;
}

type Status = "idle" | "submitting" | "success" | "error";

const STATUS_EMAIL_NOTE: Record<CloudRequestStatus, string> = {
  pending: "We received your tool request and added it to our review queue.",
  planned: "Good news — your requested tool is now planned and on our upcoming build list.",
  completed: "Your requested tool is now live on Balu Tools! Give it a try and let us know what you think.",
  declined:
    "Thanks for suggesting this tool. After reviewing it against our browser-first guidelines, we won't be building it right now.",
};

export function RequestToolForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, authReady, isAdmin, signingIn, signIn } = useFirebase();

  const [toolName, setToolName] = React.useState(searchParams.get("tool") ?? "");
  const [category, setCategory] = React.useState<string>(searchParams.get("category") ?? "");
  const [description, setDescription] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [email, setEmail] = React.useState("");
  /** Honeypot. Hidden from humans, tempting to bots. */
  const [website, setWebsite] = React.useState("");

  const [status, setStatus] = React.useState<Status>("idle");
  const [message, setMessage] = React.useState<string>("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [savedRequests, setSavedRequests] = React.useState<CloudToolRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = React.useState(false);
  const [gmailDraft, setGmailDraft] = React.useState<GmailSendDraft | null>(null);
  const [emailedViaGmail, setEmailedViaGmail] = React.useState(false);

  const loadRequests = React.useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setSavedRequests([]);
      return;
    }
    setLoadingRequests(true);
    try {
      const items = await listToolRequestsFromFirestore(user, isAdmin);
      setSavedRequests(items);
    } catch {
      // Logged by handleFirestoreError.
    } finally {
      setLoadingRequests(false);
    }
  }, [authReady, user, isAdmin]);

  React.useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  React.useEffect(() => {
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user?.email, email]);

  const validateFields = (): boolean => {
    const fieldErrors: FieldErrors = {};
    if (toolName.trim().length < 2) {
      fieldErrors.toolName = "Please enter a tool name (at least 2 characters).";
    }
    if (!category) fieldErrors.category = "Please choose a category.";
    if (description.trim().length < 5) {
      fieldErrors.description = "Please describe what the tool should do (at least 5 characters).";
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      setStatus("error");
      setMessage("Please fix the highlighted fields before continuing.");
      return false;
    }
    setErrors({});
    setMessage("");
    return true;
  };

  const buildRequestEmailDraft = (): GmailSendDraft => {
    const categoryLabel =
      CATEGORIES.find((item) => item.slug === category)?.name ?? (category || "Other");
    const lines = [
      `Tool name: ${toolName.trim()}`,
      `Category: ${categoryLabel}`,
      "",
      "Description:",
      description.trim(),
    ];
    if (reason.trim()) {
      lines.push("", "Why it's needed:", reason.trim());
    }
    if (email.trim()) {
      lines.push("", `Reply email: ${email.trim()}`);
    }
    lines.push("", "— Sent via Balu Tools (Request a Tool)");

    return {
      to: SITE.contactEmail,
      subject: `[Balu Tools] Tool Request: ${toolName.trim()}`,
      body: lines.join("\n"),
      heading: "Email tool request via Gmail",
      description: `Review your request before sending it to ${SITE.contactEmail}.`,
    };
  };

  const openGmailForCurrentForm = () => {
    if (!validateFields()) return;
    setGmailDraft(buildRequestEmailDraft());
  };

  const openGmailForSavedRequest = (item: CloudToolRequest) => {
    if (isAdmin && item.email) {
      setGmailDraft({
        to: item.email,
        subject: `[Balu Tools] Update on your tool request: ${item.toolName}`,
        body: [
          "Hi,",
          "",
          STATUS_EMAIL_NOTE[item.status],
          "",
          `Requested tool: ${item.toolName}`,
          `Category: ${item.category}`,
          `Current status: ${item.status}`,
          "",
          "— Balu Tools",
        ].join("\n"),
        heading: "Send status update via Gmail",
        description: `Notify ${item.email} about "${item.toolName}" (${item.status}).`,
      });
      return;
    }

    setGmailDraft({
      to: SITE.contactEmail,
      subject: `[Balu Tools] Follow-up on tool request: ${item.toolName}`,
      body: [
        `Following up on my saved tool request: ${item.toolName} (${item.category}, currently ${item.status}).`,
        "",
        "Original description:",
        item.description,
        "",
        "Additional details:",
        "",
      ].join("\n"),
      heading: "Follow up via Gmail",
      description: `Email ${SITE.contactEmail} about your saved request.`,
    });
  };

  const handleStatusChange = async (requestId: string, nextStatus: CloudRequestStatus) => {
    try {
      await updateToolRequestStatusInFirestore(requestId, nextStatus);
      setSavedRequests((prev) =>
        prev.map((item) => (item.id === requestId ? { ...item, status: nextStatus } : item)),
      );
      toast.success("Status updated", `Marked request as ${nextStatus}.`);
    } catch {
      toast.error("Update failed", "Could not update request status.");
    }
  };

  const handleDeleteRequest = async (requestId: string) => {
    try {
      await deleteToolRequestInFirestore(requestId);
      setSavedRequests((prev) => prev.filter((item) => item.id !== requestId));
      toast.info("Request deleted", "Removed from Firestore.");
    } catch {
      toast.error("Delete failed", "Could not delete this request.");
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (status === "submitting") return;
    if (website.trim().length > 0) return;
    if (!validateFields()) return;

    setStatus("submitting");
    setMessage("");
    setErrors({});

    try {
      if (user && user.emailVerified) {
        await createToolRequestInFirestore(user, {
          toolName,
          category,
          description,
          reason,
          email,
        });
        setStatus("success");
        toast.success("Saved to database", "Your tool request is stored in Firestore.");
        void loadRequests();
        return;
      }

      const response = await fetch("/api/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ toolName, category, description, reason, email, website }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        error?: { message: string; fields?: FieldErrors };
      };

      if (!response.ok || !payload.ok) {
        setStatus("error");
        if (payload.error?.fields) setErrors(payload.error.fields);
        setMessage(payload.error?.message ?? "We couldn't submit that. Please try again.");
        return;
      }

      setStatus("success");
      router.refresh();
    } catch {
      setStatus("error");
      setMessage("We couldn't save that right now. Check your connection and try again.");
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
        <h2 className="mt-4 text-base font-semibold text-[var(--text-ink)]">Request submitted</h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-[var(--text-muted)]">
          {user
            ? "Saved permanently in Firebase Firestore. We read every request, and a good number of the tools on this site started as one."
            : "Thanks — that's in the queue. Sign in with Google to store future requests permanently in the database."}
        </p>
        {emailedViaGmail ? (
          <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Also emailed to {SITE.contactEmail} via Gmail.
          </p>
        ) : null}
        <div className="mt-5 flex flex-col items-stretch justify-center gap-2 sm:flex-row sm:flex-wrap">
          <Button variant="primary" size="sm" href="/tools">
            Browse all tools
          </Button>
          {!emailedViaGmail ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setGmailDraft(buildRequestEmailDraft())}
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
              setToolName("");
              setDescription("");
              setReason("");
              setStatus("idle");
              setEmailedViaGmail(false);
            }}
          >
            Submit another
          </Button>
        </div>
      </div>
    ) : (
      <div className="flex flex-col gap-6">
        {authReady && !user ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Cloud className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              Sign in with Google to save your request permanently in Firestore and track its status.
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
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-brand-500/30 bg-brand-500/[0.06] px-3.5 py-3">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-500" />
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">{message}</p>
          </div>
        ) : null}

        <Field label="Tool name" error={errors.toolName} hint="What you'd call it.">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              value={toolName}
              onChange={(event) => setToolName(event.target.value)}
              placeholder="e.g. HEIC to JPG converter"
              maxLength={120}
              required
              invalid={invalid}
              aria-describedby={describedBy}
              disabled={status === "submitting"}
            />
          )}
        </Field>

        <Field label="Category" error={errors.category}>
          {({ id, describedBy, invalid }) => (
            <Select
              id={id}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              invalid={invalid}
              aria-describedby={describedBy}
              disabled={status === "submitting"}
              required
            >
              <option value="">Choose a category…</option>
              {CATEGORIES.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
              {TOOL_CATEGORIES.filter((slug) => slug === "other").map((slug) => (
                <option key={slug} value={slug}>
                  Something else
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field
          label="Description"
          error={errors.description}
          hint="What it should do, and what a good result looks like."
        >
          {({ id, describedBy, invalid }) => (
            <Textarea
              id={id}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="I want to convert HEIC photos from my phone into JPGs so I can upload them to a job board that only accepts JPG."
              rows={5}
              maxLength={2000}
              required
              invalid={invalid}
              aria-describedby={describedBy}
              disabled={status === "submitting"}
            />
          )}
        </Field>

        <Field
          label="Why do you need it?"
          hint="Optional, but context genuinely helps us prioritise."
          error={errors.reason}
        >
          {({ id, describedBy, invalid }) => (
            <Textarea
              id={id}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="I take photos on iPhone and have to convert every single one before applying for jobs. It's a five-minute job every time."
              rows={3}
              maxLength={2000}
              invalid={invalid}
              aria-describedby={describedBy}
              disabled={status === "submitting"}
            />
          )}
        </Field>

        <Field
          label="Email"
          hint="Optional. Only used to follow up if we have a question."
          error={errors.email}
        >
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={254}
              invalid={invalid}
              aria-describedby={describedBy}
              disabled={status === "submitting"}
            />
          )}
        </Field>

        {/* Honeypot: visually and programmatically hidden from real users. */}
        <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="request-website">Leave this field empty</label>
          <input
            id="request-website"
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
            Save to our queue or email directly from your Gmail (always confirmed first).
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button
              type="button"
              variant="secondary"
              disabled={status === "submitting"}
              onClick={openGmailForCurrentForm}
            >
              <Mail className="size-4" aria-hidden="true" />
              Send via Gmail
            </Button>
            <Button type="submit" variant="primary" loading={status === "submitting"}>
              <Send className="size-4" aria-hidden="true" />
              Submit request
            </Button>
          </div>
        </div>
      </form>

      {authReady && user && user.emailVerified ? (
        <section className="border-t border-[var(--surface-line)] pt-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {isAdmin ? "All saved requests" : "Your saved requests"}
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              {loadingRequests ? "Loading…" : `${savedRequests.length} saved`}
            </span>
          </div>

          {loadingRequests && savedRequests.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--text-muted)]">Loading saved requests…</p>
          ) : savedRequests.length === 0 ? (
            <p className="mt-3 text-[13px] text-[var(--text-muted)]">
              Requests you submit while signed in will appear here.
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-3">
              {savedRequests.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--text-ink)]">{item.toolName}</p>
                      <p className="mt-0.5 text-xs capitalize text-[var(--text-muted)]">
                        {item.category}
                        {item.email ? ` · ${item.email}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isAdmin ? (
                        <select
                          aria-label={`Status for ${item.toolName}`}
                          value={item.status}
                          onChange={(event) =>
                            void handleStatusChange(
                              item.id,
                              event.target.value as CloudRequestStatus,
                            )
                          }
                          className="h-9 rounded-md border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-2 text-xs text-[var(--text-ink)] sm:h-8"
                        >
                          <option value="pending">Pending</option>
                          <option value="planned">Planned</option>
                          <option value="completed">Completed</option>
                          <option value="declined">Declined</option>
                        </select>
                      ) : (
                        <span className="rounded-md border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-2 py-1 text-xs capitalize text-[var(--text-muted)]">
                          {item.status}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => openGmailForSavedRequest(item)}
                        aria-label={
                          isAdmin && item.email
                            ? `Notify ${item.email} via Gmail about ${item.toolName}`
                            : `Follow up via Gmail about ${item.toolName}`
                        }
                        title={
                          isAdmin && item.email
                            ? "Notify requester via Gmail"
                            : "Follow up via Gmail"
                        }
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card)] hover:text-brand-500 sm:size-8"
                      >
                        <Mail className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRequest(item.id)}
                        aria-label={`Delete ${item.toolName}`}
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card)] hover:text-brand-500 sm:size-8"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-muted)]">
                    {item.description}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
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
          if (gmailDraft?.heading === "Email tool request via Gmail") {
            setEmailedViaGmail(true);
            if (status !== "success") {
              setStatus("success");
            }
          }
        }}
      />
    </>
  );
}

/**
 * Shown when a request would not reach anyone.
 *
 * `persistent` means the store is durable; `mailed` means a human is emailed.
 * The warning is only worth showing when BOTH are missing — with mail
 * configured the request arrives by email even though the in-memory copy is
 * still ephemeral, and telling a visitor "this will be lost" when it is not
 * would be worse than saying nothing.
 */
export function StorageWarning({ persistent, mailed }: { persistent: boolean; mailed: boolean }) {
  if (persistent || mailed) return null;
  return (
    <Notice tone="warning" title="Requests are not being delivered yet.">
      This deployment has neither a database nor mail configured, so requests are validated and
      accepted but then held in memory — they are lost when the server restarts. The form works;
      nothing durable is behind it yet. Email{" "}
      {/* Read from SITE rather than written out: a hardcoded address here
          silently drifts from the one the rest of the site uses, and this one
          had already done exactly that. */}
      <a href={`mailto:${SITE.contactEmail}`} className="underline underline-offset-2">
        {SITE.contactEmail}
      </a>{" "}
      instead if your request matters.
    </Notice>
  );
}
