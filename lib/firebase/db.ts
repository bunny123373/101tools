"use client";

import type { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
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

export async function ensureUserProfile(
  user: User,
  localFavoriteIds: string[],
): Promise<string[]> {
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  const safeLocal = sanitizeFavoriteIds(localFavoriteIds);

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
      return safeLocal;
    }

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
  }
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
