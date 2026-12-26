"use client";

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { db } from "./client";
import type {
  AiUsageLogEntry,
  ProviderConnectionMeta,
} from "@/lib/ai-platform/types";
import type {
  PluginExecutionLogEntry,
  PluginManifest,
} from "@/lib/plugins/manifest";

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{2,80}$/;

function cleanId(raw: string): string | null {
  return SAFE_ID_RE.test(raw) ? raw : null;
}

/* ------------------------------------------------------------------ */
/*  Provider Connections (NON-SECRET METADATA ONLY — NO PLAINTEXT KEYS) */
/* ------------------------------------------------------------------ */

export async function listProviderConnections(
  user: User,
): Promise<ProviderConnectionMeta[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", user.uid, "providerConnections"),
        orderBy("priority", "asc"),
        limit(30),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        providerId: data.providerId as ProviderConnectionMeta["providerId"],
        connectionName: String(data.connectionName ?? "Connection"),
        maskedKey: String(data.maskedKey ?? "••••"),
        storageMode: (data.storageMode === "encrypted_idb" ? "encrypted_idb" : "memory"),
        defaultModel: String(data.defaultModel ?? ""),
        accountId: typeof data.accountId === "string" ? data.accountId : undefined,
        isDefault: Boolean(data.isDefault),
        priority: Number(data.priority ?? 1),
        fallbackEnabled: data.fallbackEnabled !== false,
        status: (data.status as ProviderConnectionMeta["status"]) ?? "not_connected",
        lastTestedAt: typeof data.lastTestedAt === "string" ? data.lastTestedAt : undefined,
        lastLatencyMs: typeof data.lastLatencyMs === "number" ? data.lastLatencyMs : undefined,
        lastError: typeof data.lastError === "string" ? data.lastError : undefined,
        discoveredModels: Array.isArray(data.discoveredModels)
          ? (data.discoveredModels as string[]).slice(0, 60)
          : undefined,
        createdAt: typeof data.createdAt === "string" ? data.createdAt : new Date().toISOString(),
        updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
      };
    });
  } catch {
    return [];
  }
}

export async function saveProviderConnection(
  user: User,
  meta: ProviderConnectionMeta,
): Promise<void> {
  const safeId = cleanId(meta.id);
  if (!safeId) throw new Error("Invalid connection ID.");

  // Enforce masked-only invariant before writing to Firestore.
  if (!meta.maskedKey.includes("•") || meta.maskedKey.length > 40) {
    throw new Error("Refusing to store unmasked credential metadata.");
  }

  const ref = doc(db, "users", user.uid, "providerConnections", safeId);
  await setDoc(ref, {
    ownerId: user.uid,
    providerId: meta.providerId,
    connectionName: meta.connectionName.slice(0, 80),
    maskedKey: meta.maskedKey.slice(0, 40),
    storageMode: meta.storageMode,
    defaultModel: meta.defaultModel.slice(0, 160),
    ...(meta.accountId ? { accountId: meta.accountId.slice(0, 64) } : {}),
    isDefault: meta.isDefault,
    priority: Math.min(50, Math.max(1, Math.round(meta.priority))),
    fallbackEnabled: meta.fallbackEnabled,
    status: meta.status,
    ...(meta.lastTestedAt ? { lastTestedAt: meta.lastTestedAt.slice(0, 40) } : {}),
    ...(typeof meta.lastLatencyMs === "number"
      ? { lastLatencyMs: Math.min(120000, Math.max(0, Math.round(meta.lastLatencyMs))) }
      : {}),
    ...(meta.lastError ? { lastError: meta.lastError.slice(0, 240) } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function removeProviderConnection(
  user: User,
  connectionId: string,
): Promise<void> {
  const safeId = cleanId(connectionId);
  if (!safeId) return;
  await deleteDoc(doc(db, "users", user.uid, "providerConnections", safeId));
}

/* ------------------------------------------------------------------ */
/*  AI Usage History (append-only provider-returned metrics)            */
/* ------------------------------------------------------------------ */

export async function listAiUsageLogs(user: User): Promise<AiUsageLogEntry[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", user.uid, "aiUsage"),
        orderBy("createdAt", "desc"),
        limit(100),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        providerId: data.providerId as AiUsageLogEntry["providerId"],
        model: String(data.model ?? ""),
        requestType: (data.requestType as AiUsageLogEntry["requestType"]) ?? "chat",
        inputTokens: typeof data.inputTokens === "number" ? data.inputTokens : null,
        outputTokens: typeof data.outputTokens === "number" ? data.outputTokens : null,
        totalTokens: typeof data.totalTokens === "number" ? data.totalTokens : null,
        latencyMs: Number(data.latencyMs ?? 0),
        status: data.status === "error" ? "error" : "success",
        fallbackUsed: Boolean(data.fallbackUsed),
        timestamp: typeof data.timestamp === "string" ? data.timestamp : new Date().toISOString(),
      };
    });
  } catch {
    return [];
  }
}

