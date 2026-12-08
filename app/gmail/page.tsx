import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { GmailWorkspace } from "@/components/gmail/GmailWorkspace";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Gmail",
  description: clampDescription(
    "Read emails, download PDF and image attachments for Balu Tools, and send processed files directly through your Gmail account.",
  ),
  alternates: { canonical: "/gmail" },
};

export default function GmailPage() {
  return (
    <PageShell
      title="Gmail"
      description="Read and search emails, download attachments to process in Balu Tools, and send finished files directly via Gmail."
      eyebrow="Workspace"
    >
      <GmailWorkspace />
    </PageShell>
  );
}
