/**
 * Client-side PDF generator for AI Chat documents and educational question papers.
 *
 * Uses `pdf-lib` (already bundled) with standard Helvetica fonts and strict
 * WinAnsi text sanitization so generated PDFs never throw on smart punctuation,
 * bullets, math symbols, or currency signs.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type ChatPdfLayout = "exam" | "document";

export interface QuestionPaperPdfOptions {
  layout: ChatPdfLayout;
  title: string;
  institution: string;
  subject: string;
  grade: string;
  duration: string;
  maxMarks: string;
  includeAnswerKey: boolean;
  includeStudentStrip: boolean;
}

export const QUESTION_PAPER_SYSTEM_INSTRUCTION = [
  "The user wants an educational question paper / exam paper that will be exported to a print-ready PDF.",
  "Follow this exact Markdown structure so the PDF formatter can lay it out cleanly:",
  "- Start directly with `# <Exam Title>` (e.g. `# Midterm Examination — Science`).",
  "- Immediately list metadata lines in this format:",
  "  - **Subject:** <subject>",
  "  - **Class / Grade:** <grade/level>",
  "  - **Time Allowed:** <duration>",
  "  - **Maximum Marks:** <total marks>",
  "- Include `## General Instructions` with 3-5 concise numbered rules.",
  "- Split questions into clear sections using `## Section A — Multiple Choice Questions (X marks)`, `## Section B — Short Answer Questions (X marks)`, and `## Section C — Long Answer Questions (X marks)`.",
  "- Number every question sequentially (`1.`, `2.`, `3.`, ...) and append marks at the end of each question like `[1 mark]`, `[2 marks]`, or `[5 marks]`.",
  "- For MCQs, place each option on its own line formatted as `A) ...`, `B) ...`, `C) ...`, `D) ...`.",
  "- Finish with `## Answer Key & Marking Scheme` on the end so the PDF generator can place it on a separate teacher/answer page.",
  "- Do NOT claim that you cannot generate or download PDFs — this app provides a built-in print-ready A4 PDF exporter directly below your reply (`Download Exam PDF` / `Exam PDF`).",
  "- Avoid chatty filler before the title or after the answer key. Make sure question marks add up accurately to Maximum Marks.",
].join("\n");

const QUESTION_PAPER_REQUEST_RE =
  /\b(question\s*paper|exam\s*paper|test\s*paper|model\s*paper|sample\s*paper|mid\s*-?\s*term|final\s*exam|unit\s*test|quiz\s*paper|worksheet|mock\s*test|practice\s*paper|assessment\s*paper)\b/i;

const QUESTION_PAPER_CONTENT_SIGNALS = [
  /\bgeneral\s+instructions\b/i,
  /\bsection\s+[a-d]\b/i,
  /\bmaximum\s+marks\b/i,
  /\btime\s+allowed\b/i,
  /\banswer\s+key\b/i,
  /\bmarking\s+scheme\b/i,
  /\[\s*\d+\s*marks?\s*\]/i,
  /^\s*(?:[-*]\s*)?\(?[A-Da-d][\)\.]\s+/m,
];

const ANSWER_KEY_HEADING_RE =
  /^#{1,3}\s*(?:\*{1,2})?(answer\s*key|marking\s*scheme|solutions?\s*(&|and)?\s*marking|answers?(\s+and\s+explanations?)?)\b/i;

export function isQuestionPaperRequest(prompt: string): boolean {
  const normalized = prompt.trim();
  if (!normalized) return false;
  if (QUESTION_PAPER_REQUEST_RE.test(normalized)) return true;
  if (
    /\b(education|school|college|class\s*\d+|grade\s*\d+|student|syllabus|mcq|exam)\b/i.test(
      normalized,
    ) &&
    /\b(questions?|paper|test|quiz|pdf|exam)\b/i.test(normalized)
  ) {
    return true;
  }
  return false;
}

export function isQuestionPaperContent(markdown: string): boolean {
  if (!markdown || markdown.trim().length < 80) return false;
  let score = 0;
  for (const re of QUESTION_PAPER_CONTENT_SIGNALS) {
    if (re.test(markdown)) score += 1;
  }
  return score >= 2;
}

export function hasAnswerKeySection(markdown: string): boolean {
  return markdown.split(/\r?\n/).some((line) => ANSWER_KEY_HEADING_RE.test(line.trim()));
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

function extractMetaLine(markdown: string, labels: readonly string[]): string {
  const pattern = new RegExp(
    `^\\s*(?:[-*]\\s*)?(?:\\*\\*)?(?:${labels.join("|")})(?:\\*\\*)?\\s*[:\\-]\\s*(?:\\*\\*)?\\s*(.+?)\\s*$`,
    "im",
  );
  const match = markdown.match(pattern);
  if (!match?.[1]) return "";
  return stripInlineMarkdown(match[1]).replace(/[*_]/g, "").trim().slice(0, 80);
}

export function parseQuestionPaperMeta(
  fallbackTitle: string,
  markdown: string,
): QuestionPaperPdfOptions {
  const lines = markdown.split(/\r?\n/);
  const h1 = lines.find((line) => /^#\s+/.test(line.trim()));
  const title = h1 ? stripInlineMarkdown(h1.trim().replace(/^#+\s+/, "")) : fallbackTitle.trim();
  const looksLikeExam = isQuestionPaperContent(markdown);

  return {
    layout: looksLikeExam ? "exam" : "document",
    title: title || (looksLikeExam ? "Examination Question Paper" : "AI Chat Document"),
    institution: extractMetaLine(markdown, ["institution", "school", "college", "university", "academy"]),
    subject: extractMetaLine(markdown, ["subject", "course", "topic"]),
    grade: extractMetaLine(markdown, ["class\\s*/\\s*grade", "class", "grade", "level", "standard", "semester"]),
    duration: extractMetaLine(markdown, ["time\\s*allowed", "duration", "time"]),
    maxMarks: extractMetaLine(markdown, ["maximum\\s*marks", "max\\.?\\s*marks", "total\\s*marks", "marks"]),
    includeAnswerKey: hasAnswerKeySection(markdown),
    includeStudentStrip: looksLikeExam,
  };
}

