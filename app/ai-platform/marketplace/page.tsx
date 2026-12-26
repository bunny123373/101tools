"use client";

import { useMemo, useState } from "react";
import { Check, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import { MARKETPLACE_PREVIEWS } from "@/lib/plugins/catalog";
import type { EcosystemPluginCategory } from "@/lib/plugins/manifest";

export default function PluginMarketplacePage() {
  const { plugins, installTemplatePlugin } = useAiPlatform();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<EcosystemPluginCategory | "all">("all");
  const [reviewId, setReviewId] = useState<string | null>(null);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MARKETPLACE_PREVIEWS.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const reviewing = MARKETPLACE_PREVIEWS.find((i) => i.id === reviewId) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Plugin Marketplace</h1>
        <p className="mt-1 text-sm text-ink-2">
          Curated, reviewed templates and future SDK architecture previews. Unreviewed third-party code never runs automatically.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-ink-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search verified plugins…"
            className="w-full rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
          />
        </label>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as EcosystemPluginCategory | "all")}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
        >
          <option value="all">All categories</option>
          <option value="developer">Developer</option>
          <option value="document">Document</option>
          <option value="utility">Utility</option>
          <option value="web">Web</option>
          <option value="ai">AI</option>
        </select>
      </div>

      {/* Permission Review Panel */}
      {reviewing ? (
        <section className="rounded-xl border border-brand-500/30 bg-surface p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">
                Review Permissions: {reviewing.name}
              </h2>
              <p className="mt-0.5 text-xs text-ink-3">
                {reviewing.author} · v{reviewing.version} · {reviewing.rateLimitNote}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReviewId(null)}
              className="text-xs text-ink-3 hover:text-ink"
            >
              Close
            </button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink-2">{reviewing.description}</p>
          <div className="mt-3 rounded-lg border border-line bg-surface-2/40 p-3 text-xs">
            <p className="font-semibold text-ink">Requested permissions:</p>
            <ul className="mt-1 space-y-1 text-ink-2">
              {reviewing.permissions.map((perm) => (
                <li key={perm} className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <code className="font-mono text-ink">{perm}</code>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReviewId(null)}
              className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink"
            >
              Cancel
            </button>
            {reviewing.status === "available" ? (
              <button
                type="button"
                onClick={() => {
                  void installTemplatePlugin(reviewing.id).then(() => {
                    toast.success(`Installed and enabled ${reviewing.name}.`);
                    setReviewId(null);
                  });
                }}
                className="rounded-lg bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-brand-600"
              >
                Approve & Enable
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const isInstalled = plugins.some((p) => p.id === item.id && p.enabled);
          return (
            <div
              key={item.id}
              className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">{item.name}</h3>
                  <span className="text-[11px] capitalize text-ink-3">{item.category}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                  {item.description}
                </p>
                <p className="mt-2 text-[11px] text-ink-3">{item.rateLimitNote}</p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                <span className="text-[11px] text-ink-3">v{item.version}</span>
                {item.status === "coming_soon" ? (
                  <span className="text-[11px] font-medium text-amber-400">Roadmap</span>
                ) : isInstalled ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    Enabled
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setReviewId(item.id)}
                    className="rounded-lg border border-line bg-surface-2 px-3 py-1 text-xs font-medium text-ink hover:border-brand-500"
                  >
                    Review & Add
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
