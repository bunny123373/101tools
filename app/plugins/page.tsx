import type { Metadata } from "next";
import { PageShell } from "@/components/layout/PageShell";
import { PluginHubWorkspace } from "@/components/plugins/PluginHubWorkspace";
import { clampDescription } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Plugin Hub",
  description: clampDescription(
    "Enable live web search, webpage URL reading, Google Workspace smart actions, chained workflow macros, and custom Prompt or HTTPS Webhook plugins in Balu Tools.",
  ),
  alternates: { canonical: "/plugins" },
};

export default function PluginsPage() {
  return (
    <PageShell
      title="Plugin Hub"
      description="Extend AI Chat and Balu Tools with live web search, webpage reading, Google Workspace actions, chained workflow macros, and your own custom plugins."
      eyebrow="Plugins"
    >
      <PluginHubWorkspace />
    </PageShell>
  );
}