/** Converts Unicode punctuation/symbols to safe WinAnsi characters for pdf-lib standard fonts. */
function toPdfSafeText(input: string): string {
  const replaced = input
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u2022\u25CF\u25AA\u25E6]/g, "*")
    .replace(/\u00A0/g, " ")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u21D2/g, "=>")
    .replace(/\u00D7/g, "x")
    .replace(/\u00F7/g, "/")
    .replace(/\u2212/g, "-")
    .replace(/\u2264/g, "<=")
    .replace(/\u2265/g, ">=")
    .replace(/\u2260/g, "!=")
    .replace(/\u2248/g, "~=")
    .replace(/\u221A/g, "sqrt ")
    .replace(/\u03C0/g, "pi")
    .replace(/\u20B9/g, "INR ")
    .replace(/\u20AC/g, "EUR ")
    .replace(/\u00B2/g, "^2")
    .replace(/\u00B3/g, "^3")
    .replace(/\t/g, "  ");

  // Keep printable ASCII + WinAnsi Latin-1 supplement characters supported by Helvetica.
  let out = "";
  for (let i = 0; i < replaced.length; i += 1) {
    const code = replaced.charCodeAt(i);
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      out += replaced[i];
    }
  }
  return out;
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = toPdfSafeText(text).trim();
  if (!safe) return [""];

  const words = safe.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    let width = 0;
    try {
      width = font.widthOfTextAtSize(candidate, fontSize);
    } catch {
      width = candidate.length * fontSize * 0.55;
    }

    if (width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = "";
    }

    // Handle very long unbroken tokens (URLs, chemical names, etc.)
    let chunk = "";
    for (const ch of word) {
      const nextChunk = chunk + ch;
      let chunkWidth = 0;
      try {
        chunkWidth = font.widthOfTextAtSize(nextChunk, fontSize);
      } catch {
        chunkWidth = nextChunk.length * fontSize * 0.55;
      }
      if (chunkWidth > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = nextChunk;
      }
    }
    current = chunk;
  }

  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function extractTrailingMarks(text: string): { body: string; marks: string | null } {
  const match = text.match(/^(.*?)\s*[\[(]\s*(\d+(?:\.\d+)?)\s*(?:marks?|pts?|points?|m)?\s*[\])]\s*$/i);
  if (!match?.[1] || !match[2]) return { body: text, marks: null };
  return {
    body: match[1].trim(),
    marks: `[${match[2]}]`,
  };
}

