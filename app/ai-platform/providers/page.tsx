"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import {
  getProviderDefinition,
  PROVIDER_CATALOG,
  STATUS_LABELS,
} from "@/lib/ai-platform/providers";
import type {
  AiProviderId,
  KeyStorageMode,
  ProviderTestResult,
} from "@/lib/ai-platform/types";

export default function AiProvidersPage() {
  const {
    connections,
    runtimeKeys,
    addOrUpdateConnection,
    setDefaultConnection,
    deleteConnection,
    testConnectionById,
    updateConnectionMeta,
  } = useAiPlatform();

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [providerId, setProviderId] = useState<AiProviderId>("gemini");
  const [connectionName, setConnectionName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [accountId, setAccountId] = useState("");
  const [defaultModel, setDefaultModel] = useState("gemini-2.5-flash");
  const [storageMode, setStorageMode] = useState<KeyStorageMode>("memory");
  const [vaultPassphrase, setVaultPassphrase] = useState("");
  const [priority, setPriority] = useState(1);
  const [fallbackEnabled, setFallbackEnabled] = useState(true);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [rowTestingId, setRowTestingId] = useState<string | null>(null);

  const activeDef = getProviderDefinition(providerId);

  const resetForm = (nextProvider: AiProviderId = "gemini") => {
    const def = getProviderDefinition(nextProvider);
    setEditingId(null);
    setProviderId(nextProvider);
    setConnectionName(def.name);
    setApiKey("");
    setAccountId("");
    setDefaultModel(def.defaultModels[0]!.id);
    setStorageMode("memory");
    setVaultPassphrase("");
    setPriority(connections.length + 1);
    setFallbackEnabled(true);
    setTestResult(null);
  };

  const handleProviderChange = (next: AiProviderId) => {
    const def = getProviderDefinition(next);
    setProviderId(next);
    setConnectionName(def.name);
    setDefaultModel(def.defaultModels[0]!.id);
    setTestResult(null);
  };

  const handleTest = async () => {
    if (!apiKey.trim()) {
      toast.error("Paste your API key before testing.");
      return;
    }
    if (activeDef.requiresAccountId && !accountId.trim()) {
      toast.error("Enter your Cloudflare Account ID.");
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/ai/providers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId,
          apiKey: apiKey.trim(),
          ...(accountId.trim() ? { accountId: accountId.trim() } : {}),
          model: defaultModel.trim() || undefined,
        }),
      });
      const data = (await res.json()) as ProviderTestResult;
      setTestResult(data);
      if (data.ok) {
        if (data.models.length > 0 && !data.models.includes(defaultModel)) {
          setDefaultModel(data.models[0]!);
        }
        toast.success(data.message);
      } else {
        toast.error(data.message);
      }
    } catch {
      toast.error("Network error while testing provider connection.");
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!apiKey.trim()) {
      toast.error("Paste your API key to save this connection.");
      return;
    }
    if (storageMode === "encrypted_idb" && vaultPassphrase.trim().length < 8) {
      toast.error("Enter a vault passphrase of at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      await addOrUpdateConnection({
        id: editingId ?? undefined,
        providerId,
        connectionName: connectionName.trim() || activeDef.name,
        apiKey: apiKey.trim(),
        accountId: accountId.trim() || undefined,
        defaultModel: defaultModel.trim() || activeDef.defaultModels[0]!.id,
        storageMode,
        vaultPassphrase: storageMode === "encrypted_idb" ? vaultPassphrase : undefined,
        priority,
        fallbackEnabled,
        testResult: testResult ?? undefined,
      });
      toast.success("Provider connection saved.");
      setShowForm(false);
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save provider connection.");
    } finally {
      setSaving(false);
    }
  };

  const handleRetest = async (id: string) => {
    setRowTestingId(id);
    try {
      const res = await testConnectionById(id);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } finally {
      setRowTestingId(null);
    }
  };

  const modelChoices = Array.from(
    new Set([
      ...(testResult?.models ?? []),
      ...activeDef.defaultModels.map((m) => m.id),
    ]),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">AI Providers</h1>
          <p className="mt-1 text-sm text-ink-2">
            Connect Gemini, Groq, OpenRouter, Hugging Face, or Cloudflare Workers AI. Status updates to Connected only after a live API test succeeds.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm("gemini");
            setShowForm(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          <Plus className="h-4 w-4" />
          Add Provider
        </button>
      </div>

      {/* Add / Edit Connection Modal-style inline card */}
      {showForm ? (
        <section className="rounded-xl border border-brand-500/30 bg-surface p-5">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h2 className="text-base font-semibold text-ink">
              {editingId ? "Edit Provider Connection" : "Connect AI Provider"}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-ink-3 hover:text-ink"
            >
              Cancel
            </button>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-xs">
              <span className="font-medium text-ink-2">Provider</span>
              <select
                value={providerId}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              >
                {PROVIDER_CATALOG.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-medium text-ink-2">Connection Name</span>
              <input
                type="text"
                value={connectionName}
                onChange={(e) => setConnectionName(e.target.value)}
                placeholder={activeDef.name}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 text-xs sm:col-span-2">
              <span className="flex items-center justify-between font-medium text-ink-2">
                <span>API Key ({activeDef.keyPrefixHint})</span>
                <a
                  href={activeDef.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-brand-400 hover:underline"
                >
                  Get key <ExternalLink className="h-3 w-3" />
                </a>
              </span>
              <input
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={`Paste your ${activeDef.shortName} API key`}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>

            {activeDef.requiresAccountId ? (
              <label className="space-y-1.5 text-xs sm:col-span-2">
                <span className="font-medium text-ink-2">Cloudflare Account ID</span>
                <input
                  type="text"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder={activeDef.accountIdPlaceholder}
                  className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-sm text-ink focus:border-brand-500 focus:outline-none"
                />
              </label>
            ) : null}

            <label className="space-y-1.5 text-xs">
              <span className="font-medium text-ink-2">Default Model (select or type ID)</span>
              <input
                list="provider-model-options"
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder={activeDef.defaultModels[0]!.id}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
              <datalist id="provider-model-options">
                {modelChoices.map((id) => (
                  <option key={id} value={id} />
                ))}
              </datalist>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-medium text-ink-2">Priority Order (1 = highest)</span>
              <input
                type="number"
                min={1}
                max={50}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-medium text-ink-2">Key Storage Mode</span>
              <select
                value={storageMode}
                onChange={(e) => setStorageMode(e.target.value as KeyStorageMode)}
                className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
              >
                <option value="memory">In-memory only (recommended)</option>
                <option value="encrypted_idb">Remember on this device (Encrypted IndexedDB)</option>
              </select>
            </label>

            {storageMode === "encrypted_idb" ? (
              <label className="space-y-1.5 text-xs">
                <span className="font-medium text-ink-2">Vault Passphrase (8+ chars)</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={vaultPassphrase}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  placeholder="Used for AES-GCM + PBKDF2 encryption"
                  className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
                />
              </label>
            ) : null}

            <label className="flex items-center gap-2 text-xs text-ink-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={fallbackEnabled}
                onChange={(e) => setFallbackEnabled(e.target.checked)}
                className="rounded border-line bg-surface-2"
              />
              Allow this provider as an automatic fallback when the primary provider fails
            </label>
          </div>

          {testResult ? (
            <div
              className={`mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
                testResult.ok
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-red-500/30 bg-red-500/10 text-red-300"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <p className="font-semibold">
                  {STATUS_LABELS[testResult.status]} ({testResult.latencyMs} ms)
                </p>
                <p className="mt-0.5 opacity-90">{testResult.message}</p>
              </div>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3.5 py-2 text-sm font-medium text-ink hover:border-line-strong disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${testing ? "animate-spin" : ""}`} />
              {testing ? "Testing…" : "Test Connection"}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save Connection"}
            </button>
          </div>
        </section>
      ) : null}

      {/* Configured connections */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-ink">
          Configured Connections ({connections.length})
        </h2>
        {connections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-surface p-8 text-center">
            <p className="text-sm font-medium text-ink">No AI providers connected yet</p>
            <p className="mt-1 text-xs text-ink-3">
              Click Add Provider above to paste a Gemini, Groq, OpenRouter, Hugging Face, or Cloudflare Workers AI key.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {connections.map((conn) => {
              const def = getProviderDefinition(conn.providerId);
              const keyLoaded = Boolean(runtimeKeys[conn.id]?.apiKey);
              return (
                <div
                  key={conn.id}
                  className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-ink">
                            {conn.connectionName}
                          </h3>
                          {conn.isDefault ? (
                            <span className="text-[11px] font-medium text-brand-400">
                              Default
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-ink-3">
                          {def.name} · Priority #{conn.priority}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-medium ${
                          conn.status === "connected"
                            ? "text-emerald-400"
                            : conn.status === "not_connected"
                              ? "text-ink-3"
                              : "text-red-400"
                        }`}
                      >
                        {STATUS_LABELS[conn.status]}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink-2">
                      <div>
                        <span className="block text-[11px] text-ink-3">Key</span>
                        <span className="font-mono text-ink">{conn.maskedKey}</span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-ink-3">Model</span>
                        <span className="block truncate text-ink">{conn.defaultModel}</span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-ink-3">Storage</span>
                        <span>
                          {conn.storageMode === "encrypted_idb" ? "Encrypted vault" : "Memory only"}
                          {keyLoaded ? " (loaded)" : " (locked)"}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px] text-ink-3">Last test</span>
                        <span>{conn.lastLatencyMs !== undefined ? `${conn.lastLatencyMs} ms` : "Untested"}</span>
                      </div>
                    </div>

                    {conn.lastError ? (
                      <p className="mt-2 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
                        {conn.lastError}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => handleRetest(conn.id)}
                      disabled={rowTestingId === conn.id || !keyLoaded}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-ink hover:border-line-strong disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${rowTestingId === conn.id ? "animate-spin" : ""}`}
                      />
                      Test
                    </button>
                    {!conn.isDefault ? (
                      <button
                        type="button"
                        onClick={() => void setDefaultConnection(conn.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:text-ink"
                      >
                        <Star className="h-3.5 w-3.5" />
                        Make Default
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        void updateConnectionMeta(conn.id, {
                          fallbackEnabled: !conn.fallbackEnabled,
                        })
                      }
                      className="rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-ink-2 hover:text-ink"
                    >
                      Fallback: {conn.fallbackEnabled ? "On" : "Off"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void deleteConnection(conn.id);
                        toast.success("Connection removed.");
                      }}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg p-1.5 text-ink-3 hover:bg-red-500/10 hover:text-red-400"
                      aria-label="Remove connection"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
