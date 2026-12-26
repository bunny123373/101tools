"use client";

import { useState } from "react";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";

export default function UsageHistoryPage() {
  const { usageLogs, pluginLogs } = useAiPlatform();
  const [tab, setTab] = useState<"ai" | "plugins">("ai");

  const totalTokens = usageLogs.reduce((sum, u) => sum + (u.totalTokens ?? 0), 0);
  const avgLatency =
    usageLogs.length > 0
      ? Math.round(usageLogs.reduce((sum, u) => sum + u.latencyMs, 0) / usageLogs.length)
      : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Usage History</h1>
        <p className="mt-1 text-sm text-ink-2">
          Tracks only actual provider-reported token counts and sanitized plugin execution summaries (no keys, headers, or private bodies).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <span className="text-xs text-ink-3">AI Requests</span>
          <p className="mt-1 text-xl font-bold text-ink">{usageLogs.length}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <span className="text-xs text-ink-3">Reported Tokens</span>
          <p className="mt-1 text-xl font-bold text-ink">{totalTokens.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <span className="text-xs text-ink-3">Avg AI Latency</span>
          <p className="mt-1 text-xl font-bold text-ink">{avgLatency} ms</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <span className="text-xs text-ink-3">Plugin Runs</span>
          <p className="mt-1 text-xl font-bold text-ink">{pluginLogs.length}</p>
        </div>
      </div>

      <div className="flex gap-2 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setTab("ai")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "ai" ? "bg-brand-500 text-white" : "text-ink-2 hover:bg-surface-2"
          }`}
        >
          AI Requests ({usageLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("plugins")}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-medium ${
            tab === "plugins" ? "bg-brand-500 text-white" : "text-ink-2 hover:bg-surface-2"
          }`}
        >
          Plugin Logs ({pluginLogs.length})
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="overflow-x-auto">
          {tab === "ai" ? (
            usageLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-ink-3">
                No AI requests logged yet.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-2/40 text-ink-3">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Provider</th>
                    <th className="px-4 py-2.5 font-medium">Model</th>
                    <th className="px-4 py-2.5 font-medium">Type</th>
                    <th className="px-4 py-2.5 font-medium">Tokens</th>
                    <th className="px-4 py-2.5 font-medium">Latency</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {usageLogs.map((u) => (
                    <tr key={u.id} className="text-ink-2">
                      <td className="px-4 py-3 font-medium text-ink">{u.providerId}</td>
                      <td className="px-4 py-3 font-mono">{u.model}</td>
                      <td className="px-4 py-3">{u.requestType}</td>
                      <td className="px-4 py-3">{u.totalTokens ?? "—"}</td>
                      <td className="px-4 py-3">{u.latencyMs} ms</td>
                      <td className="px-4 py-3">
                        <span className={u.status === "success" ? "text-emerald-400" : "text-red-400"}>
                          {u.status}
                          {u.fallbackUsed ? " (fallback)" : ""}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : pluginLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-ink-3">
              No plugin executions logged yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-2/40 text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Plugin</th>
                  <th className="px-4 py-2.5 font-medium">Action</th>
                  <th className="px-4 py-2.5 font-medium">Method</th>
                  <th className="px-4 py-2.5 font-medium">Duration</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Sanitized Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {pluginLogs.map((l) => (
                  <tr key={l.id} className="text-ink-2">
                    <td className="px-4 py-3 font-medium text-ink">{l.pluginName}</td>
                    <td className="px-4 py-3 font-mono">{l.actionId}</td>
                    <td className="px-4 py-3">{l.method}</td>
                    <td className="px-4 py-3">{l.durationMs} ms</td>
                    <td className="px-4 py-3">
                      <span className={l.status === "success" ? "text-emerald-400" : "text-red-400"}>
                        {l.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-[220px] truncate">
                      {l.sanitizedError ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
