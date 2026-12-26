import * as React from "react";
import type { Metadata } from "next";
import { AdminInboxClient } from "@/components/admin/AdminInboxClient";
import { getStore } from "@/lib/storage";

export const metadata: Metadata = { title: "Requests & Inbox" };
export const dynamic = "force-dynamic";

export default async function AdminRequestsPage() {
  const legacyRequests = await getStore().listToolRequests();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
          Requests &amp; Inbox
        </h2>
        <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
          Triage submitted tool requests and review contact messages with one-click CSV export.
        </p>
      </div>

      <React.Suspense fallback={null}>
        <AdminInboxClient legacyInitial={legacyRequests} />
      </React.Suspense>
    </div>
  );
}
