"use client";

/**
 * Clean, Crisp-inspired floating Ask AI chat widget for Balu Tools.
 *
 * Mirrors the calm, airy mobile messenger layout:
 *  - Subtle diamond-sparkle header with Home icon, centered blue Messages pill,
 *    close button, overlapping brand + chat avatar circles, and short heading.
 *  - Spacious conversation view opening with a friendly greeting bubble.
 *  - Soft rounded bottom composer ("Compose your message…") with working quick
 *    actions (quick prompts, attach via Full AI Chat, instant tool search, send).
 *  - Tapping the Home icon switches to an offline instant tool finder across
 *    all tools and Workspace apps while preserving the chat thread.
 */

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  Copy,
  HardDrive,
  Home,
  Loader2,
  Lock,
  Mail,
  BotMessageSquare,
  Paperclip,
  Puzzle,
  RotateCcw,
  Search,
  SendHorizontal,
  Smile,
  Square,
  Wrench,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { useAuth } from "@/components/providers/AuthProvider";
import { useBilling } from "@/components/billing/useBilling";
import { StreamingTypingTail } from "@/components/ui/TypingIndicator";
import { streamChatTurn, type StreamChatInput } from "@/components/tools/workspaces/ai/ai-client";
import { AI_MAX_STREAM_CHARS, AI_MAX_STREAM_MESSAGES } from "@/lib/ai/schemas";
import {
  CATEGORY_MAP,
  getPopularTools,
  getRelatedTools,
  getToolByRoute,
  searchTools,
  TOOL_COUNT,
  TOOLS,
  type Tool,
} from "@/lib/tools/registry";

const MAX_INPUT_CHARS = 4_000;
const MAX_COMPOSER_ROWS = 6;
const MAX_COMPOSER_PX = MAX_COMPOSER_ROWS * 24 + 24;

type WidgetView = "messages" | "home";

interface WorkspaceShortcut {
  label: string;
  href: string;
  kind: "drive" | "gmail" | "calendar" | "plugins";
}

interface Turn {
  id: number;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  stopped?: boolean;
  failed?: string;
  suggestedTools?: readonly Tool[];
  workspaceLinks?: readonly WorkspaceShortcut[];
}

let nextTurnId = 0;

const TOOLS_BY_NAME_LENGTH = [...TOOLS].sort((a, b) => b.name.length - a.name.length);

const WORKSPACE_SHORTCUTS: readonly WorkspaceShortcut[] = [
  { label: "Google Drive", href: "/drive", kind: "drive" },
  { label: "Gmail", href: "/gmail", kind: "gmail" },
  { label: "Calendar", href: "/calendar", kind: "calendar" },
  { label: "Plugin Hub", href: "/plugins", kind: "plugins" },
];

const APP_ROUTE_LABELS: Readonly<Record<string, string>> = {
  "/drive": "Google Drive",
  "/gmail": "Gmail",
  "/calendar": "Google Calendar",
  "/plugins": "Plugin Hub",
  "/dashboard": "Dashboard",
  "/settings": "Settings",
  "/pricing": "Pricing",
  "/login": "Sign in",
};

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "best", "can", "do", "does", "for", "from", "get",
  "help", "here", "how", "i", "in", "is", "it", "me", "my", "need", "of", "on",
  "or", "please", "result", "show", "some", "stay", "that", "the", "this", "to",
  "tool", "tools", "use", "want", "what", "which", "with", "without", "work", "you",
]);

/** Subtle four-point sparkle tile matching the airy messenger header backdrop. */
const HEADER_PATTERN_STYLE: React.CSSProperties = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg width='36' height='36' viewBox='0 0 36 36' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M18 4 C18.8 13 23 17.2 32 18 C23 18.8 18.8 23 18 32 C17.2 23 13 18.8 4 18 C13 17.2 17.2 13 18 4 Z' fill='%2394a3b8' fill-opacity='0.14'/%3E%3C/svg%3E")`,
  backgroundSize: "34px 34px",
};

function processingLabel(mode: Tool["processing"]): string {
  if (mode === "local") return "Browser";
  if (mode === "ai") return "AI";
  return "Server";
}

function WorkspaceIcon({ kind, className }: { kind: WorkspaceShortcut["kind"]; className?: string }) {
  if (kind === "drive") return <HardDrive className={className} aria-hidden="true" />;
  if (kind === "gmail") return <Mail className={className} aria-hidden="true" />;
  if (kind === "calendar") return <Calendar className={className} aria-hidden="true" />;
  return <Puzzle className={className} aria-hidden="true" />;
}

