import { type NextRequest, NextResponse } from "next/server";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const VALID_GMAIL_ID = /^[a-zA-Z0-9_-]{1,300}$/;

function getBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length >= 10 ? `Bearer ${token}` : null;
}

function safeFileName(raw: string): string {
  const cleaned = raw.replace(/[/\\?%*:|"<>]/g, "_").replace(/[\r\n]+/g, "").trim();
  return cleaned.slice(0, 180) || "attachment";
}

export async function GET(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const messageId = (searchParams.get("messageId") ?? "").trim();
  const attachmentId = (searchParams.get("attachmentId") ?? "").trim();
  const filename = safeFileName(searchParams.get("filename") ?? "attachment");
  const mimeType =
    (searchParams.get("mimeType") ?? "application/octet-stream").replace(/[\r\n;]+/g, "").trim() ||
    "application/octet-stream";

  if (!VALID_GMAIL_ID.test(messageId) || !VALID_GMAIL_ID.test(attachmentId)) {
    return NextResponse.json({ error: "Invalid message or attachment ID." }, { status: 400 });
  }

  try {
    const res = await fetch(
      `${GMAIL_API}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {
        headers: { Authorization: authorization },
        cache: "no-store",
      },
    );
    const data = (await res.json()) as { data?: string; error?: { message?: string } };
    if (!res.ok || !data.data) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to download attachment from Gmail." },
        { status: res.ok ? 404 : res.status },
      );
    }

    const normalized = data.data.replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    const bytes = Buffer.from(normalized + pad, "base64");

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to download Gmail attachment right now." },
      { status: 502 },
    );
  }
}
