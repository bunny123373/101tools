"use client";

/**
 * Mobile-friendly, tools-purpose AI Assistant & Quick Tool Finder panel.
 *
 * Loaded on demand by `FloatingAgent`, offering two integrated tabs:
 *  1. **AI Guide**: Page-aware streaming assistant backed by Gemini / configured
 *     provider that formats responses cleanly for mobile screens, turns tool
 *     routes into clickable links, and renders 1-tap suggested tool cards
 *     directly below each answer.
 *  2. **Quick Tools**: Instant offline finder across all 107 tools plus Google
 *     Drive, with category filters and related tools for the active page.
 */

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  ArrowUpRight,
  Calendar,
  Check,
  Compass,
  Copy,
  HardDrive,
  Mail,
  MessageSquarePlus,
  Plus,
  Puzzle,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { Textarea } from "@/components/ui/form";
import { StreamingTypingTail, TypingIndicator } from "@/components/ui/TypingIndicator";
import { streamChatTurn, type StreamChatInput } from "@/components/tools/workspaces/ai/ai-client";
import { AI_MAX_STREAM_CHARS, AI_MAX_STREAM_MESSAGES } from "@/lib/ai/schemas";
import {
  CATEGORIES,
  getPopularTools,
  getRelatedTools,
  getToolByRoute,
  searchTools,
  TOOLS,
  type Tool,
  type ToolCategory,
} from "@/lib/tools/registry";
import { formatNumber } from "@/lib/utils/format";

const MAX_INPUT_CHARS = 4_000;
/** Rows the composer grows to before it scrolls. */
const MAX_COMPOSER_ROWS = 6;
/** Must equal `MAX_COMPOSER_ROWS * lineHeight + padding` (6 * 24 + 24). */
const MAX_COMPOSER_PX = MAX_COMPOSER_ROWS * 24 + 24;

type PanelTab = "ai" | "tools";

interface Turn {
  id: number;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  stopped?: boolean;
  failed?: string;
  suggestedTools?: readonly Tool[];
  suggestDrive?: boolean;
  suggestGmail?: boolean;
}

let nextId = 0;

/** Tools sorted longest-name-first so specific tool names match before substrings. */
const TOOLS_BY_NAME_LENGTH = [...TOOLS].sort((a, b) => b.name.length - a.name.length);

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "best",
  "can",
  "do",
  "does",
  "for",
  "from",
  "get",
  "help",
  "here",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "need",
  "of",
  "on",
  "or",
  "please",
  "result",
  "show",
  "some",
  "stay",
  "that",
  "the",
  "this",
  "to",
  "tool",
  "tools",
  "use",
  "want",
  "what",
  "which",
  "with",
  "without",
  "work",
  "you",
]);

function wantsDriveShortcut(userPrompt: string, assistantReply: string): boolean {
  const combined = `${userPrompt} ${assistantReply}`.toLowerCase();
  return /\bgoogle\s+drive\b|\/drive\b|\bdrive\s+(file|folder|storage|upload)\b/.test(combined);
}

function wantsGmailShortcut(userPrompt: string, assistantReply: string): boolean {
  const combined = `${userPrompt} ${assistantReply}`.toLowerCase();
  return /\bgmail\b|\/gmail\b|\b(send|read|check)\s+(an?\s+)?email\b|\binbox\b/.test(combined);
}

/**
 * Extracts clickable Balu Tools relevant to a user prompt and assistant reply:
 * 1. Exact `/tools/<category>/<slug>` routes mentioned in the reply
 * 2. Exact tool names mentioned in the reply (longest match first)
 * 3. Top intent matches from the user's question via `searchTools`
 */
function resolveSuggestedTools(
  userPrompt: string,
  assistantReply: string,
  currentTool?: Tool,
): readonly Tool[] {
  const found: Tool[] = [];
  const seen = new Set<string>();

  const push = (tool: Tool | undefined) => {
    if (!tool || seen.has(tool.id) || found.length >= 4) return;
    seen.add(tool.id);
    found.push(tool);
  };

  // 1. Exact route paths mentioned in the reply
  const routeMatches = assistantReply.match(/\/tools\/[a-z0-9-]+\/[a-z0-9-]+/gi) ?? [];
  for (const route of routeMatches) {
    push(getToolByRoute(route.toLowerCase()));
  }

  // 2. Exact tool names mentioned in the reply (longest name first)
  const lowerReply = assistantReply.toLowerCase();
  if (lowerReply.length > 0 && found.length < 4) {
    for (const tool of TOOLS_BY_NAME_LENGTH) {
      if (lowerReply.includes(tool.name.toLowerCase())) {
        push(tool);
      }
      if (found.length >= 4) break;
    }
  }

  // 3. Intent search on cleaned user keywords
  if (found.length < 3) {
    const cleaned = userPrompt
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));

    if (cleaned.length > 0) {
      const joined = cleaned.slice(0, 4).join(" ");
      for (const tool of searchTools(joined, { limit: 4 })) {
        if (currentTool && tool.id === currentTool.id && found.length > 0) continue;
        push(tool);
      }
      if (found.length < 2) {
        for (const term of cleaned) {
          for (const tool of searchTools(term, { limit: 3 })) {
            if (currentTool && tool.id === currentTool.id && found.length > 0) continue;
            push(tool);
          }
          if (found.length >= 3) break;
        }
      }
    }
  }

  // 4. If user is asking on a specific tool page and still no matches, show related tools
  if (found.length === 0 && currentTool) {
    for (const tool of getRelatedTools(currentTool, 3)) {
      push(tool);
    }
  }

  return found;
}

