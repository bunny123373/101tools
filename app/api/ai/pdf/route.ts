/**
 * `POST /api/ai/pdf` — AI PDF Chat.
 *
 * Body: `{ fileName?, fileBase64? | text?, question, history? }`
 * Out: `{ ok: true, output, model, context, usage? }`
 *
 * Three ways a document can be read, and the response always says which was used:
 *
 *  - `text` — the browser ran pdf.js and sent only the extracted text
 *    (`source: "client-extracted"`).
 *  - `fileBase64` (text layer present) — the server verified `%PDF-`, extracted
 *    the text with pdf.js (`source: "server-extracted"`), and sent the text to
 *    the active model (Gemini or configured OpenAI-compatible provider).
 *  - `fileBase64` (scanned / image-only PDF or pdf.js quirk, when Gemini is
 *    configured and file <= 20 MB) — sent natively to Gemini as
 *    `inlineData: application/pdf` (`source: "gemini-pdf"`), so scanned pages,
 *    tables, charts, and diagrams are read directly!
 */

import { isAiConfigured, resolveProvider, shouldPreferCustomProvider } from "@/lib/ai/provider";
import { isGeminiConfigured, runGeminiPdfChat } from "@/lib/ai/gemini-stream";
import { AI_MAX_PDF_BODY_BYTES, AI_PDF_CONTEXT_CHARS, pdfRequestSchema } from "@/lib/ai/schemas";
import {
  PDF_CHAT_SYSTEM_PROMPT,
  PDF_NATIVE_CHAT_SYSTEM_PROMPT,
  buildDocumentBlock,
  buildPdfQuestionMessage,
} from "@/lib/ai/prompt";
import { NO_STORE, HttpError, guardAiQuota, guardRateLimit, handleAiFailure, readJsonBody } from "../lib/http";
import {
  PdfServerExtractError,
  decodeAndVerifyPdfDataUrl,
  extractPdfText,
} from "./extract";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** A base64 PDF is large and the model call is not instant. */
export const maxDuration = 60;

/** Gemini inline PDF payload ceiling (20 MB raw PDF bytes). */
const GEMINI_MAX_INLINE_PDF_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  try {
    const limited = guardRateLimit(request, "pdf");
    if (limited) return limited;

    // A 25 MB PDF is ~35 MB of base64, so this route's body ceiling is sized
    // from the encoded payload rather than the shared text-only default.
    const body = await readJsonBody(request, pdfRequestSchema, AI_MAX_PDF_BODY_BYTES);

    const hasCustomProvider = isAiConfigured();
    const hasGemini = isGeminiConfigured();

    if (!hasCustomProvider && !hasGemini) {
      throw new HttpError(
        "not_configured",
        "No AI provider is configured on this deployment. Configure GEMINI_API_KEY (or AI_API_KEY, AI_BASE_URL and AI_MODEL), then restart the server.",
      );
    }

    // Prefer an explicitly configured custom provider (e.g. OpenRouter Qwen),
    // otherwise use Gemini for text PDFs. Native scanned PDFs always use Gemini.
    const useGemini = hasGemini && !shouldPreferCustomProvider();

    let documentText: string | null = null;
    let source: "server-extracted" | "client-extracted" | "gemini-pdf";
    let pageCount: number | null = null;
    let nativePdfBase64: string | null = null;

    if (body.fileBase64) {
      const decoded = decodeAndVerifyPdfDataUrl(body.fileBase64);

      try {
        const extracted = await extractPdfText(decoded);
        documentText = extracted.text;
        pageCount = extracted.pageCount;
        source = "server-extracted";
      } catch (caught) {
        // If the PDF is a scan (no text layer) or hit a non-fatal pdf.js quirk
        // AND Gemini is available, read the PDF directly via Gemini multimodal!
        const canFallbackToGeminiNative =
          hasGemini &&
          decoded.byteLength <= GEMINI_MAX_INLINE_PDF_BYTES &&
          caught instanceof PdfServerExtractError &&
          (caught.reason === "no-text" || caught.reason === "parse-failed");

        if (canFallbackToGeminiNative) {
          nativePdfBase64 = decoded.rawBase64;
          pageCount = caught.pageCount;
          source = "gemini-pdf";
        } else {
          throw caught;
        }
      }
    } else if (body.text) {
      documentText = body.text;
      source = "client-extracted";
    } else {
      throw new HttpError("bad_request", "Attach a PDF before asking a question.");
    }

    const quota = await guardAiQuota(request, "AI PDF Chat");
    if (!quota.allowed) return quota.response;

    // Native Gemini PDF path (scans, charts, diagrams, or complex PDFs).
    if (nativePdfBase64) {
      const label = body.fileName ? `Document: ${body.fileName}\n\n` : "";
      const result = await runGeminiPdfChat({
        systemInstruction: PDF_NATIVE_CHAT_SYSTEM_PROMPT,
        prompt: `${label}<question>\n${body.question}\n</question>`,
        history: body.history,
        pdfBase64: nativePdfBase64,
      });
      await quota.commit(result.usage?.totalTokens);

      return Response.json(
        {
          ok: true as const,
          output: result.text,
          model: result.model,
          context: {
            source: "gemini-pdf" as const,
            characters: 0,
            totalCharacters: 0,
            truncated: false,
            pageCount,
          },
          ...(result.usage ? { usage: result.usage } : {}),
        },
        { status: 200, headers: NO_STORE },
      );
    }

    const { block, characters, totalCharacters, truncated } = buildDocumentBlock(
      documentText ?? "",
      body.fileName,
      AI_PDF_CONTEXT_CHARS,
    );

    const prompt = buildPdfQuestionMessage(body.question, block);

    let result;
    if (useGemini) {
      result = await runGeminiPdfChat({
        systemInstruction: PDF_CHAT_SYSTEM_PROMPT,
        prompt,
        history: body.history,
      });
    } else {
      try {
        result = await resolveProvider().chat({
          system: PDF_CHAT_SYSTEM_PROMPT,
          prompt,
          history: body.history,
          temperature: 0.1,
        });
      } catch (err) {
        if (!hasGemini) throw err;
        result = await runGeminiPdfChat({
          systemInstruction: PDF_CHAT_SYSTEM_PROMPT,
          prompt,
          history: body.history,
        });
      }
    }
    await quota.commit(result.usage?.totalTokens);

    return Response.json(
      {
        ok: true as const,
        output: result.text,
        model: result.model,
        context: { source, characters, totalCharacters, truncated, pageCount },
        ...(result.usage ? { usage: result.usage } : {}),
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    return handleAiFailure(error, "pdf");
  }
}
