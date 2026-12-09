/**
 * Server-side PDF text extraction & validation for `POST /api/ai/pdf`.
 *
 * ---------------------------------------------------------------------------
 *  WHY THIS RUNS HERE AND NOT IN THE BROWSER
 * ---------------------------------------------------------------------------
 *  The browser is the primary path — the workspace extracts the text with
 *  pdf.js locally and sends only the text, so the document itself never leaves
 *  the visitor's device. This module handles server-side extraction when the
 *  client posts `fileBase64`, and validates the `%PDF-` header so the route can
 *  also fall back to native Gemini multimodal PDF reading for scanned documents
 *  that contain no text layer.
 */

import { HttpError } from "../lib/http";

/** Structural view of the text items pdf.js returns. */
interface PdfTextItem {
  str?: string;
}

export interface ExtractedPdf {
  text: string;
  pageCount: number;
}

export interface DecodedPdfPayload {
  rawBase64: string;
  bytes: Uint8Array<ArrayBuffer>;
  byteLength: number;
}

export type PdfServerExtractFailureReason = "no-text" | "too-many-pages" | "parse-failed";

/**
 * Typed server-side extraction failure so `POST /api/ai/pdf` can distinguish
 * a scanned/no-text-layer PDF (which Gemini can read natively!) from a file
 * that is not a PDF or exceeds the page ceiling.
 */
export class PdfServerExtractError extends HttpError {
  readonly reason: PdfServerExtractFailureReason;
  readonly pageCount: number | null;

  constructor(
    reason: PdfServerExtractFailureReason,
    message: string,
    pageCount: number | null = null,
  ) {
    super("bad_request", message);
    this.name = "PdfServerExtractError";
    this.reason = reason;
    this.pageCount = pageCount;
  }
}

const MAX_PAGES = 400;

/**
 * Decodes a base64 PDF data URL and verifies the `%PDF-` magic header.
 * Throws `HttpError("bad_request")` if the payload is not a valid PDF.
 */
export function decodeAndVerifyPdfDataUrl(dataUrl: string): DecodedPdfPayload {
  const commaIndex = dataUrl.indexOf(",");
  const rawBase64 = (commaIndex === -1 ? dataUrl : dataUrl.slice(commaIndex + 1)).replace(
    /\s+/g,
    "",
  );
  if (!rawBase64) {
    throw new HttpError("bad_request", "That file is empty or not a valid PDF.");
  }

  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64ToBytes(rawBase64);
  } catch {
    throw new HttpError("bad_request", "That PDF could not be decoded.");
  }

  // A PDF always starts with "%PDF-" (allowing a few leading whitespace/BOM bytes).
  const headText = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!headText.includes("%PDF-")) {
    throw new HttpError("bad_request", "That file is not a PDF.");
  }

  return { rawBase64, bytes, byteLength: bytes.byteLength };
}

/**
 * Pulls the text layer out of a verified PDF payload using `pdfjs-dist`.
 * Throws `PdfServerExtractError` when the PDF has no extractable text (e.g. a
 * scanned PDF) or cannot be parsed by pdf.js.
 */
export async function extractPdfText(
  input: string | DecodedPdfPayload,
): Promise<ExtractedPdf> {
  const decoded = typeof input === "string" ? decodeAndVerifyPdfDataUrl(input) : input;

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const task = pdfjs.getDocument({
    // Pass a copy because pdf.js may transfer/detach the underlying ArrayBuffer.
    data: decoded.bytes.slice(),
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: false,
    verbosity: 0,
  });

  let document: Awaited<typeof task.promise>;
  try {
    document = await task.promise;
  } catch {
    await task.destroy().catch(() => undefined);
    throw new PdfServerExtractError(
      "parse-failed",
      "That PDF could not be opened. It may be encrypted, damaged, or password protected.",
    );
  }

  const pageCount = document.numPages;

  try {
    if (pageCount > MAX_PAGES) {
      throw new PdfServerExtractError(
        "too-many-pages",
        `That PDF has ${pageCount} pages. This tool reads up to ${MAX_PAGES}.`,
        pageCount,
      );
    }

    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => {
          const str = (item as PdfTextItem).str;
          return typeof str === "string" ? str : "";
        })
        .join(" ");
      pages.push(text.trim());
      page.cleanup();
    }

    const text = pages.join("\n\n").replace(/[ \t]+\n/g, "\n").trim();

    if (!text) {
      throw new PdfServerExtractError(
        "no-text",
        "No text could be extracted from that PDF. It appears to be a scanned or image-only PDF.",
        pageCount,
      );
    }

    return { text, pageCount };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new PdfServerExtractError(
      "parse-failed",
      "That PDF could not be read to the end. It may be damaged or password protected.",
      pageCount,
    );
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/** Decodes standard base64 into bytes without a Node-only Buffer dependency. */
function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const clean = base64.replace(/\s+/g, "");
  if (typeof Buffer !== "undefined") {
    const source = Buffer.from(clean, "base64");
    const bytes = new Uint8Array(new ArrayBuffer(source.length));
    bytes.set(source);
    return bytes;
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
