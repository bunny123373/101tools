"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  getProviderDefinition,
  maskApiKey,
} from "@/lib/ai-platform/providers";
import type {
  AiProviderId,
  AiUsageLogEntry,
  KeyStorageMode,
  ProviderConnectionMeta,
  ProviderConnectionStatus,
  ProviderTestResult,
} from "@/lib/ai-platform/types";
import {
  clearVault,
  encryptAndStoreKey,
  listStoredVaultConnectionIds,
  removeStoredKey,
  unlockVault,
} from "@/lib/ai-platform/vault";
import {
  deleteRestPlugin,
  listAiUsageLogs,
  listPluginExecutionLogs,
  listProviderConnections,
  listRestPlugins,
  recordAiUsageLog,
  recordPluginExecutionLog,
  removeProviderConnection,
  saveProviderConnection,
  saveRestPlugin,
} from "@/lib/firebase/ai-platform";
import {
  BUILTIN_ECOSYSTEM_PLUGINS,
  VERIFIED_REST_PLUGIN_TEMPLATES,
} from "@/lib/plugins/catalog";
import type {
  PluginExecutionLogEntry,
  PluginManifest,
} from "@/lib/plugins/manifest";

export interface RuntimeCredential {
  apiKey: string;
  accountId?: string;
}

export interface AddConnectionInput {
  id?: string;
  providerId: AiProviderId;
  connectionName: string;
  apiKey: string;
  accountId?: string;
  defaultModel: string;
  storageMode: KeyStorageMode;
  vaultPassphrase?: string;
  priority?: number;
  isDefault?: boolean;
  fallbackEnabled?: boolean;
  testResult?: ProviderTestResult;
}

interface AiPlatformContextValue {
  connections: ProviderConnectionMeta[];
  runtimeKeys: Record<string, RuntimeCredential>;
  defaultConnectionId: string | null;
  fallbackChainEnabled: boolean;
  setFallbackChainEnabled: (enabled: boolean) => void;
  storedVaultIds: string[];
  vaultUnlocked: boolean;
  usageLogs: AiUsageLogEntry[];
  pluginLogs: PluginExecutionLogEntry[];
  plugins: PluginManifest[];
  customPlugins: PluginManifest[];
  syncedWithCloud: boolean;
  getKeyForConnection: (connectionId: string) => RuntimeCredential | null;
  getActiveCredentials: () => {
    primary: RuntimeCredential & { providerId: AiProviderId; model: string; connectionId: string };
    fallbacks: (RuntimeCredential & { providerId: AiProviderId; model: string })[];
  } | null;
  addOrUpdateConnection: (input: AddConnectionInput) => Promise<ProviderConnectionMeta>;
  updateConnectionMeta: (id: string, patch: Partial<ProviderConnectionMeta>) => Promise<void>;
  deleteConnection: (id: string) => Promise<void>;
  setDefaultConnection: (id: string) => Promise<void>;
  testConnectionById: (id: string, overrideKey?: RuntimeCredential) => Promise<ProviderTestResult>;
  unlockStoredVault: (passphrase: string) => Promise<{ unlockedCount: number; failedCount: number }>;
  lockVault: () => void;
  wipeStoredVault: () => Promise<void>;
  logAiUsage: (entry: Omit<AiUsageLogEntry, "id" | "timestamp">) => Promise<void>;
  logPluginExecution: (entry: Omit<PluginExecutionLogEntry, "id" | "executedAt">) => Promise<void>;
  upsertPluginManifest: (manifest: PluginManifest) => Promise<void>;
  togglePluginEnabled: (pluginId: string) => Promise<void>;
  removeCustomPlugin: (pluginId: string) => Promise<void>;
  installTemplatePlugin: (templateId: string) => Promise<PluginManifest | null>;
}

