import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { ok: false, error: "Sign in with Google to browse your Google Docs." },
      { status: 401 },
    );
  }

  const query = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const clauses = ["mimeType='application/vnd.google-apps.document'", "trashed=false"];
  if (query) {
    const escaped = query.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    orderBy: "modifiedTime desc",
    pageSize: "20",
    fields: "files(id,name,modifiedTime,webViewLink)",
  });

  try {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: authHeader },
      cache: "no-store",
    });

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
              ? "Google Drive permission expired or missing. Please sign in with Google again."
              : "Could not list Google Docs."),
        },
        { status },
      );
    }

    const data = (await res.json()) as {
      files?: { id?: string; name?: string; modifiedTime?: string; webViewLink?: string }[];
    };

    const docs = (data.files ?? [])
      .filter((file): file is { id: string; name: string; modifiedTime?: string; webViewLink?: string } =>
        Boolean(file.id && file.name),
      )
      .map((file) => ({
        id: file.id,
        name: file.name,
        modifiedTime: file.modifiedTime ?? null,
        webViewLink: file.webViewLink ?? `https://docs.google.com/document/d/${file.id}/edit`,
      }));

    return NextResponse.json({ ok: true, docs });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Network error while listing Google Docs." },
      { status: 502 },
    );
  }
}
