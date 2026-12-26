"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Play,
  Send,
  ShieldAlert,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useAiPlatform } from "@/components/providers/AiPlatformProvider";
import { getProviderDefinition } from "@/lib/ai-platform/providers";
import type { NormalizedToolCall } from "@/lib/ai-platform/types";
import { buildToolDefinitionsFromManifests } from "@/lib/plugins/manifest";
import { runBuiltinPluginAction } from "@/lib/plugins/catalog";

interface ChatItem {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  meta?: string;
  toolName?: string;
  pendingToolCalls?: (NormalizedToolCall & { status: "pending" | "approved" | "denied" })[];
}

const nowMs = () => Date.now();
const makeChatId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 10)}`;

export default function UnifiedAiChatPage() {
  const {
    connections,
    runtimeKeys,
    plugins,
    getActiveCredentials,
    logAiUsage,
    logPluginExecution,
  } = useAiPlatform();

  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [selectedConnId, setSelectedConnId] = useState<string>("auto");
  const [enableTools, setEnableTools] = useState(true);
  const endRef = useRef<HTMLDivElement>(null);

  const usableConnections = useMemo(
    () => connections.filter((c) => Boolean(runtimeKeys[c.id]?.apiKey)),
    [connections, runtimeKeys],
  );

  const enabledToolDefs = useMemo(
    () => (enableTools ? buildToolDefinitionsFromManifests(plugins) : []),
    [enableTools, plugins],
  );

  const scrollToEnd = () => {
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: "smooth" }), 40);
  };

  const executeToolCall = async (
    call: NormalizedToolCall,
    approved: boolean,
    messageId: string,
  ) => {
    const manifest = plugins.find((p) => p.id === call.pluginId);
    if (!manifest) {
      toast.error(`Plugin "${call.pluginId}" is no longer available.`);
      return;
    }

    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              pendingToolCalls: m.pendingToolCalls?.map((tc) =>
                tc.id === call.id ? { ...tc, status: "approved" } : tc,
              ),
            }
          : m,
      ),
    );

    const startedAt = nowMs();
    let resultData: unknown;
    let ok = false;
    let sanitizedError: string | undefined;

    if (manifest.type === "builtin") {
      const local = runBuiltinPluginAction(manifest.id, call.actionId, call.arguments);
      ok = local.ok;
      if (local.ok) resultData = local.data;
      else sanitizedError = local.error;
    } else {
      const res = await fetch(`/api/plugins/${encodeURIComponent(manifest.id)}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          manifest,
          actionId: call.actionId,
          args: call.arguments,
          approved,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: unknown;
        error?: string;
        httpStatus?: number;
      };
      ok = json.ok;
      resultData = json.data;
      sanitizedError = json.error;
    }

    const durationMs = nowMs() - startedAt;
    const actionObj = manifest.actions.find((a) => a.id === call.actionId);

    await logPluginExecution({
      pluginId: manifest.id,
      pluginName: manifest.name,
      actionId: call.actionId,
      method: actionObj?.method ?? "GET",
      status: ok ? "success" : "error",
      durationMs,
      sanitizedError,
    });

    const summary = ok
      ? JSON.stringify(resultData, null, 2).slice(0, 3000)
      : `Error: ${sanitizedError ?? "Plugin execution failed."}`;

    setMessages((prev) => [
      ...prev,
      {
        id: makeChatId("tool"),
        role: "tool",
        toolName: call.name,
        content: summary,
        meta: `${manifest.name} · ${durationMs} ms`,
      },
    ]);
    scrollToEnd();
  };

  const denyToolCall = (callId: string, messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              pendingToolCalls: m.pendingToolCalls?.map((tc) =>
                tc.id === callId ? { ...tc, status: "denied" } : tc,
              ),
            }
          : m,
      ),
    );
    toast.info("Tool call cancelled.");
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || streaming) return;

    const active = getActiveCredentials();
    let primary = active?.primary ?? null;
    let fallbacks = active?.fallbacks ?? [];

    if (selectedConnId !== "auto") {
      const chosen = connections.find((c) => c.id === selectedConnId);
      const chosenKey = chosen ? runtimeKeys[chosen.id] : null;
      if (chosen && chosenKey) {
        primary = {
          connectionId: chosen.id,
          providerId: chosen.providerId,
          apiKey: chosenKey.apiKey,
          accountId: chosenKey.accountId ?? chosen.accountId,
          model: chosen.defaultModel,
        };
        fallbacks = [];
      }
    }

    if (!primary) {
      toast.error("Connect an AI provider API key first.");
      return;
    }

    const userMsg: ChatItem = {
      id: makeChatId("u"),
      role: "user",
      content: prompt,
    };
    const assistantId = makeChatId("a");
    const nextHistory = [...messages, userMsg];

    setMessages([
      ...nextHistory,
      { id: assistantId, role: "assistant", content: "" },
    ]);
    setInput("");
    setStreaming(true);
    scrollToEnd();

    const startedAt = nowMs();
    try {
      const res = await fetch("/api/ai/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primary: {
            providerId: primary.providerId,
            apiKey: primary.apiKey,
            accountId: primary.accountId,
            model: primary.model,
          },
          fallbacks,
          messages: nextHistory.slice(-20).map((m) => ({
            role: m.role,
            content: m.content,
            ...(m.toolName ? { toolName: m.toolName } : {}),
          })),
          tools: enabledToolDefs.length > 0 ? enabledToolDefs : undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errJson?.error ?? "Stream request failed.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const eventMatch = /^event:\s*(\S+)/m.exec(frame);
          const dataMatch = /^data:\s*(.+)$/m.exec(frame);
          if (!eventMatch || !dataMatch) continue;
          const event = eventMatch[1];
          const data = JSON.parse(dataMatch[1]!) as Record<string, unknown>;

          if (event === "delta" && typeof data.text === "string") {
            accumulated += data.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: accumulated } : m,
              ),
            );
          } else if (event === "tool_calls" && Array.isArray(data.toolCalls)) {
            const calls = (data.toolCalls as NormalizedToolCall[]).map((tc) => ({
              ...tc,
              status: "pending" as const,
            }));
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, pendingToolCalls: calls } : m,
              ),
            );
          } else if (event === "done") {
            const latencyMs = Number(data.latencyMs ?? nowMs() - startedAt);
            const usage = (data.usage ?? {}) as {
              inputTokens?: number | null;
              outputTokens?: number | null;
              totalTokens?: number | null;
            };
            const fbUsed = Boolean(data.fallbackUsed);
            const pId = String(data.providerId ?? primary.providerId);
            const modelName = String(data.model ?? primary.model);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: accumulated || (m.pendingToolCalls?.length ? "Requested plugin tool execution:" : ""),
                      meta: `${pId} · ${modelName} · ${latencyMs} ms${fbUsed ? " (fallback)" : ""}`,
                    }
                  : m,
              ),
            );
            void logAiUsage({
              providerId: pId as typeof primary.providerId,
              model: modelName,
              requestType: "chat",
              inputTokens: usage.inputTokens ?? null,
              outputTokens: usage.outputTokens ?? null,
              totalTokens: usage.totalTokens ?? null,
              latencyMs,
              status: "success",
              fallbackUsed: fbUsed,
            });
          } else if (event === "error") {
            const msg = String(data.message ?? "Provider error.");
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: `Error: ${msg}` } : m,
              ),
            );
            void logAiUsage({
              providerId: primary.providerId,
              model: primary.model,
              requestType: "chat",
              inputTokens: null,
              outputTokens: null,
              totalTokens: null,
              latencyMs: nowMs() - startedAt,
              status: "error",
              fallbackUsed: false,
            });
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send message.";
      toast.error(msg);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: `Error: ${msg}` } : m,
        ),
      );
    } finally {
      setStreaming(false);
      scrollToEnd();
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-10rem)] flex-col gap-4">
      <div className="flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">Unified AI Chat</h1>
          <p className="text-xs text-ink-3">
            Stream responses across your BYOK providers with approval-gated plugin tool calling.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedConnId}
            onChange={(e) => setSelectedConnId(e.target.value)}
            className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs text-ink focus:border-brand-500 focus:outline-none"
          >
            <option value="auto">Auto (Default + Fallback)</option>
            {usableConnections.map((c) => (
              <option key={c.id} value={c.id}>
                {getProviderDefinition(c.providerId).shortName} — {c.defaultModel}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs text-ink-2">
            <input
              type="checkbox"
              checked={enableTools}
              onChange={(e) => setEnableTools(e.target.checked)}
            />
            <Wrench className="h-3.5 w-3.5" />
            Tools ({enabledToolDefs.length})
          </label>
        </div>
      </div>

      {usableConnections.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-8 text-center">
          <p className="text-sm font-medium text-ink">No API keys loaded in this session</p>
          <p className="mt-1 text-xs text-ink-3">
            Add a BYOK provider key or unlock your encrypted vault to start chatting.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Link
              href="/ai-platform/providers"
              className="rounded-lg bg-brand-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-600"
            >
              Add Provider
            </Link>
            <Link
              href="/ai-platform/keys"
              className="rounded-lg border border-line bg-surface-2 px-3.5 py-2 text-xs font-medium text-ink"
            >
              Unlock Vault
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col rounded-xl border border-line bg-surface">
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="py-12 text-center text-xs text-ink-3">
                Ask a question or request a calculation, JSON formatting, GitHub lookup, or weather check.
              </div>
            ) : null}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap sm:max-w-[80%] ${
                    m.role === "user"
                      ? "bg-brand-500 text-white"
                      : m.role === "tool"
                        ? "border border-sky-500/30 bg-sky-500/10 font-mono text-xs text-ink"
                        : "border border-line bg-surface-2/60 text-ink"
                  }`}
                >
                  {m.toolName ? (
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                      Tool output: {m.toolName}
                    </span>
                  ) : null}
                  {m.content || (streaming && m.role === "assistant" ? "Thinking…" : "")}
                </div>

                {m.pendingToolCalls && m.pendingToolCalls.length > 0 ? (
                  <div className="mt-2 w-full max-w-lg space-y-2">
                    {m.pendingToolCalls.map((tc) => (
                      <div
                        key={tc.id}
                        className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs"
                      >
                        <div className="flex items-center gap-2 font-semibold text-ink">
                          <ShieldAlert className="h-4 w-4 text-amber-400" />
                          <span>{tc.name}</span>
                          {tc.sensitive ? (
                            <span className="text-[10px] uppercase tracking-wider text-red-400">
                              Approval required
                            </span>
                          ) : null}
                        </div>
                        <pre className="mt-2 overflow-x-auto rounded bg-surface p-2 font-mono text-[11px] text-ink-2">
                          {JSON.stringify(tc.arguments, null, 2)}
                        </pre>
                        {tc.status === "pending" ? (
                          <div className="mt-2.5 flex gap-2">
                            <button
                              type="button"
                              onClick={() => void executeToolCall(tc, true, m.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                            >
                              <Play className="h-3 w-3" />
                              Approve & Run
                            </button>
                            <button
                              type="button"
                              onClick={() => denyToolCall(tc.id, m.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-2 hover:text-ink"
                            >
                              <XCircle className="h-3 w-3" />
                              Deny
                            </button>
                          </div>
                        ) : (
                          <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-ink-3">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {tc.status === "approved" ? "Executed" : "Denied by user"}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}

                {m.meta ? (
                  <span className="mt-1 px-1 text-[11px] text-ink-3">{m.meta}</span>
                ) : null}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={sendMessage}
            className="flex items-center gap-2 border-t border-line p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Message your connected AI provider…"
              disabled={streaming}
              className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-ink focus:border-brand-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