function splitMarkdownAnswerKey(markdown: string): { mainBody: string; answerKeyBody: string } {
  const lines = markdown.split(/\r?\n/);
  const splitIdx = lines.findIndex((line) => ANSWER_KEY_HEADING_RE.test(line.trim()));
  if (splitIdx === -1) {
    return { mainBody: markdown, answerKeyBody: "" };
  }
  return {
    mainBody: lines.slice(0, splitIdx).join("\n").trim(),
    answerKeyBody: lines.slice(splitIdx).join("\n").trim(),
  };
}

function isMetadataBullet(line: string): boolean {
  return /^\s*(?:[-*]\s*)?(?:\*\*)?(?:subject|course|class\s*\/\s*grade|class|grade|level|standard|semester|time\s*allowed|duration|time|maximum\s*marks|max\.?\s*marks|total\s*marks|institution|school|college|university|academy)(?:\*\*)?\s*[:\-]/i.test(
    line,
  );
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 48;
const MARGIN_TOP = 48;
const MARGIN_BOTTOM = 54;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

const COLOR_INK = rgb(0.08, 0.09, 0.11);
const COLOR_MUTED = rgb(0.36, 0.39, 0.44);
const COLOR_RULE = rgb(0.82, 0.84, 0.87);
const COLOR_ACCENT = rgb(0.85, 0.16, 0.14);
const COLOR_SURFACE = rgb(0.955, 0.96, 0.97);
const COLOR_MARKS = rgb(0.22, 0.25, 0.31);

interface PdfCursor {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
}

function addNewPage(cursor: PdfCursor): void {
  cursor.page = cursor.doc.addPage([A4_WIDTH, A4_HEIGHT]);
  cursor.y = A4_HEIGHT - MARGIN_TOP;
}

function ensureSpace(cursor: PdfCursor, needed: number): void {
  if (cursor.y - needed < MARGIN_BOTTOM) {
    addNewPage(cursor);
  }
}

function drawSafe(
  page: PDFPage,
  text: string,
  options: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> },
): void {
  const safe = toPdfSafeText(text);
  if (!safe) return;
  try {
    page.drawText(safe, options);
  } catch {
    // Skip unencodable character sequence instead of crashing PDF generation.
  }
}

function drawCenteredText(
  cursor: PdfCursor,
  text: string,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  gapAfter = 4,
): void {
  const lines = wrapText(text, font, size, CONTENT_WIDTH - 16);
  for (const line of lines) {
    ensureSpace(cursor, size + gapAfter);
    const width = font.widthOfTextAtSize(line, size);
    drawSafe(cursor.page, line, {
      x: Math.max(MARGIN_X, (A4_WIDTH - width) / 2),
      y: cursor.y,
      size,
      font,
      color,
    });
    cursor.y -= size * 1.32;
  }
  cursor.y -= gapAfter;
}

