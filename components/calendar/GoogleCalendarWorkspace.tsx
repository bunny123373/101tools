"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { cn } from "@/lib/utils/cn";
import { setPendingAiChatHandoff } from "@/lib/ai/chat-handoff";
import { toast } from "@/lib/utils/toast";

export interface CalendarListItem {
  id: string;
  summary: string;
  primary: boolean;
  backgroundColor: string;
  accessRole: string;
  timeZone: string;
}

export interface CalendarAttendee {
  email: string;
  displayName: string;
  responseStatus: string;
  self: boolean;
}

export interface CalendarEventItem {
  id: string;
  status: string;
  summary: string;
  description: string;
  location: string;
  start: string;
  end: string;
  timeZone: string;
  allDay: boolean;
  htmlLink: string;
  meetLink: string;
  attendees: CalendarAttendee[];
}

type RangeFilter = "today" | "week" | "month" | "upcoming";

const RANGE_TABS: { id: RangeFilter; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "7 Days" },
  { id: "month", label: "30 Days" },
  { id: "upcoming", label: "Upcoming" },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function toLocalDateValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function toLocalDateTimeValue(d: Date): string {
  return `${toLocalDateValue(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function shiftIsoDate(isoDate: string, days: number): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDate;
  const d = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getDefaultTimedWindow(): { start: string; end: string; date: string } {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    start: toLocalDateTimeValue(start),
    end: toLocalDateTimeValue(end),
    date: toLocalDateValue(start),
  };
}

function parseEventDayKey(event: CalendarEventItem): string {
  if (event.allDay) return event.start.slice(0, 10);
  const d = new Date(event.start);
  if (Number.isNaN(d.getTime())) return "unknown";
  return toLocalDateValue(d);
}

function formatDayHeader(dayKey: string): { primary: string; badge: string | null } {
  if (dayKey === "unknown") return { primary: "Scheduled", badge: null };
  const parts = dayKey.split("-").map(Number);
  if (parts.length !== 3) return { primary: dayKey, badge: null };
  const date = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  const todayKey = toLocalDateValue(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = toLocalDateValue(tomorrow);

  const formatted = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);

  if (dayKey === todayKey) return { primary: formatted, badge: "Today" };
  if (dayKey === tomorrowKey) return { primary: formatted, badge: "Tomorrow" };
  return { primary: formatted, badge: null };
}

function formatEventTimeLabel(event: CalendarEventItem): string {
  if (event.allDay) {
    const startDate = event.start.slice(0, 10);
    const inclusiveEnd = event.end ? shiftIsoDate(event.end.slice(0, 10), -1) : startDate;
    if (inclusiveEnd > startDate) {
      return `All day (${startDate} → ${inclusiveEnd})`;
    }
    return "All day";
  }

  const start = new Date(event.start);
  const end = new Date(event.end);
  if (Number.isNaN(start.getTime())) return "";
  const timeFmt = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (Number.isNaN(end.getTime())) {
    return timeFmt.format(start);
  }
  return `${timeFmt.format(start)} – ${timeFmt.format(end)}`;
}

function formatReviewWindow(form: EventFormState): string {
  if (form.allDay) {
    if (form.endDate && form.endDate > form.startDate) {
      return `All day · ${form.startDate} to ${form.endDate}`;
    }
    return `All day · ${form.startDate}`;
  }
  const start = new Date(form.startDateTime);
  const end = new Date(form.endDateTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${form.startDateTime} – ${form.endDateTime}`;
  }
  const dateFmt = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const timeFmt = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const sameDay = toLocalDateValue(start) === toLocalDateValue(end);
  return sameDay
    ? `${dateFmt.format(start)} – ${timeFmt.format(end)}`
    : `${dateFmt.format(start)} → ${dateFmt.format(end)}`;
}

interface EventFormState {
  mode: "create" | "edit";
  eventId?: string;
  summary: string;
  allDay: boolean;
  startDate: string;
  endDate: string;
  startDateTime: string;
  endDateTime: string;
  location: string;
  attendeesText: string;
  description: string;
}

