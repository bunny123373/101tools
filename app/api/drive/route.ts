import { type NextRequest, NextResponse } from "next/server";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const VALID_DRIVE_ID = /^[a-zA-Z0-9_-]{1,200}$/;
const FILE_FIELDS =
  "id,name,mimeType,size,modifiedTime,webViewLink,iconLink,starred,parents,trashed";

function getBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length >= 10 ? `Bearer ${token}` : null;
}

function escapeDriveQuery(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export async function GET(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const action = searchParams.get("action");

  try {
    if (action === "about") {
      const res = await fetch(`${DRIVE_API}/about?fields=storageQuota,user`, {
        headers: { Authorization: authorization },
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message ?? "Failed to read Google Drive storage info." },
          { status: res.status },
        );
      }
      return NextResponse.json(data);
    }

    const folderId = searchParams.get("folderId")?.trim() || "";
    const search = searchParams.get("q")?.trim().slice(0, 120) || "";
    const filter = searchParams.get("filter")?.trim() || "all";
    const rawFileType = searchParams.get("fileType")?.trim().toLowerCase() || "all";
    const pageToken = searchParams.get("pageToken")?.trim() || "";
    const rawPageSize = Number.parseInt(searchParams.get("pageSize") ?? "30", 10);
    const pageSize = Number.isFinite(rawPageSize)
      ? Math.max(1, Math.min(100, rawPageSize))
      : 30;

    const FILE_TYPE_CLAUSES: Record<string, string> = {
      pdf: "mimeType = 'application/pdf'",
      pdfs: "mimeType = 'application/pdf'",
      image: "mimeType contains 'image/'",
      images: "mimeType contains 'image/'",
      video: "mimeType contains 'video/'",
      videos: "mimeType contains 'video/'",
      audio: "mimeType contains 'audio/'",
    };

    const clauses: string[] = ["trashed = false"];

    if (search) {
      clauses.push(`name contains '${escapeDriveQuery(search)}'`);
    } else if (filter === "starred") {
      clauses.push("starred = true");
    } else if (folderId) {
      if (folderId !== "root" && !VALID_DRIVE_ID.test(folderId)) {
        return NextResponse.json({ error: "Invalid folder ID." }, { status: 400 });
      }
      clauses.push(`'${folderId}' in parents`);
    } else {
      clauses.push("'root' in parents");
    }

    const activeFileTypeClause =
      FILE_TYPE_CLAUSES[rawFileType] ?? FILE_TYPE_CLAUSES[filter] ?? null;

    if (activeFileTypeClause) {
      clauses.push(activeFileTypeClause);
    } else if (filter === "folders") {
      clauses.push("mimeType = 'application/vnd.google-apps.folder'");
    } else if (filter === "docs") {
      clauses.push(
        "(mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.google-apps.presentation')",
      );
    }

    const params = new URLSearchParams({
      q: clauses.join(" and "),
      pageSize: String(pageSize),
      orderBy: "folder,modifiedTime desc",
      fields: `nextPageToken,files(${FILE_FIELDS})`,
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);

    const res = await fetch(`${DRIVE_API}/files?${params.toString()}`, {
      headers: { Authorization: authorization },
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to list Google Drive files." },
        { status: res.status },
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to reach Google Drive right now." },
      { status: 502 },
    );
  }
}

export async function POST(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const contentType = req.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const parentId = String(formData.get("parentId") ?? "").trim();

      if (!(file instanceof File)) {
        return NextResponse.json({ error: "No file provided for upload." }, { status: 400 });
      }
      if (parentId && parentId !== "root" && !VALID_DRIVE_ID.test(parentId)) {
        return NextResponse.json({ error: "Invalid parent folder ID." }, { status: 400 });
      }

      const metadata: Record<string, unknown> = {
        name: file.name.slice(0, 255) || "untitled",
      };
      if (parentId && parentId !== "root") {
        metadata.parents = [parentId];
      }

      const boundary = `balu_drive_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const mimeType = file.type || "application/octet-stream";

      const preamble = new TextEncoder().encode(
        `--${boundary}\r\n` +
          `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
          `${JSON.stringify(metadata)}\r\n` +
          `--${boundary}\r\n` +
          `Content-Type: ${mimeType}\r\n\r\n`,
      );
      const epilogue = new TextEncoder().encode(`\r\n--${boundary}--`);

      const body = new Uint8Array(preamble.byteLength + fileBytes.byteLength + epilogue.byteLength);
      body.set(preamble, 0);
      body.set(fileBytes, preamble.byteLength);
      body.set(epilogue, preamble.byteLength + fileBytes.byteLength);

      const res = await fetch(
        `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`,
        {
          method: "POST",
          headers: {
            Authorization: authorization,
            "Content-Type": `multipart/related; boundary=${boundary}`,
          },
          body,
        },
      );
      const data = await res.json();
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message ?? "Failed to upload file to Google Drive." },
          { status: res.status },
        );
      }
      return NextResponse.json({ file: data }, { status: 201 });
    }

    const body = (await req.json()) as {
      action?: string;
      name?: string;
      parentId?: string;
    };

    if (body.action !== "createFolder") {
      return NextResponse.json({ error: "Unsupported Drive action." }, { status: 400 });
    }

    const folderName = (body.name ?? "").trim().slice(0, 200);
    if (!folderName) {
      return NextResponse.json({ error: "Folder name is required." }, { status: 400 });
    }

    const parentId = (body.parentId ?? "").trim();
    if (parentId && parentId !== "root" && !VALID_DRIVE_ID.test(parentId)) {
      return NextResponse.json({ error: "Invalid parent folder ID." }, { status: 400 });
    }

    const payload: Record<string, unknown> = {
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
    };
    if (parentId && parentId !== "root") {
      payload.parents = [parentId];
    }

    const res = await fetch(
      `${DRIVE_API}/files?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to create folder." },
        { status: res.status },
      );
    }
    return NextResponse.json({ file: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Unable to complete Google Drive write request." },
      { status: 502 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      fileId?: string;
      name?: string;
      starred?: boolean;
      trashed?: boolean;
    };

    const fileId = (body.fileId ?? "").trim();
    if (!VALID_DRIVE_ID.test(fileId)) {
      return NextResponse.json({ error: "Invalid file ID." }, { status: 400 });
    }

    const update: Record<string, unknown> = {};
    if (typeof body.name === "string") {
      const trimmed = body.name.trim().slice(0, 255);
      if (!trimmed) {
        return NextResponse.json({ error: "File name cannot be empty." }, { status: 400 });
      }
      update.name = trimmed;
    }
    if (typeof body.starred === "boolean") update.starred = body.starred;
    if (typeof body.trashed === "boolean") update.trashed = body.trashed;

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "No update fields provided." }, { status: 400 });
    }

    const res = await fetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(FILE_FIELDS)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(update),
      },
    );
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to update file." },
        { status: res.status },
      );
    }
    return NextResponse.json({ file: data });
  } catch {
    return NextResponse.json(
      { error: "Unable to update Google Drive file." },
      { status: 502 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const fileId = req.nextUrl.searchParams.get("fileId")?.trim() ?? "";
  if (!VALID_DRIVE_ID.test(fileId)) {
    return NextResponse.json({ error: "Invalid file ID." }, { status: 400 });
  }

  try {
    const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      headers: { Authorization: authorization },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to delete file." },
        { status: res.status },
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Unable to delete Google Drive file." },
      { status: 502 },
    );
  }
}
