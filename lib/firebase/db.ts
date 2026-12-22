"use client";

import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./client";
import {
  PLUGIN_LIMITS,
  SLASH_COMMAND_RE,
  isBuiltinPluginId,
  sanitizeSlashCommand,
  sanitizeWebhookHeaders,
  type BuiltinPluginId,
  type CustomPlugin,
  type CustomPluginDraft,
} from "@/lib/plugins/registry";
import {
  CHAT_THREAD_LIMITS,
  parseStoredMessages,
  sanitizePreview,
  sanitizeTitle,
  serializeMessagesForStorage,
  sortThreads,
  truncateToUtf8Bytes,
  type SavedChatThread,
} from "@/lib/ai/chat-threads";
import {
  IMAGE_DATA_URL_PREFIX_RE,
  IMAGE_GALLERY_LIMITS,
  sanitizeAiImageRecord,
  sortAiImages,
  type SavedAiImage,
} from "@/lib/ai/image-gallery";

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_REQUEST_CATEGORIES = new Set([
  "image",
  "pdf",
  "video",
  "audio",
  "text",
  "ai",
  "developer",
  "other",
]);
const VALID_HISTORY_CATEGORIES = new Set([
  "image",
  "pdf",
  "video",
  "audio",
  "text",
  "ai",
  "developer",
]);
const VALID_PROCESSING = new Set(["local", "server", "ai"]);

function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : `doc_${Date.now()}`;
}

function sanitizeFavoriteIds(ids: string[]): string[] {
  const unique = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim().slice(0, 120);
    if (trimmed.length >= 1 && VALID_ID_RE.test(trimmed)) {
      unique.add(trimmed);
      if (unique.size >= 120) break;
    }
  }
  return [...unique];
}

function toIsoString(ts: unknown): string {
  if (ts && typeof ts === "object" && "toDate" in ts && typeof (ts as Timestamp).toDate === "function") {
    return (ts as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function isTransientOfflineError(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? "";
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === "unavailable" ||
    message.includes("client is offline") ||
    message.includes("could not reach cloud firestore backend")
  );
}

/* ------------------------------------------------------------------ */
/*  User Profile & Synced Favourites                                   */
/* ------------------------------------------------------------------ */

const inFlightUserProfileOps = new Map<string, Promise<string[]>>();
const confirmedUserProfileUids = new Set<string>();

export async function ensureUserProfile(
  user: User,
  localFavoriteIds: string[],
): Promise<string[]> {
  const safeLocal = sanitizeFavoriteIds(localFavoriteIds);
  const existingOp = inFlightUserProfileOps.get(user.uid);
  if (existingOp) {
    return existingOp;
  }

  const run = (async (): Promise<string[]> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, "users", user.uid);

    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          displayName: (user.displayName ?? "").trim().slice(0, 120),
          email: (user.email ?? "").trim().slice(0, 254),
          favoriteIds: safeLocal,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        confirmedUserProfileUids.add(user.uid);
        return safeLocal;
      }

      confirmedUserProfileUids.add(user.uid);
      const data = snap.data();
      const remoteFavs = Array.isArray(data.favoriteIds)
        ? sanitizeFavoriteIds(data.favoriteIds.filter((v): v is string => typeof v === "string"))
        : [];
      const merged = sanitizeFavoriteIds([...remoteFavs, ...safeLocal]);

      // Skip no-op write if cloud already matches merged favourites.
      const same =
        merged.length === remoteFavs.length &&
        merged.every((id, index) => id === remoteFavs[index]);
      if (!same) {
        await updateDoc(ref, {
          favoriteIds: merged,
          displayName: (user.displayName ?? "").trim().slice(0, 120),
          email: (user.email ?? "").trim().slice(0, 254),
          updatedAt: serverTimestamp(),
        });
      }
      return merged;
    } catch (error) {
      // When the device is transiently offline, keep local favourites working
      // and let FirebaseProvider retry once connectivity returns.
      if (isTransientOfflineError(error)) {
        return safeLocal;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    } finally {
      inFlightUserProfileOps.delete(user.uid);
    }
  })();

  inFlightUserProfileOps.set(user.uid, run);
  return run;
}

