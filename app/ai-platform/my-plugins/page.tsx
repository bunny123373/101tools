"use client";

import Link from "next/link";
import { PlugZap, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";

export default function MyPluginsPage() {
  const { plugins, customPlugins, togglePluginEnabled, removeCustomPlugin } = useAiPlatform();
  const active = plugins.filter((p) => p.enabled);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">My Plugins</h1>
          <p className="mt-1 text-sm text-ink-2">
            {active.length} plugin(s) currently enabled for AI tool calling and direct execution.
          </p>
        </div>
        <Link
          href="/ai-platform/plugins"
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          <PlugZap className="h-4 w-4" />
          Manage Plugins
        </Link>
      </div>

      {active.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-8 text-center text-xs text-ink-3">
          No plugins are enabled yet. Visit Plugin Manager or Marketplace to activate tools.
        </div>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {active.map((p) => {
            const isCustom = customPlugins.some((c) => c.id === p.id);
            return (
              <div
                key={p.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-ink">{p.name}</h2>
                    <span className="text-[11px] capitalize text-ink-3">
                      {p.type} · {p.actions.length} action(s)
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-2">{p.description}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void togglePluginEnabled(p.id)}
                    className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-2 hover:text-ink"
                  >
                    Disable
                  </button>
                  {isCustom ? (
                    <button
                      type="button"
                      onClick={() => {
                        void removeCustomPlugin(p.id);
                        toast.success("Removed custom plugin.");
                      }}
                      className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-400 hover:bg-red-500/20"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
