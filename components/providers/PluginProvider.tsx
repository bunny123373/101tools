"use client";

import * as React from "react";
import { useFirebase } from "@/components/providers/FirebaseProvider";
import {
  createCustomPluginInCloud,
  deleteCustomPluginInCloud,
  ensureUserProfileReady,
  getPluginSettingsFromCloud,
  listCustomPluginsFromCloud,
  savePluginSettingsToCloud,
  updateCustomPluginInCloud,
} from "@/lib/firebase/db";
import {
  BUILTIN_PLUGINS,
  DEFAULT_ENABLED_BUILTIN_IDS,
  PLUGIN_LIMITS,
  isBuiltinPluginId,
  sanitizeSlashCommand,
  sanitizeWebhookHeaders,
  type BuiltinPlugin,
  type BuiltinPluginId,
  type CustomPlugin,
  type CustomPluginDraft,
} from "@/lib/plugins/registry";

const LOCAL_BUILTIN_KEY = "balu.plugins.builtins.v1";
const LOCAL_CUSTOM_KEY = "balu.plugins.custom.v1";

function readLocalBuiltins(): BuiltinPluginId[] {
  if (typeof window === "undefined") return [...DEFAULT_ENABLED_BUILTIN_IDS];
  try {
    const raw = window.localStorage.getItem(LOCAL_BUILTIN_KEY);
    if (!raw) return [...DEFAULT_ENABLED_BUILTIN_IDS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_ENABLED_BUILTIN_IDS];
    const valid = parsed.filter((v): v is BuiltinPluginId => typeof v === "string" && isBuiltinPluginId(v));
    return [...new Set(valid)];
  } catch {
    return [...DEFAULT_ENABLED_BUILTIN_IDS];
  }
}

function writeLocalBuiltins(ids: BuiltinPluginId[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_BUILTIN_KEY, JSON.stringify(ids));
  } catch {
    // Storage unavailable or full
  }
}

function readLocalCustomPlugins(): CustomPlugin[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CustomPlugin => {
        if (!item || typeof item !== "object") return false;
        const rec = item as Record<string, unknown>;
        return (
          typeof rec.id === "string" &&
          typeof rec.name === "string" &&
          (rec.kind === "prompt" || rec.kind === "webhook")
        );
      })
      .slice(0, PLUGIN_LIMITS.maxCustomPlugins);
  } catch {
    return [];
  }
}

function writeLocalCustomPlugins(plugins: CustomPlugin[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_CUSTOM_KEY, JSON.stringify(plugins));
  } catch {
    // Storage unavailable or full
  }
}

