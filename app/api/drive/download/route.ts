import { type NextRequest, NextResponse } from "next/server";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const VALID_DRIVE_ID = /^[a-zA-Z0-9_-]{1,200}$/;

const GOOGLE_EXPORT_MAP: Record<string, { mimeType: string; extension: string }> = {
  "application/vnd.google-apps.document": { mimeType: "application/pdf", extension: ".pdf" },
  "application/vnd.google-apps.spreadsheet": { mimeType: "text/csv", extension: ".csv" },
  "application/vnd.google-apps.presentation": { mimeType: "application/pdf", extension: ".pdf" },
  "application/vnd.google-apps.drawing": { mimeType: "image/png", extension: ".png" },
};

function sanitizeFilename(raw: string): string {
  return raw.replace(/[\r\n"\\/:*?<>|]/g, "_").slice(0, 180) || "download";
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ") || auth.slice(7).trim().length < 10) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const fileId = req.nextUrl.searchParams.get("fileId")?.trim() ?? "";
  const mimeType = req.nextUrl.searchParams.get("mimeType")?.trim() ?? "";
  const rawName = req.nextUrl.searchParams.get("name")?.trim() ?? "download";

  if (!VALID_DRIVE_ID.test(fileId)) {
    return NextResponse.json({ error: "Invalid file ID." }, { status: 400 });
  }

  try {
    const exportTarget = GOOGLE_EXPORT_MAP[mimeType];
    const url = exportTarget
      ? `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportTarget.mimeType)}`
      : `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`;

    const res = await fetch(url, {
      headers: { Authorization: auth },
      cache: "no-store",
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to download file from Google Drive." },
        { status: res.status },
      );
    }

    const baseName = sanitizeFilename(rawName);
    const filename =
      exportTarget && !baseName.toLowerCase().endsWith(exportTarget.extension)
        ? `${baseName}${exportTarget.extension}`
        : baseName;

    const bytes = await res.arrayBuffer();
    const outContentType =
      exportTarget?.mimeType ?? res.headers.get("content-type") ?? "application/octet-stream";

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": outContentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to download file from Google Drive." },
      { status: 502 },
    );
  }
}
