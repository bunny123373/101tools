import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Cpu } from "lucide-react";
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
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-brand-500/25 bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-brand-500/15 p-2 text-brand-400">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">
              New: Multi-Provider AI & BYOK Platform
            </h2>
            <p className="mt-0.5 text-xs text-ink-2">
              Connect Gemini, Groq, OpenRouter, Hugging Face, or Cloudflare Workers AI with your own API keys, build custom REST API plugins, and run approval-gated AI tool calls.
            </p>
          </div>
        </div>
        <Link
          href="/ai-platform"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-600"
        >
          Open AI Platform
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <PluginHubWorkspace />
    </PageShell>
  );
}
