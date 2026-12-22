"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarPlus, CheckCircle2, ExternalLink, Loader2, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { toast } from "@/lib/utils/toast";

interface CalendarQuickEventDialogProps {
  open: boolean;
  onClose: () => void;
  defaultTitle: string;
  defaultDescription: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalDateTimeValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function getNextHourSlot(): { start: string; end: string } {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    start: toLocalDateTimeValue(start),
    end: toLocalDateTimeValue(end),
  };
}

function cleanNotesFromMarkdown(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim()
    .slice(0, 3200);
}

export function CalendarQuickEventDialog({
  open,
  onClose,
  defaultTitle,
  defaultDescription,
}: CalendarQuickEventDialogProps) {
  const { user, accessToken, signingIn, signIn, authorizedFetch } = useAuth();
  const [title, setTitle] = React.useState(defaultTitle);
  const [startDateTime, setStartDateTime] = React.useState("");
  const [endDateTime, setEndDateTime] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [createdEvent, setCreatedEvent] = React.useState<{
    summary: string;
    htmlLink: string;
  } | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const slot = getNextHourSlot();
    setTitle(defaultTitle.slice(0, 180));
    setStartDateTime(slot.start);
    setEndDateTime(slot.end);
    setLocation("");
    setDescription(cleanNotesFromMarkdown(defaultDescription));
    setError(null);
    setCreatedEvent(null);
  }, [open, defaultTitle, defaultDescription]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleConfirmCreate = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Please enter an event title.");
      return;
    }
    const startMs = Date.parse(startDateTime);
    const endMs = Date.parse(endDateTime);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      setError("End time must be after the start time.");
      return;
    }
    if (!accessToken || saving) return;

    setSaving(true);
    setError(null);
    try {
      let timeZone = "UTC";
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      } catch {
        timeZone = "UTC";
      }

      const res = await authorizedFetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          calendarId: "primary",
          summary: cleanTitle,
          start: new Date(startMs).toISOString(),
          end: new Date(endMs).toISOString(),
          allDay: false,
          timeZone,
          location: location.trim(),
          description: description.trim(),
        }),
        invalidateOnForbidden: true,
        serviceLabel: "Google Calendar",
      });
      const data = (await res.json().catch(() => null)) as {
        event?: { summary?: string; htmlLink?: string };
        error?: string;
      } | null;

      if (res.status === 401 || res.status === 403) {
        setError(
          data?.error ??
            "Google Calendar permission expired or missing. Please sign in with Google again.",
        );
        return;
      }
      if (!res.ok || !data?.event) {
        setError(data?.error ?? "Could not create that calendar event. Please try again.");
        return;
      }

      const createdTitle = data.event.summary ?? cleanTitle;
      setCreatedEvent({
        summary: createdTitle,
        htmlLink: data.event.htmlLink ?? "",
      });
      toast.success("Added to Google Calendar", `"${createdTitle}" is scheduled on your calendar.`);
    } catch {
      setError("Network error while creating the calendar event.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-quick-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--surface-line)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-500">
              <CalendarPlus className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="calendar-quick-title"
                className="text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Add to Google Calendar
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Review before adding to your primary calendar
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

        <div className="overflow-y-auto p-5">
          {createdEvent ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                <div className="min-w-0 text-[13px] leading-relaxed">
                  <p className="font-medium text-[var(--text-ink)]">Event added to Google Calendar</p>
                  <p className="mt-0.5 truncate text-[var(--text-muted)]">{createdEvent.summary}</p>
                </div>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] sm:h-10"
                >
                  Done
                </button>
                <Link
                  href="/calendar"
                  onClick={onClose}
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:border-[var(--surface-line-strong)] sm:h-10"
                >
                  View in Balu Calendar
                </Link>
                {createdEvent.htmlLink ? (
                  <a
                    href={createdEvent.htmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 sm:h-10"
                  >
                    <span>Open Google Calendar</span>
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          ) : !accessToken ? (
            <div className="space-y-4 text-center">
              <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                {user
                  ? `Continue with Google (${user.email ?? "your account"}) to grant Google Calendar access for this session.`
                  : "Sign in with Google to schedule events directly from AI Chat replies."}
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
            <div className="space-y-3.5">
              <p className="text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                Confirm creating this event in{" "}
                <span className="font-medium text-[var(--text-ink)]">
                  {user?.email ?? "your Google Calendar"}
                </span>
                .
              </p>

              <div>
                <label
                  htmlFor="quick-cal-title"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  Event title
                </label>
                <input
                  id="quick-cal-title"
                  type="text"
                  value={title}
                  maxLength={200}
                  disabled={saving}
                  onChange={(event) => setTitle(event.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="quick-cal-start"
                    className="block text-[12px] font-medium text-[var(--text-ink)]"
                  >
                    Starts
                  </label>
                  <input
                    id="quick-cal-start"
                    type="datetime-local"
                    value={startDateTime}
                    disabled={saving}
                    onChange={(event) => {
                      const next = event.target.value;
                      setStartDateTime(next);
                      const startMs = Date.parse(next);
                      const endMs = Date.parse(endDateTime);
                      if (Number.isFinite(startMs) && (!Number.isFinite(endMs) || endMs <= startMs)) {
                        setEndDateTime(toLocalDateTimeValue(new Date(startMs + 60 * 60 * 1000)));
                      }
                    }}
                    className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="quick-cal-end"
                    className="block text-[12px] font-medium text-[var(--text-ink)]"
                  >
                    Ends
                  </label>
                  <input
                    id="quick-cal-end"
                    type="datetime-local"
                    value={endDateTime}
                    disabled={saving}
                    onChange={(event) => setEndDateTime(event.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="quick-cal-location"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  Location (optional)
                </label>
                <input
                  id="quick-cal-location"
                  type="text"
                  value={location}
                  maxLength={300}
                  disabled={saving}
                  onChange={(event) => setLocation(event.target.value)}
                  placeholder="Room, address, or meeting link"
                  className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="quick-cal-notes"
                  className="block text-[12px] font-medium text-[var(--text-ink)]"
                >
                  Event notes
                </label>
                <textarea
                  id="quick-cal-notes"
                  rows={3}
                  value={description}
                  maxLength={4000}
                  disabled={saving}
                  onChange={(event) => setDescription(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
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
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] disabled:opacity-40 sm:h-10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || !title.trim()}
                  onClick={() => void handleConfirmCreate()}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 disabled:opacity-40 sm:h-10"
                >
                  {saving ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      <span>Creating…</span>
                    </>
                  ) : (
                    <span>Create calendar event</span>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
