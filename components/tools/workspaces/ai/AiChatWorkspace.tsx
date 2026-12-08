"use client";

/**
 * AI Chat — a multi-turn conversation, laid out like the ChatGPT composer.
 *
 * The layout is the familiar one on purpose — a centred column, your own
 * messages as right-aligned bubbles, the model's replies as full-width prose,
 * and the input pinned to the bottom with the send button inside it — because
 * that shape is what people already know how to drive. Enter sends, Shift+Enter
 * inserts a newline, the textarea grows to fit up to a point and then scrolls.
 *
 * The streaming is the other half, and it is the honest kind. The reply is
 * delivered as server-sent events and appended as each piece arrives, so the
 * text appears as it is written. There is no simulated typewriter, no
 * character-by-character animation and no percentage anywhere: time-to-first-
 * token is not knowable in advance, so the honest state while waiting is
 * "Writing…".
 *
 * The transcript is the browser's to own, and each turn resends the whole
 * conversation so the model has context. That is also why the route caps turn
 * count and total characters — an unbounded "conversation" would otherwise be an
 * unbounded request. Both counters appear as you approach the limit rather than
 * after you hit it.
 *
 * The transcript lives in this tab only. Nothing is stored server-side, and the
 * page says so, because "it remembers the conversation" is otherwise ambiguous
 * between "for this session" and "forever".
 */

import * as React from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { ToolShell } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { Field, Textarea } from "@/components/ui/form";
import { cn } from "@/lib/utils/cn";
import { toast } from "@/lib/utils/toast";
import { formatNumber } from "@/lib/utils/format";
import { getTool } from "@/lib/tools/registry";
import {
  AI_MAX_STREAM_CHARS,
  AI_MAX_STREAM_MESSAGES,
  AI_MAX_TURN_CHARS,
} from "@/lib/ai/schemas";
import type { Tool } from "@/lib/tools/types";
import { AiRequestError, streamChatTurn } from "./ai-client";
import { ChatMarkdown } from "./ChatMarkdown";
import { AiCheckingState, AiSetupState, useAiStatus } from "./useAiStatus";
import { MissingTool } from "./MissingTool";

/**
 * Registry line:
 *   "ai-chat": dynamic(() => import("./ai/AiChatWorkspace")),
 *
 * The tool object comes from the registry so there is exactly one source of
 * metadata, and a workspace takes no props — hence the guard above.
 */
const tool = getTool("ai-chat");

const SUGGESTIONS = [
  "Explain what a regular expression does, using one from real code",
  "Write a SQL query that finds duplicate emails in a users table",
  "What is the difference between a list and a tuple in Python?",
  "Draft a short apology for a support ticket I answered too quickly",
];

const PROMPT_TEMPLATES = [
  {
    id: "summarize",
    label: "Summarize",
    hint: "Condense notes or text into bullet points",
    prefix: "Summarize the key points from this in concise bullets:\n\n",
  },
  {
    id: "explain",
    label: "Explain simply",
    hint: "Clear explanation with a real example",
    prefix: "Explain this simply with a practical example:\n\n",
  },
  {
    id: "rewrite",
    label: "Rewrite & polish",
    hint: "Make a draft clearer and tighter",
    prefix: "Rewrite this to be clearer, friendlier, and more concise:\n\n",
  },
  {
    id: "code",
    label: "Write or debug code",
    hint: "Step-by-step code fix or implementation",
    prefix: "Help me write or debug the following code:\n\n",
  },
] as const;

/** The composer grows to this height, then scrolls internally. */
const MAX_COMPOSER_ROWS = 8;
/**
 * Must equal `MAX_COMPOSER_ROWS * lineHeight + padding` (8 * 24 + 24). The
 * auto-grow effect writes this as an inline height while the `max-h` class caps
 * it in CSS; when the two disagree the textarea is clipped short of its own
 * scroll point.
 */
const MAX_COMPOSER_PX = MAX_COMPOSER_ROWS * 24 + 24;