const AiPlatformContext = createContext<AiPlatformContextValue | null>(null);

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function AiPlatformProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useAuth();
  const [connections, setConnections] = useState<ProviderConnectionMeta[]>([]);
  // Keys stay strictly in React state (memory only) unless user explicitly opts into encrypted IndexedDB.
  const [runtimeKeys, setRuntimeKeys] = useState<Record<string, RuntimeCredential>>({});
  const [fallbackChainEnabled, setFallbackChainEnabled] = useState(true);
  const [storedVaultIds, setStoredVaultIds] = useState<string[]>([]);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [usageLogs, setUsageLogs] = useState<AiUsageLogEntry[]>([]);
  const [pluginLogs, setPluginLogs] = useState<PluginExecutionLogEntry[]>([]);
  const [pluginStates, setPluginStates] = useState<Record<string, boolean>>({});
  const [customPlugins, setCustomPlugins] = useState<PluginManifest[]>([]);
  const [syncedWithCloud, setSyncedWithCloud] = useState(false);

  // Discover if encrypted IndexedDB vault contains saved entries (never auto-decrypts).
  useEffect(() => {
    let active = true;
    void listStoredVaultConnectionIds().then((ids) => {
      if (active) setStoredVaultIds(ids);
    });
    return () => {
      active = false;
    };
  }, []);

  // Load non-secret metadata from Firestore for signed-in users.
  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified) {
      setSyncedWithCloud(false);
      return;
    }

    let cancelled = false;
    Promise.all([
      listProviderConnections(user),
      listAiUsageLogs(user),
      listPluginExecutionLogs(user),
      listRestPlugins(user),
    ])
      .then(([conns, usage, pLogs, rPlugins]) => {
        if (cancelled) return;
        setConnections(conns);
        setUsageLogs(usage);
        setPluginLogs(pLogs);
        setCustomPlugins(rPlugins);
        setSyncedWithCloud(true);
      })
      .catch(() => {
        if (!cancelled) setSyncedWithCloud(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const plugins = useMemo<PluginManifest[]>(() => {
    const builtins = BUILTIN_ECOSYSTEM_PLUGINS.map((p) => ({
      ...p,
      enabled: pluginStates[p.id] ?? p.enabled,
    }));
    const customIds = new Set(customPlugins.map((c) => c.id));
    const templates = VERIFIED_REST_PLUGIN_TEMPLATES.filter((t) => !customIds.has(t.id)).map((t) => ({
      ...t,
      enabled: pluginStates[t.id] ?? t.enabled,
    }));
    return [...builtins, ...templates, ...customPlugins];
  }, [customPlugins, pluginStates]);

  const defaultConnectionId = useMemo(() => {
    const explicit = connections.find((c) => c.isDefault);
    if (explicit) return explicit.id;
    return connections[0]?.id ?? null;
  }, [connections]);

  const getKeyForConnection = useCallback(
    (connectionId: string): RuntimeCredential | null => runtimeKeys[connectionId] ?? null,
    [runtimeKeys],
  );

  const getActiveCredentials = useCallback(() => {
    const ordered = [...connections].sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.priority - b.priority;
    });
    const usable = ordered.filter((c) => Boolean(runtimeKeys[c.id]?.apiKey));
    if (usable.length === 0) return null;
    const primaryMeta = usable[0]!;
    const primaryKey = runtimeKeys[primaryMeta.id]!;
    const def = getProviderDefinition(primaryMeta.providerId);

    const fallbacks = fallbackChainEnabled
      ? usable
          .slice(1)
          .filter((c) => c.fallbackEnabled)
          .slice(0, 3)
          .map((c) => {
            const k = runtimeKeys[c.id]!;
            const cDef = getProviderDefinition(c.providerId);
            return {
              providerId: c.providerId,
              apiKey: k.apiKey,
              accountId: k.accountId ?? c.accountId,
              model: c.defaultModel || cDef.defaultModels[0]!.id,
            };
          })
      : [];

    return {
      primary: {
        connectionId: primaryMeta.id,
        providerId: primaryMeta.providerId,
        apiKey: primaryKey.apiKey,
        accountId: primaryKey.accountId ?? primaryMeta.accountId,
        model: primaryMeta.defaultModel || def.defaultModels[0]!.id,
      },
      fallbacks,
    };
  }, [connections, fallbackChainEnabled, runtimeKeys]);

  const addOrUpdateConnection = useCallback(
    async (input: AddConnectionInput): Promise<ProviderConnectionMeta> => {
      const id = input.id ?? makeId("conn");
      const trimmedKey = input.apiKey.trim();
      const maskedKey = maskApiKey(trimmedKey);
      const isFirst = connections.length === 0;
      const shouldBeDefault = input.isDefault ?? isFirst;

      if (input.storageMode === "encrypted_idb") {
        if (!input.vaultPassphrase || input.vaultPassphrase.trim().length < 8) {
          throw new Error("Enter a vault passphrase (8+ characters) to remember this key on this device.");
        }
        await encryptAndStoreKey({
          connectionId: id,
          providerId: input.providerId,
          apiKey: trimmedKey,
          accountId: input.accountId?.trim() || undefined,
          passphrase: input.vaultPassphrase,
        });
        setVaultUnlocked(true);
        const ids = await listStoredVaultConnectionIds();
        setStoredVaultIds(ids);
      } else {
        await removeStoredKey(id).catch(() => undefined);
        const ids = await listStoredVaultConnectionIds();
        setStoredVaultIds(ids);
      }

      const status: ProviderConnectionStatus = input.testResult
        ? input.testResult.status
        : "not_connected";

      const nowIso = new Date().toISOString();
      const existingConn = connections.find((c) => c.id === id);
      const meta: ProviderConnectionMeta = {
        id,
        providerId: input.providerId,
        connectionName: input.connectionName.trim() || getProviderDefinition(input.providerId).name,
        maskedKey,
        storageMode: input.storageMode,
        defaultModel: input.defaultModel.trim() || getProviderDefinition(input.providerId).defaultModels[0]!.id,
        ...(input.accountId?.trim() ? { accountId: input.accountId.trim() } : {}),
        isDefault: shouldBeDefault,
        priority: input.priority ?? connections.length + 1,
        fallbackEnabled: input.fallbackEnabled ?? true,
        status,
        ...(input.testResult ? {
          lastTestedAt: input.testResult.testedAt,
          lastLatencyMs: input.testResult.latencyMs,
          lastError: input.testResult.ok ? undefined : input.testResult.message.slice(0, 240),
          discoveredModels: input.testResult.models.slice(0, 60),
        } : {}),
        createdAt: existingConn?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };

      setRuntimeKeys((prev) => ({
        ...prev,
        [id]: {
          apiKey: trimmedKey,
          ...(input.accountId?.trim() ? { accountId: input.accountId.trim() } : {}),
        },
      }));

      setConnections((prev) => {
        const next = prev.filter((c) => c.id !== id).map((c) => (shouldBeDefault ? { ...c, isDefault: false } : c));
        next.push(meta);
        return next.sort((a, b) => a.priority - b.priority);
      });

      if (user && user.emailVerified) {
        await saveProviderConnection(user, meta);
      }

      return meta;
    },
    [connections, user],
  );

  const updateConnectionMeta = useCallback(
    async (id: string, patch: Partial<ProviderConnectionMeta>) => {
      let updated: ProviderConnectionMeta | null = null;
      setConnections((prev) =>
        prev
          .map((c) => {
            if (c.id !== id) return c;
            updated = { ...c, ...patch };
            return updated;
          })
          .sort((a, b) => a.priority - b.priority),
      );
      if (user && user.emailVerified && updated) {
        await saveProviderConnection(user, updated);
      }
    },
    [user],
  );

  const setDefaultConnection = useCallback(
    async (id: string) => {
      const nextList = connections.map((c) => ({ ...c, isDefault: c.id === id }));
      setConnections(nextList);
      if (user && user.emailVerified) {
        await Promise.all(nextList.map((c) => saveProviderConnection(user, c)));
      }
    },
    [connections, user],
  );

  const deleteConnection = useCallback(
    async (id: string) => {
      setConnections((prev) => prev.filter((c) => c.id !== id));
      setRuntimeKeys((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await removeStoredKey(id).catch(() => undefined);
      setStoredVaultIds(await listStoredVaultConnectionIds());
      if (user && user.emailVerified) {
        await removeProviderConnection(user, id).catch(() => undefined);
      }
    },
    [user],
  );

  const logAiUsage = useCallback(
    async (entry: Omit<AiUsageLogEntry, "id" | "timestamp">) => {
      const full: AiUsageLogEntry = {
        ...entry,
        id: makeId("use"),
        timestamp: new Date().toISOString(),
      };
      setUsageLogs((prev) => [full, ...prev].slice(0, 120));
      if (user && user.emailVerified) {
        await recordAiUsageLog(user, full);
      }
    },
    [user],
  );

  const logPluginExecution = useCallback(
    async (entry: Omit<PluginExecutionLogEntry, "id" | "executedAt">) => {
      const full: PluginExecutionLogEntry = {
        ...entry,
        id: makeId("plog"),
        executedAt: new Date().toISOString(),
      };
      setPluginLogs((prev) => [full, ...prev].slice(0, 120));
      if (user && user.emailVerified) {
        await recordPluginExecutionLog(user, full);
      }
    },
    [user],
  );

  const testConnectionById = useCallback(
    async (id: string, overrideKey?: RuntimeCredential): Promise<ProviderTestResult> => {
      const conn = connections.find((c) => c.id === id);
      const creds = overrideKey ?? runtimeKeys[id];
      if (!conn || !creds?.apiKey) {
        return {
          ok: false,
          providerId: conn?.providerId ?? "gemini",
          status: "not_connected",
          latencyMs: 0,
          models: [],
          message: "API key is not loaded in memory. Unlock your vault or re-enter your key.",
          testedAt: new Date().toISOString(),
        };
      }

      const res = await fetch("/api/ai/providers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: conn.providerId,
          apiKey: creds.apiKey,
          accountId: creds.accountId ?? conn.accountId,
          model: conn.defaultModel,
        }),
      });
      const result = (await res.json()) as ProviderTestResult;

      await updateConnectionMeta(id, {
        status: result.status,
        lastTestedAt: result.testedAt,
        lastLatencyMs: result.latencyMs,
        lastError: result.ok ? undefined : result.message.slice(0, 240),
        discoveredModels: result.models.length > 0 ? result.models.slice(0, 60) : conn.discoveredModels,
      });

      await logAiUsage({
        providerId: conn.providerId,
        model: conn.defaultModel,
        requestType: "test",
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        latencyMs: result.latencyMs,
        status: result.ok ? "success" : "error",
        fallbackUsed: false,
      });

      return result;
    },
    [connections, logAiUsage, runtimeKeys, updateConnectionMeta],
  );

  const unlockStoredVault = useCallback(async (passphrase: string) => {
    const res = await unlockVault(passphrase);
    setRuntimeKeys((prev) => ({ ...prev, ...res.keys }));
    setVaultUnlocked(true);
    return { unlockedCount: Object.keys(res.keys).length, failedCount: res.failedCount };
  }, []);

  const lockVault = useCallback(() => {
    setRuntimeKeys((prev) => {
      const memoryOnly: Record<string, RuntimeCredential> = {};
      for (const c of connections) {
        if (c.storageMode === "memory" && prev[c.id]) {
          memoryOnly[c.id] = prev[c.id]!;
        }
      }
      return memoryOnly;
    });
    setVaultUnlocked(false);
  }, [connections]);

  const wipeStoredVault = useCallback(async () => {
    await clearVault();
    setStoredVaultIds([]);
    setVaultUnlocked(false);
    setRuntimeKeys({});
    setConnections((prev) => prev.map((c) => (c.storageMode === "encrypted_idb" ? { ...c, storageMode: "memory" } : c)));
  }, []);

  const upsertPluginManifest = useCallback(
    async (manifest: PluginManifest) => {
      setCustomPlugins((prev) => {
        const filtered = prev.filter((p) => p.id !== manifest.id);
        return [...filtered, manifest];
      });
      if (user && user.emailVerified) {
        await saveRestPlugin(user, manifest);
      }
    },
    [user],
  );

  const togglePluginEnabled = useCallback(
    async (pluginId: string) => {
      const custom = customPlugins.find((p) => p.id === pluginId);
      if (custom) {
        const updated = { ...custom, enabled: !custom.enabled, updatedAt: new Date().toISOString() };
        setCustomPlugins((prev) => prev.map((p) => (p.id === pluginId ? updated : p)));
        if (user && user.emailVerified) {
          await saveRestPlugin(user, updated).catch(() => undefined);
        }
        return;
      }
      const existing = plugins.find((p) => p.id === pluginId);
      setPluginStates((prev) => ({
        ...prev,
        [pluginId]: !(prev[pluginId] ?? existing?.enabled ?? true),
      }));
    },
    [customPlugins, plugins, user],
  );

  const removeCustomPlugin = useCallback(
    async (pluginId: string) => {
      setCustomPlugins((prev) => prev.filter((p) => p.id !== pluginId));
      if (user && user.emailVerified) {
        await deleteRestPlugin(user, pluginId).catch(() => undefined);
      }
    },
    [user],
  );

  const installTemplatePlugin = useCallback(
    async (templateId: string): Promise<PluginManifest | null> => {
      const tpl =
        VERIFIED_REST_PLUGIN_TEMPLATES.find((t) => t.id === templateId) ??
        BUILTIN_ECOSYSTEM_PLUGINS.find((t) => t.id === templateId);
      if (!tpl) return null;
      if (tpl.type === "builtin") {
        setPluginStates((prev) => ({ ...prev, [tpl.id]: true }));
        return { ...tpl, enabled: true };
      }
      const now = new Date().toISOString();
      const installed: PluginManifest = { ...tpl, enabled: true, createdAt: now, updatedAt: now };
      await upsertPluginManifest(installed);
      return installed;
    },
    [upsertPluginManifest],
  );

  const value = useMemo<AiPlatformContextValue>(
    () => ({
      connections,
      runtimeKeys,
      defaultConnectionId,
      fallbackChainEnabled,
      setFallbackChainEnabled,
      storedVaultIds,
      vaultUnlocked,
      usageLogs,
      pluginLogs,
      plugins,
      customPlugins,
      syncedWithCloud,
      getKeyForConnection,
      getActiveCredentials,
      addOrUpdateConnection,
      updateConnectionMeta,
      deleteConnection,
      setDefaultConnection,
      testConnectionById,
      unlockStoredVault,
      lockVault,
      wipeStoredVault,
      logAiUsage,
      logPluginExecution,
      upsertPluginManifest,
      togglePluginEnabled,
      removeCustomPlugin,
      installTemplatePlugin,
    }),
    [
      addOrUpdateConnection,
      connections,
      customPlugins,
      defaultConnectionId,
      deleteConnection,
      fallbackChainEnabled,
      getActiveCredentials,
      getKeyForConnection,
      installTemplatePlugin,
      lockVault,
      logAiUsage,
      logPluginExecution,
      pluginLogs,
      plugins,
      removeCustomPlugin,
      runtimeKeys,
      setDefaultConnection,
      storedVaultIds,
      syncedWithCloud,
      testConnectionById,
      togglePluginEnabled,
      unlockStoredVault,
      updateConnectionMeta,
      upsertPluginManifest,
      usageLogs,
      vaultUnlocked,
      wipeStoredVault,
    ],
  );

  return <AiPlatformContext.Provider value={value}>{children}</AiPlatformContext.Provider>;
}

export function useAiPlatform(): AiPlatformContextValue {
  const ctx = useContext(AiPlatformContext);
  if (!ctx) {
    throw new Error("useAiPlatform must be used within AiPlatformProvider");
  }
  return ctx;
}