function drawExamHeader(cursor: PdfCursor, opts: QuestionPaperPdfOptions): void {
  // Subtle accent bar at the very top of page 1
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y + 8,
    width: CONTENT_WIDTH,
    height: 3,
    color: COLOR_ACCENT,
  });
  cursor.y -= 10;

  if (opts.institution.trim()) {
    drawCenteredText(cursor, opts.institution.toUpperCase(), cursor.bold, 11, COLOR_MUTED, 2);
  }
  drawCenteredText(cursor, opts.title, cursor.bold, 17, COLOR_INK, 6);

  // Double horizontal rule under title
  cursor.page.drawLine({
    start: { x: MARGIN_X, y: cursor.y + 2 },
    end: { x: A4_WIDTH - MARGIN_X, y: cursor.y + 2 },
    thickness: 1.2,
    color: COLOR_INK,
  });
  cursor.page.drawLine({
    start: { x: MARGIN_X, y: cursor.y - 1 },
    end: { x: A4_WIDTH - MARGIN_X, y: cursor.y - 1 },
    thickness: 0.4,
    color: COLOR_RULE,
  });
  cursor.y -= 14;

  // Compact metadata grid
  const rawMetaPairs: readonly [string, string][] = [
    ["Subject", opts.subject || "General"],
    ["Class / Grade", opts.grade || "—"],
    ["Time Allowed", opts.duration || "—"],
    ["Maximum Marks", opts.maxMarks || "—"],
  ];
  const metaPairs = rawMetaPairs.filter(([, val]) => val !== "—");

  if (metaPairs.length > 0) {
    const rows = Math.ceil(metaPairs.length / 2);
    const boxHeight = rows * 18 + 12;
    ensureSpace(cursor, boxHeight + 10);

    cursor.page.drawRectangle({
      x: MARGIN_X,
      y: cursor.y - boxHeight + 6,
      width: CONTENT_WIDTH,
      height: boxHeight,
      color: COLOR_SURFACE,
      borderColor: COLOR_RULE,
      borderWidth: 0.75,
    });

    const colWidth = CONTENT_WIDTH / 2;
    metaPairs.forEach(([label, value], idx) => {
      const row = Math.floor(idx / 2);
      const col = idx % 2;
      const x = MARGIN_X + 12 + col * colWidth;
      const y = cursor.y - 10 - row * 18;
      drawSafe(cursor.page, `${label}: `, {
        x,
        y,
        size: 9.5,
        font: cursor.bold,
        color: COLOR_MUTED,
      });
      const labelWidth = cursor.bold.widthOfTextAtSize(`${label}: `, 9.5);
      drawSafe(cursor.page, value.slice(0, 36), {
        x: x + labelWidth,
        y,
        size: 9.5,
        font: cursor.bold,
        color: COLOR_INK,
      });
    });

    cursor.y -= boxHeight + 10;
  }

  if (opts.includeStudentStrip) {
    ensureSpace(cursor, 28);
    const stripY = cursor.y - 4;
    drawSafe(cursor.page, "Name: ______________________________", {
      x: MARGIN_X,
      y: stripY,
      size: 9.5,
      font: cursor.regular,
      color: COLOR_MUTED,
    });
    drawSafe(cursor.page, "Roll No.: ____________", {
      x: MARGIN_X + 250,
      y: stripY,
      size: 9.5,
      font: cursor.regular,
      color: COLOR_MUTED,
    });
    drawSafe(cursor.page, "Date: ____________", {
      x: A4_WIDTH - MARGIN_X - 108,
      y: stripY,
      size: 9.5,
      font: cursor.regular,
      color: COLOR_MUTED,
    });
    cursor.y -= 20;
    cursor.page.drawLine({
      start: { x: MARGIN_X, y: cursor.y + 4 },
      end: { x: A4_WIDTH - MARGIN_X, y: cursor.y + 4 },
      thickness: 0.6,
      color: COLOR_RULE,
    });
    cursor.y -= 10;
  }
}

function drawDocumentHeader(cursor: PdfCursor, opts: QuestionPaperPdfOptions): void {
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y + 8,
    width: 44,
    height: 3,
    color: COLOR_ACCENT,
  });
  cursor.y -= 8;

  const lines = wrapText(opts.title, cursor.bold, 18, CONTENT_WIDTH);
  for (const line of lines) {
    ensureSpace(cursor, 26);
    drawSafe(cursor.page, line, {
      x: MARGIN_X,
      y: cursor.y,
      size: 18,
      font: cursor.bold,
      color: COLOR_INK,
    });
    cursor.y -= 23;
  }

  if (opts.subject || opts.institution) {
    const sub = [opts.institution, opts.subject].filter(Boolean).join(" · ");
    drawSafe(cursor.page, sub, {
      x: MARGIN_X,
      y: cursor.y,
      size: 9.5,
      font: cursor.italic,
      color: COLOR_MUTED,
    });
    cursor.y -= 14;
  }

  cursor.page.drawLine({
    start: { x: MARGIN_X, y: cursor.y + 2 },
    end: { x: A4_WIDTH - MARGIN_X, y: cursor.y + 2 },
    thickness: 0.8,
    color: COLOR_RULE,
  });
  cursor.y -= 14;
}

