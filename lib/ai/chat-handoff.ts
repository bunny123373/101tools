"use client";

const HANDOFF_STORAGE_KEY = "balu:ai-chat-handoff:v1";

export interface AiChatHandoff {
  prompt: string;
  outputStyle?: "docs" | "chat";
  sourceLabel?: string;
  autoOpenDocs?: boolean;
  createdAt: number;
}

/**
 * Stashes a one-shot context prompt in `sessionStorage` so Gmail, Drive, and
 * Calendar can hand content straight into AI Chat without bloating the URL
 * or storing anything sensitive in `localStorage`.
 */
export function setPendingAiChatHandoff(input: Omit<AiChatHandoff, "createdAt">): void {
  if (typeof window === "undefined") return;
  try {
    const payload: AiChatHandoff = {
      prompt: input.prompt.slice(0, 14_000),
      ...(input.outputStyle ? { outputStyle: input.outputStyle } : {}),
      ...(input.sourceLabel ? { sourceLabel: input.sourceLabel.slice(0, 60) } : {}),
      ...(input.autoOpenDocs !== undefined ? { autoOpenDocs: input.autoOpenDocs } : {}),
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore private-mode / quota errors.
  }
}

export function consumePendingAiChatHandoff(): AiChatHandoff | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(HANDOFF_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<AiChatHandoff>;
    if (!parsed || typeof parsed.prompt !== "string" || !parsed.prompt.trim()) {
      return null;
    }
    // Discard stale handoffs older than 10 minutes.
    if (typeof parsed.createdAt === "number" && Date.now() - parsed.createdAt > 10 * 60 * 1000) {
      return null;
    }
    return {
      prompt: parsed.prompt,
      ...(parsed.outputStyle === "docs" || parsed.outputStyle === "chat"
        ? { outputStyle: parsed.outputStyle }
        : {}),
      ...(typeof parsed.sourceLabel === "string" && parsed.sourceLabel.trim()
        ? { sourceLabel: parsed.sourceLabel.trim() }
        : {}),
      ...(typeof parsed.autoOpenDocs === "boolean"
        ? { autoOpenDocs: parsed.autoOpenDocs }
        : {}),
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}