function resolveWorkspaceShortcuts(userPrompt: string, reply: string): readonly WorkspaceShortcut[] {
  const text = `${userPrompt} ${reply}`.toLowerCase();
  const matched: WorkspaceShortcut[] = [];
  if (/\bgoogle\s+drive\b|\/drive\b|\bdrive\s+(file|folder|storage|upload)\b/.test(text)) {
    matched.push(WORKSPACE_SHORTCUTS[0]);
  }
  if (/\bgmail\b|\/gmail\b|\b(send|read|check)\s+(an?\s+)?email\b|\binbox\b/.test(text)) {
    matched.push(WORKSPACE_SHORTCUTS[1]);
  }
  if (/\bgoogle\s+calendar\b|\/calendar\b|\bcalendar\s+(event|meeting|schedule)\b|\bschedule\s+(a\s+)?meeting\b/.test(text)) {
    matched.push(WORKSPACE_SHORTCUTS[2]);
  }
  if (/\bplugin\s+hub\b|\/plugins\b|\bplugins\b|\bwebhooks?\b|\bmacros?\b/.test(text)) {
    matched.push(WORKSPACE_SHORTCUTS[3]);
  }
  return matched;
}

function resolveSuggestedTools(
  userPrompt: string,
  assistantReply: string,
  currentTool?: Tool,
): readonly Tool[] {
  const found: Tool[] = [];
  const seen = new Set<string>();

  const push = (tool: Tool | undefined) => {
    if (!tool || seen.has(tool.id) || found.length >= 3) return;
    seen.add(tool.id);
    found.push(tool);
  };

  const routeMatches = assistantReply.match(/\/tools\/[a-z0-9-]+\/[a-z0-9-]+/gi) ?? [];
  for (const route of routeMatches) {
    push(getToolByRoute(route.toLowerCase()));
  }

  const lowerReply = assistantReply.toLowerCase();
  if (lowerReply.length > 0 && found.length < 3) {
    for (const tool of TOOLS_BY_NAME_LENGTH) {
      if (lowerReply.includes(tool.name.toLowerCase())) push(tool);
      if (found.length >= 3) break;
    }
  }

  if (found.length < 2) {
    const cleaned = userPrompt
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));

    if (cleaned.length > 0) {
      for (const tool of searchTools(cleaned.slice(0, 4).join(" "), { limit: 3 })) {
        if (currentTool && tool.id === currentTool.id && found.length > 0) continue;
        push(tool);
      }
    }
  }

  return found;
}

function pageContextPrompt(pathname: string, currentTool?: Tool): string | null {
  if (currentTool) {
    return `The user is currently on "${currentTool.name}" (${currentTool.route}, category: ${currentTool.category}, processing: ${currentTool.processing}). Summary: ${currentTool.description}`;
  }
  const map: Readonly<Record<string, string>> = {
    "/drive": "The user is on Google Drive (/drive), browsing, uploading, and organizing Drive files.",
    "/gmail": "The user is on Gmail (/gmail), reading emails and handling attachments.",
    "/calendar": "The user is on Google Calendar (/calendar), managing events and schedules.",
    "/plugins": "The user is on Plugin Hub (/plugins), managing web search, URL reader, and macros.",
    "/pricing": "The user is on Pricing (/pricing), comparing free tools, credits, and plans.",
    "/settings": "The user is on Settings (/settings), adjusting theme, motion, and preferences.",
    "/dashboard": "The user is on Dashboard (/dashboard), viewing activity, billing, and referrals.",
  };
  return map[pathname] ?? null;
}

