"use client";

import { useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import { PROVIDER_CATALOG } from "@/lib/ai-platform/providers";
import type { AiProviderId } from "@/lib/ai-platform/types";

export default function ModelsExplorerPage() {
  const { connections, runtimeKeys, updateConnectionMeta } = useAiPlatform();
  const [providerFilter, setProviderFilter] = useState<AiProviderId | "all">("all");
  const [search, setSearch] = useState("");
  const [manualModel, setManualModel] = useState("");
  const [discovering, setDiscovering] = useState(false);

  const models = useMemo(() => {
    const rows: {
      providerId: AiProviderId;
      providerName: string;
      modelId: string;
      label: string;
      source: "catalog" | "discovered";
      supportsStreaming: boolean;
      supportsTools: boolean;
    }[] = [];

    for (const def of PROVIDER_CATALOG) {
      if (providerFilter !== "all" && def.id !== providerFilter) continue;
      for (const m of def.defaultModels) {
        rows.push({
          providerId: def.id,
          providerName: def.shortName,
          modelId: m.id,
          label: m.label,
          source: "catalog",
          supportsStreaming: Boolean(m.supportsStreaming),
          supportsTools: Boolean(m.supportsTools),
        });
      }
      const conns = connections.filter((c) => c.providerId === def.id);
      for (const c of conns) {
        for (const discId of c.discoveredModels ?? []) {
          if (!rows.some((r) => r.providerId === def.id && r.modelId === discId)) {
            rows.push({
              providerId: def.id,
              providerName: def.shortName,
              modelId: discId,
              label: discId,
              source: "discovered",
              supportsStreaming: def.supportsStreaming,
              supportsTools: def.supportsToolCalling,
            });
          }
        }
      }
    }

    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.modelId.toLowerCase().includes(q) ||
        r.label.toLowerCase().includes(q) ||
        r.providerName.toLowerCase().includes(q),
    );
  }, [connections, providerFilter, search]);

  const handleDiscover = async () => {
    const candidate = connections.find(
      (c) =>
        Boolean(runtimeKeys[c.id]?.apiKey) &&
        (providerFilter === "all" || c.providerId === providerFilter),
    );
    if (!candidate) {
      toast.error("Connect and load a provider key first to run live model discovery.");
      return;
    }
    const creds = runtimeKeys[candidate.id]!;
    setDiscovering(true);
    try {
      const res = await fetch("/api/ai/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: candidate.providerId,
          apiKey: creds.apiKey,
          accountId: creds.accountId ?? candidate.accountId,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        models?: { id: string }[];
        error?: string;
      };
      if (!data.ok || !data.models) {
        toast.error(data.error ?? "Model discovery failed.");
        return;
      }
      await updateConnectionMeta(candidate.id, {
        discoveredModels: data.models.map((m) => m.id),
      });
      toast.success(`Discovered ${data.models.length} models from ${candidate.connectionName}.`);
    } finally {
      setDiscovering(false);
    }
  };

  const applyModelToConnection = async (providerId: AiProviderId, modelId: string) => {
    const conn = connections.find((c) => c.providerId === providerId);
    if (!conn) {
      toast.error("Add a connection for this provider first.");
      return;
    }
    await updateConnectionMeta(conn.id, { defaultModel: modelId });
    toast.success(`Set default model for ${conn.connectionName} to ${modelId}.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Models</h1>
          <p className="mt-1 text-sm text-ink-2">
            Browse curated models, run live discovery against your BYOK providers, or assign a manual model ID.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDiscover()}
          disabled={discovering}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${discovering ? "animate-spin" : ""}`} />
          {discovering ? "Discovering…" : "Discover Live Models"}
        </button>
      </div>

      {/* Filters & Manual ID */}
      <div className="grid gap-3 md:grid-cols-3">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-ink-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search models…"
            className="w-full rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
          />
        </label>

        <select
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value as AiProviderId | "all")}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
        >
          <option value="all">All providers</option>
          {PROVIDER_CATALOG.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <input
            type="text"
            value={manualModel}
            onChange={(e) => setManualModel(e.target.value)}
            placeholder="Manual model ID"
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const target = providerFilter === "all" ? connections[0]?.providerId : providerFilter;
              if (!target || !manualModel.trim()) {
                toast.error("Select a connected provider and enter a model ID.");
                return;
              }
              void applyModelToConnection(target, manualModel.trim());
              setManualModel("");
            }}
            className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs font-medium text-ink hover:border-line-strong"
          >
            Set
          </button>
        </div>
      </div>

      {/* Model table */}
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-2/40 text-ink-3">
              <tr>
                <th className="px-4 py-2.5 font-medium">Model ID</th>
                <th className="px-4 py-2.5 font-medium">Provider</th>
                <th className="px-4 py-2.5 font-medium">Capabilities</th>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {models.map((m) => (
                <tr key={`${m.providerId}-${m.modelId}`} className="text-ink-2">
                  <td className="px-4 py-3 font-mono text-ink">{m.modelId}</td>
                  <td className="px-4 py-3">{m.providerName}</td>
                  <td className="px-4 py-3">
                    {m.supportsStreaming ? "Streaming" : "Sync"}
                    {m.supportsTools ? " · Tools" : ""}
                  </td>
                  <td className="px-4 py-3 capitalize">{m.source}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void applyModelToConnection(m.providerId, m.modelId)}
                      className="text-brand-400 hover:underline"
                    >
                      Use as default
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