interface Message {
  id: number;
  role: "user" | "assistant";
  content: string;
  /** True while this reply is still arriving. */
  streaming?: boolean;
  /** Set when the visitor stopped a reply early. */
  stopped?: boolean;
  /** Set when a reply failed. The partial text is kept and shown. */
  failed?: string;
}

let nextId = 0;

export default function AiChatWorkspace() {
  if (!tool) return <MissingTool id="ai-chat" />;
  return <ChatInterface tool={tool} />;
}

function ChatInterface({ tool }: { tool: Tool }) {
  const status = useAiStatus();

  const [messages, setMessages] = React.useState<Message[]>([]);
  const [input, setInput] = React.useState("");
  const [persona, setPersona] = React.useState("");
  const [showSettings, setShowSettings] = React.useState(false);
  const [showTemplates, setShowTemplates] = React.useState(false);
  const [templateIndex, setTemplateIndex] = React.useState(0);
  const [temperature, setTemperature] = React.useState(0.7);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = React.useState(false);

  const ready = status.state === "ready";
  const abortRef = React.useRef<AbortController | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const endRef = React.useRef<HTMLDivElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  /** The settled turns, which is what gets resent. A streaming turn is excluded. */
  const transcript = React.useMemo(
    () =>
      messages
        .filter((message) => !message.streaming && message.content.trim().length > 0)
        .map((message) => ({ role: message.role, content: message.content })),
    [messages],
  );

  const characters = transcript.reduce((sum, turn) => sum + turn.content.length, 0);
  // The route caps the *array length*, so every message counts, not just the
  // visitor's half of the exchange. Counting only user turns here would let the
  // UI enable Send for a request the server is going to reject.
  const messagesUsed = transcript.length;
  /** Regenerate needs a visitor turn to resend. */
  const hasUserTurn = messages.some((message) => message.role === "user");
  const nearMessageLimit = messagesUsed >= AI_MAX_STREAM_MESSAGES - 8;
  const nearCharLimit = characters >= AI_MAX_STREAM_CHARS * 0.8;
  const overBudget = characters > AI_MAX_STREAM_CHARS || messagesUsed >= AI_MAX_STREAM_MESSAGES;
  const canSend = ready && !busy && input.trim().length > 0 && !overBudget;

  /* -- follow the reply inside the full-screen scroll container ------------ */
  const pinnedRef = React.useRef(true);

  const handleTranscriptScroll = React.useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distance = container.scrollHeight - (container.scrollTop + container.clientHeight);
    pinnedRef.current = distance < 140;
    setShowJumpToLatest(distance > 220);
  }, []);

  React.useEffect(() => {
    if (!pinnedRef.current) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    } else {
      endRef.current?.scrollIntoView({ block: "end" });
    }
  }, [messages]);

  // Abort any in-flight stream on unmount, so navigating away does not leave
  // the provider generating a reply nobody will read.
  React.useEffect(() => () => abortRef.current?.abort(), []);

  /* -- composer auto-grow ------------------------------------------------- */

  React.useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_COMPOSER_PX)}px`;
  }, [input]);

  /* -- send --------------------------------------------------------------- */

  const send = React.useCallback(
    async (history: Message[], text: string) => {
      const controller = new AbortController();
      abortRef.current = controller;

      const userMessage: Message = { id: (nextId += 1), role: "user", content: text };
      const replyId = (nextId += 1);
      const replyMessage: Message = { id: replyId, role: "assistant", content: "", streaming: true };

      // A trailing assistant turn is dropped and rebuilt, which is what makes
      // "regenerate" work: the old attempt goes, a new one starts.
      const base = history.filter((message) => message.id !== replyId);
      setMessages([...base, userMessage, replyMessage]);
      setBusy(true);
      setError(null);

      const outgoing = [...base, userMessage]
        .filter((message) => !message.streaming && message.content.trim().length > 0)
        .map((message) => ({ role: message.role, content: message.content }));

      try {
        await streamChatTurn(
          {
            messages: outgoing,
            ...(persona.trim() ? { system: persona.trim() } : {}),
            temperature,
            signal: controller.signal,
          },
          (delta) => {
            setMessages((current) =>
              current.map((message) =>
                message.id === replyId ? { ...message, content: message.content + delta } : message,
              ),
            );
          },
        );
        setMessages((current) =>
          current.map((message) =>
            message.id === replyId ? { ...message, streaming: false } : message,
          ),
        );
      } catch (caught) {
        if (controller.signal.aborted) {
          // A stop is a user action, not a failure. Keep what arrived.
          setMessages((current) =>
            current.map((message) =>
              message.id === replyId ? { ...message, streaming: false, stopped: true } : message,
            ),
          );
          return;
        }
        const detail =
          caught instanceof AiRequestError
            ? caught.message
            : "Something went wrong on the way to the model. Try again in a moment.";
        setError(detail);
        toast.error("The model could not be reached", detail);
        setMessages((current) =>
          current.map((message) =>
            message.id === replyId ? { ...message, streaming: false, failed: detail } : message,
          ),
        );
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [persona, temperature],
  );

  const onSend = () => {
    const text = input.trim();
    if (!canSend) return;
    setInput("");
    pinnedRef.current = true;
    void send(messages, text);
  };

  const onStop = React.useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const onRegenerate = () => {
    const lastUser = [...messages].reverse().find((message) => message.role === "user");
    if (!lastUser || busy) return;
    const cut = messages.indexOf(lastUser);
    pinnedRef.current = true;
    void send(messages.slice(0, cut), lastUser.content);
  };

  const onClear = () => {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
    pinnedRef.current = true;
  };

  const markdown = React.useMemo(
    () =>
      messages
        .filter((message) => message.content.trim().length > 0)
        .map((message) =>
          message.role === "user"
            ? `**You:**\n\n${message.content}`
            : `**Assistant:**\n\n${message.content}`,
        )
        .join("\n\n---\n\n"),
    [messages],
  );

  const empty = messages.length === 0;

  // Inline `/` slash-template picker in the full-page chat bar
  const trimmedStart = input.trimStart();
  const isSlashTyped =
    trimmedStart.startsWith("/") && !trimmedStart.includes("\n") && trimmedStart.length <= 24;
  const slashQuery = isSlashTyped ? trimmedStart.slice(1).trim().toLowerCase() : "";
  const templateMenuOpen = (isSlashTyped || showTemplates) && ready && !busy && !overBudget;

  const matchingTemplates = React.useMemo(() => {
    if (!slashQuery) return PROMPT_TEMPLATES;
    return PROMPT_TEMPLATES.filter(
      (item) =>
        item.label.toLowerCase().includes(slashQuery) ||
        item.id.includes(slashQuery) ||
        item.hint.toLowerCase().includes(slashQuery),
    );
  }, [slashQuery]);

  React.useEffect(() => {
    setTemplateIndex(0);
  }, [slashQuery, templateMenuOpen]);

  const applyTemplate = React.useCallback((prefix: string) => {
    setShowTemplates(false);
    setInput(prefix);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const hasCustomSettings = persona.trim().length > 0 || Math.abs(temperature - 0.7) > 0.01;

  return (
    // `overflow-visible` deliberately overrides ToolShell's `flush`
    // `overflow-hidden`, while edge-to-edge classes turn the shell into a
    // dedicated full-screen chat viewport with nothing below it.
    <ToolShell flush className="overflow-visible" fullScreen>
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        {/* Compact full-screen chat bar */}
        <div className="shrink-0 border-b border-[var(--surface-line)] bg-[var(--surface-canvas)] px-3 py-1.5 sm:px-5">
          <div className="mx-auto flex w-full max-w-[960px] items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                href="/tools/ai"
                aria-label="Back to AI tools"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-9"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Link>
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
                  AI Chat
                </h1>
                <span className="hidden text-[12px] text-[var(--text-muted)] sm:inline">
                  Private session
                </span>
              </div>
            </div>

            {messages.length > 0 ? (
              <div className="flex shrink-0 items-center gap-1">
                <CopyButton
                  value={markdown}
                  label="Copy"
                  what="Conversation copied to clipboard"
                  size="sm"
                  variant="ghost"
                />
                <div className="hidden sm:block">
                  <DownloadButton
                    size="sm"
                    variant="ghost"
                    text={markdown}
                    filename="ai-chat.md"
                    mime="text/markdown;charset=utf-8"
                    label="Export .md"
                  />
                </div>
                <button
                  type="button"
                  onClick={onClear}
                  disabled={busy}
                  aria-label="Start a new chat"
                  title="New chat"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:opacity-40 sm:h-8"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>New</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {status.state === "checking" ? (
          <div className="flex flex-1 items-center justify-center p-4 sm:p-6">
            <AiCheckingState />
          </div>
        ) : status.state === "unavailable" ? (
          <div className="mx-auto w-full max-w-2xl flex-1 overflow-y-auto p-4 sm:p-6">
            <AiSetupState tool={tool} reason={status.reason} />
          </div>
        ) : (
          <>
            {/* Full-screen scrollable response transcript ------------------- */}
            <div
              ref={scrollContainerRef}
              onScroll={handleTranscriptScroll}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {error ? (
                <div className="mx-auto mt-3 w-full max-w-[768px] px-3 sm:px-6">
                  <ToolError title="That message could not be sent." detail={error} />
                </div>
              ) : null}

              {empty ? (
                <div className="mx-auto flex min-h-full w-full max-w-[768px] flex-col items-center justify-center px-4 py-6 text-center sm:px-6">
                  <h2 className="text-[26px] font-semibold tracking-tight text-[var(--text-ink)] sm:text-[32px]">
                    How can I help?
                  </h2>
                  <p className="mt-2 max-w-md text-[13px] leading-relaxed text-[var(--text-muted)]">
                    Answers stream in with formatted code, lists, and tables. Conversations clear
                    when you close this tab.
                  </p>
                  <ul className="mt-6 grid w-full grid-cols-1 gap-2 text-left sm:mt-8 sm:grid-cols-2">
                    {SUGGESTIONS.map((suggestion) => (
                      <li key={suggestion} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (ready && !busy && !overBudget) {
                              pinnedRef.current = true;
                              void send(messages, suggestion);
                            } else {
                              setInput(suggestion);
                              textareaRef.current?.focus();
                            }
                          }}
                          className="flex min-h-[48px] w-full items-center rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-3.5 py-2.5 text-left text-[13px] leading-snug text-[var(--text-muted)] transition-colors hover:border-brand-500 hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] active:scale-[0.99]"
                        >
                          {suggestion}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <ol className="mx-auto w-full max-w-[768px] min-w-0 px-3 pt-3 pb-6 sm:px-6 sm:pt-5">
                  {messages.map((message, index) => {
                    const isLastAssistant =
                      message.role === "assistant" && index === messages.length - 1;
                    return (
                      <li
                        key={message.id}
                        className={cn(
                          "min-w-0 py-3.5 sm:py-4",
                          message.role === "user" && "flex justify-end",
                        )}
                      >
                        {message.role === "user" ? (
                          <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-[20px] bg-[var(--surface-card-2)] px-4 py-2.5 text-[15px] leading-relaxed text-[var(--text-ink)] [overflow-wrap:anywhere] sm:max-w-[78%]">
                            {message.content}
                          </div>
                        ) : (
                          <AssistantMessage
                            content={message.content}
                            streaming={message.streaming === true}
                            stopped={message.stopped === true}
                            failed={message.failed}
                            onRegenerate={
                              isLastAssistant && !busy && hasUserTurn ? onRegenerate : undefined
                            }
                          />
                        )}
                      </li>
                    );
                  })}
                  <div ref={endRef} className="h-1" />
                </ol>
              )}
            </div>

            {/* Bottom pinned composer — nothing sits beneath it ------------- */}
            <div className="shrink-0 bg-[var(--surface-canvas)] pt-1.5">
              <div className="relative mx-auto w-full max-w-[768px] px-3 pb-[max(0.625rem,var(--safe-bottom))] sm:px-4 sm:pb-4">
                {showJumpToLatest && !empty ? (
                  <div className="pointer-events-none absolute -top-11 left-0 right-0 z-20 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        pinnedRef.current = true;
                        setShowJumpToLatest(false);
                        const container = scrollContainerRef.current;
                        if (container) {
                          container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
                        } else {
                          endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
                        }
                      }}
                      className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--surface-line-strong)] bg-[var(--surface-card)] px-3.5 text-[12px] font-medium text-[var(--text-ink)] shadow-md transition-colors hover:border-brand-500 active:scale-95"
                    >
                      <ArrowDown className="size-3.5 text-brand-500" aria-hidden="true" />
                      <span>Jump to latest</span>
                    </button>
                  </div>
                ) : null}

                {nearMessageLimit || nearCharLimit ? (
                  <Notice
                    tone="warning"
                    icon={<Info className="size-4" />}
                    title="This conversation is getting long."
                    className="mb-2"
                  >
                    {formatNumber(messagesUsed)} of {AI_MAX_STREAM_MESSAGES} messages and{" "}
                    {formatNumber(characters)} of {formatNumber(AI_MAX_STREAM_CHARS)} characters
                    are in use. Starting a new chat keeps everything within the model&apos;s
                    context.
                  </Notice>
                ) : null}

                {showSettings ? (
                  <div className="mb-2 flex flex-col gap-3.5 rounded-2xl border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 shadow-lg">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--text-ink)]">
                        Chat settings
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSettings(false)}
                        aria-label="Close chat settings"
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:size-7"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <Field
                      label="Persona"
                      hint="Appended to the model's instructions to adjust tone or response style."
                    >
                      {({ id, describedBy }) => (
                        <Textarea
                          id={id}
                          aria-describedby={describedBy}
                          rows={2}
                          value={persona}
                          maxLength={2000}
                          disabled={busy}
                          placeholder="Be terse. Answer in Spanish. Explain like I'm new to this."
                          onChange={(event) => setPersona(event.target.value)}
                          // Same iOS zoom reason as the composer: the shared
                          // control is `text-sm` (14px), so 16px on a phone.
                          className="resize-y text-base sm:text-sm"
                        />
                      )}
                    </Field>

                    <div className="flex flex-col gap-2">
                      <label
                        htmlFor="ai-chat-temperature"
                        className="flex items-baseline justify-between gap-3 text-[13px] font-medium text-[var(--text-ink)]"
                      >
                        <span>Creativity</span>
                        <span className="font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
                          {temperature.toFixed(1)}
                        </span>
                      </label>
                      <input
                        id="ai-chat-temperature"
                        type="range"
                        min={0}
                        max={2}
                        step={0.1}
                        value={temperature}
                        disabled={busy}
                        onChange={(event) => setTemperature(Number(event.target.value))}
                        className="w-full accent-brand-500"
                      />
                      <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                        {temperatureLabel(temperature)}
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Inline `/` Slash-Template Picker */}
                {templateMenuOpen ? (
                  <div
                    role="listbox"
                    aria-label="Prompt templates"
                    className="mb-2 overflow-hidden rounded-2xl border border-[var(--surface-line-strong)] bg-[var(--surface-card)] shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]/70 px-3.5 py-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                        {slashQuery ? `Templates matching "/${slashQuery}"` : "Prompt templates"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTemplates(false);
                          if (trimmedStart === "/") setInput("");
                        }}
                        aria-label="Close prompt templates"
                        className="inline-flex size-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)] sm:size-7"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {matchingTemplates.length === 0 ? (
                      <p className="px-3.5 py-3 text-[12.5px] text-[var(--text-muted)]">
                        No matching template — press Enter to send your message directly.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[var(--surface-line)]">
                        {matchingTemplates.map((item, idx) => {
                          const active = idx === templateIndex;
                          return (
                            <li key={item.id} role="option" aria-selected={active}>
                              <button
                                type="button"
                                onMouseEnter={() => setTemplateIndex(idx)}
                                onClick={() => applyTemplate(item.prefix)}
                                className={cn(
                                  "flex min-h-11 w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors",
                                  active
                                    ? "bg-[var(--surface-card-2)]"
                                    : "hover:bg-[var(--surface-card-2)]/60",
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-semibold text-[var(--text-ink)]">
                                    {item.label}
                                  </p>
                                  <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                                    {item.hint}
                                  </p>
                                </div>
                                <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                                  /{item.id}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ) : null}

                <div
                  className={cn(
                    "rounded-[26px] border bg-[var(--surface-card)] shadow-md shadow-black/5 transition-colors dark:shadow-black/25",
                    // Focus is shown with a NEUTRAL border, never the brand colour. Red is
                    // the brand AND the error colour here, so a red outline on
                    // the composer reads as "this failed" — and on a phone it
                    // fires the instant you tap the field. An earlier fix
                    // cancelled the red ring on the inner input but left this
                    // border red, so the red box survived it.
                    "focus-within:border-[var(--text-muted)]",
                    overBudget ? "border-amber-500/50" : "border-[var(--surface-line-strong)]",
                  )}
                >
                  <label htmlFor="ai-chat-input" className="sr-only">
                    Your message
                  </label>
                  <Textarea
                    id="ai-chat-input"
                    ref={textareaRef}
                    rows={1}
                    value={input}
                    disabled={!ready || overBudget}
                    maxLength={AI_MAX_TURN_CHARS}
                    placeholder="Ask anything — or type / for prompt templates"
                    onChange={(event) => {
                      const next = event.target.value;
                      setInput(next);
                      if (!next.trimStart().startsWith("/") && showTemplates) {
                        setShowTemplates(false);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (templateMenuOpen && matchingTemplates.length > 0) {
                        if (event.key === "ArrowDown") {
                          event.preventDefault();
                          setTemplateIndex((c) => (c + 1) % matchingTemplates.length);
                          return;
                        }
                        if (event.key === "ArrowUp") {
                          event.preventDefault();
                          setTemplateIndex(
                            (c) => (c - 1 + matchingTemplates.length) % matchingTemplates.length,
                          );
                          return;
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setShowTemplates(false);
                          if (trimmedStart === "/") setInput("");
                          return;
                        }
                        if (
                          (event.key === "Enter" || event.key === "Tab") &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing
                        ) {
                          const chosen = matchingTemplates[templateIndex];
                          if (chosen) {
                            event.preventDefault();
                            applyTemplate(chosen.prefix);
                            return;
                          }
                        }
                      }

                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        onSend();
                      }
                    }}
                    // The shared control paints a red border and ring on `focus:`
                    // and rounds to 10px. All three are cancelled here, using the
                    // same `focus:` variant — `focus-visible:` would not, being a
                    // different variant, and the ring drew a red rounded box that
                    // did not line up with the 26px composer around it. The
                    // container's `focus-within:` border is the only focus cue.
                    //
                    // 16px on a phone for the iOS zoom reason; 15px from `sm` up.
                    className="max-h-[216px] min-h-[52px] w-full resize-none rounded-none border-0 border-transparent bg-transparent px-4 pt-3.5 text-base leading-6 shadow-none hover:border-transparent focus:border-transparent focus:outline-none focus:ring-0 focus:ring-transparent focus:ring-offset-0 focus:shadow-none sm:text-[15px]"
                  />

                  <div className="flex items-center gap-1 px-2.5 pb-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowTemplates((current) => !current);
                        setShowSettings(false);
                      }}
                      disabled={!ready || busy || overBudget}
                      aria-expanded={templateMenuOpen}
                      aria-label={templateMenuOpen ? "Hide prompt templates" : "Show prompt templates"}
                      title="Prompt templates (/)"
                      className={cn(
                        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors disabled:opacity-40 sm:h-8 sm:px-2.5",
                        templateMenuOpen
                          ? "bg-[var(--text-ink)] text-[var(--surface-card)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                      )}
                    >
                      <Sparkles className="size-3.5" aria-hidden="true" />
                      <span>Prompts</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowSettings((current) => !current);
                        setShowTemplates(false);
                      }}
                      aria-expanded={showSettings}
                      aria-label={showSettings ? "Hide settings" : "Show settings"}
                      title={showSettings ? "Hide settings" : "Persona and creativity"}
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-full transition-colors sm:size-8",
                        showSettings
                          ? "bg-[var(--surface-line)] text-[var(--text-ink)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)]",
                      )}
                    >
                      <Settings2 className="size-[18px]" aria-hidden="true" />
                    </button>

                    <span className="hidden min-w-0 truncate pl-1 text-[12px] text-[var(--text-muted)] sm:inline">
                      {hasCustomSettings
                        ? `${persona.trim() ? "Custom persona · " : ""}Creativity ${temperature.toFixed(1)}`
                        : "AI assistant"}
                    </span>

                    <div className="ml-auto flex items-center gap-1">
                      {input.length > 0 ? (
                        <span
                          className={cn(
                            "pr-1 text-[11px] tabular-nums",
                            input.length > AI_MAX_TURN_CHARS * 0.9
                              ? "text-amber-500"
                              : "text-[var(--text-muted)]",
                          )}
                        >
                          {formatNumber(input.length)}
                        </span>
                      ) : null}

                      {messages.length > 0 ? (
                        <>
                          <IconAction
                            label="Regenerate the last reply"
                            onClick={onRegenerate}
                            disabled={busy || !hasUserTurn}
                            icon={<RefreshCw className="size-4" aria-hidden="true" />}
                          />
                          <IconAction
                            label="Clear the conversation"
                            onClick={onClear}
                            disabled={busy}
                            icon={<Trash2 className="size-4" aria-hidden="true" />}
                          />
                        </>
                      ) : null}

                      {busy ? (
                        <button
                          type="button"
                          onClick={onStop}
                          aria-label="Stop generating"
                          title="Stop generating"
                          className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--text-ink)] text-[var(--surface-card)] transition-all hover:opacity-85 active:scale-95 sm:size-8"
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
                              ? "bg-[var(--text-ink)] text-[var(--surface-card)] hover:opacity-85"
                              : "cursor-not-allowed bg-[var(--surface-line)] text-[var(--text-muted)]",
                          )}
                        >
                          <ArrowUp className="size-[18px]" strokeWidth={2.5} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </ToolShell>
  );
}

/** A circular ghost button for the composer's secondary actions. */
function IconAction({
  label,
  onClick,
  disabled,
  icon,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent sm:size-8"
    >
      {icon}
    </button>
  );
}

function AssistantMessage({
  content,
  streaming,
  stopped,
  failed,
  onRegenerate,
}: {
  content: string;
  streaming: boolean;
  stopped: boolean;
  failed?: string;
  onRegenerate?: () => void;
}) {
  const empty = content.length === 0;
  return (
    <div className="min-w-0 max-w-full">
      <div
        className="min-w-0 max-w-full"
        // A region so a screen reader hears the reply as it grows, not only
        // once it is complete.
        role="region"
        aria-label="Assistant reply"
        aria-busy={streaming}
      >
        {empty && streaming ? (
          <span className="inline-flex items-center gap-2 text-[14px] text-[var(--text-muted)]">
            <Loader2 className="size-4 animate-spin text-brand-500" aria-hidden="true" />
            Writing…
          </span>
        ) : (
          <ChatMarkdown content={content} />
        )}
      </div>
      {streaming && !empty ? (
        <span
          className="mt-1 inline-block h-[1.1em] w-[2px] animate-pulse bg-[var(--text-ink)]"
          aria-hidden="true"
        />
      ) : null}
      {stopped ? (
        <p className="mt-2 text-[12px] text-[var(--text-muted)]">
          Stopped early — this is only what arrived.
        </p>
      ) : null}
      {failed ? <p className="mt-2 text-[12px] text-amber-500">{failed}</p> : null}
      {!streaming && !empty ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <CopyButton
            value={content}
            label="Copy reply"
            what="Reply copied to clipboard"
            size="sm"
            variant="ghost"
          />
          {onRegenerate ? (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card-2)] hover:text-[var(--text-ink)] sm:h-8"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function temperatureLabel(value: number): string {
  if (value < 0.3) return "Deterministic — the same question gets the same answer.";
  if (value < 0.8) return "Balanced. Reasonable variety without wandering off.";
  if (value < 1.3) return "Expressive — more variation, more risk of drifting.";
  return "Very high. Expect surprising answers and more of them that are wrong.";
}
