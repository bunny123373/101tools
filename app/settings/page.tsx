import type { Metadata } from "next";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { SettingsWorkspace } from "@/components/user/SettingsWorkspace";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Settings",
  description: clampDescription(
    "Manage your Balu Tools theme, Google Workspace sync, AI Chat and Image defaults, privacy, notifications, and local browser storage.",
  ),
  alternates: { canonical: "/settings" },
  robots: { index: false, follow: false },
};

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
      <Breadcrumb className="mb-6" items={[{ label: "Home", href: "/" }, { label: "Settings" }]} />

      <header className="mb-8 max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--text-ink)] sm:text-3xl">
          Settings
        </h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--text-muted)]">
          Customize your theme, AI Chat and Image defaults, single Google login sync, and browser
          storage. Preferences save automatically.
        </p>
      </header>

      <SettingsWorkspace />
    </div>
  );
}
