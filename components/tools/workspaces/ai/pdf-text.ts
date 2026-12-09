"use client";

/**
 * PDF text extraction, in the browser.
 *
 * AI PDF Chat reads the document *here* rather than uploading it, so the file
 * itself never leaves the visitor's device — only the extracted text goes to
 * the provider. That is a materially better privacy story than uploading a
 * 20 MB contract to a chat endpoint, and it costs nothing: `pdfjs-dist` is
 * dynamically imported at the moment a file is picked, so nobody who does not
 * use this tool downloads a PDF parser.
 *
 * When a PDF is a scan (image-only, no text layer) or a browser cannot start
 * the pdf.js worker, `PdfExtractError` reports the exact `reason` so the
 * workspace can seamlessly offer (or switch to) AI direct PDF reading.
 */

import type * as PdfJsTypes from "pdfjs-dist";

type PdfJsModule = typeof PdfJsTypes;

/** Structural view of the text items pdf.js returns. */
interface PdfTextItem {
  str?: string;
}

export interface BrowserExtractedPdf {
  text: string;
  pageCount: number;
}

export type PdfExtractErrorReason = "scanned" | "worker" | "encrypted" | "too-large" | "corrupt";

/** A failure with wording written for the visitor and a machine-readable reason. */
export class PdfExtractError extends Error {
  readonly reason: PdfExtractErrorReason;
  readonly pageCount: number | null;

  constructor(
    message: string,
    reason: PdfExtractErrorReason = "corrupt",
    pageCount: number | null = null,
  ) {
    super(message);
    this.name = "PdfExtractError";
    this.reason = reason;
    this.pageCount = pageCount;
  }
}

const MAX_PAGES = 400;

/** pdf.js is loaded on demand and only once. */
let pdfModule: Promise<PdfJsModule> | null = null;

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfModule) {
    pdfModule = import("pdfjs-dist")
      .then((pdfjs) => {
        // Bundler-friendly worker resolution: `new URL(..., import.meta.url)`
        // makes the worker an emitted asset instead of a runtime fetch from a
        // path we would have to guess.
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.mjs",
          import.meta.url,
        ).toString();
        return pdfjs;
      })
      .catch((error: unknown) => {
        // Reset cached promise so a transient failure can be retried.
        pdfModule = null;
        throw error;
      });
  }
  return pdfModule;
}

/** Pulls the text layer out of a PDF the visitor picked. */
export async function extractPdfTextInBrowser(file: File): Promise<BrowserExtractedPdf> {
  let bytes: Uint8Array;
  try {
    const buffer = await file.arrayBuffer();
    bytes = new Uint8Array(buffer);
  } catch {
    throw new PdfExtractError("That file could not be read from your device.", "corrupt");
  }

  // Fast magic-header check before spinning up pdf.js.
  const headText = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!headText.includes("%PDF-")) {
    throw new PdfExtractError("That file does not appear to be a valid PDF.", "corrupt");
  }

  let pdfjs: PdfJsModule;
  try {
    pdfjs = await loadPdfJs();
  } catch {
    throw new PdfExtractError(
      "The PDF reader could not be loaded in this browser. Switching to server-side AI reading.",
      "worker",
    );
  }

  let task: ReturnType<PdfJsModule["getDocument"]>;
  try {
    task = pdfjs.getDocument({
      data: bytes,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
      verbosity: 0,
    });
  } catch {
    throw new PdfExtractError("That file could not be opened as a PDF.", "corrupt");
  }

  let document: Awaited<typeof task.promise>;
  try {
    document = await task.promise;
  } catch (caught: unknown) {
    await task.destroy().catch(() => undefined);
    const name =
      typeof caught === "object" && caught !== null && "name" in caught
        ? String((caught as { name?: unknown }).name)
        : "";
    const msg = caught instanceof Error ? caught.message.toLowerCase() : "";

    if (name === "PasswordException" || msg.includes("password")) {
      throw new PdfExtractError(
        "This PDF is password protected. Unlock it first with the Unlock PDF tool.",
        "encrypted",
      );
    }
    if (msg.includes("worker") || msg.includes("fake worker") || msg.includes("fetch")) {
      throw new PdfExtractError(
        "The in-browser PDF worker could not start in this browser.",
        "worker",
      );
    }
    throw new PdfExtractError(
      "That PDF could not be opened locally. It may use an unusual format or be damaged.",
      "corrupt",
    );
  }

  const pageCount = document.numPages;
  try {
    if (pageCount > MAX_PAGES) {
      throw new PdfExtractError(
        `That PDF has ${pageCount} pages. This tool reads up to ${MAX_PAGES}.`,
        "too-large",
        pageCount,
      );
    }

    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .map((item) => {
            const str = (item as PdfTextItem).str;
            return typeof str === "string" ? str : "";
          })
          .join(" ")
          .trim(),
      );
      page.cleanup();
    }

    const text = pages.join("\n\n").replace(/[ \t]+\n/g, "\n").trim();

    if (!text) {
      throw new PdfExtractError(
        "No selectable text layer was found — this looks like a scanned or image-based PDF.",
        "scanned",
        pageCount,
      );
    }

    return { text, pageCount };
  } catch (error) {
    if (error instanceof PdfExtractError) throw error;
    throw new PdfExtractError(
      "That PDF could not be read to the end locally. It may be damaged or use an unusual encoding.",
      "corrupt",
      pageCount,
    );
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
