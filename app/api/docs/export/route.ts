import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const exportDocSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(120_000),
});

interface InlineRun {
  start: number;
  end: number;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

interface ParsedParagraph {
  text: string;
  heading?: "HEADING_1" | "HEADING_2" | "HEADING_3" | "HEADING_4";
  list?: "BULLET" | "NUMBERED";
  isCodeBlock?: boolean;
  runs: InlineRun[];
}

/**
 * Strips inline Markdown syntax (`**bold**`, `*italic*`, `` `code` ``, `[label](url)`)
 * while recording exact UTF-16 character offsets for Google Docs `updateTextStyle`.
 */
function parseInlineMarkdown(raw: string): { plain: string; runs: InlineRun[] } {
  const tokenRegex =
    /(\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`|\*([^*\n]+)\*)/g;

  let plain = "";
  const runs: InlineRun[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(raw);

  while (match !== null) {
    if (match.index > lastIndex) {
      plain += raw.slice(lastIndex, match.index);
    }

    const start = plain.length;
    if (match[2] !== undefined) {
      // [label](url) -> render label cleanly
      plain += match[2];
    } else if (match[4] !== undefined) {
      plain += match[4];
      runs.push({ start, end: plain.length, bold: true });
    } else if (match[5] !== undefined) {
      plain += match[5];
      runs.push({ start, end: plain.length, code: true });
    } else if (match[6] !== undefined) {
      plain += match[6];
      runs.push({ start, end: plain.length, italic: true });
    } else {
      plain += match[0];
    }

    lastIndex = match.index + match[0].length;
    match = tokenRegex.exec(raw);
  }

  if (lastIndex < raw.length) {
    plain += raw.slice(lastIndex);
  }

  return { plain, runs };
}

/**
 * Converts Markdown into structured paragraphs and Google Docs `batchUpdate` requests.
 */
function buildDocsBatchRequests(markdown: string): Record<string, unknown>[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const paragraphs: ParsedParagraph[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i] ?? "";
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length && (lines[i] ?? "").trim().startsWith("```")) {
        i += 1;
      }
      const codeText = codeLines.join("\n").trimEnd();
      if (codeText) {
        paragraphs.push({ text: codeText, isCodeBlock: true, runs: [] });
      }
      continue;
    }

