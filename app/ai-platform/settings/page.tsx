"use client";

import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import { getProviderDefinition } from "@/lib/ai-platform/providers";
import { VAULT_THREAT_MODEL_NOTE } from "@/lib/ai-platform/vault";

export default function AiPlatformSettingsPage() {
  const {
    connections,
    defaultConnectionId,
    setDefaultConnection,
    fallbackChainEnabled,
    setFallbackChainEnabled,
    storedVaultIds,
    lockVault,
    wipeStoredVault,
  } = useAiPlatform();

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">AI Platform Settings</h1>
        <p className="mt-1 text-sm text-ink-2">
          Configure default provider selection, fallback behavior, and BYOK key storage hygiene.
        </p>
      </div>

      <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">Routing & Fallback</h2>

        <label className="block space-y-1.5 text-xs">
          <span className="font-medium text-ink-2">Default Provider Connection</span>
          <select
            value={defaultConnectionId ?? ""}
            onChange={(e) => {
              if (e.target.value) {
                void setDefaultConnection(e.target.value);
                toast.success("Default provider updated.");
              }
            }}
            disabled={connections.length === 0}
            className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none disabled:opacity-50"
          >
            {connections.length === 0 ? (
              <option value="">No connections configured</option>
            ) : (
              connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.connectionName} ({getProviderDefinition(c.providerId).shortName} — {c.defaultModel})
                </option>
              ))
            )}
          </select>
        </label>

        <label className="flex items-start gap-2.5 text-xs text-ink-2">
          <input
            type="checkbox"
            checked={fallbackChainEnabled}
            onChange={(e) => setFallbackChainEnabled(e.target.checked)}
            className="mt-0.5 rounded border-line bg-surface-2"
          />
          <span>
            <strong className="block text-ink">Enable optional provider fallback chain</strong>
            If the default provider fails with a rate limit or network error, automatically retry with the next prioritized connection that has a key loaded in memory.
          </span>
        </label>
      </section>

      <section className="space-y-3 rounded-xl border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold text-ink">BYOK Key Security</h2>
        <p className="text-xs leading-relaxed text-ink-2">{VAULT_THREAT_MODEL_NOTE}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            onClick={() => {
              lockVault();
              toast.success("Vault locked. Persisted keys cleared from memory.");
            }}
            className="rounded-lg border border-line bg-surface-2 px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong"
          >
            Lock Vault Now
          </button>
          <button
            type="button"
            onClick={() => {
              void wipeStoredVault().then(() => {
                toast.success("All stored credentials and runtime keys cleared.");
              });
            }}
            disabled={storedVaultIds.length === 0}
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
          >
            Remove All Stored Credentials ({storedVaultIds.length})
          </button>
        </div>
      </section>
    </div>
  );
}
