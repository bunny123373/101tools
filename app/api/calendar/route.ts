import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const VALID_EVENT_ID = /^[a-zA-Z0-9_@.-]{1,256}$/;
const VALID_CALENDAR_ID = /^[a-zA-Z0-9_@.+%-]{1,256}$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

interface RawCalendarListEntry {
  id?: string;
  summary?: string;
  primary?: boolean;
  backgroundColor?: string;
  accessRole?: string;
  timeZone?: string;
}

interface RawCalendarEvent {
  id?: string;
  status?: string;
  htmlLink?: string;
  hangoutLink?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { email?: string; displayName?: string; responseStatus?: string; self?: boolean }[];
  conferenceData?: {
    entryPoints?: { entryPointType?: string; uri?: string }[];
  };
}

function getBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length >= 10 ? `Bearer ${token}` : null;
}

function normalizeCalendarId(raw: string | null | undefined): string {
  const trimmed = (raw ?? "primary").trim();
  if (!trimmed || trimmed === "primary") return "primary";
  return VALID_CALENDAR_ID.test(trimmed) ? trimmed : "primary";
}

function extractMeetLink(event: RawCalendarEvent): string {
  if (event.hangoutLink) return event.hangoutLink;
  const video = event.conferenceData?.entryPoints?.find(
    (entry) => entry.entryPointType === "video" && entry.uri,
  );
  return video?.uri ?? "";
}

function mapEvent(event: RawCalendarEvent) {
  const allDay = Boolean(event.start?.date && !event.start?.dateTime);
  return {
    id: event.id ?? "",
    status: event.status ?? "confirmed",
    summary: event.summary?.trim() || "(Untitled event)",
    description: event.description ?? "",
    location: event.location ?? "",
    start: event.start?.dateTime ?? event.start?.date ?? "",
    end: event.end?.dateTime ?? event.end?.date ?? "",
    timeZone: event.start?.timeZone ?? event.end?.timeZone ?? "",
    allDay,
    htmlLink: event.htmlLink ?? "",
    meetLink: extractMeetLink(event),
    attendees: (event.attendees ?? [])
      .filter((att) => Boolean(att.email))
      .map((att) => ({
        email: att.email ?? "",
        displayName: att.displayName ?? "",
        responseStatus: att.responseStatus ?? "needsAction",
        self: Boolean(att.self),
      })),
  };
}

function sanitizeAttendees(raw: unknown): { email: string }[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: { email: string }[] = [];
  for (const entry of raw) {
    const email = typeof entry === "string" ? entry.trim().toLowerCase() : "";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ email });
    if (out.length >= 25) break;
  }
  return out;
}

function buildEventTimePayload(input: {
  start?: string;
  end?: string;
  allDay?: boolean;
  timeZone?: string;
}):
  | {
      ok: true;
      start: { date?: string; dateTime?: string; timeZone?: string };
      end: { date?: string; dateTime?: string; timeZone?: string };
    }
  | { ok: false; error: string } {
  const startRaw = (input.start ?? "").trim();
  const endRaw = (input.end ?? "").trim();
  const tz = (input.timeZone ?? "").trim().slice(0, 80);

  if (!startRaw || !endRaw) {
    return { ok: false, error: "Start and end time are required." };
  }

  if (input.allDay) {
    if (!DATE_ONLY_RE.test(startRaw) || !DATE_ONLY_RE.test(endRaw)) {
      return { ok: false, error: "All-day events must use YYYY-MM-DD dates." };
    }
    // Google Calendar all-day end dates are exclusive; if equal, advance by 1 day.
    let endDate = endRaw;
    if (endDate <= startRaw) {
      const next = new Date(`${startRaw}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      endDate = next.toISOString().slice(0, 10);
    }
    return {
      ok: true,
      start: { date: startRaw },
      end: { date: endDate },
    };
  }

  const startMs = Date.parse(startRaw);
  const endMs = Date.parse(endRaw);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { ok: false, error: "Please provide valid start and end timestamps." };
  }
  if (endMs <= startMs) {
    return { ok: false, error: "End time must be after the start time." };
  }

  return {
    ok: true,
    start: { dateTime: new Date(startMs).toISOString(), ...(tz ? { timeZone: tz } : {}) },
    end: { dateTime: new Date(endMs).toISOString(), ...(tz ? { timeZone: tz } : {}) },
  };
}

export async function GET(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json(
      { error: "Missing or invalid authorization token." },
      { status: 401 },
    );
  }

  const { searchParams } = req.nextUrl;
  const action = (searchParams.get("action") ?? "events").trim().toLowerCase();

  try {
    if (action === "calendars") {
      const res = await fetch(`${CALENDAR_API}/users/me/calendarList?minAccessRole=reader`, {
        headers: { Authorization: authorization },
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        items?: RawCalendarListEntry[];
        error?: { message?: string };
      } | null;

      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message ?? "Failed to list Google Calendars." },
          { status: res.status },
        );
      }

      const calendars = (data?.items ?? [])
        .filter((cal) => Boolean(cal.id))
        .map((cal) => ({
          id: cal.id ?? "primary",
          summary: cal.summary?.trim() || "Primary Calendar",
          primary: Boolean(cal.primary),
          backgroundColor: cal.backgroundColor ?? "#4285F4",
          accessRole: cal.accessRole ?? "reader",
          timeZone: cal.timeZone ?? "",
        }));

      return NextResponse.json({ calendars });
    }

    const calendarId = normalizeCalendarId(searchParams.get("calendarId"));
    const range = (searchParams.get("range") ?? "week").trim().toLowerCase();
    const q = (searchParams.get("q") ?? "").trim().slice(0, 160);
    const rawMax = Number.parseInt(searchParams.get("maxResults") ?? "40", 10);
    const maxResults = Number.isFinite(rawMax) ? Math.max(1, Math.min(100, rawMax)) : 40;

    const now = new Date();
    let timeMin: Date;
    let timeMax: Date | null = null;

    if (range === "today") {
      timeMin = new Date(now);
      timeMin.setHours(0, 0, 0, 0);
      timeMax = new Date(now);
      timeMax.setHours(23, 59, 59, 999);
    } else if (range === "week") {
      timeMin = new Date(now.getTime() - 2 * 60 * 60 * 1000);
      timeMax = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    } else if (range === "month") {
      timeMin = new Date(now.getTime() - 2 * 60 * 60 * 1000);
      timeMax = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    } else {
      timeMin = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    }

    const params = new URLSearchParams({
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: String(maxResults),
      timeMin: timeMin.toISOString(),
    });
    if (timeMax && !q) {
      params.set("timeMax", timeMax.toISOString());
    }
    if (q) {
      params.set("q", q);
    }

    const res = await fetch(
      `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      {
        headers: { Authorization: authorization },
        cache: "no-store",
      },
    );
    const data = (await res.json().catch(() => null)) as {
      summary?: string;
      timeZone?: string;
      items?: RawCalendarEvent[];
      error?: { message?: string };
    } | null;

    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to load Google Calendar events." },
        { status: res.status },
      );
    }

    const events = (data?.items ?? [])
      .filter((item) => item.status !== "cancelled" && Boolean(item.id))
      .map(mapEvent);

    return NextResponse.json({
      calendarSummary: data?.summary ?? "Calendar",
      timeZone: data?.timeZone ?? "",
      events,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to reach Google Calendar right now." },
      { status: 502 },
    );
  }
}

