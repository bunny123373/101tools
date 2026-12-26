"use client";

import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Cpu,
  KeyRound,
  MessageSquareCode,
  PlugZap,
  ShieldCheck,
  Store,
} from "lucide-react";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import {
  FUTURE_PROVIDER_ROADMAP,
  PROVIDER_CATALOG,
  STATUS_LABELS,
} from "@/lib/ai-platform/providers";

export default function AiPlatformDashboardPage() {
  const {
    connections,
    runtimeKeys,
    plugins,
    usageLogs,
    pluginLogs,
    fallbackChainEnabled,
    syncedWithCloud,
  } = useAiPlatform();

  const connectedCount = connections.filter((c) => c.status === "connected").length;
  const loadedKeys = Object.keys(runtimeKeys).length;
  const enabledPlugins = plugins.filter((p) => p.enabled).length;
  const totalRequests = usageLogs.length + pluginLogs.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-400">
            Developer Platform
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Balu AI Ecosystem
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-2">
            Connect your own AI providers with zero-persistence BYOK security, manage custom REST API plugins, and orchestrate tool calls from one unified interface.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/ai-platform/providers"
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3.5 py-2 text-sm font-medium text-ink hover:border-line-strong"
          >
            <Cpu className="h-4 w-4" />
            Add Provider
          </Link>
          <Link
            href="/ai-platform/chat"
            className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-600"
          >
            <MessageSquareCode className="h-4 w-4" />
            Open AI Chat
          </Link>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-ink-3">
            <span className="text-xs font-medium">Verified Providers</span>
            <Cpu className="h-4 w-4 text-brand-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">{connectedCount}</p>
          <p className="mt-0.5 text-xs text-ink-3">{connections.length} configured</p>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-ink-3">
            <span className="text-xs font-medium">Keys in Memory</span>
            <KeyRound className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">{loadedKeys}</p>
          <p className="mt-0.5 text-xs text-ink-3">
            {syncedWithCloud ? "Metadata synced" : "Local session"}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-ink-3">
            <span className="text-xs font-medium">Active Plugins</span>
            <PlugZap className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">{enabledPlugins}</p>
          <p className="mt-0.5 text-xs text-ink-3">{plugins.length} total available</p>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-ink-3">
            <span className="text-xs font-medium">Logged Operations</span>
            <Activity className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">{totalRequests}</p>
          <p className="mt-0.5 text-xs text-ink-3">
            Fallback {fallbackChainEnabled ? "enabled" : "off"}
          </p>
        </div>
      </div>

      {/* Supported Providers Grid */}
      <section className="rounded-xl border border-line bg-surface p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">Supported AI Providers</h2>
            <p className="text-xs text-ink-3">
              Strict HTTPS host allowlisting with real API verification before marking connected.
            </p>
          </div>
          <Link
            href="/ai-platform/providers"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-400 hover:text-brand-300"
          >
            Manage <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PROVIDER_CATALOG.map((def) => {
            const conn = connections.find((c) => c.providerId === def.id);
            return (
              <div
                key={def.id}
                className="flex flex-col justify-between rounded-lg border border-line bg-surface-2/40 p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">{def.name}</h3>
                    <span
                      className={`text-[11px] font-medium ${
                        conn?.status === "connected" ? "text-emerald-400" : "text-ink-3"
                      }`}
                    >
                      {conn ? STATUS_LABELS[conn.status] : "Not connected"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                    {def.description}
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[11px] text-ink-3">
                  <span>{def.defaultModels.length} default models</span>
                  <span>{def.supportsStreaming ? "Streaming" : "Non-streaming"}</span>
                </div>
              </div>
            );
          })}
          <div className="flex flex-col justify-between rounded-lg border border-dashed border-line bg-surface-2/20 p-4">
            <div>
              <h3 className="text-sm font-semibold text-ink">Future Adapters</h3>
              <ul className="mt-2 space-y-1 text-xs text-ink-2">
                {FUTURE_PROVIDER_ROADMAP.map((item) => (
                  <li key={item.name}>• {item.name}</li>
                ))}
              </ul>
            </div>
            <span className="mt-3 text-[11px] text-ink-3">Roadmap architecture</span>
          </div>
        </div>
      </section>

      {/* Architecture + Security overview */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-ink">Security Boundaries</h2>
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-ink-2">
            <li>• API keys default to <strong className="text-ink">in-memory only</strong> — never plaintext in localStorage, Firestore, or public env vars.</li>
            <li>• Optional device storage uses <strong className="text-ink">IndexedDB + Web Crypto AES-GCM-256</strong> with PBKDF2 passphrase derivation.</li>
            <li>• REST API plugins pass through SSRF protection blocking private IPv4/IPv6, localhost, and cloud metadata hosts.</li>
            <li>• AI cannot execute arbitrary uploaded JS/TS, and write methods (<code className="text-ink">POST/PUT/PATCH/DELETE</code>) require explicit user approval.</li>
          </ul>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">Quick Workflows</h2>
          <div className="mt-3 space-y-2">
            <Link
              href="/ai-platform/plugins"
              className="flex items-center justify-between rounded-lg border border-line bg-surface-2/50 px-3.5 py-2.5 text-sm text-ink hover:border-line-strong"
            >
              <span className="flex items-center gap-2">
                <PlugZap className="h-4 w-4 text-brand-400" />
                Create a Custom REST API Plugin
              </span>
              <ArrowRight className="h-4 w-4 text-ink-3" />
            </Link>
            <Link
              href="/ai-platform/keys"
              className="flex items-center justify-between rounded-lg border border-line bg-surface-2/50 px-3.5 py-2.5 text-sm text-ink hover:border-line-strong"
            >
              <span className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-400" />
                Manage BYOK Encrypted Vault
              </span>
              <ArrowRight className="h-4 w-4 text-ink-3" />
            </Link>
            <Link
              href="/ai-platform/marketplace"
              className="flex items-center justify-between rounded-lg border border-line bg-surface-2/50 px-3.5 py-2.5 text-sm text-ink hover:border-line-strong"
            >
              <span className="flex items-center gap-2">
                <Store className="h-4 w-4 text-sky-400" />
                Browse Verified Plugin Templates
              </span>
              <ArrowRight className="h-4 w-4 text-ink-3" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
