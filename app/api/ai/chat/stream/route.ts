/**
 * `POST /api/ai/chat/stream` — the conversational tool.
 *
 * Body: `{ messages: [{ role, content }], system?, temperature? }`
 *   - The browser owns the transcript and resends it each turn. Message count
 *     and total characters are capped in the schema, because unlike a one-shot
 *     prompt there is no natural bound on a "conversation" a visitor posts.
 *   - `system` is an optional persona, **appended** to `CHAT_SYSTEM_PROMPT` so
 *     a visitor can shape the tone but cannot remove the honesty contract.
 *   - `withSiteContext` additionally appends the site's real tool inventory.
 *     The floating assistant sets it, because it is offered on every page and
 *     would otherwise be a generic chat wearing the site's name.
 *
 * Out: `text/event-stream`, framed as
 *      `{ type: "delta" | "done" | "error", … }`.
 *
 * Guards, in order: rate limit → body size → Zod validation → provider. Failures
 * *before* the stream opens use the usual JSON envelope, so the client renders
 * them like any other error. Once the stream is open the status can no longer
 * change, so a later failure arrives as a final `error` frame instead.
 *
 * The API key is read inside `lib/ai/provider.ts` and never appears in the
 * request, the response, or any error text.
 */

import { AiError, isAiConfigured, shouldPreferCustomProvider } from "@/lib/ai/provider";
import { isGeminiConfigured, streamGeminiChat } from "@/lib/ai/gemini-stream";
import { streamChat, type StreamChatMessage } from "@/lib/ai/stream";
import { CHAT_SYSTEM_PROMPT as CHAT_SYSTEM_PROMPTS_BASE, buildSiteContext } from "@/lib/ai/prompt";
import { AI_MAX_STREAM_MULTIMODAL_BODY_BYTES, streamChatRequestSchema } from "@/lib/ai/schemas";
import { CATEGORIES, TOOLS } from "@/lib/tools/registry";
import { guardAiQuota, guardRateLimit, handleAiFailure, readJsonBody } from "../../lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "stream");
    if (limited) return limited;

    const body = await readJsonBody(
      request,
      streamChatRequestSchema,
      AI_MAX_STREAM_MULTIMODAL_BODY_BYTES,
    );

    const hasCustomProvider = isAiConfigured();
    const hasGemini = isGeminiConfigured();

    if (!hasCustomProvider && !hasGemini) {
      throw new AiError("not_configured", { detail: "no provider is configured" });
    }

    const quota = await guardAiQuota(request, "AI Chat");
    if (!quota.allowed) return quota.response;

    // The visitor's persona is appended, never substituted for, so the honesty
    // contract cannot be edited away from the client.
    const sections = [CHAT_SYSTEM_PROMPTS_BASE];
    if (body.withSiteContext) sections.push(buildSiteContext(CATEGORIES, TOOLS));
    if (body.system) {
      sections.push(`Additional context:\n${body.system}`);
    }
    const system = sections.join("\n\n");

    const turns: StreamChatMessage[] = body.messages.map((turn) => ({
      role: turn.role,
      content: turn.content,
      ...(turn.images && turn.images.length > 0 ? { images: turn.images } : {}),
    }));

    // A client that navigates away must abort the upstream call, not merely stop
    // reading from it. `request.signal` fires when the connection drops.
    const abort = new AbortController();
    request.signal.addEventListener("abort", () => abort.abort(), { once: true });

    const useGemini = hasGemini && !shouldPreferCustomProvider();

    const stream = useGemini
      ? streamGeminiChat(system, turns, {
          signal: abort.signal,
          ...(body.plugins ? { plugins: body.plugins } : {}),
        })
      : streamChat([{ role: "system", content: system }, ...turns], {
          ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
          signal: abort.signal,
          ...(hasGemini
            ? {
                fallbackStream: () =>
                  streamGeminiChat(system, turns, {
                    signal: abort.signal,
                    ...(body.plugins ? { plugins: body.plugins } : {}),
                  }),
              }
            : {}),
        });

    const decoder = new TextDecoder();
    let sawDelta = false;
    let committedStream = false;
    const meteredStream = stream.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          const text = decoder.decode(chunk, { stream: true });
          if (/"type"\s*:\s*"delta"/.test(text)) {
            sawDelta = true;
          }
          if (!committedStream && /"type"\s*:\s*"done"/.test(text)) {
            committedStream = true;
            const match = text.match(/"totalTokens"\s*:\s*(\d+)/);
            const totalTokens = match ? Number.parseInt(match[1] ?? "0", 10) : 0;
            void quota.commit(Number.isFinite(totalTokens) ? totalTokens : 0);
          }
          controller.enqueue(chunk);
        },
        flush() {
          if (!committedStream && sawDelta) {
            committedStream = true;
            void quota.commit();
          }
        },
      }),
    );

    return new Response(meteredStream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        // `no-transform` and `X-Accel-Buffering` are what stop a proxy from
        // buffering the whole reply, which would make the streaming pointless.
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return handleAiFailure(error, "stream");
  }
}