function renderMarkdownBlock(
  cursor: PdfCursor,
  markdown: string,
  layout: ChatPdfLayout,
  skipInitialTitleAndMeta: boolean,
): void {
  const rawLines = markdown.split(/\r?\n/);
  let skippedTitle = false;
  let inCodeBlock = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i] ?? "";
    const trimmed = raw.trim();

    if (/^```/.test(trimmed)) {
      inCodeBlock = !inCodeBlock;
      cursor.y -= 4;
      continue;
    }

    if (inCodeBlock) {
      const codeLines = wrapText(raw, cursor.regular, 8.8, CONTENT_WIDTH - 24);
      for (const cl of codeLines) {
        ensureSpace(cursor, 13);
        cursor.page.drawRectangle({
          x: MARGIN_X,
          y: cursor.y - 3,
          width: CONTENT_WIDTH,
          height: 13,
          color: COLOR_SURFACE,
        });
        drawSafe(cursor.page, cl, {
          x: MARGIN_X + 10,
          y: cursor.y,
          size: 8.8,
          font: cursor.regular,
          color: COLOR_INK,
        });
        cursor.y -= 13;
      }
      continue;
    }

    if (!trimmed) {
      cursor.y -= 5;
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      ensureSpace(cursor, 14);
      cursor.page.drawLine({
        start: { x: MARGIN_X, y: cursor.y + 2 },
        end: { x: A4_WIDTH - MARGIN_X, y: cursor.y + 2 },
        thickness: 0.6,
        color: COLOR_RULE,
      });
      cursor.y -= 10;
      continue;
    }

    // Skip duplicate H1 & metadata block on page 1 when header already displays them
    if (skipInitialTitleAndMeta && !skippedTitle && /^#\s+/.test(trimmed)) {
      skippedTitle = true;
      continue;
    }
    if (skipInitialTitleAndMeta && i < 12 && isMetadataBullet(trimmed)) {
      continue;
    }

    // Markdown table row (render cleanly as compact pipe-separated columns)
    if (/^\|.+\|$/.test(trimmed)) {
      if (/^\|[\s:\-|]+\|$/.test(trimmed)) continue;
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((c) => stripInlineMarkdown(c));
      const colW = CONTENT_WIDTH / Math.max(1, cells.length);
      const isHeaderRow =
        i + 1 < rawLines.length && /^\|[\s:\-|]+\|$/.test((rawLines[i + 1] ?? "").trim());
      const rowHeight = 17;
      ensureSpace(cursor, rowHeight + 4);

      if (isHeaderRow) {
        cursor.page.drawRectangle({
          x: MARGIN_X,
          y: cursor.y - 4,
          width: CONTENT_WIDTH,
          height: rowHeight,
          color: COLOR_SURFACE,
        });
      }

      cells.forEach((cell, idx) => {
        const font = isHeaderRow ? cursor.bold : cursor.regular;
        const text = toPdfSafeText(cell).slice(0, Math.max(8, Math.floor(colW / 5.2)));
        drawSafe(cursor.page, text, {
          x: MARGIN_X + idx * colW + 4,
          y: cursor.y,
          size: 8.8,
          font,
          color: COLOR_INK,
        });
      });

      cursor.page.drawLine({
        start: { x: MARGIN_X, y: cursor.y - 4 },
        end: { x: A4_WIDTH - MARGIN_X, y: cursor.y - 4 },
        thickness: 0.4,
        color: COLOR_RULE,
      });
      cursor.y -= rowHeight;
      continue;
    }

    // Headings (`#`, `##`, `###`)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 2;
      const text = stripInlineMarkdown(headingMatch[2] ?? "");

      if (layout === "exam" && level === 2) {
        cursor.y -= 8;
        ensureSpace(cursor, 28);
        cursor.page.drawRectangle({
          x: MARGIN_X,
          y: cursor.y - 5,
          width: CONTENT_WIDTH,
          height: 20,
          color: COLOR_SURFACE,
        });
        cursor.page.drawRectangle({
          x: MARGIN_X,
          y: cursor.y - 5,
          width: 3,
          height: 20,
          color: COLOR_ACCENT,
        });
        const hLines = wrapText(text, cursor.bold, 10.5, CONTENT_WIDTH - 20);
        drawSafe(cursor.page, hLines[0] ?? text, {
          x: MARGIN_X + 10,
          y: cursor.y + 1,
          size: 10.5,
          font: cursor.bold,
          color: COLOR_INK,
        });
        cursor.y -= 26;
      } else {
        const size = level === 1 ? 14 : level === 2 ? 12 : 10.5;
        cursor.y -= 6;
        const hLines = wrapText(text, cursor.bold, size, CONTENT_WIDTH);
        for (const hl of hLines) {
          ensureSpace(cursor, size + 8);
          drawSafe(cursor.page, hl, {
            x: MARGIN_X,
            y: cursor.y,
            size,
            font: cursor.bold,
            color: COLOR_INK,
          });
          cursor.y -= size * 1.38;
        }
        cursor.y -= 2;
      }
      continue;
    }

    // MCQ option lines: `A) ...` or `(a) ...`
    const mcqMatch = trimmed.match(/^(?:[-*]\s+)?(?:\(?([A-Da-d])[\)\.])\s+(.+)$/);
    if (layout === "exam" && mcqMatch?.[1] && mcqMatch[2]) {
      const optionLabel = `${mcqMatch[1].toUpperCase()})`;
      const optionText = stripInlineMarkdown(mcqMatch[2]);
      const optLines = wrapText(optionText, cursor.regular, 9.8, CONTENT_WIDTH - 46);
      optLines.forEach((ol, idx) => {
        ensureSpace(cursor, 14);
        if (idx === 0) {
          drawSafe(cursor.page, optionLabel, {
            x: MARGIN_X + 20,
            y: cursor.y,
            size: 9.8,
            font: cursor.bold,
            color: COLOR_MUTED,
          });
        }
        drawSafe(cursor.page, ol, {
          x: MARGIN_X + 38,
          y: cursor.y,
          size: 9.8,
          font: cursor.regular,
          color: COLOR_INK,
        });
        cursor.y -= 13.5;
      });
      continue;
    }

    // Numbered items / Exam questions
    const numMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
    if (numMatch?.[1] && numMatch[2]) {
      const numberLabel = numMatch[1];
      const rawContent = stripInlineMarkdown(numMatch[2]);
      const { body, marks } =
        layout === "exam" ? extractTrailingMarks(rawContent) : { body: rawContent, marks: null };
      const marksReserve = marks ? 44 : 0;
      const bodyLines = wrapText(body, cursor.regular, 10, CONTENT_WIDTH - 24 - marksReserve);

      bodyLines.forEach((bl, idx) => {
        ensureSpace(cursor, 15);
        if (idx === 0) {
          drawSafe(cursor.page, numberLabel, {
            x: MARGIN_X + 2,
            y: cursor.y,
            size: 10,
            font: cursor.bold,
            color: COLOR_INK,
          });
          if (marks) {
            const mw = cursor.bold.widthOfTextAtSize(marks, 9);
            drawSafe(cursor.page, marks, {
              x: A4_WIDTH - MARGIN_X - mw,
              y: cursor.y,
              size: 9,
              font: cursor.bold,
              color: COLOR_MARKS,
            });
          }
        }
        drawSafe(cursor.page, bl, {
          x: MARGIN_X + 22,
          y: cursor.y,
          size: 10,
          font: cursor.regular,
          color: COLOR_INK,
        });
        cursor.y -= 14.5;
      });
      cursor.y -= layout === "exam" ? 3 : 1;
      continue;
    }

    // Bullet points
    const bulletMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (bulletMatch?.[1]) {
      const bText = stripInlineMarkdown(bulletMatch[1]);
      const bLines = wrapText(bText, cursor.regular, 9.8, CONTENT_WIDTH - 22);
      bLines.forEach((bl, idx) => {
        ensureSpace(cursor, 14);
        if (idx === 0) {
          cursor.page.drawCircle({
            x: MARGIN_X + 8,
            y: cursor.y + 3,
            size: 1.6,
            color: COLOR_ACCENT,
          });
        }
        drawSafe(cursor.page, bl, {
          x: MARGIN_X + 18,
          y: cursor.y,
          size: 9.8,
          font: cursor.regular,
          color: COLOR_INK,
        });
        cursor.y -= 13.8;
      });
      cursor.y -= 1.5;
      continue;
    }

    // Regular paragraph
    const cleanPara = stripInlineMarkdown(trimmed);
    const pLines = wrapText(cleanPara, cursor.regular, 10, CONTENT_WIDTH);
    for (const pl of pLines) {
      ensureSpace(cursor, 14.5);
      drawSafe(cursor.page, pl, {
        x: MARGIN_X,
        y: cursor.y,
        size: 10,
        font: cursor.regular,
        color: COLOR_INK,
      });
      cursor.y -= 14.5;
    }
    cursor.y -= 3;
  }
}

