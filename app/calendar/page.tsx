import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { GoogleCalendarWorkspace } from "@/components/calendar/GoogleCalendarWorkspace";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Google Calendar",
  description: clampDescription(
    "View upcoming meetings, switch calendars, search events, and create, update, or remove Google Calendar events directly from Balu Tools.",
  ),
  alternates: { canonical: "/calendar" },
};

export default function GoogleCalendarPage() {
  return (
    <PageShell
      title="Google Calendar"
      description="Browse your schedule, search upcoming meetings, join Google Meet links, and create or edit events directly in your Google Calendar."
      eyebrow="Workspace"
    >
      <GoogleCalendarWorkspace />
    </PageShell>
  );
}