    // Horizontal rule -> subtle separator line
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 2;
      const headingMap = {
        1: "HEADING_1",
        2: "HEADING_2",
        3: "HEADING_3",
        4: "HEADING_4",
      } as const;
      const { plain, runs } = parseInlineMarkdown(headingMatch[2] ?? "");
      paragraphs.push({
        text: plain,
        heading: headingMap[level as 1 | 2 | 3 | 4] ?? "HEADING_2",
        runs,
      });
      i += 1;
      continue;
    }

    // Markdown table -> formatted pipe/tab rows
    if (trimmed.includes("|") && i + 1 < lines.length && /^[\s|:-]+$/.test(lines[i + 1] ?? "")) {
      const formatRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => parseInlineMarkdown(c.trim()).plain)
          .join("   |   ");

      const headerLine = formatRow(trimmed);
      paragraphs.push({
        text: headerLine,
        runs: [{ start: 0, end: headerLine.length, bold: true }],
      });
      i += 2;
      while (i < lines.length && (lines[i] ?? "").includes("|")) {
        paragraphs.push({ text: formatRow(lines[i] ?? ""), runs: [] });
        i += 1;
      }
      continue;
    }

    // Bullet list item
    if (/^[-*•]\s+/.test(trimmed)) {
      const { plain, runs } = parseInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ""));
      paragraphs.push({ text: plain, list: "BULLET", runs });
      i += 1;
      continue;
    }

    // Numbered list item
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const { plain, runs } = parseInlineMarkdown(trimmed.replace(/^\d+[.)]\s+/, ""));
      paragraphs.push({ text: plain, list: "NUMBERED", runs });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const { plain, runs } = parseInlineMarkdown(trimmed.replace(/^>\s?/, ""));
      paragraphs.push({
        text: plain,
        runs: runs.length > 0 ? runs : [{ start: 0, end: plain.length, italic: true }],
      });
      i += 1;
      continue;
    }

    // Standard paragraph
    const { plain, runs } = parseInlineMarkdown(trimmed);
    paragraphs.push({ text: plain, runs });
    i += 1;
  }

  if (paragraphs.length === 0) {
    return [
      {
        insertText: {
          location: { index: 1 },
          text: markdown,
        },
      },
    ];
  }

  const fullText = paragraphs.map((p) => `${p.text}\n`).join("");
  const requests: Record<string, unknown>[] = [
    {
      insertText: {
        location: { index: 1 },
        text: fullText,
      },
    },
  ];

  // Track exact UTF-16 ranges for each paragraph starting at index 1
  let cursor = 1;
  let listStart: number | null = null;
  let listType: "BULLET" | "NUMBERED" | null = null;

  const flushList = (endIndex: number) => {
    if (listStart !== null && listType !== null && endIndex > listStart) {
      requests.push({
        createParagraphBullets: {
          range: { startIndex: listStart, endIndex },
          bulletPreset:
            listType === "NUMBERED"
              ? "NUMBERED_DECIMAL_ALPHA_ROMAN"
              : "BULLET_DISC_CIRCLE_SQUARE",
        },
      });
    }
    listStart = null;
    listType = null;
  };

  for (const para of paragraphs) {
    const startIndex = cursor;
    const endIndex = cursor + para.text.length + 1; // includes trailing '\n'

    if (para.list) {
      if (listType !== para.list) {
        flushList(startIndex);
        listStart = startIndex;
        listType = para.list;
      }
    } else {
      flushList(startIndex);
    }

    if (para.heading) {
      requests.push({
        updateParagraphStyle: {
          range: { startIndex, endIndex },
          paragraphStyle: { namedStyleType: para.heading },
          fields: "namedStyleType",
        },
      });
    }

    if (para.isCodeBlock && para.text.length > 0) {
      requests.push({
        updateTextStyle: {
          range: { startIndex, endIndex: startIndex + para.text.length },
          textStyle: {
            weightedFontFamily: { fontFamily: "Courier New" },
            fontSize: { magnitude: 10, unit: "PT" },
          },
          fields: "weightedFontFamily,fontSize",
        },
      });
    }

    for (const run of para.runs) {
      if (run.end <= run.start) continue;
      const runStart = startIndex + run.start;
      const runEnd = startIndex + run.end;
      if (run.bold) {
        requests.push({
          updateTextStyle: {
            range: { startIndex: runStart, endIndex: runEnd },
            textStyle: { bold: true },
            fields: "bold",
          },
        });
      }
      if (run.italic) {
        requests.push({
          updateTextStyle: {
            range: { startIndex: runStart, endIndex: runEnd },
            textStyle: { italic: true },
            fields: "italic",
          },
        });
      }
      if (run.code) {
        requests.push({
          updateTextStyle: {
            range: { startIndex: runStart, endIndex: runEnd },
            textStyle: {
              weightedFontFamily: { fontFamily: "Courier New" },
            },
            fields: "weightedFontFamily",
          },
        });
      }
    }

    cursor = endIndex;
  }

  flushList(cursor);
  return requests;
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { ok: false, error: "Sign in with Google to export to Google Docs." },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = exportDocSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid document payload." },
      { status: 400 },
    );
  }

  try {
    // 1. Create the new Google Doc
    const createRes = await fetch("https://docs.googleapis.com/v1/documents", {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: parsed.data.title }),
    });

    if (!createRes.ok) {
      const errBody = (await createRes.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      const status = createRes.status === 401 || createRes.status === 403 ? createRes.status : 502;
      return NextResponse.json(
        {
          ok: false,
          error:
            errBody?.error?.message ??
            (status === 401 || status === 403
              ? "Google Docs permission expired or missing. Please sign in with Google again."
              : "Could not create Google Doc."),
        },
        { status },
      );
    }

    const created = (await createRes.json()) as { documentId?: string; title?: string };
    const documentId = created.documentId;
    if (!documentId) {
      return NextResponse.json(
        { ok: false, error: "Google Docs did not return a document ID." },
        { status: 502 },
      );
    }

    // 2. Populate the document with formatted headings, lists, and inline styles
    const requests = buildDocsBatchRequests(parsed.data.content);
    const updateRes = await fetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
      {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ requests }),
      },
    );

    if (!updateRes.ok) {
      const errBody = (await updateRes.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      return NextResponse.json(
        {
          ok: false,
          error:
            errBody?.error?.message ??
            "The document was created, but writing formatted content failed.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      documentId,
      title: created.title ?? parsed.data.title,
      url: `https://docs.google.com/document/d/${encodeURIComponent(documentId)}/edit`,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Network error while contacting Google Docs." },
      { status: 502 },
    );
  }
}
