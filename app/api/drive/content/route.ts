import { type NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const VALID_DRIVE_ID = /^[a-zA-Z0-9_-]{1,200}$/;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB raw (resized client-side to <= 4 MB)
const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB PDF for client-side text extraction
const MAX_TEXT_BYTES = 4 * 1024 * 1024; // 4 MB raw text
const MAX_TOOL_FILE_BYTES = 25 * 1024 * 1024; // 25 MB ceiling for importing into browser file tools
const MAX_RETURNED_CHARS = 24_000;

const TEXT_EXTENSION_RE =
  /\.(txt|md|markdown|csv|tsv|json|jsonl|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|cpp|h|hpp|cs|php|html|htm|css|scss|xml|svg|yaml|yml|toml|ini|env|sql|sh|bash|zsh|log)$/i;

const TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/javascript",
  "application/x-javascript",
  "application/typescript",
  "application/x-yaml",
  "application/yaml",
  "application/csv",
  "application/sql",
  "application/x-sh",
  "application/xhtml+xml",
]);

const GOOGLE_TEXT_EXPORTS: Record<
  string,
  { exportMime: string; kind: "google-doc" | "google-drive"; label: string }
> = {
  "application/vnd.google-apps.document": {
    exportMime: "text/plain",
    kind: "google-doc",
    label: "Google Doc",
  },
  "application/vnd.google-apps.spreadsheet": {
    exportMime: "text/csv",
    kind: "google-drive",
    label: "Google Sheet",
  },
  "application/vnd.google-apps.presentation": {
    exportMime: "text/plain",
    kind: "google-drive",
    label: "Google Slides",
  },
};

interface DriveMetadata {
  id?: string;
  name?: string;
  mimeType?: string;
  size?: string;
  error?: { message?: string };
}

function getBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length >= 10 ? `Bearer ${token}` : null;
}

function isReadableTextFile(mimeType: string, name: string): boolean {
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime.startsWith("text/")) return true;
  if (TEXT_MIME_TYPES.has(lowerMime)) return true;
  if (TEXT_EXTENSION_RE.test(name)) return true;
  return false;
}

function formatDriveError(status: number, fallback: string, message?: string): NextResponse {
  const mappedStatus = status === 401 || status === 403 || status === 404 ? status : 502;
  return NextResponse.json(
    {
      ok: false,
      error:
        message ??
        (mappedStatus === 401 || mappedStatus === 403
          ? "Google Drive permission expired or missing. Please sign in with Google again."
          : fallback),
    },
    { status: mappedStatus },
  );
}

