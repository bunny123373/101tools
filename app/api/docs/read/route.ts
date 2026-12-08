import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

interface DocsStructuralElement {
  paragraph?: {
    paragraphStyle?: { namedStyleType?: string };
    elements?: { textRun?: { content?: string } }[];
  };
  table?: {
    tableRows?: {
      tableCells?: {
        content?: DocsStructuralElement[];
      }[];
    }[];
  };
}

function extractTextFromElements(elements: DocsStructuralElement[] | undefined): string {
  if (!elements) return "";
  const chunks: string[] = [];

  for (const el of elements) {
    if (el.paragraph?.elements) {
      const line = el.paragraph.elements
        .map((part) => part.textRun?.content ?? "")
        .join("")
        .replace(/\r/g, "")
        .trimEnd();
      if (line.trim()) {
        const style = el.paragraph.paragraphStyle?.namedStyleType ?? "";
        if (style === "HEADING_1") chunks.push(`# ${line.trim()}`);
        else if (style === "HEADING_2") chunks.push(`## ${line.trim()}`);
        else if (style === "HEADING_3") chunks.push(`### ${line.trim()}`);
        else chunks.push(line);
      }
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cells = (row.tableCells ?? []).map((cell) =>
          extractTextFromElements(cell.content).replace(/\n+/g, " ").trim(),
        );
        if (cells.some(Boolean)) {
          chunks.push(cells.join(" | "));
        }
      }
    }
  }

  return chunks.join("\n\n").trim();
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { ok: false, error: "Sign in with Google to read Google Docs." },
      { status: 401 },
    );
  }

  const documentId = req.nextUrl.searchParams.get("documentId")?.trim() ?? "";
  if (!documentId || !/^[a-zA-Z0-9_-]{8,128}$/.test(documentId)) {
    return NextResponse.json({ ok: false, error: "Invalid Google Doc ID." }, { status: 400 });
  }

  try {
    const res = await fetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
      {
        headers: { Authorization: authHeader },
        cache: "no-store",
      },
    );

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      const status = res.status === 401 || res.status === 403 ? res.status : 502;
      return NextResponse.json(
        {
          ok: false,
          error:
            errBody?.error?.message ??
            (status === 401 || status === 403
              ? "Google Docs permission expired or missing. Please sign in with Google again."
              : "Could not read Google Doc."),
        },
        { status },
      );
    }

    const doc = (await res.json()) as {
      documentId?: string;
      title?: string;
      body?: { content?: DocsStructuralElement[] };
    };

    const text = extractTextFromElements(doc.body?.content);
    return NextResponse.json({
      ok: true,
      documentId: doc.documentId ?? documentId,
      title: doc.title ?? "Untitled document",
      text,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Network error while reading Google Doc." },
      { status: 502 },
    );
  }
}
