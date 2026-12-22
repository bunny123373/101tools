"use client";

import * as React from "react";
import { Calendar, Clock, Loader2, MapPin, Paperclip, Search, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { cn } from "@/lib/utils/cn";
import type { CalendarEventItem } from "./GoogleCalendarWorkspace";

type PickerRange = "today" | "week" | "month";

const RANGE_TABS: { id: PickerRange; label: string; title: string }[] = [
  { id: "today", label: "Today", title: "Today's schedule" },
  { id: "week", label: "Next 7 days", title: "Next 7 days schedule" },
  { id: "month", label: "Next 30 days", title: "Next 30 days schedule" },
];

interface GoogleCalendarPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelectCalendar: (payload: { name: string; text: string }) => void;
}

function formatEventLineTime(event: CalendarEventItem): string {
  if (event.allDay) {
    return `${event.start.slice(0, 10)} (All day)`;
  }
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (Number.isNaN(start.getTime())) return event.start;

  const datePart = new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(start);
  const timeFmt = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (Number.isNaN(end.getTime())) {
    return `${datePart} · ${timeFmt.format(start)}`;
  }
  return `${datePart} · ${timeFmt.format(start)}–${timeFmt.format(end)}`;
}

function formatSingleEventForChat(event: CalendarEventItem): string {
  const lines = [
    `Event: ${event.summary}`,
    `When: ${formatEventLineTime(event)}`,
    ...(event.location ? [`Location: ${event.location}`] : []),
    ...(event.meetLink ? [`Google Meet: ${event.meetLink}`] : []),
    ...(event.attendees.length > 0
      ? [
          `Attendees: ${event.attendees
            .map((att) => (att.displayName ? `${att.displayName} <${att.email}>` : att.email))
            .join(", ")}`,
        ]
      : []),
  ];
  if (event.description.trim()) {
    lines.push("", "Notes:", event.description.trim());
  }
  return lines.join("\n").trim();
}

function formatScheduleForChat(label: string, events: CalendarEventItem[]): string {
  const header = `Google Calendar — ${label} (${events.length} ${events.length === 1 ? "event" : "events"})`;
  const entries = events.map((event, idx) => {
    const bits = [
      `${idx + 1}. ${event.summary}`,
      `   When: ${formatEventLineTime(event)}`,
      ...(event.location ? [`   Location: ${event.location}`] : []),
      ...(event.attendees.length > 0
        ? [`   Attendees: ${event.attendees.map((att) => att.email).join(", ")}`]
        : []),
      ...(event.description.trim()
        ? [`   Notes: ${event.description.trim().slice(0, 400)}`]
        : []),
    ];
    return bits.join("\n");
  });
  return `${header}\n\n${entries.join("\n\n")}`.trim();
}

export function GoogleCalendarPickerDialog({
  open,
  onClose,
  onSelectCalendar,
}: GoogleCalendarPickerDialogProps) {
  const { user, accessToken, signingIn, signIn, authorizedFetch } = useAuth();
  const [range, setRange] = React.useState<PickerRange>("week");
  const [query, setQuery] = React.useState("");
  const [events, setEvents] = React.useState<CalendarEventItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadEvents = React.useCallback(
    async (opts: { activeRange: PickerRange; searchText: string }) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          range: opts.activeRange,
          maxResults: "40",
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
              "Google Calendar permission expired or missing. Please sign in with Google again.",
          );
          return;
        }
        if (!res.ok) {
          setError(data?.error ?? "Could not load your Google Calendar events.");
          return;
        }
        setEvents(Array.isArray(data?.events) ? data.events : []);
      } catch {
        setError("Network error while loading Google Calendar.");
      } finally {
        setLoading(false);
      }
    },
    [accessToken, authorizedFetch],
  );

  React.useEffect(() => {
    if (!open || !accessToken) return;
    const timer = setTimeout(() => {
      void loadEvents({ activeRange: range, searchText: query });
    }, query ? 260 : 0);
    return () => clearTimeout(timer);
  }, [open, accessToken, range, query, loadEvents]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeTab = RANGE_TABS.find((tab) => tab.id === range) ?? RANGE_TABS[1]!;

  const handleAttachFullSchedule = () => {
    if (events.length === 0) return;
    const label = query.trim()
      ? `Calendar search "${query.trim()}"`
      : activeTab.title;
    onSelectCalendar({
      name: `${label} (${events.length})`,
      text: formatScheduleForChat(label, events),
    });
    onClose();
  };

  const handleAttachSingleEvent = (event: CalendarEventItem) => {
    onSelectCalendar({
      name: event.summary.slice(0, 80),
      text: formatSingleEventForChat(event),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-picker-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-2.5 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-line)] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-500/10 text-brand-500">
              <Calendar className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="calendar-picker-title"
                className="truncate text-[15px] font-semibold text-[var(--text-ink)]"
              >
                Attach from Google Calendar
              </h2>
              <p className="truncate text-[12px] text-[var(--text-muted)]">
                Attach your full upcoming schedule or a single meeting for AI to plan or brief
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google Calendar picker"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {!accessToken ? (
          <div className="space-y-4 p-6 text-center">
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              {user
                ? `Continue with Google (${user.email ?? "your account"}) to attach meetings and schedules directly from Google Calendar.`
                : "Sign in with Google to attach upcoming events directly from your Google Calendar."}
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
            {/* Search & range tabs */}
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
                  placeholder="Search events by title, guest, or notes…"
                  className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] pr-3 pl-9 text-base text-[var(--text-ink)] outline-none focus:border-[var(--text-muted)] sm:text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Filter calendar range"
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
                          "inline-flex h-8 shrink-0 items-center rounded-lg px-2.5 text-[12px] font-medium transition-colors",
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

                {events.length > 0 && !loading ? (
                  <button
                    type="button"
                    onClick={handleAttachFullSchedule}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-[12px] font-medium text-white transition-colors hover:bg-brand-600"
                  >
                    <Paperclip className="size-3.5" aria-hidden="true" />
                    <span>Attach full schedule ({events.length})</span>
                  </button>
                ) : null}
              </div>
            </div>

            {error ? (
              <p className="mx-4 mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-500">
                {error}
              </p>
            ) : null}

            {/* Event list */}
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--text-muted)]">
                  <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
                  <span>Loading your Google Calendar…</span>
                </div>
              ) : events.length === 0 ? (
                <p className="py-12 text-center text-[13px] text-[var(--text-muted)]">
                  {query.trim()
                    ? "No events match that search."
                    : "No upcoming events in this range."}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--surface-line)]/60">
                  {events.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleAttachSingleEvent(item)}
                        className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-card-2)]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-semibold text-[var(--text-ink)]">
                            {item.summary}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-[12px] tabular-nums text-[var(--text-muted)]">
                            <Clock className="size-3 shrink-0 text-brand-500" aria-hidden="true" />
                            <span className="truncate">{formatEventLineTime(item)}</span>
                          </p>
                          {item.location ? (
                            <p className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-[var(--text-muted)]">
                              <MapPin className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{item.location}</span>
                            </p>
                          ) : null}
                        </div>

                        <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-brand-500">
                          <Paperclip className="size-3.5" aria-hidden="true" />
                          <span>Attach</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