export async function GET(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json(
      { ok: false, error: "Sign in with Google to attach files from Google Drive." },
      { status: 401 },
    );
  }

  const fileId = req.nextUrl.searchParams.get("fileId")?.trim() ?? "";
  const mode = req.nextUrl.searchParams.get("mode")?.trim() === "file" ? "file" : "chat";
  if (!VALID_DRIVE_ID.test(fileId)) {
    return NextResponse.json({ ok: false, error: "Invalid Google Drive file ID." }, { status: 400 });
  }

  try {
    const metaRes = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size&supportsAllDrives=true`,
      {
        headers: { Authorization: authorization },
        cache: "no-store",
      },
    );
    const meta = (await metaRes.json().catch(() => null)) as DriveMetadata | null;
    if (!metaRes.ok || !meta) {
      return formatDriveError(
        metaRes.status,
        "Could not load file details from Google Drive.",
        meta?.error?.message,
      );
    }

    const name = (meta.name ?? "Untitled file").trim() || "Untitled file";
    const mimeType = (meta.mimeType ?? "application/octet-stream").trim();
    const declaredSize = meta.size ? Number.parseInt(meta.size, 10) : 0;

    if (mimeType === "application/vnd.google-apps.folder") {
      return NextResponse.json(
        { ok: false, error: "Folders cannot be attached directly. Open the folder to pick a file." },
        { status: 400 },
      );
    }

    // 1. Google Docs, Sheets, and Slides → export as plain text / CSV
    const googleExport = GOOGLE_TEXT_EXPORTS[mimeType];
    if (googleExport) {
      const exportRes = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(googleExport.exportMime)}`,
        {
          headers: { Authorization: authorization },
          cache: "no-store",
        },
      );
      if (!exportRes.ok) {
        const errData = (await exportRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return formatDriveError(
          exportRes.status,
          `Could not export that ${googleExport.label}.`,
          errData?.error?.message,
        );
      }

      const rawText = (await exportRes.text()).replace(/^\uFEFF/, "").trim();
      if (!rawText) {
        return NextResponse.json(
          { ok: false, error: `That ${googleExport.label} is empty.` },
          { status: 400 },
        );
      }

      if (mode === "file") {
        const ext = googleExport.exportMime === "text/csv" ? ".csv" : ".txt";
        const fileName = name.toLowerCase().endsWith(ext) ? name : `${name}${ext}`;
        return NextResponse.json({
          ok: true,
          kind: "file",
          name: fileName,
          mimeType: googleExport.exportMime,
          base64: Buffer.from(rawText, "utf8").toString("base64"),
        });
      }

      return NextResponse.json({
        ok: true,
        kind: googleExport.kind,
        name,
        mimeType,
        text: rawText.slice(0, MAX_RETURNED_CHARS),
        truncated: rawText.length > MAX_RETURNED_CHARS,
      });
    }

    // 2. Google Drawings → export as PNG image
    if (mimeType === "application/vnd.google-apps.drawing") {
      const exportRes = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=image%2Fpng`,
        {
          headers: { Authorization: authorization },
          cache: "no-store",
        },
      );
      if (!exportRes.ok) {
        const errData = (await exportRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return formatDriveError(
          exportRes.status,
          "Could not export that Google Drawing.",
          errData?.error?.message,
        );
      }

      const buf = Buffer.from(await exportRes.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That Google Drawing is too large to attach (limit is 8 MB)." },
          { status: 400 },
        );
      }

      return NextResponse.json({
        ok: true,
        kind: "image",
        name: name.toLowerCase().endsWith(".png") ? name : `${name}.png`,
        mimeType: "image/png",
        base64: buf.toString("base64"),
      });
    }

    if (mode === "file") {
      if (declaredSize > MAX_TOOL_FILE_BYTES) {
        return NextResponse.json(
          {
            ok: false,
            error: "That Drive file is over 25 MB. Choose a smaller file or download it locally first.",
          },
          { status: 400 },
        );
      }

      const mediaRes = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        {
          headers: { Authorization: authorization },
          cache: "no-store",
        },
      );
      if (!mediaRes.ok) {
        const errData = (await mediaRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return formatDriveError(
          mediaRes.status,
          "Could not download that file from Google Drive.",
          errData?.error?.message,
        );
      }

      const buf = Buffer.from(await mediaRes.arrayBuffer());
      if (buf.byteLength === 0) {
        return NextResponse.json({ ok: false, error: "That Drive file is empty." }, { status: 400 });
      }
      if (buf.byteLength > MAX_TOOL_FILE_BYTES) {
        return NextResponse.json(
          {
            ok: false,
            error: "That Drive file is over 25 MB. Choose a smaller file or download it locally first.",
          },
          { status: 400 },
        );
      }

      return NextResponse.json({
        ok: true,
        kind: "file",
        name,
        mimeType,
        base64: buf.toString("base64"),
      });
    }

    // 3. Images (PNG, JPEG, WebP, GIF, etc.)
    if (mimeType.startsWith("image/") && mimeType !== "image/svg+xml") {
      if (declaredSize > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That image is over 8 MB. Choose a smaller image from Drive." },
          { status: 400 },
        );
      }

      const mediaRes = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        {
          headers: { Authorization: authorization },
          cache: "no-store",
        },
      );
      if (!mediaRes.ok) {
        const errData = (await mediaRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return formatDriveError(
          mediaRes.status,
          "Could not download that image from Google Drive.",
          errData?.error?.message,
        );
      }

      const buf = Buffer.from(await mediaRes.arrayBuffer());
      if (buf.byteLength === 0) {
        return NextResponse.json({ ok: false, error: "That image file is empty." }, { status: 400 });
      }
      if (buf.byteLength > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That image is over 8 MB. Choose a smaller image from Drive." },
          { status: 400 },
        );
      }

      return NextResponse.json({
        ok: true,
        kind: "image",
        name,
        mimeType,
        base64: buf.toString("base64"),
      });
    }

    // 4. PDFs → return binary payload for local browser text extraction
    if (mimeType === "application/pdf" || name.toLowerCase().endsWith(".pdf")) {
      if (declaredSize > MAX_PDF_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That PDF is over 15 MB. Choose a smaller PDF from Drive." },
          { status: 400 },
        );
      }

      const mediaRes = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        {
          headers: { Authorization: authorization },
          cache: "no-store",
        },
      );
      if (!mediaRes.ok) {
        const errData = (await mediaRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return formatDriveError(
          mediaRes.status,
          "Could not download that PDF from Google Drive.",
          errData?.error?.message,
        );
      }

      const buf = Buffer.from(await mediaRes.arrayBuffer());
      if (buf.byteLength === 0) {
        return NextResponse.json({ ok: false, error: "That PDF file is empty." }, { status: 400 });
      }
      if (buf.byteLength > MAX_PDF_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That PDF is over 15 MB. Choose a smaller PDF from Drive." },
          { status: 400 },
        );
      }

      return NextResponse.json({
        ok: true,
        kind: "pdf",
        name,
        mimeType: "application/pdf",
        base64: buf.toString("base64"),
      });
    }

    // 5. Plain text, Markdown, CSV, JSON, code files
    if (isReadableTextFile(mimeType, name)) {
      if (declaredSize > MAX_TEXT_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That text file is over 4 MB. Attach a smaller file." },
          { status: 400 },
        );
      }

      const mediaRes = await fetch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        {
          headers: { Authorization: authorization },
          cache: "no-store",
        },
      );
      if (!mediaRes.ok) {
        const errData = (await mediaRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return formatDriveError(
          mediaRes.status,
          "Could not read that file from Google Drive.",
          errData?.error?.message,
        );
      }

      const buf = Buffer.from(await mediaRes.arrayBuffer());
      if (buf.byteLength > MAX_TEXT_BYTES) {
        return NextResponse.json(
          { ok: false, error: "That text file is over 4 MB. Attach a smaller file." },
          { status: 400 },
        );
      }

      const rawText = buf.toString("utf8").replace(/^\uFEFF/, "").trim();
      if (!rawText) {
        return NextResponse.json(
          { ok: false, error: "That file has no readable text." },
          { status: 400 },
        );
      }

      return NextResponse.json({
        ok: true,
        kind: "google-drive",
        name,
        mimeType,
        text: rawText.slice(0, MAX_RETURNED_CHARS),
        truncated: rawText.length > MAX_RETURNED_CHARS,
      });
    }

    return NextResponse.json(
      {
        ok: false,
        error:
          "This file type cannot be read in AI Chat yet. Choose a Google Doc, Sheet, Slides, PDF, image, or text/code file.",
      },
      { status: 400 },
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Network error while reading from Google Drive." },
      { status: 502 },
    );
  }
}