function buildEmptyForm(): EventFormState {
  const defaults = getDefaultTimedWindow();
  return {
    mode: "create",
    summary: "",
    allDay: false,
    startDate: defaults.date,
    endDate: defaults.date,
    startDateTime: defaults.start,
    endDateTime: defaults.end,
    location: "",
    attendeesText: "",
    description: "",
  };
}

function buildEditForm(event: CalendarEventItem): EventFormState {
  const defaults = getDefaultTimedWindow();
  let startDate = defaults.date;
  let endDate = defaults.date;
  let startDateTime = defaults.start;
  let endDateTime = defaults.end;

  if (event.allDay) {
    startDate = event.start.slice(0, 10) || defaults.date;
    const inclusiveEnd = event.end ? shiftIsoDate(event.end.slice(0, 10), -1) : startDate;
    endDate = inclusiveEnd >= startDate ? inclusiveEnd : startDate;
  } else {
    const start = new Date(event.start);
    const end = new Date(event.end);
    if (!Number.isNaN(start.getTime())) {
      startDate = toLocalDateValue(start);
      startDateTime = toLocalDateTimeValue(start);
    }
    if (!Number.isNaN(end.getTime())) {
      endDate = toLocalDateValue(end);
      endDateTime = toLocalDateTimeValue(end);
    }
  }

  return {
    mode: "edit",
    eventId: event.id,
    summary: event.summary === "(Untitled event)" ? "" : event.summary,
    allDay: event.allDay,
    startDate,
    endDate,
    startDateTime,
    endDateTime,
    location: event.location,
    attendeesText: event.attendees
      .filter((att) => !att.self)
      .map((att) => att.email)
      .join(", "),
    description: event.description,
  };
}