function renderInlineTokens(text: string, onNavigate: () => void): React.ReactNode[] {
  const tokenRegex =
    /(\[[^\]]+\]\((?:\/tools\/[a-z0-9-]+\/[a-z0-9-]+|\/(?:drive|gmail|calendar|plugins|dashboard|settings|pricing|login))\)|\*\*[^*]+\*\*|`[^`]+`|\/tools\/[a-z0-9-]+\/[a-z0-9-]+|(?<![a-z0-9])\/(?:drive|gmail|calendar|plugins|dashboard|settings|pricing|login)\b)/gi;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);
  let key = 0;

  while (match !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    key += 1;

    const mdLink =
      /^\[([^\]]+)\]\((\/tools\/[a-z0-9-]+\/[a-z0-9-]+|\/(?:drive|gmail|calendar|plugins|dashboard|settings|pricing|login))\)$/i.exec(
        token,
      );
    if (mdLink) {
      const label = mdLink[1] ?? "";
      const href = (mdLink[2] ?? "").toLowerCase();
      const appLabel = APP_ROUTE_LABELS[href];
      const matchedTool = appLabel ? null : getToolByRoute(href);
      if (appLabel || matchedTool) {
        nodes.push(
          <Link
            key={key}
            href={matchedTool ? matchedTool.route : href}
            onClick={onNavigate}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {label || matchedTool?.name || appLabel}
          </Link>,
        );
      } else {
        nodes.push(label);
      }
    } else if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text-ink)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      const inner = token.slice(1, -1).trim();
      const lowerInner = inner.toLowerCase();
      const matchedTool = getToolByRoute(lowerInner);
      const appLabel = APP_ROUTE_LABELS[lowerInner];
      if (matchedTool || appLabel) {
        nodes.push(
          <Link
            key={key}
            href={matchedTool ? matchedTool.route : lowerInner}
            onClick={onNavigate}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {matchedTool ? matchedTool.name : appLabel}
          </Link>,
        );
      } else {
        nodes.push(
          <code
            key={key}
            className="rounded bg-[var(--surface-card)] px-1 py-0.5 font-mono text-[12px] text-[var(--text-ink)] [overflow-wrap:anywhere]"
          >
            {inner}
          </code>,
        );
      }
    } else if (token.toLowerCase().startsWith("/tools/")) {
      const matchedTool = getToolByRoute(token.toLowerCase());
      nodes.push(
        matchedTool ? (
          <Link
            key={key}
            href={matchedTool.route}
            onClick={onNavigate}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {matchedTool.name}
          </Link>
        ) : (
          token
        ),
      );
    } else if (APP_ROUTE_LABELS[token.toLowerCase()]) {
      const href = token.toLowerCase();
      nodes.push(
        <Link
          key={key}
          href={href}
          onClick={onNavigate}
          className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
        >
          {APP_ROUTE_LABELS[href]}
        </Link>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
    match = tokenRegex.exec(text);
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = React.useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      toast.error("Copy failed", "Could not copy code block.");
    }
  };

  return (
    <div className="my-1 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)]">
      <div className="flex items-center justify-between border-b border-[var(--surface-line)] px-2.5 py-1">
        <span className="font-mono text-[10.5px] text-[var(--text-muted)]">{language || "code"}</span>
        <button
          type="button"
          onClick={() => void onCopy()}
          className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)]"
        >
          {copied ? (
            <>
              <Check className="size-3 text-emerald-500" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-2.5 font-mono text-[12px] leading-relaxed text-[var(--text-ink)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function BubbleContent({
  content,
  streaming,
  onNavigate,
}: {
  content: string;
  streaming: boolean;
  onNavigate: () => void;
}) {
  if (content.length === 0 && streaming) {
    return (
      <p className="text-[13.5px] text-[var(--text-muted)]" role="status">
        Thinking…
      </p>
    );
  }

  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = (lines[i] ?? "").trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = /^```([a-zA-Z0-9_-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const start = i;
      const lang = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(<CodeBlock key={`code-${start}`} language={lang} code={codeLines.join("\n")} />);
      continue;
    }

    const headingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${i}`} className="text-[13.5px] font-semibold leading-snug text-[var(--text-ink)]">
          {renderInlineTokens(headingMatch[1] ?? "", onNavigate)}
        </p>,
      );
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${start}`} className="flex flex-col gap-1 pl-4 text-[13.5px] leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx} className="list-disc break-words [overflow-wrap:anywhere]">
              {renderInlineTokens(item, onNavigate)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^\d+[.)]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${start}`} className="flex flex-col gap-1 pl-4 text-[13.5px] leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx} className="list-decimal break-words [overflow-wrap:anywhere]">
              {renderInlineTokens(item, onNavigate)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    const start = i;
    while (i < lines.length) {
      const candidate = (lines[i] ?? "").trim();
      if (
        !candidate ||
        candidate.startsWith("```") ||
        /^#{1,4}\s+/.test(candidate) ||
        /^[-*•]\s+/.test(candidate) ||
        /^\d+[.)]\s+/.test(candidate)
      ) {
        break;
      }
      paraLines.push(candidate);
      i += 1;
    }
    blocks.push(
      <p key={`p-${start}`} className="break-words text-[13.5px] leading-relaxed [overflow-wrap:anywhere]">
        {renderInlineTokens(paraLines.join(" "), onNavigate)}
      </p>,
    );
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-2 text-[var(--text-ink)]">
      {blocks}
      {streaming && content.length > 0 ? <StreamingTypingTail size="sm" /> : null}
    </div>
  );
}