function drawFooters(doc: PDFDocument, font: PDFFont, title: string): void {
  const pages = doc.getPages();
  const total = pages.length;
  const safeLeft = toPdfSafeText(title).slice(0, 62);

  pages.forEach((page, idx) => {
    page.drawLine({
      start: { x: MARGIN_X, y: 34 },
      end: { x: A4_WIDTH - MARGIN_X, y: 34 },
      thickness: 0.45,
      color: COLOR_RULE,
    });
    drawSafe(page, safeLeft, {
      x: MARGIN_X,
      y: 22,
      size: 8,
      font,
      color: COLOR_MUTED,
    });
    const rightText = `Page ${idx + 1} of ${total}`;
    const rw = font.widthOfTextAtSize(rightText, 8);
    drawSafe(page, rightText, {
      x: A4_WIDTH - MARGIN_X - rw,
      y: 22,
      size: 8,
      font,
      color: COLOR_MUTED,
    });
  });
}

export async function generateChatPdfBytes(
  markdown: string,
  options: QuestionPaperPdfOptions,
): Promise<{ bytes: Uint8Array; pages: number }> {
  const doc = await PDFDocument.create();
  doc.setTitle(toPdfSafeText(options.title || "Balu Tools Document"));
  doc.setCreator("Balu Tools");
  doc.setProducer("Balu Tools PDF Generator");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique);

  const cursor: PdfCursor = {
    doc,
    page: doc.addPage([A4_WIDTH, A4_HEIGHT]),
    y: A4_HEIGHT - MARGIN_TOP,
    regular,
    bold,
    italic,
  };

  const { mainBody, answerKeyBody } =
    options.layout === "exam"
      ? splitMarkdownAnswerKey(markdown)
      : { mainBody: markdown, answerKeyBody: "" };

  if (options.layout === "exam") {
    drawExamHeader(cursor, options);
  } else {
    drawDocumentHeader(cursor, options);
  }

  renderMarkdownBlock(cursor, mainBody || markdown, options.layout, true);

  if (options.layout === "exam" && options.includeAnswerKey && answerKeyBody) {
    addNewPage(cursor);
    cursor.page.drawRectangle({
      x: MARGIN_X,
      y: cursor.y + 8,
      width: CONTENT_WIDTH,
      height: 3,
      color: COLOR_ACCENT,
    });
    cursor.y -= 10;
    drawCenteredText(cursor, "TEACHER REFERENCE — ANSWER KEY", cursor.bold, 11, COLOR_MUTED, 2);
    drawCenteredText(cursor, options.title, cursor.bold, 14, COLOR_INK, 8);
    cursor.page.drawLine({
      start: { x: MARGIN_X, y: cursor.y + 4 },
      end: { x: A4_WIDTH - MARGIN_X, y: cursor.y + 4 },
      thickness: 0.8,
      color: COLOR_RULE,
    });
    cursor.y -= 12;
    renderMarkdownBlock(cursor, answerKeyBody, "document", false);
  }

  drawFooters(doc, regular, options.title);
  const bytes = await doc.save();
  return { bytes, pages: doc.getPageCount() };
}

export async function downloadChatPdf(
  markdown: string,
  options: QuestionPaperPdfOptions,
): Promise<{ pages: number; filename: string }> {
  const { bytes, pages } = await generateChatPdfBytes(markdown, options);
  const slug =
    options.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 64) || "document";
  const filename = `${slug}.pdf`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return { pages, filename };
}