function processingLabel(mode: Tool["processing"]): string {
  if (mode === "local") return "Browser";
  if (mode === "ai") return "AI";
  return "Server";
}

/**
 * Renders inline formatting (**bold**, `code`, and clickable `/tools/...` or
 * `/drive` links) safely as React nodes without raw HTML injection.
 */
function renderInlineTokens(text: string, onNavigate: () => void): React.ReactNode[] {
  const tokenRegex =
    /(\[[^\]]+\]\((?:\/tools\/[a-z0-9-]+\/[a-z0-9-]+|\/drive|\/gmail)\)|\*\*[^*]+\*\*|`[^`]+`|\/tools\/[a-z0-9-]+\/[a-z0-9-]+|(?<![a-z0-9])\/(?:drive|gmail)\b)/gi;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);
  let key = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    key += 1;

    const mdLink = /^\[([^\]]+)\]\((\/tools\/[a-z0-9-]+\/[a-z0-9-]+|\/drive|\/gmail)\)$/i.exec(token);
    if (mdLink) {
      const label = mdLink[1] ?? "";
      const href = (mdLink[2] ?? "").toLowerCase();
      const matchedTool = href === "/drive" || href === "/gmail" ? null : getToolByRoute(href);
      if (href === "/drive" || href === "/gmail" || matchedTool) {
        nodes.push(
          <Link
            key={key}
            href={matchedTool ? matchedTool.route : href}
            onClick={onNavigate}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {label || matchedTool?.name || (href === "/gmail" ? "Gmail" : "Google Drive")}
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
      const matchedTool = getToolByRoute(inner.toLowerCase());
      if (matchedTool) {
        nodes.push(
          <Link
            key={key}
            href={matchedTool.route}
            onClick={onNavigate}
            className="inline-flex items-center gap-0.5 rounded-md bg-brand-500/10 px-1.5 py-0.5 text-[12.5px] font-medium text-brand-500 underline-offset-2 hover:underline"
          >
            {matchedTool.name}
          </Link>,
        );
      } else if (inner.toLowerCase() === "/drive" || inner.toLowerCase() === "/gmail") {
        const targetHref = inner.toLowerCase();
        nodes.push(
          <Link
            key={key}
            href={targetHref}
            onClick={onNavigate}
            className="inline-flex items-center gap-0.5 rounded-md bg-brand-500/10 px-1.5 py-0.5 text-[12.5px] font-medium text-brand-500 underline-offset-2 hover:underline"
          >
            {targetHref === "/gmail" ? "Gmail" : "Google Drive"}
          </Link>,
        );
      } else {
        nodes.push(
          <code
            key={key}
            className="rounded bg-[var(--surface-card-2)] px-1 py-0.5 font-mono text-[12px] text-[var(--text-ink)] [overflow-wrap:anywhere]"
          >
            {inner}
          </code>,
        );
      }
    } else if (token.toLowerCase().startsWith("/tools/")) {
      const matchedTool = getToolByRoute(token.toLowerCase());
      if (matchedTool) {
        nodes.push(
          <Link
            key={key}
            href={matchedTool.route}
            onClick={onNavigate}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {matchedTool.name}
          </Link>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.toLowerCase() === "/drive" || token.toLowerCase() === "/gmail") {
      const targetHref = token.toLowerCase();
      nodes.push(
        <Link
          key={key}
          href={targetHref}
          onClick={onNavigate}
          className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
        >
          {targetHref === "/gmail" ? "Gmail" : "Google Drive"}
        </Link>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
    match = tokenRegex.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/**
 * Mobile-friendly Markdown block renderer for assistant replies.
 * Handles headings, bullet lists, numbered lists, and normal paragraphs cleanly
 * with strict word wrapping so no line ever overflows a narrow phone screen.
 */
function AssistantReplyContent({
  content,
  streaming,
  onNavigate,
}: {
  content: string;
  streaming: boolean;
  onNavigate: () => void;
}) {
  if (content.length === 0 && streaming) {
    return <TypingIndicator label="Typing" size="sm" surface="bubble" />;
  }

  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown heading (# / ## / ###)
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

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${start}`} className="flex flex-col gap-1.5 pl-4 text-[13.5px] leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx} className="list-disc break-words [overflow-wrap:anywhere]">
              {renderInlineTokens(item, onNavigate)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^\d+[.)]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${start}`} className="flex flex-col gap-1.5 pl-4 text-[13.5px] leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx} className="list-decimal break-words [overflow-wrap:anywhere]">
              {renderInlineTokens(item, onNavigate)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (collect consecutive non-empty plain lines)
    const paraLines: string[] = [];
    const start = i;
    while (i < lines.length) {
      const candidate = (lines[i] ?? "").trim();
      if (
        !candidate ||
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

export function AgentPanel({
  aiAvailable,
  pathname,
  onClose,
}: {
  aiAvailable: boolean | null;
  pathname: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const currentTool = React.useMemo(() => getToolByRoute(pathname), [pathname]);
  const [tab, setTab] = React.useState<PanelTab>(aiAvailable === false ? "tools" : "ai");

  // Chat state
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [input, setInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<number | null>(null);
  const [slashMenuForced, setSlashMenuForced] = React.useState(false);
  const [slashIndex, setSlashIndex] = React.useState(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const endRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const composerRef = React.useRef<HTMLDivElement | null>(null);
  const [pinned, setPinned] = React.useState(true);

  // Quick tools state
  const [toolQuery, setToolQuery] = React.useState("");
  const [toolCategory, setToolCategory] = React.useState<ToolCategory | "all">("all");

  React.useEffect(() => {
    if (aiAvailable === false && turns.length === 0) {
      setTab("tools");
    }
  }, [aiAvailable, turns.length]);

  const transcript = React.useMemo(
    () =>
      turns
        .filter((turn) => !turn.streaming && turn.content.trim().length > 0)
        .map((turn) => ({ role: turn.role, content: turn.content })),
    [turns],
  );

  const characters = transcript.reduce((sum, turn) => sum + turn.content.length, 0);
  const overBudget = characters > AI_MAX_STREAM_CHARS || transcript.length >= AI_MAX_STREAM_MESSAGES;
  const canSend = !busy && input.trim().length > 0 && !overBudget && aiAvailable !== false;

  const onScroll = React.useCallback(() => {
    const node = endRef.current?.parentElement;
    if (!node) return;
    setPinned(node.scrollHeight - node.scrollTop - node.clientHeight < 60);
  }, []);

  React.useEffect(() => {
    if (!pinned || tab !== "ai") return;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, pinned, tab]);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  React.useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_COMPOSER_PX)}px`;
  }, [input]);

  const send = React.useCallback(
    async (history: Turn[], text: string) => {
      const controller = new AbortController();
      abortRef.current = controller;

      const userTurn: Turn = { id: (nextId += 1), role: "user", content: text };
      const replyId = (nextId += 1);
      const base = history.filter((turn) => turn.id !== replyId);
      const initialMatches = resolveSuggestedTools(text, "", currentTool);
      const initialDrive = wantsDriveShortcut(text, "");
      const initialGmail = wantsGmailShortcut(text, "");

      setTab("ai");
      setTurns([
        ...base,
        userTurn,
        {
          id: replyId,
          role: "assistant",
          content: "",
          streaming: true,
          suggestedTools: initialMatches,
          suggestDrive: initialDrive,
          suggestGmail: initialGmail,
        },
      ]);
      setInput("");
      setBusy(true);
      setPinned(true);

      const toolGuidanceParts = [
        "Keep replies concise and easy to read on a mobile phone (short paragraphs or brief bullet points).",
        "When recommending Balu Tools, use their exact tool name and exact route path from the site list (like /tools/pdf/merge) so the user can jump straight to them.",
        "Also note whether the tool runs locally in the browser (private, no upload) or uses an AI/server endpoint.",
      ];
      if (currentTool) {
        toolGuidanceParts.unshift(
          `The user is currently on the "${currentTool.name}" tool (${currentTool.route}, category: ${currentTool.category}, processing: ${currentTool.processing}). Summary: ${currentTool.description}`,
        );
      } else if (pathname === "/drive") {
        toolGuidanceParts.unshift(
          "The user is currently on the Google Drive page (/drive), where they can browse, search, upload, download, rename, and organize Google Drive files.",
        );
      } else if (pathname === "/gmail") {
        toolGuidanceParts.unshift(
          "The user is currently on the Gmail page (/gmail), where they can read and search emails, download PDF/image attachments to process in Balu Tools, and send finished files or replies via Gmail.",
        );
      }

      const request: StreamChatInput = {
        messages: [...base, userTurn]
          .filter((turn) => !turn.streaming && turn.content.trim().length > 0)
          .map((turn) => ({ role: turn.role, content: turn.content })),
        system: toolGuidanceParts.join("\n"),
        temperature: 0.5,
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
        const refinedTools = resolveSuggestedTools(text, finalContent, currentTool);
        const refinedDrive = wantsDriveShortcut(text, finalContent);
        const refinedGmail = wantsGmailShortcut(text, finalContent);
        setTurns((current) =>
          current.map((turn) =>
            turn.id === replyId
              ? {
                  ...turn,
                  streaming: false,
                  suggestedTools: refinedTools,
                  suggestDrive: refinedDrive,
                  suggestGmail: refinedGmail,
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
          caught instanceof Error
            ? caught.message
            : "Something went wrong reaching the assistant. Try again.";
        toast.error("Assistant unavailable", detail);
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
    [currentTool, pathname],
  );

  const onSend = () => {
    const text = input.trim();
    if (!canSend) return;
    setPinned(true);
    void send(turns, text);
  };

  const onRegenerate = () => {
    const lastUser = [...turns].reverse().find((turn) => turn.role === "user");
    if (!lastUser || busy) return;
    const cut = turns.indexOf(lastUser);
    setPinned(true);
    void send(turns.slice(0, cut), lastUser.content);
  };

  const onClear = () => {
    abortRef.current?.abort();
    setTurns([]);
  };

  const onCopyReply = async (turn: Turn) => {
    try {
      await navigator.clipboard.writeText(turn.content);
      setCopiedId(turn.id);
      setTimeout(() => setCopiedId((prev) => (prev === turn.id ? null : prev)), 1500);
    } catch {
      toast.error("Copy failed", "Could not copy reply to clipboard.");
    }
  };

  const quickPrompts = React.useMemo(() => {
    if (currentTool) {
      return [
        `How do I get the best result with ${currentTool.name}?`,
        `Does ${currentTool.name} upload my files or stay private?`,
        `What tools work well before or after ${currentTool.name}?`,
      ];
    }
    return [
      "Compress or resize an image without losing quality",
      "Merge, split, or convert a PDF privately",
      "Developer tools for JSON, Regex, JWT, or Base64",
      "Which tools work 100% offline in my browser?",
    ];
  }, [currentTool]);

  const filteredTools = React.useMemo(() => {
    if (toolQuery.trim().length > 0) {
      return searchTools(toolQuery, {
        category: toolCategory === "all" ? undefined : toolCategory,
        limit: 16,
      });
    }
    if (toolCategory !== "all") {
      return searchTools("", { category: toolCategory, limit: 16 });
    }
    if (currentTool) {
      return getRelatedTools(currentTool, 8);
    }
    return getPopularTools(10);
  }, [toolQuery, toolCategory, currentTool]);

  const hasUserTurn = turns.some((turn) => turn.role === "user");

  // Inline `/` slash-command tool picker inside the chat bar
  const trimmedStart = input.trimStart();
  const isSlashTyped =
    trimmedStart.startsWith("/") && !trimmedStart.includes("\n") && trimmedStart.length <= 40;
  const slashQuery = isSlashTyped ? trimmedStart.slice(1).trim() : "";
  const slashOpen =
    (isSlashTyped || slashMenuForced) && !busy && !overBudget && aiAvailable !== false;

  const slashMatches = React.useMemo(() => {
    interface SlashItem {
      id: string;
      name: string;
      description: string;
      route: string;
      badge: string;
      kind?: "drive" | "gmail" | "calendar" | "plugins" | "chat";
    }

    const q = slashQuery.toLowerCase();
    const items: SlashItem[] = [];

    const aiChatMatches =
      q.length === 0 || "ai chat full chatbar attach image pdf docs".includes(q);
    if (aiChatMatches) {
      items.push({
        id: "full-ai-chat",
        name: "Full AI Chat",
        description: "Attach images, PDFs, URLs, Drive, Gmail, or Calendar",
        route: "/tools/ai/chat",
        badge: "AI",
        kind: "chat",
      });
    }

    const pluginsMatches =
      q.length === 0 || "plugins web search webhook macros custom".includes(q);
    if (pluginsMatches) {
      items.push({
        id: "plugin-hub",
        name: "Plugin Hub",
        description: "Toggle Web Search, URL Reader, Macros & Custom Plugins",
        route: "/plugins",
        badge: "Plugins",
        kind: "plugins",
      });
    }

    const gmailMatches =
      q.length === 0 || "gmail email inbox mail send attachments".includes(q) || q.includes("mail");
    if (gmailMatches) {
      items.push({
        id: "gmail-workspace",
        name: "Gmail",
        description: "Read emails, download attachments, and send processed files",
        route: "/gmail",
        badge: "Mail",
        kind: "gmail",
      });
    }

    const driveMatches =
      q.length === 0 || "google drive files cloud storage upload".includes(q) || q.includes("drive");
    if (driveMatches) {
      items.push({
        id: "google-drive",
        name: "Google Drive",
        description: "Browse, search, upload, and download Drive files",
        route: "/drive",
        badge: "Cloud",
        kind: "drive",
      });
    }

    const calendarMatches =
      q.length === 0 || "google calendar events schedule meeting".includes(q);
    if (calendarMatches) {
      items.push({
        id: "google-calendar",
        name: "Google Calendar",
        description: "View schedule, create meetings, and plan agendas",
        route: "/calendar",
        badge: "Calendar",
        kind: "calendar",
      });
    }

    const sourceTools =
      q.length > 0
        ? searchTools(slashQuery, { limit: 6 })
        : currentTool
          ? getRelatedTools(currentTool, 4)
          : getPopularTools(4);

    for (const tool of sourceTools) {
      if (items.length >= 8) break;
      if (tool.route === "/tools/ai/chat") continue;
      items.push({
        id: tool.id,
        name: tool.name,
        description: tool.description,
        route: tool.route,
        badge: processingLabel(tool.processing),
      });
    }

    return items;
  }, [slashQuery, currentTool]);

  React.useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery, slashOpen]);

  React.useEffect(() => {
    if (!slashOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || composerRef.current?.contains(target)) return;
      setSlashMenuForced(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [slashOpen]);

  const openSlashRoute = React.useCallback(
    (route: string) => {
      setSlashMenuForced(false);
      setInput("");
      onClose();
      router.push(route);
    },
    [onClose, router],
  );

  const askAboutSlashItem = React.useCallback((name: string) => {
    setSlashMenuForced(false);
    setInput(`How do I use ${name}?`);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const toggleSlashPicker = () => {
    if (slashOpen) {
      setSlashMenuForced(false);
      if (trimmedStart === "/") setInput("");
    } else {
      setSlashMenuForced(true);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const quickBarChips = React.useMemo(() => {
    if (hasUserTurn) {
      return [
        { label: "Step-by-step", prompt: "Give me brief step-by-step instructions for this." },
        {
          label: "Browser-only?",
          prompt: "Which of these options run 100% locally in my browser without uploading files?",
        },
        { label: "More tools", prompt: "What other Balu Tools work well for this task?" },
      ];
    }
    if (currentTool) {
      return [
        { label: "Best tips", prompt: `What are the best tips for ${currentTool.name}?` },
        { label: "Private?", prompt: `Does ${currentTool.name} keep my files private in the browser?` },
        { label: "Next tool", prompt: `What tool should I use after ${currentTool.name}?` },
      ];
    }
    return [
      { label: "Compress image", prompt: "Which tool compresses an image privately in my browser?" },
      { label: "Merge PDF", prompt: "How do I merge PDF files without uploading them?" },
      { label: "Dev tools", prompt: "Show me the best developer tools for JSON, Regex, and Base64." },
      { label: "Google Drive", prompt: "How do I open and use Google Drive here?" },
    ];
  }, [hasUserTurn, currentTool]);

  return (
    <>
      {/* Header --------------------------------------------------------- */}
      <header className="flex shrink-0 items-center gap-2.5 border-b border-[var(--surface-line)] px-4 py-3">
        <span
          className="grid size-7 shrink-0 place-items-center rounded-xl bg-brand-500/10"
          aria-hidden="true"
        >
          <Sparkles className="size-4 text-brand-500" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-[var(--text-ink)]">
            Tools Assistant
          </p>
          <p className="truncate text-[11px] leading-snug text-[var(--text-muted)]">
            {busy
              ? "Finding the best answer…"
              : currentTool
                ? `On ${currentTool.name}`
                : "107 tools · Instant guide & finder"}
          </p>
        </div>

        {tab === "ai" ? (
          <button
            type="button"
            onClick={onClear}
            disabled={turns.length === 0 || busy}
            aria-label="Clear the conversation"
            title="Clear chat"
            className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:cursor-not-allowed disabled:opacity-40 sm:size-8"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        ) : null}

        <button
          type="button"
          onClick={onClose}
          aria-label="Close the assistant"
          title="Close"
          className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-8"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      {/* Mode Switcher (AI Guide vs Quick Tools) ------------------------ */}
      <div className="shrink-0 border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 px-3 py-2">
        <div
          role="tablist"
          aria-label="Assistant mode"
          className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ai"}
            onClick={() => setTab("ai")}
            className={cn(
              "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium transition-colors",
              tab === "ai"
                ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
            )}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            AI Guide
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "tools"}
            onClick={() => setTab("tools")}
            className={cn(
              "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium transition-colors",
              tab === "tools"
                ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-ink)]",
            )}
          >
            <Compass className="size-3.5" aria-hidden="true" />
            Quick Tools
          </button>
        </div>
      </div>

      {/* Tab 1: AI Guide ------------------------------------------------ */}
      {tab === "ai" ? (
        <>
          <div
            onScroll={onScroll}
            className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
          >
            {aiAvailable === false ? (
              <div className="p-4">
                <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
                  <p className="text-[13px] font-medium text-[var(--text-ink)]">
                    AI chat is not enabled on this deployment
                  </p>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                    You can still search and launch all 107 tools instantly from the Quick Tools
                    tab — completely offline.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("tools")}
                    className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-[12.5px] font-medium text-white hover:bg-brand-600"
                  >
                    <Compass className="size-3.5" aria-hidden="true" />
                    Open Quick Tools
                  </button>
                </div>
              </div>
            ) : turns.length === 0 ? (
              <div className="flex min-w-0 flex-col gap-3 p-4">
                {currentTool ? (
                  <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5">
                    <Wrench className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-semibold text-[var(--text-ink)]">
                        {currentTool.name}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {processingLabel(currentTool.processing)} · {currentTool.category}
                      </p>
                    </div>
                  </div>
                ) : null}

                <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                  Describe what you want to do with a file, image, PDF, audio, or text — I&apos;ll
                  recommend the exact tool and show you how to use it.
                </p>

                <ul className="flex min-w-0 flex-col gap-2">
                  {quickPrompts.map((question) => (
                    <li key={question} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => void send(turns, question)}
                        className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 px-3.5 py-2.5 text-left text-[13px] text-[var(--text-ink)] transition-colors hover:border-brand-500 hover:bg-[var(--surface-card-2)]"
                      >
                        <span className="min-w-0 flex-1 break-words leading-snug">{question}</span>
                        <ArrowUpRight
                          className="size-3.5 shrink-0 text-[var(--text-muted)]"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <ol className="flex min-w-0 flex-col gap-4 p-4">
                {turns.map((turn) =>
                  turn.role === "user" ? (
                    <li key={turn.id} className="flex min-w-0 justify-end">
                      <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-[var(--surface-card-2)] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[var(--text-ink)] [overflow-wrap:anywhere]">
                        {turn.content}
                      </p>
                    </li>
                  ) : (
                    <li key={turn.id} className="flex min-w-0 flex-col gap-2.5">
                      <div
                        className="min-w-0 max-w-full"
                        role="region"
                        aria-label="Assistant reply"
                        aria-busy={turn.streaming === true}
                      >
                        <AssistantReplyContent
                          content={turn.content}
                          streaming={turn.streaming === true}
                          onNavigate={onClose}
                        />
                      </div>

                      {!turn.streaming && turn.content.length > 0 ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void onCopyReply(turn)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]"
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

                      {turn.stopped ? (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Stopped early — partial reply shown.
                        </p>
                      ) : null}

                      {turn.failed ? (
                        <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                          <p className="break-words text-[12px] leading-relaxed text-amber-600 dark:text-amber-400">
                            {turn.failed}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={onRegenerate}
                              disabled={busy}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--text-ink)] px-2.5 text-[11.5px] font-medium text-[var(--surface-card)] hover:opacity-90 disabled:opacity-40"
                            >
                              <RotateCcw className="size-3" aria-hidden="true" />
                              Try again
                            </button>
                            <button
                              type="button"
                              onClick={() => setTab("tools")}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2.5 text-[11.5px] font-medium text-[var(--text-ink)] hover:bg-[var(--surface-card-2)]"
                            >
                              <Compass className="size-3" aria-hidden="true" />
                              Browse Quick Tools
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {/* 1-tap Suggested Tool Cards (strictly flex-col + min-w-0 so mobile never overflows) */}
                      {(turn.suggestedTools && turn.suggestedTools.length > 0) ||
                      turn.suggestDrive ||
                      turn.suggestGmail ? (
                        <div className="flex min-w-0 w-full flex-col gap-1.5 pt-0.5">
                          <p className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                            Suggested tools
                          </p>
                          <div className="flex min-w-0 w-full flex-col gap-1.5">
                            {turn.suggestGmail ? (
                              <Link
                                href="/gmail"
                                onClick={onClose}
                                className="group flex min-h-12 w-full min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5 transition-colors hover:border-brand-500"
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                  <Mail
                                    className="mt-0.5 size-4 shrink-0 text-brand-500"
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="break-words text-[12.5px] font-semibold leading-snug text-[var(--text-ink)] group-hover:text-brand-500">
                                      Gmail
                                    </p>
                                    <p className="line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)]">
                                      Read emails, download attachments for tools, and send files
                                    </p>
                                  </div>
                                </div>
                                <ArrowUpRight
                                  className="size-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-brand-500"
                                  aria-hidden="true"
                                />
                              </Link>
                            ) : null}

                            {turn.suggestDrive ? (
                              <Link
                                href="/drive"
                                onClick={onClose}
                                className="group flex min-h-12 w-full min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5 transition-colors hover:border-brand-500"
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                  <HardDrive
                                    className="mt-0.5 size-4 shrink-0 text-brand-500"
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="break-words text-[12.5px] font-semibold leading-snug text-[var(--text-ink)] group-hover:text-brand-500">
                                      Google Drive
                                    </p>
                                    <p className="line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)]">
                                      Browse, search, upload, and download your Drive files
                                    </p>
                                  </div>
                                </div>
                                <ArrowUpRight
                                  className="size-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-brand-500"
                                  aria-hidden="true"
                                />
                              </Link>
                            ) : null}

                            {turn.suggestedTools?.map((tool) => (
                              <Link
                                key={tool.id}
                                href={tool.route}
                                onClick={onClose}
                                className="group flex min-h-12 w-full min-w-0 items-start justify-between gap-2.5 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5 transition-colors hover:border-brand-500 sm:items-center"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="break-words text-[12.5px] font-semibold leading-snug text-[var(--text-ink)] group-hover:text-brand-500">
                                    {tool.name}
                                  </p>
                                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)]">
                                    {tool.description}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5 pt-0.5 sm:pt-0">
                                  <span className="rounded-md border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                                    {processingLabel(tool.processing)}
                                  </span>
                                  <ArrowUpRight
                                    className="size-3.5 text-[var(--text-muted)] group-hover:text-brand-500"
                                    aria-hidden="true"
                                  />
                                </div>
                              </Link>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ),
                )}
                <div ref={endRef} />
              </ol>
            )}
          </div>

          {/* Upgraded Chat Bar Composer ---------------------------------- */}
          <div
            ref={composerRef}
            className="relative shrink-0 border-t border-[var(--surface-line)] bg-[var(--surface-card)] px-3 pt-2 pb-2.5"
          >
            {/* Inline `/` Slash-Command Tool Picker */}
            {slashOpen ? (
              <div
                role="listbox"
                aria-label="Quick jump to tools"
                className="absolute right-3 bottom-full left-3 z-20 mb-2 overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3 py-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    {slashQuery ? `Tools matching "/${slashQuery}"` : "Quick jump to tool"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSlashMenuForced(false);
                      if (trimmedStart === "/") setInput("");
                    }}
                    aria-label="Close tool picker"
                    className="inline-flex size-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)]"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>

                {slashMatches.length === 0 ? (
                  <p className="px-3 py-3 text-[12.5px] text-[var(--text-muted)]">
                    No matching tools — press Enter to ask AI Guide instead.
                  </p>
                ) : (
                  <ul className="max-h-60 divide-y divide-[var(--surface-line)] overflow-y-auto">
                    {slashMatches.map((item, idx) => {
                      const active = idx === slashIndex;
                      return (
                        <li
                          key={item.id}
                          role="option"
                          aria-selected={active}
                          className={cn(
                            "flex min-w-0 items-center gap-1.5 px-2 py-1.5 transition-colors",
                            active ? "bg-[var(--surface-card-2)]" : "hover:bg-[var(--surface-card-2)]/60",
                          )}
                        >
                          <button
                            type="button"
                            onMouseEnter={() => setSlashIndex(idx)}
                            onClick={() => openSlashRoute(item.route)}
                            className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left"
                          >
                            {item.kind === "gmail" ? (
                              <Mail
                                className="size-4 shrink-0 text-brand-500"
                                aria-hidden="true"
                              />
                            ) : item.kind === "drive" ? (
                              <HardDrive
                                className="size-4 shrink-0 text-brand-500"
                                aria-hidden="true"
                              />
                            ) : item.kind === "calendar" ? (
                              <Calendar
                                className="size-4 shrink-0 text-brand-500"
                                aria-hidden="true"
                              />
                            ) : item.kind === "plugins" ? (
                              <Puzzle
                                className="size-4 shrink-0 text-brand-500"
                                aria-hidden="true"
                              />
                            ) : item.kind === "chat" ? (
                              <Sparkles
                                className="size-4 shrink-0 text-brand-500"
                                aria-hidden="true"
                              />
                            ) : (
                              <Wrench
                                className="size-3.5 shrink-0 text-brand-500"
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12.5px] font-semibold text-[var(--text-ink)]">
                                {item.name}
                              </p>
                              <p className="truncate text-[11px] text-[var(--text-muted)]">
                                {item.description}
                              </p>
                            </div>
                            <span className="shrink-0 text-[10px] font-medium text-[var(--text-muted)]">
                              {item.badge}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => askAboutSlashItem(item.name)}
                            aria-label={`Ask AI about ${item.name}`}
                            title={`Ask AI about ${item.name}`}
                            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-2 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)]"
                          >
                            Ask
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}

            {/* Compact 1-tap quick-prompt rail in the thumb zone */}
            {!slashOpen && !busy && aiAvailable !== false && !overBudget ? (
              <div className="mb-2 flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                {quickBarChips.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => void send(turns, chip.prompt)}
                    className="inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:text-[var(--text-ink)] active:scale-[0.98]"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="rounded-[22px] border border-[var(--surface-line-strong)] bg-[var(--surface-card-2)]/60 shadow-sm transition-colors focus-within:border-[var(--text-muted)] focus-within:bg-[var(--surface-card)]">
              <label htmlFor="agent-input" className="sr-only">
                Ask about any tool
              </label>
              <Textarea
                id="agent-input"
                ref={inputRef}
                rows={1}
                value={input}
                disabled={overBudget || aiAvailable === false}
                maxLength={MAX_INPUT_CHARS}
                placeholder={
                  currentTool
                    ? `Ask about ${currentTool.name} or type / for tools…`
                    : "Ask anything or type / to jump to a tool…"
                }
                onChange={(event) => {
                  const next = event.target.value;
                  setInput(next);
                  if (!next.trimStart().startsWith("/") && slashMenuForced) {
                    setSlashMenuForced(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (slashOpen && slashMatches.length > 0) {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setSlashIndex((current) => (current + 1) % slashMatches.length);
                      return;
                    }
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setSlashIndex(
                        (current) => (current - 1 + slashMatches.length) % slashMatches.length,
                      );
                      return;
                    }
                    if (event.key === "Tab") {
                      event.preventDefault();
                      const chosen = slashMatches[slashIndex];
                      if (chosen) askAboutSlashItem(chosen.name);
                      return;
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      setSlashMenuForced(false);
                      if (trimmedStart === "/") setInput("");
                      return;
                    }
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      const chosen = slashMatches[slashIndex];
                      if (chosen) {
                        event.preventDefault();
                        openSlashRoute(chosen.route);
                        return;
                      }
                    }
                  }

                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    onSend();
                  }
                }}
                className="max-h-[168px] min-h-[44px] w-full resize-none rounded-none border-0 border-transparent bg-transparent px-3.5 pt-3 text-base leading-6 shadow-none hover:border-transparent focus:border-transparent focus:outline-none focus:ring-0 focus:ring-transparent focus:ring-offset-0 focus:shadow-none sm:text-[13.5px]"
              />
              <div className="flex items-center gap-1 px-2 pb-2">
                <button
                  type="button"
                  onClick={toggleSlashPicker}
                  disabled={busy || overBudget || aiAvailable === false}
                  aria-expanded={slashOpen}
                  aria-label={slashOpen ? "Close quick menu" : "Open quick tools and shortcuts menu"}
                  title="Tools, integrations & shortcuts (/)"
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-full border transition-colors duration-150 disabled:opacity-40 sm:size-8",
                    slashOpen
                      ? "border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--surface-card)]"
                      : "border-[var(--surface-line-strong)] bg-[var(--surface-card)] text-[var(--text-ink)] hover:border-[var(--text-muted)] hover:bg-[var(--surface-card-2)]",
                  )}
                >
                  <Plus
                    className={cn(
                      "size-4 transition-transform duration-150",
                      slashOpen && "rotate-45",
                    )}
                    strokeWidth={2.25}
                    aria-hidden="true"
                  />
                </button>

                {hasUserTurn ? (
                  <>
                    <button
                      type="button"
                      onClick={onRegenerate}
                      disabled={busy}
                      aria-label="Regenerate the last reply"
                      title="Regenerate"
                      className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40 sm:size-8"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={onClear}
                      disabled={busy}
                      aria-label="Start a new chat"
                      title="New chat"
                      className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40 sm:size-8"
                    >
                      <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                    </button>
                  </>
                ) : null}

                <span
                  className={cn(
                    "ml-auto pr-1 text-[11px] tabular-nums",
                    overBudget || input.length > MAX_INPUT_CHARS * 0.9
                      ? "text-amber-500"
                      : "text-[var(--text-muted)]",
                  )}
                >
                  {overBudget ? (
                    `Thread full (${formatNumber(transcript.length)}/${AI_MAX_STREAM_MESSAGES})`
                  ) : input.length > 0 ? (
                    `${formatNumber(input.length)}/${formatNumber(MAX_INPUT_CHARS)}`
                  ) : (
                    <span className="hidden sm:inline">↵ Send</span>
                  )}
                </span>

                {busy ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    aria-label="Stop generating"
                    title="Stop"
                    className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--text-ink)] text-[var(--surface-card)] transition-transform hover:opacity-90 active:scale-95 sm:size-8"
                  >
                    <Square className="size-3" fill="currentColor" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSend}
                    disabled={!canSend}
                    aria-label="Send message"
                    title="Send (Enter)"
                    className={cn(
                      "grid size-10 shrink-0 place-items-center rounded-full transition-all active:scale-95 sm:size-8",
                      canSend
                        ? "bg-[var(--text-ink)] text-[var(--surface-card)] hover:opacity-90"
                        : "cursor-not-allowed bg-[var(--surface-line)] text-[var(--text-muted)]",
                    )}
                  >
                    <ArrowUp className="size-4" strokeWidth={2.5} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1.5 text-center text-[10.5px] leading-snug text-[var(--text-muted)]">
              Session-only · Type / for instant tools · AI answers can be wrong.
            </p>
          </div>
        </>
      ) : (
        /* Tab 2: Quick Tools (100% Instant Offline Finder) -------------- */
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 min-w-0 flex-col gap-2.5 border-b border-[var(--surface-line)] p-3">
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={toolQuery}
                onChange={(event) => setToolQuery(event.target.value)}
                placeholder="Find any of 107 tools…"
                aria-label="Search tools"
                className="h-11 w-full rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] pl-9 pr-3 text-base text-[var(--text-ink)] placeholder:text-[var(--text-muted)] focus:border-[var(--text-muted)] focus:outline-none sm:h-10 sm:text-sm"
              />
            </div>

            {/* Horizontally scrollable touch chips */}
            <div className="flex min-w-0 max-w-full gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setToolCategory("all")}
                className={cn(
                  "h-9 shrink-0 rounded-lg px-3 text-xs font-medium transition-colors sm:h-8 sm:px-2.5",
                  toolCategory === "all"
                    ? "bg-brand-500 text-white"
                    : "border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                )}
              >
                All
              </button>
              {CATEGORIES.map((category) => (
                <button
                  key={category.slug}
                  type="button"
                  onClick={() => setToolCategory(category.slug)}
                  className={cn(
                    "h-9 shrink-0 rounded-lg px-3 text-xs font-medium transition-colors sm:h-8 sm:px-2.5",
                    toolCategory === category.slug
                      ? "bg-brand-500 text-white"
                      : "border border-[var(--surface-line)] bg-[var(--surface-card-2)] text-[var(--text-muted)] hover:text-[var(--text-ink)]",
                  )}
                >
                  {category.navLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-3">
            {/* Workspace shortcuts (Google Drive & Gmail) */}
            {!toolQuery && toolCategory === "all" ? (
              <div className="mb-3 flex flex-col gap-1.5">
                <Link
                  href="/gmail"
                  onClick={onClose}
                  className="flex min-h-12 w-full min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5 transition-colors hover:border-brand-500"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <Mail className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-[var(--text-ink)]">
                        Gmail
                      </p>
                      <p className="line-clamp-1 text-[11px] text-[var(--text-muted)]">
                        Read emails, grab attachments, and send finished files
                      </p>
                    </div>
                  </div>
                  <ArrowUpRight
                    className="size-4 shrink-0 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </Link>
                <Link
                  href="/drive"
                  onClick={onClose}
                  className="flex min-h-12 w-full min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-3 py-2.5 transition-colors hover:border-brand-500"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <HardDrive className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-[var(--text-ink)]">
                        Google Drive
                      </p>
                      <p className="line-clamp-1 text-[11px] text-[var(--text-muted)]">
                        Browse, upload, and download your Drive files
                      </p>
                    </div>
                  </div>
                  <ArrowUpRight
                    className="size-4 shrink-0 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            ) : null}

            <p className="mb-2 px-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              {toolQuery.trim()
                ? `Matches (${filteredTools.length})`
                : toolCategory !== "all"
                  ? `${CATEGORIES.find((c) => c.slug === toolCategory)?.name ?? "Tools"}`
                  : currentTool
                    ? `Related to ${currentTool.name}`
                    : "Popular tools"}
            </p>

            {filteredTools.length === 0 ? (
              <div className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/50 p-4 text-center">
                <p className="text-[13px] text-[var(--text-muted)]">
                  No tools matched &ldquo;{toolQuery}&rdquo;.
                </p>
                {aiAvailable !== false ? (
                  <button
                    type="button"
                    onClick={() => void send(turns, `Which tool should I use for: ${toolQuery}`)}
                    className="mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--text-ink)] px-3 text-xs font-medium text-[var(--surface-card)]"
                  >
                    <Sparkles className="size-3.5 text-brand-500" aria-hidden="true" />
                    Ask AI Guide instead
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="flex min-w-0 flex-col gap-1.5">
                {filteredTools.map((tool) => (
                  <li key={tool.id} className="min-w-0">
                    <Link
                      href={tool.route}
                      onClick={onClose}
                      className="group flex min-h-12 w-full min-w-0 items-start justify-between gap-2.5 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2.5 transition-colors hover:border-brand-500 hover:bg-[var(--surface-card-2)] sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[13px] font-semibold leading-snug text-[var(--text-ink)] group-hover:text-brand-500">
                          {tool.name}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-muted)]">
                          {tool.description}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 pt-0.5 sm:pt-0">
                        <span className="rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                          {processingLabel(tool.processing)}
                        </span>
                        <ArrowUpRight
                          className="size-3.5 text-[var(--text-muted)] group-hover:text-brand-500"
                          aria-hidden="true"
                        />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