function BotAvatar({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-brand-500 text-white shadow-sm",
        size === "lg" ? "size-11 ring-2 ring-[var(--surface-card)]" : "size-8",
      )}
    >
      <BotMessageSquare
        className={size === "lg" ? "size-5" : "size-4"}
        strokeWidth={2}
        aria-hidden="true"
      />
    </span>
  );
}

export interface AgentPanelProps {
  aiAvailable: boolean | null;
  pathname: string;
  open?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onRetryStatus?: () => void;
  onClose: () => void;
}

export function AgentPanel({
  aiAvailable,
  pathname,
  open = true,
  onRetryStatus,
  onClose,
}: AgentPanelProps) {
  const { user, authReady, signingIn, signIn } = useAuth();
  const { snapshot: billing } = useBilling();
  const currentTool = React.useMemo(() => getToolByRoute(pathname), [pathname]);
  const [view, setView] = React.useState<WidgetView>("messages");

  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [input, setInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<number | null>(null);
  const [promptsOpen, setPromptsOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(true);
  const [toolQuery, setToolQuery] = React.useState("");

  const abortRef = React.useRef<AbortController | null>(null);
  const endRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const promptsRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open || view !== "messages" || typeof window === "undefined") return;
    if (window.matchMedia("(min-width: 640px)").matches) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [open, view]);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  React.useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_COMPOSER_PX)}px`;
  }, [input]);

  React.useEffect(() => {
    if (!pinned || view !== "messages" || turns.length === 0) return;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, pinned, view]);

  React.useEffect(() => {
    if (!promptsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!promptsRef.current?.contains(event.target as Node | null)) {
        setPromptsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPromptsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [promptsOpen]);

  const transcript = React.useMemo(
    () =>
      turns
        .filter((turn) => !turn.streaming && turn.content.trim().length > 0)
        .map((turn) => ({ role: turn.role, content: turn.content })),
    [turns],
  );

  const characters = transcript.reduce((sum, turn) => sum + turn.content.length, 0);
  const overBudget = characters > AI_MAX_STREAM_CHARS || transcript.length >= AI_MAX_STREAM_MESSAGES;
  const trimmedInput = input.trim();
  const needsSignIn = authReady && !user;
  const canSend =
    Boolean(user) && !busy && trimmedInput.length > 0 && !overBudget && aiAvailable !== false;

  const toolResults = React.useMemo(() => {
    if (toolQuery.trim().length > 0) return searchTools(toolQuery, { limit: 14 });
    return currentTool ? getRelatedTools(currentTool, 6) : getPopularTools(8);
  }, [toolQuery, currentTool]);

  const quickPrompts = React.useMemo(() => {
    if (currentTool) {
      return [
        `How do I get the best result with ${currentTool.name}?`,
        `Does ${currentTool.name} upload my files or stay private?`,
        `What tool works well next after ${currentTool.name}?`,
      ];
    }
    return [
      "Compress an image without losing quality",
      "Merge or split a PDF privately",
      "Developer tools for JSON, Regex, or JWT",
      "Which tools work completely offline?",
    ];
  }, [currentTool]);

  const onScroll = React.useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const node = event.currentTarget;
    setPinned(node.scrollHeight - node.scrollTop - node.clientHeight < 64);
  }, []);

  const sendMessage = React.useCallback(
    async (history: Turn[], question: string) => {
      if (!user) return;
      const controller = new AbortController();
      abortRef.current = controller;

      const userTurn: Turn = { id: (nextTurnId += 1), role: "user", content: question };
      const replyId = (nextTurnId += 1);

      setView("messages");
      setPromptsOpen(false);
      setTurns([
        ...history,
        userTurn,
        {
          id: replyId,
          role: "assistant",
          content: "",
          streaming: true,
          suggestedTools: resolveSuggestedTools(question, "", currentTool),
          workspaceLinks: resolveWorkspaceShortcuts(question, ""),
        },
      ]);
      setInput("");
      setBusy(true);
      setPinned(true);

      const guidance = [
        "Reply in a warm, helpful, concise tone suited for a chat widget.",
        "Use short sentences or clean bullet points.",
        "When recommending a Balu Tool, include its exact route path (like /tools/pdf/merge) and say whether it runs in the browser or uses AI/server.",
      ];
      const context = pageContextPrompt(pathname, currentTool);
      if (context) guidance.unshift(context);

      const request: StreamChatInput = {
        messages: [...history, userTurn]
          .filter((turn) => !turn.streaming && turn.content.trim().length > 0)
          .map((turn) => ({ role: turn.role, content: turn.content })),
        system: guidance.join("\n"),
        temperature: 0.45,
        withSiteContext: true,
        signal: controller.signal,
      };

      let finalContent = "";
      try {
        await streamChatTurn(request, (delta) => {
          finalContent += delta;
          setTurns((current) =>
            current.map((turn) =>
              turn.id === replyId ? { ...turn, content: turn.content + delta } : turn,
            ),
          );
        });
        setTurns((current) =>
          current.map((turn) =>
            turn.id === replyId
              ? {
                  ...turn,
                  streaming: false,
                  suggestedTools: resolveSuggestedTools(question, finalContent, currentTool),
                  workspaceLinks: resolveWorkspaceShortcuts(question, finalContent),
                }
              : turn,
          ),
        );
      } catch (caught) {
        if (controller.signal.aborted) {
          setTurns((current) =>
            current.map((turn) =>
              turn.id === replyId ? { ...turn, streaming: false, stopped: true } : turn,
            ),
          );
          return;
        }
        const detail =
          caught instanceof Error ? caught.message : "Could not send your message right now.";
        setTurns((current) =>
          current.map((turn) =>
            turn.id === replyId ? { ...turn, streaming: false, failed: detail } : turn,
          ),
        );
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [currentTool, pathname, user],
  );

  const onSubmit = () => {
    if (!canSend || !user) return;
    void sendMessage(turns, trimmedInput);
  };

  const onRetry = () => {
    const lastUser = [...turns].reverse().find((turn) => turn.role === "user");
    if (!lastUser || busy) return;
    void sendMessage(turns.slice(0, turns.indexOf(lastUser)), lastUser.content);
  };

  const onResetChat = () => {
    abortRef.current?.abort();
    setTurns([]);
    setInput("");
    setPinned(true);
    setView("messages");
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const onCopyReply = async (turn: Turn) => {
    try {
      await navigator.clipboard.writeText(turn.content);
      setCopiedId(turn.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === turn.id ? null : prev)), 1500);
    } catch {
      toast.error("Copy failed", "Could not copy message.");
    }
  };

  const greetingText = currentTool
    ? `Hi 👋 Ask me anything about ${currentTool.name} or any other Balu tool — I'll point you right to it.`
    : "Hi 👋 Ask me anything about Balu Tools — I can find the right tool or walk you through any step.";

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--surface-card)]">
      {/* Crisp sparkle-patterned messenger header */}
      <header className="relative shrink-0 overflow-hidden bg-[var(--surface-card)] px-4 pt-3.5 pb-4">
        <div
          aria-hidden="true"
          style={HEADER_PATTERN_STYLE}
          className="pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black_55%,transparent_100%)]"
        />

        {/* Top row: Home · centered Messages pill · Close */}
        <div className="relative flex items-center justify-between">
          <button
            type="button"
            onClick={() => setView((prev) => (prev === "home" ? "messages" : "home"))}
            aria-label={view === "home" ? "Back to messages" : "Browse tools"}
            title={view === "home" ? "Messages" : "Browse tools"}
            className={cn(
              "grid size-9 place-items-center rounded-full transition-colors",
              view === "home"
                ? "bg-[var(--surface-card-2)] text-[var(--text-ink)]"
                : "text-[var(--text-ink)]/80 hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
            )}
          >
            <Home className="size-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setView("messages")}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13.5px] font-semibold transition-all whitespace-nowrap",
              view === "messages"
                ? "bg-brand-500 text-white shadow-sm ring-4 ring-brand-500/15"
                : "border border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]",
            )}
          >
            <BotMessageSquare className="size-4" strokeWidth={2} aria-hidden="true" />
            Messages
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            title="Close (Esc)"
            className="grid size-9 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
          >
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        {/* Overlapping circular brand mark + chat bubble avatar */}
        {view === "messages" ? (
          <div className="relative mt-4 flex flex-col items-center text-center">
            <div className="flex items-center justify-center">
              <span
                aria-hidden="true"
                className="grid size-11 place-items-center rounded-full border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[17px] font-bold tracking-tight text-[var(--text-ink)] ring-2 ring-[var(--surface-card)]"
              >
                B
              </span>
              <span className="-ml-3">
                <BotAvatar size="lg" />
              </span>
            </div>
            <h2 className="mt-2.5 text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
              Questions? Chat with me!
            </h2>
          </div>
        ) : (
          <div className="relative mt-3.5 text-center">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
              Explore {TOOL_COUNT} tools
            </h2>
          </div>
        )}
      </header>

      {/* Body: spacious Messages thread OR clean Home tool finder */}
      {view === "messages" ? (
        <>
          <div
            onScroll={onScroll}
            className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-3 pb-4"
          >
            <div className="flex flex-col gap-3.5">
              {/* Friendly initial greeting bubble (always visible at top of thread) */}
              <div className="flex items-start gap-2.5">
                <BotAvatar />
                <div className="max-w-[82%] rounded-2xl rounded-tl-md bg-[var(--surface-card-2)] px-4 py-2.5 text-[13.5px] leading-relaxed text-[var(--text-ink)]">
                  <p>{greetingText}</p>
                  {aiAvailable === false ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[12px]">
                      <button
                        type="button"
                        onClick={() => setView("home")}
                        className="font-medium text-brand-500 underline underline-offset-2"
                      >
                        Browse tools offline
                      </button>
                      {onRetryStatus ? (
                        <button
                          type="button"
                          onClick={onRetryStatus}
                          className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          Retry AI
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Conversation messages */}
              {turns.map((turn) =>
                turn.role === "user" ? (
                  <div key={turn.id} className="flex justify-end">
                    <p className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-brand-500 px-4 py-2.5 text-[13.5px] leading-relaxed text-white [overflow-wrap:anywhere]">
                      {turn.content}
                    </p>
                  </div>
                ) : (
                  <div key={turn.id} className="flex items-start gap-2.5">
                    <BotAvatar />
                    <div className="flex min-w-0 max-w-[84%] flex-col gap-1.5">
                      <div
                        role="region"
                        aria-label="Assistant reply"
                        aria-busy={turn.streaming === true}
                        className="rounded-2xl rounded-tl-md bg-[var(--surface-card-2)] px-4 py-2.5"
                      >
                        <BubbleContent
                          content={turn.content}
                          streaming={turn.streaming === true}
                          onNavigate={onClose}
                        />
                      </div>

                      {turn.stopped ? (
                        <p className="px-1 text-[11.5px] text-[var(--text-muted)]">Stopped early.</p>
                      ) : null}

                      {turn.failed ? (
                        <div className="flex flex-wrap items-center gap-2 px-1 text-[12px]">
                          <span className="text-amber-600 dark:text-amber-400">{turn.failed}</span>
                          <button
                            type="button"
                            onClick={onRetry}
                            disabled={busy}
                            className="inline-flex items-center gap-1 font-medium text-[var(--text-ink)] underline underline-offset-2 disabled:opacity-40"
                          >
                            <RotateCcw className="size-3" aria-hidden="true" />
                            Retry
                          </button>
                        </div>
                      ) : null}

                      {/* Compact direct links below reply when tools are suggested */}
                      {!turn.streaming &&
                      ((turn.workspaceLinks && turn.workspaceLinks.length > 0) ||
                        (turn.suggestedTools && turn.suggestedTools.length > 0)) ? (
                        <div className="flex flex-col divide-y divide-[var(--surface-line)] rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3">
                          {turn.workspaceLinks?.map((item) => (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={onClose}
                              className="group flex min-h-10 items-center justify-between gap-2 py-2 text-[12.5px] font-medium text-[var(--text-ink)] hover:text-brand-500"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <WorkspaceIcon
                                  kind={item.kind}
                                  className="size-3.5 shrink-0 text-brand-500"
                                />
                                <span className="truncate">{item.label}</span>
                              </span>
                              <ArrowUpRight
                                className="size-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-brand-500"
                                aria-hidden="true"
                              />
                            </Link>
                          ))}
                          {turn.suggestedTools?.map((tool) => (
                            <Link
                              key={tool.id}
                              href={tool.route}
                              onClick={onClose}
                              className="group flex min-h-10 items-center justify-between gap-2 py-2"
                            >
                              <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--text-ink)] group-hover:text-brand-500">
                                {tool.name}
                                <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                                  · {processingLabel(tool.processing)}
                                </span>
                              </span>
                              <ArrowUpRight
                                className="size-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-brand-500"
                                aria-hidden="true"
                              />
                            </Link>
                          ))}
                        </div>
                      ) : null}

                      {/* Subtle copy control */}
                      {!turn.streaming && turn.content.length > 0 ? (
                        <div className="flex items-center gap-3 px-1 text-[11.5px] text-[var(--text-muted)]">
                          <button
                            type="button"
                            onClick={() => void onCopyReply(turn)}
                            className="inline-flex items-center gap-1 transition-colors hover:text-[var(--text-ink)]"
                          >
                            {copiedId === turn.id ? (
                              <>
                                <Check className="size-3 text-emerald-500" aria-hidden="true" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="size-3" aria-hidden="true" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ),
              )}

              <div ref={endRef} />
            </div>
          </div>

          {/* Crisp rounded bottom composer matching the messenger screenshot */}
          <div ref={promptsRef} className="relative shrink-0 px-4 pt-1 pb-1.5">
            {!pinned && turns.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setPinned(true);
                  endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                }}
                aria-label="Jump to latest message"
                className="absolute -top-9 left-1/2 z-10 inline-flex h-7 -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-2.5 text-[11.5px] font-medium text-[var(--text-ink)] shadow-sm hover:border-brand-500"
              >
                <ChevronDown className="size-3.5" aria-hidden="true" />
                Latest
              </button>
            ) : null}

            {/* Quick prompt picker opened by the Smile icon */}
            {promptsOpen && aiAvailable !== false && user ? (
              <div className="absolute right-4 bottom-full left-4 z-20 mb-2 overflow-hidden rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1.5 shadow-xl">
                <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                  Quick questions
                </p>
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(turns, prompt)}
                    className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-[var(--text-ink)] transition-colors hover:bg-[var(--surface-card-2)]"
                  >
                    <span className="truncate">{prompt}</span>
                    <ArrowUpRight className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : null}

            {needsSignIn && aiAvailable !== false ? (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-brand-500/25 bg-brand-500/[0.06] px-3 py-2">
                <div className="flex min-w-0 items-center gap-2 text-[12px] text-[var(--text-ink)]">
                  <Lock className="size-3.5 shrink-0 text-brand-500" aria-hidden="true" />
                  <span className="truncate">Sign in to use AI chat</span>
                </div>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => {
                    void signIn();
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-500 px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
                >
                  {signingIn ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  ) : null}
                  {signingIn ? "Signing in…" : "Sign in"}
                </button>
              </div>
            ) : null}

            <div className="rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 pt-2.5 pb-2 shadow-[0_2px_14px_rgba(0,0,0,0.05)] transition-colors focus-within:border-[var(--surface-line-strong)]">
              <label htmlFor="ask-ai-composer" className="sr-only">
                Compose your message
              </label>
              <textarea
                id="ask-ai-composer"
                ref={inputRef}
                rows={1}
                value={input}
                disabled={overBudget || aiAvailable === false || needsSignIn}
                maxLength={MAX_INPUT_CHARS}
                placeholder={
                  aiAvailable === false
                    ? "Tap Home above to search tools…"
                    : needsSignIn
                      ? "Sign in with Google to chat with AI…"
                      : "Compose your message…"
                }
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    onSubmit();
                  }
                }}
                className="max-h-[168px] min-h-[28px] w-full resize-none bg-transparent text-base leading-6 text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:outline-none sm:text-[14px]"
              />

              <div className="mt-1.5 flex items-center justify-between">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={aiAvailable === false || busy || needsSignIn}
                    onClick={() => setPromptsOpen((prev) => !prev)}
                    aria-label="Quick prompts"
                    title="Quick prompts"
                    className={cn(
                      "grid size-10 place-items-center rounded-full transition-colors disabled:opacity-40 sm:size-8",
                      promptsOpen
                        ? "bg-[var(--surface-card-2)] text-brand-500"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <Smile className="size-[18px]" aria-hidden="true" />
                  </button>

                  <Link
                    href="/tools/ai/chat"
                    onClick={onClose}
                    aria-label="Attach files in Full AI Chat"
                    title="Attach images, PDFs & Drive in Full AI Chat"
                    className="grid size-10 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-8"
                  >
                    <Paperclip className="size-[17px]" aria-hidden="true" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => setView("home")}
                    aria-label="Find a tool"
                    title="Find a tool"
                    className="grid size-10 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-8"
                  >
                    <Wrench className="size-[16px]" aria-hidden="true" />
                  </button>

                  {turns.length > 0 ? (
                    <button
                      type="button"
                      onClick={onResetChat}
                      aria-label="Start new conversation"
                      title="New chat"
                      className="grid size-10 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-8"
                    >
                      <RotateCcw className="size-[15px]" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {busy ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="Stop reply"
                    title="Stop"
                    className="grid size-10 place-items-center rounded-full bg-[var(--text-ink)] text-[var(--surface-card)] transition-opacity hover:opacity-90 sm:size-8"
                  >
                    <Square className="size-3" fill="currentColor" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSubmit}
                    disabled={!canSend}
                    aria-label="Send message"
                    title="Send"
                    className={cn(
                      "grid size-10 place-items-center rounded-full transition-colors sm:size-8",
                      canSend
                        ? "text-brand-500 hover:bg-brand-500/10"
                        : "cursor-not-allowed text-[var(--text-muted)]/45",
                    )}
                  >
                    <SendHorizontal className="size-[18px]" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {overBudget ? (
              <p className="mt-1 text-center text-[11px] text-amber-500">
                Conversation limit reached —{" "}
                <button type="button" onClick={onResetChat} className="underline">
                  start a new chat
                </button>
                .
              </p>
            ) : null}
          </div>
        </>
      ) : (
        /* Home view: clean instant offline tool finder & workspace shortcuts */
        <div className="flex min-h-0 flex-1 flex-col px-4 pt-1 pb-2">
          <div className="relative shrink-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={toolQuery}
              onChange={(event) => setToolQuery(event.target.value)}
              placeholder={`Search ${TOOL_COUNT} tools…`}
              aria-label="Search tools"
              className="h-10 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 pl-9 pr-8 text-base text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-brand-500 focus:bg-[var(--surface-card)] focus:outline-none sm:text-[13.5px]"
            />
            {toolQuery.length > 0 ? (
              <button
                type="button"
                onClick={() => setToolQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-ink)]"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
            {!toolQuery.trim() ? (
              <div className="mb-4 grid grid-cols-2 gap-1.5">
                {WORKSPACE_SHORTCUTS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className="flex min-h-10 items-center gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 px-3 text-[12.5px] font-medium text-[var(--text-ink)] transition-colors hover:border-brand-500"
                  >
                    <WorkspaceIcon kind={item.kind} className="size-4 shrink-0 text-brand-500" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                ))}
              </div>
            ) : null}

            <p className="mb-1 px-0.5 text-[11.5px] font-medium text-[var(--text-muted)]">
              {toolQuery.trim()
                ? `Matches (${toolResults.length})`
                : currentTool
                  ? `Related to ${currentTool.name}`
                  : "Popular tools"}
            </p>

            {toolResults.length === 0 ? (
              <p className="px-0.5 py-3 text-[13px] text-[var(--text-muted)]">
                No matching tools found.{" "}
                {aiAvailable !== false ? (
                  <button
                    type="button"
                    onClick={() => void sendMessage(turns, `Which tool should I use for: ${toolQuery}`)}
                    className="font-medium text-brand-500 underline underline-offset-2"
                  >
                    Ask in Messages
                  </button>
                ) : null}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--surface-line)]">
                {toolResults.map((tool) => (
                  <li key={tool.id}>
                    <Link
                      href={tool.route}
                      onClick={onClose}
                      className="group flex min-h-11 items-center justify-between gap-2.5 py-2.5 transition-colors hover:text-brand-500"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-[var(--text-ink)] group-hover:text-brand-500">
                          {tool.name}
                        </span>
                        <span className="block truncate text-[11.5px] text-[var(--text-muted)]">
                          {CATEGORY_MAP[tool.category].name} · {processingLabel(tool.processing)}
                        </span>
                      </span>
                      <ArrowUpRight
                        className="size-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-brand-500"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Subtle centered footer line */}
      <footer className="flex shrink-0 items-center justify-center gap-2 px-4 pt-1 pb-2.5 text-[11.5px] text-[var(--text-muted)]">
        <Link
          href="/tools/ai/chat"
          onClick={onClose}
          className="inline-flex items-center gap-1 transition-colors hover:text-[var(--text-ink)]"
        >
          <span>Powered by</span>
          <BotMessageSquare className="size-3.5 opacity-85" aria-hidden="true" />
          <span className="font-semibold text-[var(--text-ink)]/85">Balu Tools</span>
        </Link>
        {user && billing?.authenticated ? (
          <>
            <span aria-hidden="true">·</span>
            <Link
              href="/dashboard?tab=billing"
              onClick={onClose}
              className="font-mono tabular-nums transition-colors hover:text-brand-500"
            >
              {billing.creditBalance.toLocaleString()} credits
            </Link>
          </>
        ) : null}
      </footer>
    </div>
  );
}