export async function ensureUserProfileReady(user: User): Promise<boolean> {
  if (confirmedUserProfileUids.has(user.uid)) {
    return true;
  }
  await ensureUserProfile(user, []);
  return confirmedUserProfileUids.has(user.uid);
}

export async function syncUserFavorites(user: User, favoriteIds: string[]): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  const safeFavs = sanitizeFavoriteIds(favoriteIds);

  try {
    await updateDoc(ref, {
      favoriteIds: safeFavs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isTransientOfflineError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* ------------------------------------------------------------------ */
/*  Tool Job History Subcollection (/users/{uid}/history/{entryId})    */
/* ------------------------------------------------------------------ */

export interface CloudHistoryPayload {
  id: string;
  toolId: string;
  category: string;
  processing: string;
  status: "success" | "error";
  fileCount: number;
  fileName?: string;
  inputBytes?: number;
  outputBytes?: number;
}

export async function saveHistoryEntryToCloud(
  user: User,
  entry: CloudHistoryPayload,
): Promise<void> {
  const entryId = sanitizeId(entry.id, 128);
  const path = `users/${user.uid}/history/${entryId}`;

  if (!VALID_HISTORY_CATEGORIES.has(entry.category) || !VALID_PROCESSING.has(entry.processing)) {
    return;
  }

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    toolId: sanitizeId(entry.toolId, 120),
    category: entry.category,
    processing: entry.processing,
    status: entry.status === "error" ? "error" : "success",
    fileCount: Math.max(0, Math.min(1000, Math.floor(entry.fileCount || 0))),
    createdAt: serverTimestamp(),
  };

  if (entry.fileName && entry.fileName.trim().length > 0) {
    payload.fileName = entry.fileName.trim().slice(0, 255);
  }
  if (typeof entry.inputBytes === "number" && Number.isFinite(entry.inputBytes) && entry.inputBytes >= 0) {
    payload.inputBytes = Math.floor(entry.inputBytes);
  }
  if (typeof entry.outputBytes === "number" && Number.isFinite(entry.outputBytes) && entry.outputBytes >= 0) {
    payload.outputBytes = Math.floor(entry.outputBytes);
  }

  try {
    await setDoc(doc(db, "users", user.uid, "history", entryId), payload);
  } catch (error) {
    if (isTransientOfflineError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/* ------------------------------------------------------------------ */
/*  Tool Requests (/toolRequests/{requestId})                          */
/* ------------------------------------------------------------------ */

export type CloudRequestStatus = "pending" | "planned" | "completed" | "declined";

export interface CloudToolRequest {
  id: string;
  ownerId: string;
  toolName: string;
  category: string;
  description: string;
  reason?: string;
  email?: string;
  status: CloudRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export async function createToolRequestInFirestore(
  user: User,
  input: {
    toolName: string;
    category: string;
    description: string;
    reason?: string;
    email?: string;
  },
): Promise<string> {
  const requestId = sanitizeId(`req_${crypto.randomUUID()}`, 128);
  const path = `toolRequests/${requestId}`;

  const toolName = input.toolName.trim().slice(0, 120);
  const category = VALID_REQUEST_CATEGORIES.has(input.category) ? input.category : "other";
  const description = input.description.trim().slice(0, 2000);
  const reason = input.reason?.trim().slice(0, 2000);
  const email = (input.email?.trim() || user.email || "").slice(0, 254);

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    toolName,
    category,
    description,
    status: "pending",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (reason) payload.reason = reason;
  if (email) payload.email = email;

  try {
    await setDoc(doc(db, "toolRequests", requestId), payload);
    return requestId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listToolRequestsFromFirestore(
  user: User,
  isAdmin: boolean,
): Promise<CloudToolRequest[]> {
  const path = "toolRequests";
  try {
    const baseRef = collection(db, "toolRequests");
    const q = isAdmin
      ? query(baseRef, orderBy("createdAt", "desc"), limit(50))
      : query(baseRef, where("ownerId", "==", user.uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? ""),
        toolName: String(data.toolName ?? ""),
        category: String(data.category ?? "other"),
        description: String(data.description ?? ""),
        ...(typeof data.reason === "string" && data.reason ? { reason: data.reason } : {}),
        ...(typeof data.email === "string" && data.email ? { email: data.email } : {}),
        status: (data.status as CloudRequestStatus) ?? "pending",
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateToolRequestStatusInFirestore(
  requestId: string,
  status: CloudRequestStatus,
): Promise<void> {
  const safeId = sanitizeId(requestId, 128);
  const path = `toolRequests/${safeId}`;
  try {
    await updateDoc(doc(db, "toolRequests", safeId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteToolRequestInFirestore(requestId: string): Promise<void> {
  const safeId = sanitizeId(requestId, 128);
  const path = `toolRequests/${safeId}`;
  try {
    await deleteDoc(doc(db, "toolRequests", safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ------------------------------------------------------------------ */
/*  Contact Messages (/contactMessages/{messageId})                    */
/* ------------------------------------------------------------------ */

export interface CloudContactMessage {
  id: string;
  ownerId: string;
  name: string;
  email: string;
  message: string;
  context?: string;
  createdAt: string;
}

export async function createContactMessageInFirestore(
  user: User,
  input: {
    name: string;
    email: string;
    message: string;
    context?: string;
  },
): Promise<string> {
  const messageId = sanitizeId(`msg_${crypto.randomUUID()}`, 128);
  const path = `contactMessages/${messageId}`;

  const name = input.name.trim().slice(0, 120);
  const email = input.email.trim().slice(0, 254);
  const message = input.message.trim().slice(0, 4000);
  const context = input.context?.trim().slice(0, 500);

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    name,
    email,
    message,
    createdAt: serverTimestamp(),
  };
  if (context) payload.context = context;

  try {
    await setDoc(doc(db, "contactMessages", messageId), payload);
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listContactMessagesFromFirestore(
  user: User,
  isAdmin: boolean,
): Promise<CloudContactMessage[]> {
  const path = "contactMessages";
  try {
    const baseRef = collection(db, "contactMessages");
    const q = isAdmin
      ? query(baseRef, orderBy("createdAt", "desc"), limit(50))
      : query(baseRef, where("ownerId", "==", user.uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? ""),
        name: String(data.name ?? ""),
        email: String(data.email ?? ""),
        message: String(data.message ?? ""),
        ...(typeof data.context === "string" && data.context ? { context: data.context } : {}),
        createdAt: toIsoString(data.createdAt),
      };
    });
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/* ------------------------------------------------------------------ */
/*  Plugins (/users/{uid}/pluginSettings/state & customPlugins)        */
/* ------------------------------------------------------------------ */

function sanitizeBuiltinIds(ids: string[]): BuiltinPluginId[] {
  const unique = new Set<BuiltinPluginId>();
  for (const id of ids) {
    if (isBuiltinPluginId(id)) {
      unique.add(id);
    }
  }
  return [...unique];
}

function mapDocToCustomPlugin(id: string, data: Record<string, unknown>): CustomPlugin {
  const kind = data.kind === "webhook" ? "webhook" : "prompt";
  return {
    id,
    name: typeof data.name === "string" ? data.name : "Untitled Plugin",
    description: typeof data.description === "string" ? data.description : "",
    kind,
    enabled: data.enabled !== false,
    ...(typeof data.slashCommand === "string" && data.slashCommand
      ? { slashCommand: data.slashCommand }
      : {}),
    ...(typeof data.promptInstruction === "string" && data.promptInstruction
      ? { promptInstruction: data.promptInstruction }
      : {}),
    ...(data.outputStyle === "docs" || data.outputStyle === "chat"
      ? { outputStyle: data.outputStyle }
      : {}),
    ...(typeof data.webhookUrl === "string" && data.webhookUrl
      ? { webhookUrl: data.webhookUrl }
      : {}),
    ...(data.webhookMethod === "GET" || data.webhookMethod === "POST"
      ? { webhookMethod: data.webhookMethod }
      : {}),
    ...(Array.isArray(data.webhookHeaders)
      ? {
          webhookHeaders: sanitizeWebhookHeaders(
            data.webhookHeaders.filter((v): v is string => typeof v === "string"),
          ),
        }
      : {}),
    ...(typeof data.webhookBodyTemplate === "string" && data.webhookBodyTemplate
      ? { webhookBodyTemplate: data.webhookBodyTemplate }
      : {}),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function buildCustomPluginFields(draft: CustomPluginDraft): {
  kind: "prompt" | "webhook";
  name: string;
  description: string;
  enabled: boolean;
  slashCommand?: string;
  promptInstruction?: string;
  outputStyle?: "docs" | "chat";
  webhookUrl?: string;
  webhookMethod?: "GET" | "POST";
  webhookHeaders?: string[];
  webhookBodyTemplate?: string;
} {
  const kind = draft.kind === "webhook" ? "webhook" : "prompt";
  const name = draft.name.trim().slice(0, PLUGIN_LIMITS.nameMax);
  if (name.length < 2) {
    throw new Error("Plugin name must be at least 2 characters.");
  }
  const description = draft.description.trim().slice(0, PLUGIN_LIMITS.descriptionMax);
  const enabled = draft.enabled !== false;

  if (kind === "prompt") {
    const slash = sanitizeSlashCommand(draft.slashCommand);
    const validSlash = slash && SLASH_COMMAND_RE.test(slash) ? slash : undefined;
    const promptInstruction = draft.promptInstruction
      ?.trim()
      .slice(0, PLUGIN_LIMITS.promptInstructionMax);
    return {
      kind,
      name,
      description,
      enabled,
      ...(validSlash ? { slashCommand: validSlash } : {}),
      ...(promptInstruction ? { promptInstruction } : {}),
      outputStyle: draft.outputStyle === "docs" ? "docs" : "chat",
    };
  }

  const webhookUrl = (draft.webhookUrl ?? "").trim().slice(0, PLUGIN_LIMITS.webhookUrlMax);
  if (!/^https:\/\/.+$/i.test(webhookUrl)) {
    throw new Error("Webhook URL must start with https://");
  }
  const webhookHeaders = sanitizeWebhookHeaders(draft.webhookHeaders);
  const webhookBodyTemplate = draft.webhookBodyTemplate
    ?.trim()
    .slice(0, PLUGIN_LIMITS.webhookBodyTemplateMax);

  return {
    kind,
    name,
    description,
    enabled,
    webhookUrl,
    webhookMethod: draft.webhookMethod === "GET" ? "GET" : "POST",
    ...(webhookHeaders.length > 0 ? { webhookHeaders } : {}),
    ...(webhookBodyTemplate ? { webhookBodyTemplate } : {}),
  };
}

export async function getPluginSettingsFromCloud(
  user: User,
): Promise<BuiltinPluginId[] | null> {
  const path = `users/${user.uid}/pluginSettings/state`;
  try {
    const snap = await getDoc(doc(db, "users", user.uid, "pluginSettings", "state"));
    if (!snap.exists()) return null;
    const data = snap.data();
    const raw = Array.isArray(data.enabledBuiltinIds)
      ? data.enabledBuiltinIds.filter((v): v is string => typeof v === "string")
      : [];
    return sanitizeBuiltinIds(raw);
  } catch (error) {
    if (isTransientOfflineError(error)) return null;
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePluginSettingsToCloud(
  user: User,
  enabledBuiltinIds: BuiltinPluginId[],
): Promise<void> {
  const path = `users/${user.uid}/pluginSettings/state`;
  const ref = doc(db, "users", user.uid, "pluginSettings", "state");
  const safeIds = sanitizeBuiltinIds(enabledBuiltinIds);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        enabledBuiltinIds: safeIds,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        enabledBuiltinIds: safeIds,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (isTransientOfflineError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listCustomPluginsFromCloud(
  user: User,
): Promise<CustomPlugin[] | null> {
  const path = `users/${user.uid}/customPlugins`;
  try {
    const q = query(
      collection(db, "users", user.uid, "customPlugins"),
      where("ownerId", "==", user.uid),
      limit(PLUGIN_LIMITS.maxCustomPlugins),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapDocToCustomPlugin(d.id, d.data()));
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    if (isTransientOfflineError(error)) return null;
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCustomPluginInCloud(
  user: User,
  draft: CustomPluginDraft,
): Promise<CustomPlugin> {
  const pluginId = sanitizeId(`plg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, 128);
  const path = `users/${user.uid}/customPlugins/${pluginId}`;
  const fields = buildCustomPluginFields(draft);

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    name: fields.name,
    description: fields.description,
    kind: fields.kind,
    enabled: fields.enabled,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (fields.slashCommand) payload.slashCommand = fields.slashCommand;
  if (fields.promptInstruction) payload.promptInstruction = fields.promptInstruction;
  if (fields.outputStyle) payload.outputStyle = fields.outputStyle;
  if (fields.webhookUrl) payload.webhookUrl = fields.webhookUrl;
  if (fields.webhookMethod) payload.webhookMethod = fields.webhookMethod;
  if (fields.webhookHeaders) payload.webhookHeaders = fields.webhookHeaders;
  if (fields.webhookBodyTemplate) payload.webhookBodyTemplate = fields.webhookBodyTemplate;

  try {
    await setDoc(doc(db, "users", user.uid, "customPlugins", pluginId), payload);
    const now = new Date().toISOString();
    return {
      id: pluginId,
      name: fields.name,
      description: fields.description,
      kind: fields.kind,
      enabled: fields.enabled,
      ...(fields.slashCommand ? { slashCommand: fields.slashCommand } : {}),
      ...(fields.promptInstruction ? { promptInstruction: fields.promptInstruction } : {}),
      ...(fields.outputStyle ? { outputStyle: fields.outputStyle } : {}),
      ...(fields.webhookUrl ? { webhookUrl: fields.webhookUrl } : {}),
      ...(fields.webhookMethod ? { webhookMethod: fields.webhookMethod } : {}),
      ...(fields.webhookHeaders ? { webhookHeaders: fields.webhookHeaders } : {}),
      ...(fields.webhookBodyTemplate ? { webhookBodyTemplate: fields.webhookBodyTemplate } : {}),
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCustomPluginInCloud(
  user: User,
  pluginId: string,
  draft: CustomPluginDraft,
  existingCreatedAt?: string,
  toggleOnly = false,
): Promise<CustomPlugin> {
  const safeId = sanitizeId(pluginId, 128);
  const path = `users/${user.uid}/customPlugins/${safeId}`;
  const ref = doc(db, "users", user.uid, "customPlugins", safeId);
  const fields = buildCustomPluginFields(draft);

  try {
    if (toggleOnly) {
      await updateDoc(ref, {
        enabled: fields.enabled,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: fields.name,
        description: fields.description,
        kind: fields.kind,
        enabled: fields.enabled,
        slashCommand: fields.slashCommand ?? deleteField(),
        promptInstruction: fields.promptInstruction ?? deleteField(),
        outputStyle: fields.outputStyle ?? deleteField(),
        webhookUrl: fields.webhookUrl ?? deleteField(),
        webhookMethod: fields.webhookMethod ?? deleteField(),
        webhookHeaders: fields.webhookHeaders ?? deleteField(),
        webhookBodyTemplate: fields.webhookBodyTemplate ?? deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    const now = new Date().toISOString();
    return {
      id: safeId,
      name: fields.name,
      description: fields.description,
      kind: fields.kind,
      enabled: fields.enabled,
      ...(fields.slashCommand ? { slashCommand: fields.slashCommand } : {}),
      ...(fields.promptInstruction ? { promptInstruction: fields.promptInstruction } : {}),
      ...(fields.outputStyle ? { outputStyle: fields.outputStyle } : {}),
      ...(fields.webhookUrl ? { webhookUrl: fields.webhookUrl } : {}),
      ...(fields.webhookMethod ? { webhookMethod: fields.webhookMethod } : {}),
      ...(fields.webhookHeaders ? { webhookHeaders: fields.webhookHeaders } : {}),
      ...(fields.webhookBodyTemplate ? { webhookBodyTemplate: fields.webhookBodyTemplate } : {}),
      createdAt: existingCreatedAt ?? now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCustomPluginInCloud(
  user: User,
  pluginId: string,
): Promise<void> {
  const safeId = sanitizeId(pluginId, 128);
  const path = `users/${user.uid}/customPlugins/${safeId}`;
  try {
    await deleteDoc(doc(db, "users", user.uid, "customPlugins", safeId));
  } catch (error) {
    if (isTransientOfflineError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ------------------------------------------------------------------ */
/*  AI Chat Threads Cloud Sync (/users/{uid}/chatThreads/{threadId})   */
/* ------------------------------------------------------------------ */

export async function listChatThreadsFromCloud(user: User): Promise<SavedChatThread[] | null> {
  const path = `users/${user.uid}/chatThreads`;
  try {
    const q = query(
      collection(db, "users", user.uid, "chatThreads"),
      where("ownerId", "==", user.uid),
      orderBy("updatedAt", "desc"),
      limit(CHAT_THREAD_LIMITS.maxThreads),
    );
    const snap = await getDocs(q);
    const threads: SavedChatThread[] = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const messages =
        typeof data.messagesJson === "string" ? parseStoredMessages(data.messagesJson) : [];
      return {
        id: docSnap.id,
        title: sanitizeTitle(typeof data.title === "string" ? data.title : "New chat"),
        outputStyle: data.outputStyle === "chat" ? "chat" : "docs",
        preview: sanitizePreview(typeof data.preview === "string" ? data.preview : ""),
        ...(typeof data.activeDocTitle === "string" && data.activeDocTitle.trim()
          ? { activeDocTitle: data.activeDocTitle.trim().slice(0, CHAT_THREAD_LIMITS.docTitleMax) }
          : {}),
        ...(typeof data.activeDocContent === "string" && data.activeDocContent.length > 0
          ? { activeDocContent: data.activeDocContent.slice(0, CHAT_THREAD_LIMITS.docContentMax) }
          : {}),
        messages,
        messageCount:
          typeof data.messageCount === "number" && Number.isFinite(data.messageCount)
            ? Math.max(0, Math.min(CHAT_THREAD_LIMITS.maxMessages, Math.round(data.messageCount)))
            : messages.length,
        pinned: Boolean(data.pinned),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
    return sortThreads(threads);
  } catch (error) {
    if (isTransientOfflineError(error)) return null;
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertChatThreadInCloud(
  user: User,
  thread: SavedChatThread,
): Promise<void> {
  const safeId = sanitizeId(thread.id, 128);
  const path = `users/${user.uid}/chatThreads/${safeId}`;
  const ref = doc(db, "users", user.uid, "chatThreads", safeId);

  const { json: messagesJson, count: messageCount } = serializeMessagesForStorage(thread.messages);
  const safeTitle = sanitizeTitle(thread.title);
  const safePreview = sanitizePreview(thread.preview);
  const safeDocTitle = thread.activeDocTitle
    ? truncateToUtf8Bytes(thread.activeDocTitle.trim(), CHAT_THREAD_LIMITS.docTitleMax)
    : undefined;
  const safeDocContent = thread.activeDocContent
    ? truncateToUtf8Bytes(thread.activeDocContent, CHAT_THREAD_LIMITS.docContentMax)
    : undefined;

  try {
    const profileReady = await ensureUserProfileReady(user);
    if (!profileReady) return;

    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      const payload: Record<string, unknown> = {
        ownerId: user.uid,
        title: safeTitle,
        outputStyle: thread.outputStyle === "chat" ? "chat" : "docs",
        preview: safePreview,
        messagesJson,
        messageCount,
        pinned: Boolean(thread.pinned),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (safeDocTitle) payload.activeDocTitle = safeDocTitle;
      if (safeDocContent && safeDocContent.length > 0) payload.activeDocContent = safeDocContent;
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, {
        title: safeTitle,
        outputStyle: thread.outputStyle === "chat" ? "chat" : "docs",
        preview: safePreview,
        activeDocTitle: safeDocTitle ? safeDocTitle : deleteField(),
        activeDocContent: safeDocContent && safeDocContent.length > 0 ? safeDocContent : deleteField(),
        messagesJson,
        messageCount,
        pinned: Boolean(thread.pinned),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (isTransientOfflineError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteChatThreadInCloud(user: User, threadId: string): Promise<void> {
  const safeId = sanitizeId(threadId, 128);
  const path = `users/${user.uid}/chatThreads/${safeId}`;
  try {
    await deleteDoc(doc(db, "users", user.uid, "chatThreads", safeId));
  } catch (error) {
    if (isTransientOfflineError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ------------------------------------------------------------------ */
/*  AI Image Gallery Cloud Sync (/users/{uid}/aiImages/{imageId})      */
/* ------------------------------------------------------------------ */

export async function listAiImagesFromCloud(user: User): Promise<SavedAiImage[] | null> {
  const path = `users/${user.uid}/aiImages`;
  try {
    const q = query(
      collection(db, "users", user.uid, "aiImages"),
      where("ownerId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(IMAGE_GALLERY_LIMITS.maxCloudItems),
    );
    const snap = await getDocs(q);
    const items: SavedAiImage[] = [];
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const sanitized = sanitizeAiImageRecord({
        ...data,
        id: docSnap.id,
        createdAt: toIsoString(data.createdAt),
        syncedToCloud: true,
      });
      if (sanitized) items.push(sanitized);
    }
    return sortAiImages(items);
  } catch (error) {
    if (isTransientOfflineError(error)) return null;
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertAiImageInCloud(
  user: User,
  record: SavedAiImage,
): Promise<boolean> {
  const safeId = sanitizeId(record.id, 128);
  const path = `users/${user.uid}/aiImages/${safeId}`;
  const ref = doc(db, "users", user.uid, "aiImages", safeId);

  if (
    !record.dataUrl ||
    record.dataUrl.length > IMAGE_GALLERY_LIMITS.dataUrlMax ||
    !IMAGE_DATA_URL_PREFIX_RE.test(record.dataUrl)
  ) {
    return false;
  }

  const safeMime =
    record.mime === "image/webp" || record.mime === "image/jpeg" || record.mime === "image/png"
      ? record.mime
      : "image/webp";

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    toolId: sanitizeId(record.toolId, IMAGE_GALLERY_LIMITS.toolIdMax),
    prompt: record.prompt.trim().slice(0, IMAGE_GALLERY_LIMITS.promptMax),
    model: record.model.trim().slice(0, IMAGE_GALLERY_LIMITS.modelMax) || "AI model",
    mime: safeMime,
    dataUrl: record.dataUrl,
    size: record.size,
    createdAt: serverTimestamp(),
  };

  if (record.revisedPrompt && record.revisedPrompt.trim()) {
    payload.revisedPrompt = record.revisedPrompt.trim().slice(0, IMAGE_GALLERY_LIMITS.revisedPromptMax);
  }
  if (record.style && record.style.trim()) {
    payload.style = record.style.trim().slice(0, IMAGE_GALLERY_LIMITS.styleMax);
  }
  if (record.imageType && record.imageType.trim()) {
    payload.imageType = record.imageType.trim().slice(0, IMAGE_GALLERY_LIMITS.imageTypeMax);
  }
  if (record.detail === "standard" || record.detail === "high") {
    payload.detail = record.detail;
  }
  if (typeof record.creativity === "number" && Number.isFinite(record.creativity)) {
    payload.creativity = Math.max(0, Math.min(1, Number(record.creativity.toFixed(2))));
  }

  try {
    const profileReady = await ensureUserProfileReady(user);
    if (!profileReady) return false;

    const existing = await getDoc(ref);
    if (existing.exists()) {
      return true;
    }
    await setDoc(ref, payload);
    return true;
  } catch (error) {
    if (isTransientOfflineError(error)) return false;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAiImageInCloud(user: User, imageId: string): Promise<void> {
  const safeId = sanitizeId(imageId, 128);
  const path = `users/${user.uid}/aiImages/${safeId}`;
  try {
    await deleteDoc(doc(db, "users", user.uid, "aiImages", safeId));
  } catch (error) {
    if (isTransientOfflineError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