export async function recordAiUsageLog(
  user: User,
  entry: AiUsageLogEntry,
): Promise<void> {
  try {
    const safeId = cleanId(entry.id) ?? `u_${Date.now()}`;
    await setDoc(doc(db, "users", user.uid, "aiUsage", safeId), {
      ownerId: user.uid,
      providerId: entry.providerId,
      model: entry.model.slice(0, 160),
      requestType: entry.requestType,
      ...(typeof entry.inputTokens === "number" ? { inputTokens: Math.max(0, Math.round(entry.inputTokens)) } : {}),
      ...(typeof entry.outputTokens === "number" ? { outputTokens: Math.max(0, Math.round(entry.outputTokens)) } : {}),
      ...(typeof entry.totalTokens === "number" ? { totalTokens: Math.max(0, Math.round(entry.totalTokens)) } : {}),
      latencyMs: Math.min(180000, Math.max(0, Math.round(entry.latencyMs))),
      status: entry.status,
      fallbackUsed: Boolean(entry.fallbackUsed),
      timestamp: entry.timestamp.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking telemetry failure must never break AI responses.
  }
}

/* ------------------------------------------------------------------ */
/*  Plugin Execution Logs (duration, status, sanitizedError ONLY)      */
/* ------------------------------------------------------------------ */

export async function listPluginExecutionLogs(
  user: User,
): Promise<PluginExecutionLogEntry[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, "users", user.uid, "pluginExecutionLogs"),
        orderBy("createdAt", "desc"),
        limit(100),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        pluginId: String(data.pluginId ?? ""),
        pluginName: String(data.pluginName ?? ""),
        actionId: String(data.actionId ?? ""),
        method: String(data.method ?? "GET"),
        status: (data.status as PluginExecutionLogEntry["status"]) ?? "error",
        httpStatus: typeof data.httpStatus === "number" ? data.httpStatus : undefined,
        durationMs: Number(data.durationMs ?? 0),
        sanitizedError: typeof data.sanitizedError === "string" ? data.sanitizedError : undefined,
        executedAt: typeof data.executedAt === "string" ? data.executedAt : new Date().toISOString(),
      };
    });
  } catch {
    return [];
  }
}

export async function recordPluginExecutionLog(
  user: User,
  entry: PluginExecutionLogEntry,
): Promise<void> {
  try {
    const safeId = cleanId(entry.id) ?? `p_${Date.now()}`;
    await setDoc(doc(db, "users", user.uid, "pluginExecutionLogs", safeId), {
      ownerId: user.uid,
      pluginId: entry.pluginId.slice(0, 80),
      pluginName: entry.pluginName.slice(0, 80),
      actionId: entry.actionId.slice(0, 60),
      method: entry.method.slice(0, 10),
      status: entry.status,
      ...(typeof entry.httpStatus === "number" ? { httpStatus: Math.round(entry.httpStatus) } : {}),
      durationMs: Math.min(180000, Math.max(0, Math.round(entry.durationMs))),
      ...(entry.sanitizedError ? { sanitizedError: entry.sanitizedError.slice(0, 240) } : {}),
      executedAt: entry.executedAt.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking log write
  }
}

/* ------------------------------------------------------------------ */
/*  Custom REST API Plugin Manifests (non-secret JSON manifest)        */
/* ------------------------------------------------------------------ */

export async function listRestPlugins(user: User): Promise<PluginManifest[]> {
  try {
    const snap = await getDocs(
      query(collection(db, "users", user.uid, "restPlugins"), limit(40)),
    );
    const out: PluginManifest[] = [];
    for (const d of snap.docs) {
      const data = d.data() as { manifestJson?: string };
      if (typeof data.manifestJson === "string") {
        try {
          out.push(JSON.parse(data.manifestJson) as PluginManifest);
        } catch {
          // Skip malformed entries
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function saveRestPlugin(
  user: User,
  manifest: PluginManifest,
): Promise<void> {
  const safeId = cleanId(manifest.id);
  if (!safeId) throw new Error("Invalid plugin ID.");
  const json = JSON.stringify(manifest);
  if (json.length > 28000) throw new Error("Plugin manifest exceeds 28 KB storage limit.");

  await setDoc(doc(db, "users", user.uid, "restPlugins", safeId), {
    ownerId: user.uid,
    name: manifest.name.slice(0, 80),
    category: manifest.category,
    enabled: Boolean(manifest.enabled),
    manifestJson: json,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteRestPlugin(
  user: User,
  pluginId: string,
): Promise<void> {
  const safeId = cleanId(pluginId);
  if (!safeId) return;
  await deleteDoc(doc(db, "users", user.uid, "restPlugins", safeId));
}
