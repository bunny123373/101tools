import type { GroundingSource } from "./schemas";

/** Bounds synchronized verbatim with firebase-blueprint.json and firestore.rules. */
export const CHAT_THREAD_LIMITS = {
  titleMax: 120,
  previewMax: 240,
  docTitleMax: 160,
  docContentMax: 60_000,
  messagesJsonMax: 200_000,
  maxMessages: 200,
  maxThreads: 30,
} as const;

export const LOCAL_CHAT_THREADS_KEY = "balu:ai-chat-threads:v1";

export type SavedOutputStyle = "docs" | "chat";

export interface SavedAttachmentMeta {
  name: string;
  kind: string;
}

export interface SavedChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  style?: SavedOutputStyle;
  sources?: GroundingSource[];
  stopped?: boolean;
  failed?: string;
  attachments?: SavedAttachmentMeta[];
}

export interface SavedChatThread {
  id: string;
  title: string;
  outputStyle: SavedOutputStyle;
  preview: string;
  activeDocTitle?: string;
  activeDocContent?: string;
  messages: SavedChatMessage[];
  messageCount: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

const VALID_THREAD_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidThreadId(id: string): boolean {
  return VALID_THREAD_ID_RE.test(id);
}

export function generateThreadId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `chat_${Date.now().toString(36)}_${rand}`.slice(0, 120);
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const utf8Encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

function utf8ByteLength(value: string): number {
  if (utf8Encoder) return utf8Encoder.encode(value).byteLength;
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

export function truncateToUtf8Bytes(value: string, maxBytes: number): string {
  if (utf8ByteLength(value) <= maxBytes) return value;
  let bytes = 0;
  let end = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    let charBytes = 3;
    let step = 1;
    if (code < 0x80) charBytes = 1;
    else if (code < 0x800) charBytes = 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      charBytes = 4;
      step = 2;
    }
    if (bytes + charBytes > maxBytes) break;
    bytes += charBytes;
    end = i + step;
    if (step === 2) i += 1;
  }
  return value.slice(0, end);
}

export function sanitizeTitle(raw: string): string {
  const cleaned = truncateToUtf8Bytes(raw.replace(/\s+/g, " ").trim(), CHAT_THREAD_LIMITS.titleMax);
  return cleaned.length > 0 ? cleaned : "New chat";
}

export function sanitizePreview(raw: string): string {
  return truncateToUtf8Bytes(
    raw.replace(/[#*_`>~]+/g, " ").replace(/\s+/g, " ").trim(),
    CHAT_THREAD_LIMITS.previewMax,
  );
}

export function deriveThreadTitle(
  messages: SavedChatMessage[],
  activeDocTitle?: string,
): string {
  if (activeDocTitle && activeDocTitle.trim().length > 0 && activeDocTitle !== "AI Document") {
    return sanitizeTitle(activeDocTitle);
  }
  const firstUser = messages.find((m) => m.role === "user" && m.content.trim().length > 0);
  if (!firstUser) return "New chat";
  const firstLine = firstUser.content.split(/\r?\n/)[0] ?? firstUser.content;
  const trimmed = firstLine.trim();
  if (trimmed.length <= 68) return sanitizeTitle(trimmed);
  return sanitizeTitle(`${trimmed.slice(0, 65).trimEnd()}…`);
}

export function deriveThreadPreview(messages: SavedChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg && msg.content.trim().length > 0) {
      return sanitizePreview(msg.content);
    }
  }
  return "";
}

export function sanitizeSavedMessages(messages: SavedChatMessage[]): SavedChatMessage[] {
  const trimmed = messages.slice(-CHAT_THREAD_LIMITS.maxMessages);
  return trimmed.map((msg, index) => {
    const safeSources = Array.isArray(msg.sources)
      ? msg.sources
          .filter(
            (src) =>
              src &&
              typeof src.title === "string" &&
              typeof src.uri === "string" &&
              isSafeHttpUrl(src.uri),
          )
          .slice(0, 12)
          .map((src) => ({
            title: src.title.slice(0, 180),
            uri: src.uri.slice(0, 500),
          }))
      : undefined;

    const safeAttachments = Array.isArray(msg.attachments)
      ? msg.attachments
          .filter((att) => att && typeof att.name === "string" && typeof att.kind === "string")
          .slice(0, 6)
          .map((att) => ({
            name: att.name.slice(0, 140),
            kind: att.kind.slice(0, 32),
          }))
      : undefined;

    return {
      id: Number.isFinite(msg.id) ? msg.id : index + 1,
      role: msg.role === "assistant" ? "assistant" : "user",
      content: String(msg.content ?? "").slice(0, 24_000),
      ...(msg.style === "docs" || msg.style === "chat" ? { style: msg.style } : {}),
      ...(safeSources && safeSources.length > 0 ? { sources: safeSources } : {}),
      ...(msg.stopped ? { stopped: true } : {}),
      ...(typeof msg.failed === "string" && msg.failed.trim()
        ? { failed: msg.failed.slice(0, 400) }
        : {}),
      ...(safeAttachments && safeAttachments.length > 0 ? { attachments: safeAttachments } : {}),
    };
  });
}

