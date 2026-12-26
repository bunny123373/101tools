"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  KeyRound,
  Lock,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import { getProviderDefinition } from "@/lib/ai-platform/providers";
import { VAULT_THREAT_MODEL_NOTE } from "@/lib/ai-platform/vault";

export default function ApiKeysVaultPage() {
  const {
    connections,
    runtimeKeys,
    storedVaultIds,
    vaultUnlocked,
    unlockStoredVault,
    lockVault,
    wipeStoredVault,
    deleteConnection,
  } = useAiPlatform();

  const [passphrase, setPassphrase] = useState("");
  const [unlocking, setUnlocking] = useState(false);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim()) {
      toast.error("Enter your vault passphrase.");
      return;
    }
    setUnlocking(true);
    try {
      const res = await unlockStoredVault(passphrase);
      setPassphrase("");
      toast.success(`Unlocked ${res.unlockedCount} stored key(s).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not unlock vault.");
    } finally {
      setUnlocking(false);
    }
  };

  const handleWipe = async () => {
    await wipeStoredVault();
    toast.success("Encrypted vault and in-memory keys cleared.");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">API Keys & BYOK Vault</h1>
          <p className="mt-1 text-sm text-ink-2">
            Keys stay in memory by default. Optional encrypted browser storage uses IndexedDB with AES-GCM-256 and PBKDF2 passphrase derivation.
          </p>
        </div>
        <Link
          href="/ai-platform/providers"
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          <KeyRound className="h-4 w-4" />
          Add Key
        </Link>
      </div>

      {/* Honest Threat Model Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-relaxed text-ink-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <p>{VAULT_THREAT_MODEL_NOTE}</p>
      </div>

      {/* Encrypted Vault Controls */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {vaultUnlocked ? (
              <Unlock className="h-5 w-5 text-emerald-400" />
            ) : (
              <Lock className="h-5 w-5 text-ink-3" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Encrypted Local Vault ({storedVaultIds.length} stored)
              </h2>
              <p className="text-xs text-ink-3">
                {storedVaultIds.length === 0
                  ? "No credentials saved to IndexedDB. All keys are memory-only."
                  : vaultUnlocked
                    ? "Vault is currently unlocked in memory for this tab."
                    : "Enter your passphrase to decrypt stored API keys into memory."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {vaultUnlocked ? (
              <button
                type="button"
                onClick={() => {
                  lockVault();
                  toast.success("Vault locked and persisted keys cleared from memory.");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong"
              >
                <Lock className="h-3.5 w-3.5" />
                Lock Vault
              </button>
            ) : null}
            {storedVaultIds.length > 0 ? (
              <button
                type="button"
                onClick={() => void handleWipe()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove Stored Credentials
              </button>
            ) : null}
          </div>
        </div>

        {storedVaultIds.length > 0 && !vaultUnlocked ? (
          <form onSubmit={handleUnlock} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter vault passphrase"
              className="flex-1 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink focus:border-brand-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={unlocking}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              <Unlock className="h-4 w-4" />
              {unlocking ? "Unlocking…" : "Unlock"}
            </button>
          </form>
        ) : null}
      </section>

      {/* Masked Keys Table */}
      <section className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">Masked Credentials</h2>
        </div>
        {connections.length === 0 ? (
          <div className="p-8 text-center text-xs text-ink-3">
            No API keys configured yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-2/40 text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Connection</th>
                  <th className="px-4 py-2.5 font-medium">Provider</th>
                  <th className="px-4 py-2.5 font-medium">Masked Key</th>
                  <th className="px-4 py-2.5 font-medium">Storage</th>
                  <th className="px-4 py-2.5 font-medium">Session State</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {connections.map((c) => {
                  const loaded = Boolean(runtimeKeys[c.id]?.apiKey);
                  return (
                    <tr key={c.id} className="text-ink-2">
                      <td className="px-4 py-3 font-medium text-ink">{c.connectionName}</td>
                      <td className="px-4 py-3">{getProviderDefinition(c.providerId).shortName}</td>
                      <td className="px-4 py-3 font-mono text-ink">{c.maskedKey}</td>
                      <td className="px-4 py-3">
                        {c.storageMode === "encrypted_idb" ? "Encrypted IndexedDB" : "In-memory only"}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 ${loaded ? "text-emerald-400" : "text-ink-3"}`}>
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {loaded ? "Ready" : "Locked / Re-enter"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            void deleteConnection(c.id);
                            toast.success("Key removed.");
                          }}
                          className="text-red-400 hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