export function GoogleCalendarWorkspace() {
  const { user, accessToken, authReady, signingIn, signIn, authorizedFetch } = useAuth();
  const router = useRouter();

  const prepEventInAi = (event: CalendarEventItem) => {
    const attendeeNames = event.attendees
      .map((a) => (a.displayName ? `${a.displayName} <${a.email}>` : a.email))
      .slice(0, 12)
      .join(", ");
    const details = [
      `Meeting: ${event.summary || "Untitled event"}`,
      `When: ${event.allDay ? event.start.slice(0, 10) : `${new Date(event.start).toLocaleString()} – ${new Date(event.end).toLocaleTimeString()}`}`,
      event.location ? `Location: ${event.location}` : null,
      event.meetLink ? `Meet link: ${event.meetLink}` : null,
      attendeeNames ? `Attendees: ${attendeeNames}` : null,
      event.description ? `\nNotes / Description:\n${event.description.slice(0, 4000)}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    setPendingAiChatHandoff({
      prompt: `Prepare a crisp meeting brief and agenda with talking points, open questions, and a follow-up checklist for this event:\n\n${details}`,
      outputStyle: "docs",
      autoOpenDocs: true,
      sourceLabel: "Calendar",
    });
    router.push("/tools/ai/chat");
  };
  const [calendars, setCalendars] = React.useState<CalendarListItem[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = React.useState("primary");
  const [range, setRange] = React.useState<RangeFilter>("week");
  const [query, setQuery] = React.useState("");
  const [events, setEvents] = React.useState<CalendarEventItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [formModal, setFormModal] = React.useState<EventFormState | null>(null);
  const [formConfirming, setFormConfirming] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [deleteTarget, setDeleteTarget] = React.useState<CalendarEventItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const activeCalendar = React.useMemo(
    () =>
      calendars.find((cal) => cal.id === selectedCalendarId) ??
      calendars.find((cal) => cal.primary) ??
      null,
    [calendars, selectedCalendarId],
  );

  const canWriteCalendar =
    !activeCalendar ||
    activeCalendar.accessRole === "owner" ||
    activeCalendar.accessRole === "writer";

  const loadCalendars = React.useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await authorizedFetch("/api/calendar?action=calendars", {
        cache: "no-store",
        invalidateOnForbidden: true,
        serviceLabel: "Google Calendar",
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        calendars?: CalendarListItem[];
      } | null;
      if (Array.isArray(data?.calendars) && data.calendars.length > 0) {
        const sorted = [...data.calendars].sort((a, b) => Number(b.primary) - Number(a.primary));
        setCalendars(sorted);
      }
    } catch {
      // Non-fatal: primary calendar still works
    }
  }, [accessToken, authorizedFetch]);

  const loadEvents = React.useCallback(
    async (opts: { calendarId: string; activeRange: RangeFilter; searchText: string }) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          calendarId: opts.calendarId,
          range: opts.activeRange,
          maxResults: "50",
        });
        if (opts.searchText.trim()) {
          params.set("q", opts.searchText.trim());
        }
        const res = await authorizedFetch(`/api/calendar?${params.toString()}`, {
          cache: "no-store",
          invalidateOnForbidden: true,
          serviceLabel: "Google Calendar",
        });
        const data = (await res.json().catch(() => null)) as {
          events?: CalendarEventItem[];
          error?: string;
        } | null;

        if (res.status === 401 || res.status === 403) {
          setError(
            data?.error ??
              "Google Calendar access expired or was not granted yet. Click Continue with Google to sync.",
          );
          return;
        }
        if (!res.ok) {
          setError(data?.error ?? "Could not load your Google Calendar events.");
          return;
        }

        setEvents(Array.isArray(data?.events) ? data.events : []);
      } catch {
        setError("Network error while loading your Google Calendar.");
      } finally {
        setLoading(false);
      }
    },
    [accessToken, authorizedFetch],
  );

  React.useEffect(() => {
    if (!accessToken) return;
    void loadCalendars();
  }, [accessToken, loadCalendars]);

  React.useEffect(() => {
    if (!accessToken) return;
    const timer = setTimeout(() => {
      void loadEvents({
        calendarId: selectedCalendarId,
        activeRange: range,
        searchText: query,
      });
    }, query ? 260 : 0);
    return () => clearTimeout(timer);
  }, [accessToken, selectedCalendarId, range, query, loadEvents]);

  React.useEffect(() => {
    if (!formModal && !deleteTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !deleting) {
        if (formConfirming) setFormConfirming(false);
        else {
          setFormModal(null);
          setDeleteTarget(null);
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [formModal, formConfirming, deleteTarget, saving, deleting]);

  const groupedDays = React.useMemo(() => {
    const groups: { dayKey: string; items: CalendarEventItem[] }[] = [];
    const map = new Map<string, CalendarEventItem[]>();
    for (const item of events) {
      const key = parseEventDayKey(item);
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
        groups.push({ dayKey: key, items: list });
      }
      list.push(item);
    }
    return groups;
  }, [events]);

  const openCreateModal = () => {
    setFormModal(buildEmptyForm());
    setFormConfirming(false);
    setFormError(null);
  };

  const openEditModal = (event: CalendarEventItem) => {
    setFormModal(buildEditForm(event));
    setFormConfirming(false);
    setFormError(null);
  };

  const validateFormAndReview = () => {
    if (!formModal) return;
    setFormError(null);
    if (!formModal.summary.trim()) {
      setFormError("Please enter an event title.");
      return;
    }
    if (formModal.allDay) {
      if (!formModal.startDate || !formModal.endDate) {
        setFormError("Please choose start and end dates.");
        return;
      }
      if (formModal.endDate < formModal.startDate) {
        setFormError("End date must be on or after the start date.");
        return;
      }
    } else {
      const startMs = Date.parse(formModal.startDateTime);
      const endMs = Date.parse(formModal.endDateTime);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
        setFormError("Please select valid start and end times.");
        return;
      }
      if (endMs <= startMs) {
        setFormError("End time must be after the start time.");
        return;
      }
    }
    setFormConfirming(true);
  };

  const handleConfirmSaveEvent = async () => {
    if (!formModal || !accessToken || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const attendees = formModal.attendeesText
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const startValue = formModal.allDay
        ? formModal.startDate
        : new Date(formModal.startDateTime).toISOString();
      const endValue = formModal.allDay
        ? shiftIsoDate(formModal.endDate, 1)
        : new Date(formModal.endDateTime).toISOString();

      const payload = {
        calendarId: selectedCalendarId,
        ...(formModal.mode === "edit" && formModal.eventId ? { eventId: formModal.eventId } : {}),
        summary: formModal.summary.trim(),
        allDay: formModal.allDay,
        start: startValue,
        end: endValue,
        timeZone: activeCalendar?.timeZone || getLocalTimeZone(),
        location: formModal.location.trim(),
        description: formModal.description.trim(),
        attendees,
      };

      const res = await authorizedFetch("/api/calendar", {
        method: formModal.mode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        invalidateOnForbidden: true,
        serviceLabel: "Google Calendar",
      });
      const data = (await res.json().catch(() => null)) as {
        event?: CalendarEventItem;
        error?: string;
      } | null;

      if (!res.ok) {
        setFormError(data?.error ?? "Could not save this event to Google Calendar.");
        setFormConfirming(false);
        return;
      }

      toast.success(
        formModal.mode === "edit" ? "Event updated" : "Event created",
        `"${formModal.summary.trim()}" is saved in Google Calendar.`,
      );
      setFormModal(null);
      setFormConfirming(false);
      await loadEvents({
        calendarId: selectedCalendarId,
        activeRange: range,
        searchText: query,
      });
    } catch {
      setFormError("Network error while saving the event.");
      setFormConfirming(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteEvent = async () => {
    if (!deleteTarget || !accessToken || deleting) return;
    setDeleting(true);
    try {
      const params = new URLSearchParams({
        calendarId: selectedCalendarId,
        eventId: deleteTarget.id,
      });
      const res = await authorizedFetch(`/api/calendar?${params.toString()}`, {
        method: "DELETE",
        invalidateOnForbidden: true,
        serviceLabel: "Google Calendar",
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;

      if (!res.ok) {
        toast.error("Could not delete event", data?.error ?? "Please try again.");
        return;
      }

      const deletedTitle = deleteTarget.summary;
      setEvents((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast.success("Event deleted", `"${deletedTitle}" was removed from Google Calendar.`);
    } catch {
      toast.error("Network error", "Could not delete that event right now.");
    } finally {
      setDeleting(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] py-16 text-sm text-[var(--text-muted)]">
        <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
        <span>Checking Google account…</span>
      </div>
    );
  }

  if (!accessToken) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-6 text-center sm:p-8">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-500/10 text-brand-500">
          <Calendar className="size-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-[var(--text-ink)]">
          Connect Google Calendar
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
          {user
            ? `Continue with Google (${user.email ?? "your account"}) to view your schedule, join Google Meet calls, and manage events directly inside Balu Tools.`
            : "Sign in once with Google to connect Google Calendar alongside Drive, Gmail, and Docs."}
        </p>
        <div className="mt-6 flex justify-center">
          <GoogleSignInButton
            onClick={() => void signIn({ withWorkspace: true })}
            loading={signingIn}
            label={user ? "Continue with Google" : "Sign in with Google"}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            {calendars.length > 0 ? (
              <div className="sm:w-56">
                <label htmlFor="calendar-picker-select" className="sr-only">
                  Select calendar
                </label>
                <select
                  id="calendar-picker-select"
                  value={selectedCalendarId}
                  onChange={(event) => setSelectedCalendarId(event.target.value)}
                  className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base font-medium text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                >
                  {calendars.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.summary}
                      {cal.primary ? " (Primary)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search meetings, notes, or locations…"
                className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] pr-3 pl-9 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/tools/ai/chat"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-[13px] font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--surface-line-strong)]"
            >
              <Sparkles className="size-3.5 text-brand-500" aria-hidden="true" />
              <span>Plan in AI Chat</span>
            </Link>

            <button
              type="button"
              onClick={() =>
                void loadEvents({
                  calendarId: selectedCalendarId,
                  activeRange: range,
                  searchText: query,
                })
              }
              disabled={loading}
              aria-label="Refresh events"
              className="inline-flex size-10 items-center justify-center rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)] disabled:opacity-50"
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
            </button>

            {canWriteCalendar ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-500 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-brand-600"
              >
                <CalendarPlus className="size-4" aria-hidden="true" />
                <span>New event</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Range filter tabs */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-line)] pt-3">
          <div
            role="tablist"
            aria-label="Event date range"
            className="scrollbar-none flex items-center gap-1 overflow-x-auto"
          >
            {RANGE_TABS.map((tab) => {
              const active = range === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRange(tab.id)}
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-[12.5px] font-medium transition-colors",
                    active
                      ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                      : "bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <p className="text-[12px] tabular-nums text-[var(--text-muted)]">
            {loading
              ? "Syncing calendar…"
              : `${events.length} ${events.length === 1 ? "event" : "events"}${query.trim() ? " matching search" : ""}`}
          </p>
        </div>
      </div>

      {error ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] leading-relaxed text-amber-500">{error}</p>
          <GoogleSignInButton
            onClick={() => void signIn({ withWorkspace: true })}
            loading={signingIn}
            label="Continue with Google"
            className="shrink-0"
          />
        </div>
      ) : null}

      {/* Agenda list */}
      {loading && events.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] py-16 text-sm text-[var(--text-muted)]">
          <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
          <span>Loading your Google Calendar…</span>
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-6 py-14 text-center">
          <Calendar className="mx-auto size-8 text-[var(--text-muted)]/60" aria-hidden="true" />
          <p className="mt-3 text-[15px] font-semibold text-[var(--text-ink)]">
            {query.trim() ? "No matching events" : "Your schedule is clear"}
          </p>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            {query.trim()
              ? "Try a different keyword or clear the search box."
              : "Switch the date range above or schedule a new event."}
          </p>
          {canWriteCalendar && !query.trim() ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white transition-colors hover:bg-brand-600"
            >
              <CalendarPlus className="size-4" aria-hidden="true" />
              <span>Schedule an event</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedDays.map((group) => {
            const header = formatDayHeader(group.dayKey);
            return (
              <section
                key={group.dayKey}
                className="overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13px] font-semibold text-[var(--text-ink)]">
                      {header.primary}
                    </h3>
                    {header.badge ? (
                      <span className="rounded-md bg-brand-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-brand-500">
                        {header.badge}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[11.5px] tabular-nums text-[var(--text-muted)]">
                    {group.items.length} {group.items.length === 1 ? "event" : "events"}
                  </span>
                </div>

                <ul className="divide-y divide-[var(--surface-line)]/70">
                  {group.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--surface-card-2)]/40 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="inline-flex items-center gap-1 text-[12px] font-medium tabular-nums text-brand-500">
                            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>{formatEventTimeLabel(item)}</span>
                          </span>
                          {item.attendees.length > 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                              <Users className="size-3 shrink-0" aria-hidden="true" />
                              <span>{item.attendees.length}</span>
                            </span>
                          ) : null}
                        </div>

                        <p className="text-[15px] font-semibold leading-snug text-[var(--text-ink)]">
                          {item.summary}
                        </p>

                        {item.location ? (
                          <p className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-muted)]">
                            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{item.location}</span>
                          </p>
                        ) : null}

                        {item.description ? (
                          <p className="line-clamp-2 whitespace-pre-line text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                            {item.description}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {item.meetLink ? (
                          <a
                            href={item.meetLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500/10 px-2.5 text-[12px] font-medium text-brand-500 transition-colors hover:bg-brand-500/20"
                          >
                            <Video className="size-3.5" aria-hidden="true" />
                            <span>Join Meet</span>
                          </a>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => prepEventInAi(item)}
                          aria-label={`Prepare meeting brief for "${item.summary}" in AI Chat`}
                          title="Prep meeting in AI Chat"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500/40 hover:text-[var(--text-ink)]"
                        >
                          <Sparkles className="size-3.5 text-brand-500" aria-hidden="true" />
                          <span>Prep in AI</span>
                        </button>

                        {item.htmlLink ? (
                          <a
                            href={item.htmlLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open "${item.summary}" in Google Calendar`}
                            title="Open in Google Calendar"
                            className="inline-flex size-9 items-center justify-center rounded-lg border border-[var(--surface-line)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
                          >
                            <ExternalLink className="size-3.5" aria-hidden="true" />
                          </a>
                        ) : null}

                        {canWriteCalendar ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label={`Edit "${item.summary}"`}
                              title="Edit event"
                              className="inline-flex size-9 items-center justify-center rounded-lg border border-[var(--surface-line)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`Delete "${item.summary}"`}
                              title="Delete event"
                              className="inline-flex size-9 items-center justify-center rounded-lg border border-[var(--surface-line)] text-[var(--text-muted)] transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {/* Create / Edit Event Modal with explicit review & confirmation step */}
      {formModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="calendar-form-title"
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setFormModal(null);
              setFormConfirming(false);
            }
          }}
        >
          <div className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
                  <CalendarPlus className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="calendar-form-title"
                    className="text-[15px] font-semibold text-[var(--text-ink)]"
                  >
                    {formConfirming
                      ? formModal.mode === "edit"
                        ? "Confirm event update"
                        : "Confirm new event"
                      : formModal.mode === "edit"
                        ? "Edit calendar event"
                        : "New calendar event"}
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    {activeCalendar?.summary ?? "Primary Calendar"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setFormModal(null);
                  setFormConfirming(false);
                }}
                aria-label="Close event dialog"
                className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {formConfirming ? (
              <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
                <div className="rounded-xl border border-brand-500/25 bg-brand-500/[0.06] p-4">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-brand-500">
                    {formModal.mode === "edit"
                      ? "Review changes before updating Google Calendar"
                      : "Review details before adding to Google Calendar"}
                  </p>
                  <p className="mt-2 text-[15px] font-semibold text-[var(--text-ink)]">
                    {formModal.summary.trim()}
                  </p>
                  <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                    {formatReviewWindow(formModal)}
                  </p>
                  {formModal.location.trim() ? (
                    <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)]">
                      Location: <span className="text-[var(--text-ink)]">{formModal.location.trim()}</span>
                    </p>
                  ) : null}
                  {formModal.attendeesText.trim() ? (
                    <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                      Guests:{" "}
                      <span className="text-[var(--text-ink)]">{formModal.attendeesText.trim()}</span>
                    </p>
                  ) : null}
                  {formModal.description.trim() ? (
                    <p className="mt-2 line-clamp-4 whitespace-pre-line border-t border-[var(--surface-line)] pt-2 text-[12.5px] text-[var(--text-muted)]">
                      {formModal.description.trim()}
                    </p>
                  ) : null}
                </div>

                {formError ? (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                    {formError}
                  </p>
                ) : null}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setFormConfirming(false)}
                    className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] disabled:opacity-40 sm:h-10"
                  >
                    Back to edit
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleConfirmSaveEvent()}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 disabled:opacity-50 sm:h-10"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        <span>Saving…</span>
                      </>
                    ) : (
                      <span>
                        {formModal.mode === "edit" ? "Confirm & Save Changes" : "Confirm & Create Event"}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 overflow-y-auto p-4 sm:p-5">
                <div>
                  <label
                    htmlFor="cal-event-title"
                    className="block text-[12px] font-medium text-[var(--text-ink)]"
                  >
                    Event title
                  </label>
                  <input
                    id="cal-event-title"
                    type="text"
                    value={formModal.summary}
                    maxLength={200}
                    onChange={(event) =>
                      setFormModal((prev) => (prev ? { ...prev, summary: event.target.value } : prev))
                    }
                    placeholder="Product review, dentist appointment, sprint planning…"
                    className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[var(--text-ink)]">
                  <input
                    type="checkbox"
                    checked={formModal.allDay}
                    onChange={(event) =>
                      setFormModal((prev) => (prev ? { ...prev, allDay: event.target.checked } : prev))
                    }
                    className="size-4 rounded border-[var(--surface-line-strong)] accent-brand-500"
                  />
                  <span>All-day event</span>
                </label>

                {formModal.allDay ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="cal-start-date"
                        className="block text-[12px] font-medium text-[var(--text-ink)]"
                      >
                        Start date
                      </label>
                      <input
                        id="cal-start-date"
                        type="date"
                        value={formModal.startDate}
                        onChange={(event) => {
                          const next = event.target.value;
                          setFormModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  startDate: next,
                                  endDate: prev.endDate < next ? next : prev.endDate,
                                }
                              : prev,
                          );
                        }}
                        className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="cal-end-date"
                        className="block text-[12px] font-medium text-[var(--text-ink)]"
                      >
                        End date
                      </label>
                      <input
                        id="cal-end-date"
                        type="date"
                        value={formModal.endDate}
                        onChange={(event) =>
                          setFormModal((prev) =>
                            prev ? { ...prev, endDate: event.target.value } : prev,
                          )
                        }
                        className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="cal-start-dt"
                        className="block text-[12px] font-medium text-[var(--text-ink)]"
                      >
                        Starts
                      </label>
                      <input
                        id="cal-start-dt"
                        type="datetime-local"
                        value={formModal.startDateTime}
                        onChange={(event) => {
                          const next = event.target.value;
                          setFormModal((prev) => {
                            if (!prev) return prev;
                            const startMs = Date.parse(next);
                            const endMs = Date.parse(prev.endDateTime);
                            const adjustedEnd =
                              Number.isFinite(startMs) && (!Number.isFinite(endMs) || endMs <= startMs)
                                ? toLocalDateTimeValue(new Date(startMs + 60 * 60 * 1000))
                                : prev.endDateTime;
                            return { ...prev, startDateTime: next, endDateTime: adjustedEnd };
                          });
                        }}
                        className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="cal-end-dt"
                        className="block text-[12px] font-medium text-[var(--text-ink)]"
                      >
                        Ends
                      </label>
                      <input
                        id="cal-end-dt"
                        type="datetime-local"
                        value={formModal.endDateTime}
                        onChange={(event) =>
                          setFormModal((prev) =>
                            prev ? { ...prev, endDateTime: event.target.value } : prev,
                          )
                        }
                        className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                      />
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="cal-location"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      Location (optional)
                    </label>
                    <input
                      id="cal-location"
                      type="text"
                      value={formModal.location}
                      maxLength={300}
                      onChange={(event) =>
                        setFormModal((prev) =>
                          prev ? { ...prev, location: event.target.value } : prev,
                        )
                      }
                      placeholder="Conference room, address, or link"
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="cal-attendees"
                      className="block text-[12px] font-medium text-[var(--text-ink)]"
                    >
                      Guests (comma-separated emails)
                    </label>
                    <input
                      id="cal-attendees"
                      type="text"
                      value={formModal.attendeesText}
                      onChange={(event) =>
                        setFormModal((prev) =>
                          prev ? { ...prev, attendeesText: event.target.value } : prev,
                        )
                      }
                      placeholder="alex@example.com, sam@example.com"
                      className="mt-1 h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cal-description"
                    className="block text-[12px] font-medium text-[var(--text-ink)]"
                  >
                    Notes / agenda (optional)
                  </label>
                  <textarea
                    id="cal-description"
                    rows={3}
                    value={formModal.description}
                    maxLength={4000}
                    onChange={(event) =>
                      setFormModal((prev) =>
                        prev ? { ...prev, description: event.target.value } : prev,
                      )
                    }
                    placeholder="Add meeting agenda, talking points, or links…"
                    className="mt-1 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                  />
                </div>

                {formError ? (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                    {formError}
                  </p>
                ) : null}

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setFormModal(null)}
                    className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] sm:h-10"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={validateFormAndReview}
                    className="inline-flex h-11 items-center justify-center rounded-xl bg-brand-500 px-4 text-[13px] font-medium text-white hover:bg-brand-600 sm:h-10"
                  >
                    Review &amp; Continue
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Custom In-App Delete Confirmation Modal */}
      {deleteTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="calendar-delete-title"
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-500">
                <AlertTriangle className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="calendar-delete-title"
                  className="text-[15px] font-semibold text-[var(--text-ink)]"
                >
                  Delete calendar event?
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  This permanently deletes{" "}
                  <span className="font-semibold text-[var(--text-ink)]">
                    &ldquo;{deleteTarget.summary}&rdquo;
                  </span>{" "}
                  ({formatEventTimeLabel(deleteTarget)}) from{" "}
                  <span className="font-medium text-[var(--text-ink)]">
                    {activeCalendar?.summary ?? "your Google Calendar"}
                  </span>
                  .
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-[var(--surface-line)] px-4 text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)] disabled:opacity-40 sm:h-10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteEvent()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-[13px] font-medium text-white hover:bg-red-700 disabled:opacity-50 sm:h-10"
              >
                {deleting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    <span>Deleting…</span>
                  </>
                ) : (
                  <span>Delete event</span>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