export async function POST(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json(
      { error: "Missing or invalid authorization token." },
      { status: 401 },
    );
  }

  try {
    const body = (await req.json()) as {
      calendarId?: string;
      summary?: string;
      description?: string;
      location?: string;
      start?: string;
      end?: string;
      allDay?: boolean;
      timeZone?: string;
      attendees?: string[];
    };

    const calendarId = normalizeCalendarId(body.calendarId);
    const summary = (body.summary ?? "").trim().slice(0, 200);
    if (!summary) {
      return NextResponse.json({ error: "Event title is required." }, { status: 400 });
    }

    const times = buildEventTimePayload(body);
    if (!times.ok) {
      return NextResponse.json({ error: times.error }, { status: 400 });
    }

    const attendees = sanitizeAttendees(body.attendees);
    const payload: Record<string, unknown> = {
      summary,
      start: times.start,
      end: times.end,
      ...(body.description?.trim() ? { description: body.description.trim().slice(0, 4000) } : {}),
      ...(body.location?.trim() ? { location: body.location.trim().slice(0, 300) } : {}),
      ...(attendees.length > 0 ? { attendees } : {}),
    };

    const res = await fetch(
      `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    const data = (await res.json().catch(() => null)) as
      | (RawCalendarEvent & { error?: { message?: string } })
      | null;

    if (!res.ok || !data) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to create Google Calendar event." },
        { status: res.status },
      );
    }

    return NextResponse.json({ event: mapEvent(data) }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Unable to create Google Calendar event." },
      { status: 502 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json(
      { error: "Missing or invalid authorization token." },
      { status: 401 },
    );
  }

  try {
    const body = (await req.json()) as {
      calendarId?: string;
      eventId?: string;
      summary?: string;
      description?: string;
      location?: string;
      start?: string;
      end?: string;
      allDay?: boolean;
      timeZone?: string;
      attendees?: string[];
    };

    const calendarId = normalizeCalendarId(body.calendarId);
    const eventId = (body.eventId ?? "").trim();
    if (!VALID_EVENT_ID.test(eventId)) {
      return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
    }

    const summary = (body.summary ?? "").trim().slice(0, 200);
    if (!summary) {
      return NextResponse.json({ error: "Event title is required." }, { status: 400 });
    }

    const times = buildEventTimePayload(body);
    if (!times.ok) {
      return NextResponse.json({ error: times.error }, { status: 400 });
    }

    const attendees = sanitizeAttendees(body.attendees);
    const payload: Record<string, unknown> = {
      summary,
      description: (body.description ?? "").trim().slice(0, 4000),
      location: (body.location ?? "").trim().slice(0, 300),
      start: times.start,
      end: times.end,
      ...(Array.isArray(body.attendees) ? { attendees } : {}),
    };

    const res = await fetch(
      `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    const data = (await res.json().catch(() => null)) as
      | (RawCalendarEvent & { error?: { message?: string } })
      | null;

    if (!res.ok || !data) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to update Google Calendar event." },
        { status: res.status },
      );
    }

    return NextResponse.json({ event: mapEvent(data) });
  } catch {
    return NextResponse.json(
      { error: "Unable to update Google Calendar event." },
      { status: 502 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json(
      { error: "Missing or invalid authorization token." },
      { status: 401 },
    );
  }

  const calendarId = normalizeCalendarId(req.nextUrl.searchParams.get("calendarId"));
  const eventId = req.nextUrl.searchParams.get("eventId")?.trim() ?? "";
  if (!VALID_EVENT_ID.test(eventId)) {
    return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
  }

  try {
    const res = await fetch(
      `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
      {
        method: "DELETE",
        headers: { Authorization: authorization },
      },
    );
    if (!res.ok && res.status !== 204) {
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to delete Google Calendar event." },
        { status: res.status },
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Unable to delete Google Calendar event." },
      { status: 502 },
    );
  }
}