/**
 * Serializes sanitized messages into a JSON string strictly bounded below
 * `CHAT_THREAD_LIMITS.messagesJsonMax` UTF-8 bytes (matching firestore.rules),
 * dropping oldest turns if needed.
 */
export function serializeMessagesForStorage(messages: SavedChatMessage[]): {
  json: string;
  count: number;
} {
  let list = sanitizeSavedMessages(messages);
  let json = JSON.stringify(list);
  while (utf8ByteLength(json) > CHAT_THREAD_LIMITS.messagesJsonMax && list.length > 1) {
    list = list.slice(1);
    json = JSON.stringify(list);
  }
  if (utf8ByteLength(json) > CHAT_THREAD_LIMITS.messagesJsonMax && list.length === 1) {
    const single = {
      ...list[0]!,
      content: truncateToUtf8Bytes(list[0]!.content, 40_000),
    };
    list = [single];
    json = JSON.stringify(list);
  }
  return { json, count: list.length };
}

export function parseStoredMessages(rawJson: string): SavedChatMessage[] {
  if (!rawJson || typeof rawJson !== "string") return [];
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    const safe = parsed.filter((item): item is SavedChatMessage => {
      if (!item || typeof item !== "object") return false;
      const rec = item as Record<string, unknown>;
      return (
        (rec.role === "user" || rec.role === "assistant") &&
        typeof rec.content === "string"
      );
    });
    return sanitizeSavedMessages(safe);
  } catch {
    return [];
  }
}

export function sortThreads(threads: SavedChatThread[]): SavedChatThread[] {
  return [...threads]
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const ta = Date.parse(a.updatedAt) || 0;
      const tb = Date.parse(b.updatedAt) || 0;
      return tb - ta;
    })
    .slice(0, CHAT_THREAD_LIMITS.maxThreads);
}

export function mergeThreads(
  localThreads: SavedChatThread[],
  cloudThreads: SavedChatThread[],
): SavedChatThread[] {
  const byId = new Map<string, SavedChatThread>();
  for (const thread of [...localThreads, ...cloudThreads]) {
    if (!thread || !isValidThreadId(thread.id)) continue;
    const existing = byId.get(thread.id);
    if (!existing) {
      byId.set(thread.id, thread);
      continue;
    }
    const existingTime = Date.parse(existing.updatedAt) || 0;
    const nextTime = Date.parse(thread.updatedAt) || 0;
    if (nextTime >= existingTime) {
      byId.set(thread.id, thread);
    }
  }
  return sortThreads([...byId.values()]);
}

export function loadLocalChatThreads(): SavedChatThread[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_CHAT_THREADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid: SavedChatThread[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== "string" || !isValidThreadId(rec.id)) continue;
      if (!Array.isArray(rec.messages)) continue;
      const messages = sanitizeSavedMessages(rec.messages as SavedChatMessage[]);
      const now = new Date().toISOString();
      valid.push({
        id: rec.id,
        title: sanitizeTitle(typeof rec.title === "string" ? rec.title : deriveThreadTitle(messages)),
        outputStyle: rec.outputStyle === "chat" ? "chat" : "docs",
        preview: sanitizePreview(
          typeof rec.preview === "string" ? rec.preview : deriveThreadPreview(messages),
        ),
        ...(typeof rec.activeDocTitle === "string" && rec.activeDocTitle.trim()
          ? { activeDocTitle: rec.activeDocTitle.trim().slice(0, CHAT_THREAD_LIMITS.docTitleMax) }
          : {}),
        ...(typeof rec.activeDocContent === "string" && rec.activeDocContent.length > 0
          ? { activeDocContent: rec.activeDocContent.slice(0, CHAT_THREAD_LIMITS.docContentMax) }
          : {}),
        messages,
        messageCount: messages.length,
        pinned: Boolean(rec.pinned),
        createdAt: typeof rec.createdAt === "string" ? rec.createdAt : now,
        updatedAt: typeof rec.updatedAt === "string" ? rec.updatedAt : now,
      });
    }
    return sortThreads(valid);
  } catch {
    return [];
  }
}

export function saveLocalChatThreads(threads: SavedChatThread[]): void {
  if (typeof window === "undefined") return;
  try {
    const trimmed = sortThreads(threads).map((thread) => {
      const { json, count } = serializeMessagesForStorage(thread.messages);
      return {
        ...thread,
        messages: parseStoredMessages(json),
        messageCount: count,
      };
    });
    window.localStorage.setItem(LOCAL_CHAT_THREADS_KEY, JSON.stringify(trimmed));
  } catch {
    // Private mode or storage quota full — keep in-memory state intact.
  }
}

export function upsertLocalChatThread(
  current: SavedChatThread[],
  thread: SavedChatThread,
): SavedChatThread[] {
  const next = sortThreads([thread, ...current.filter((item) => item.id !== thread.id)]);
  saveLocalChatThreads(next);
  return next;
}

export function deleteLocalChatThread(
  current: SavedChatThread[],
  threadId: string,
): SavedChatThread[] {
  const next = current.filter((item) => item.id !== threadId);
  saveLocalChatThreads(next);
  return next;
}