function normalizeDraftToLocalPlugin(draft: CustomPluginDraft, existing?: CustomPlugin): CustomPlugin {
  const now = new Date().toISOString();
  const id = existing?.id ?? `plg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const kind = draft.kind === "webhook" ? "webhook" : "prompt";
  const slashCommand = kind === "prompt" ? sanitizeSlashCommand(draft.slashCommand) : "";
  const webhookUrl = kind === "webhook" ? (draft.webhookUrl ?? "").trim().slice(0, PLUGIN_LIMITS.webhookUrlMax) : "";
  const webhookHeaders = kind === "webhook" ? sanitizeWebhookHeaders(draft.webhookHeaders) : [];

  return {
    id,
    name: draft.name.trim().slice(0, PLUGIN_LIMITS.nameMax),
    description: draft.description.trim().slice(0, PLUGIN_LIMITS.descriptionMax),
    kind,
    enabled: draft.enabled ?? existing?.enabled ?? true,
    ...(kind === "prompt" && slashCommand ? { slashCommand } : {}),
    ...(kind === "prompt" && draft.promptInstruction?.trim()
      ? { promptInstruction: draft.promptInstruction.trim().slice(0, PLUGIN_LIMITS.promptInstructionMax) }
      : {}),
    ...(kind === "prompt" ? { outputStyle: draft.outputStyle === "docs" ? "docs" : "chat" } : {}),
    ...(kind === "webhook" && webhookUrl ? { webhookUrl } : {}),
    ...(kind === "webhook" ? { webhookMethod: draft.webhookMethod === "GET" ? "GET" : "POST" } : {}),
    ...(kind === "webhook" && webhookHeaders.length > 0 ? { webhookHeaders } : {}),
    ...(kind === "webhook" && draft.webhookBodyTemplate?.trim()
      ? { webhookBodyTemplate: draft.webhookBodyTemplate.trim().slice(0, PLUGIN_LIMITS.webhookBodyTemplateMax) }
      : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export interface PluginContextValue {
  builtins: readonly BuiltinPlugin[];
  enabledBuiltinIds: BuiltinPluginId[];
  customPlugins: CustomPlugin[];
  hydrated: boolean;
  syncing: boolean;
  isBuiltinEnabled: (id: BuiltinPluginId) => boolean;
  toggleBuiltin: (id: BuiltinPluginId, enabled?: boolean) => Promise<void>;
  createCustomPlugin: (draft: CustomPluginDraft) => Promise<CustomPlugin>;
  updateCustomPlugin: (pluginId: string, draft: CustomPluginDraft) => Promise<CustomPlugin>;
  toggleCustomPlugin: (pluginId: string, enabled?: boolean) => Promise<void>;
  deleteCustomPlugin: (pluginId: string) => Promise<void>;
  enabledPromptPlugins: CustomPlugin[];
  enabledWebhookPlugins: CustomPlugin[];
  activePluginCount: number;
}

const PluginContext = React.createContext<PluginContextValue | null>(null);

export function PluginProvider({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useFirebase();
  const [enabledBuiltinIds, setEnabledBuiltinIds] = React.useState<BuiltinPluginId[]>([
    ...DEFAULT_ENABLED_BUILTIN_IDS,
  ]);
  const [customPlugins, setCustomPlugins] = React.useState<CustomPlugin[]>([]);
  const [hydrated, setHydrated] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);

  const enabledBuiltinIdsRef = React.useRef<BuiltinPluginId[]>([...DEFAULT_ENABLED_BUILTIN_IDS]);

  React.useEffect(() => {
    enabledBuiltinIdsRef.current = enabledBuiltinIds;
  }, [enabledBuiltinIds]);

  // Hydrate immediately from localStorage so UI is instant and never flashes.
  React.useEffect(() => {
    const initialBuiltins = readLocalBuiltins();
    enabledBuiltinIdsRef.current = initialBuiltins;
    setEnabledBuiltinIds(initialBuiltins);
    setCustomPlugins(readLocalCustomPlugins());
    setHydrated(true);
  }, []);

  // Cloud sync when a signed-in Google account is available.
  React.useEffect(() => {
    if (!hydrated || !authReady || !user || !user.emailVerified) return;
    let cancelled = false;
    setSyncing(true);

    void (async () => {
      try {
        // Confirm parent /users/{uid} exists before querying Master-Gated subcollections.
        const profileReady = await ensureUserProfileReady(user);
        if (cancelled || !profileReady) return;

        const [cloudBuiltins, cloudCustom] = await Promise.all([
          getPluginSettingsFromCloud(user),
          listCustomPluginsFromCloud(user),
        ]);
        if (cancelled) return;

        if (cloudBuiltins !== null) {
          enabledBuiltinIdsRef.current = cloudBuiltins;
          setEnabledBuiltinIds(cloudBuiltins);
          writeLocalBuiltins(cloudBuiltins);
        } else {
          const localBuiltins = readLocalBuiltins();
          await savePluginSettingsToCloud(user, localBuiltins);
        }

        if (cloudCustom !== null) {
          setCustomPlugins(cloudCustom);
          writeLocalCustomPlugins(cloudCustom);
        }
      } catch (error) {
        console.warn("[PluginProvider] Cloud sync deferred:", error);
      } finally {
        if (!cancelled) setSyncing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, hydrated, user]);

  const isBuiltinEnabled = React.useCallback(
    (id: BuiltinPluginId) => enabledBuiltinIds.includes(id),
    [enabledBuiltinIds],
  );

  const toggleBuiltin = React.useCallback(
    async (id: BuiltinPluginId, explicit?: boolean) => {
      const prev = enabledBuiltinIdsRef.current;
      const currentlyOn = prev.includes(id);
      const turnOn = explicit !== undefined ? explicit : !currentlyOn;
      const next = turnOn ? [...new Set([...prev, id])] : prev.filter((item) => item !== id);

      enabledBuiltinIdsRef.current = next;
      setEnabledBuiltinIds(next);
      writeLocalBuiltins(next);

      if (user && user.emailVerified) {
        try {
          const profileReady = await ensureUserProfileReady(user);
          if (profileReady) {
            await savePluginSettingsToCloud(user, next);
          }
        } catch (error) {
          console.warn("[PluginProvider] Failed to sync built-in toggle:", error);
        }
      }
    },
    [user],
  );

  const createCustomPlugin = React.useCallback(
    async (draft: CustomPluginDraft): Promise<CustomPlugin> => {
      if (customPlugins.length >= PLUGIN_LIMITS.maxCustomPlugins) {
        throw new Error(`You can save up to ${PLUGIN_LIMITS.maxCustomPlugins} custom plugins.`);
      }

      if (user && user.emailVerified) {
        const profileReady = await ensureUserProfileReady(user);
        if (profileReady) {
          const created = await createCustomPluginInCloud(user, draft);
          setCustomPlugins((prev) => {
            const next = [created, ...prev.filter((item) => item.id !== created.id)];
            writeLocalCustomPlugins(next);
            return next;
          });
          return created;
        }
      }

      const localCreated = normalizeDraftToLocalPlugin(draft);
      setCustomPlugins((prev) => {
        const next = [localCreated, ...prev];
        writeLocalCustomPlugins(next);
        return next;
      });
      return localCreated;
    },
    [customPlugins.length, user],
  );

  const updateCustomPlugin = React.useCallback(
    async (pluginId: string, draft: CustomPluginDraft): Promise<CustomPlugin> => {
      const existing = customPlugins.find((item) => item.id === pluginId);

      if (user && user.emailVerified) {
        const profileReady = await ensureUserProfileReady(user);
        if (profileReady) {
          const updated = await updateCustomPluginInCloud(user, pluginId, draft, existing?.createdAt);
          setCustomPlugins((prev) => {
            const next = prev.map((item) => (item.id === pluginId ? updated : item));
            writeLocalCustomPlugins(next);
            return next;
          });
          return updated;
        }
      }

      const localUpdated = normalizeDraftToLocalPlugin(draft, existing);
      setCustomPlugins((prev) => {
        const next = prev.map((item) => (item.id === pluginId ? localUpdated : item));
        writeLocalCustomPlugins(next);
        return next;
      });
      return localUpdated;
    },
    [customPlugins, user],
  );

  const toggleCustomPlugin = React.useCallback(
    async (pluginId: string, explicit?: boolean) => {
      const target = customPlugins.find((item) => item.id === pluginId);
      if (!target) return;
      const nextEnabled = explicit !== undefined ? explicit : !target.enabled;

      setCustomPlugins((prev) => {
        const next = prev.map((item) =>
          item.id === pluginId
            ? { ...item, enabled: nextEnabled, updatedAt: new Date().toISOString() }
            : item,
        );
        writeLocalCustomPlugins(next);
        return next;
      });

      if (user && user.emailVerified) {
        try {
          const profileReady = await ensureUserProfileReady(user);
          if (profileReady) {
            await updateCustomPluginInCloud(
              user,
              pluginId,
              {
                name: target.name,
                description: target.description,
                kind: target.kind,
                enabled: nextEnabled,
                slashCommand: target.slashCommand,
                promptInstruction: target.promptInstruction,
                outputStyle: target.outputStyle,
                webhookUrl: target.webhookUrl,
                webhookMethod: target.webhookMethod,
                webhookHeaders: target.webhookHeaders,
                webhookBodyTemplate: target.webhookBodyTemplate,
              },
              target.createdAt,
              true,
            );
          }
        } catch (error) {
          console.warn("[PluginProvider] Failed to toggle custom plugin in cloud:", error);
        }
      }
    },
    [customPlugins, user],
  );

  const deleteCustomPlugin = React.useCallback(
    async (pluginId: string) => {
      setCustomPlugins((prev) => {
        const next = prev.filter((item) => item.id !== pluginId);
        writeLocalCustomPlugins(next);
        return next;
      });

      if (user && user.emailVerified) {
        const profileReady = await ensureUserProfileReady(user);
        if (profileReady) {
          await deleteCustomPluginInCloud(user, pluginId);
        }
      }
    },
    [user],
  );

  const enabledPromptPlugins = React.useMemo(
    () => customPlugins.filter((plugin) => plugin.kind === "prompt" && plugin.enabled),
    [customPlugins],
  );

  const enabledWebhookPlugins = React.useMemo(
    () => customPlugins.filter((plugin) => plugin.kind === "webhook" && plugin.enabled),
    [customPlugins],
  );

  const activePluginCount = React.useMemo(
    () => enabledBuiltinIds.length + customPlugins.filter((plugin) => plugin.enabled).length,
    [enabledBuiltinIds.length, customPlugins],
  );

  const value = React.useMemo<PluginContextValue>(
    () => ({
      builtins: BUILTIN_PLUGINS,
      enabledBuiltinIds,
      customPlugins,
      hydrated,
      syncing,
      isBuiltinEnabled,
      toggleBuiltin,
      createCustomPlugin,
      updateCustomPlugin,
      toggleCustomPlugin,
      deleteCustomPlugin,
      enabledPromptPlugins,
      enabledWebhookPlugins,
      activePluginCount,
    }),
    [
      enabledBuiltinIds,
      customPlugins,
      hydrated,
      syncing,
      isBuiltinEnabled,
      toggleBuiltin,
      createCustomPlugin,
      updateCustomPlugin,
      toggleCustomPlugin,
      deleteCustomPlugin,
      enabledPromptPlugins,
      enabledWebhookPlugins,
      activePluginCount,
    ],
  );

  return <PluginContext.Provider value={value}>{children}</PluginContext.Provider>;
}

export function usePlugins(): PluginContextValue {
  const ctx = React.useContext(PluginContext);
  if (!ctx) {
    throw new Error("usePlugins must be used within a PluginProvider.");
  }
  return ctx;
}
