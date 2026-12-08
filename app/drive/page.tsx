import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { GoogleDriveWorkspace } from "@/components/drive/GoogleDriveWorkspace";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Google Drive",
  description: clampDescription(
    "Browse, search, upload, download, and organize your Google Drive files directly from Balu Tools.",
  ),
  alternates: { canonical: "/drive" },
};

export default function DrivePage() {
  return (
    <PageShell
      title="Google Drive"
      description="Browse folders, search files, upload from your device, and download or organize your Google Drive."
      eyebrow="Workspace"
    >
      <GoogleDriveWorkspace />
    </PageShell>
  );
}
