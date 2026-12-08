import { type NextRequest, NextResponse } from "next/server";

const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const VALID_GMAIL_ID = /^[a-zA-Z0-9_-]{1,200}$/;
const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024;

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: GmailPart[];
}

interface GmailMessageResponse {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
}

interface ExtractedAttachment {
  filename: string;
  mimeType: string;
  size: number;
  attachmentId: string;
}

function getBearerHeader(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length >= 10 ? `Bearer ${token}` : null;
}

function getHeader(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return "";
  const target = name.toLowerCase();
  const found = headers.find((h) => (h.name ?? "").toLowerCase() === target);
  return found?.value ?? "";
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}

function encodeBase64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractBodyAndAttachments(payload?: GmailPart): {
  bodyText: string;
  attachments: ExtractedAttachment[];
} {
  let plainText = "";
  let htmlFallback = "";
  const attachments: ExtractedAttachment[] = [];

  const walk = (part?: GmailPart) => {
    if (!part) return;
    const mime = (part.mimeType ?? "").toLowerCase();
    const filename = (part.filename ?? "").trim();
    const attachmentId = part.body?.attachmentId;

    if (filename && attachmentId) {
      attachments.push({
        filename,
        mimeType: part.mimeType || "application/octet-stream",
        size: part.body?.size ?? 0,
        attachmentId,
      });
    } else if (mime === "text/plain" && part.body?.data && !plainText) {
      plainText = decodeBase64Url(part.body.data);
    } else if (mime === "text/html" && part.body?.data && !htmlFallback) {
      htmlFallback = decodeBase64Url(part.body.data);
    }

    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  };

  walk(payload);

  const bodyText = plainText.trim() || (htmlFallback ? htmlToPlainText(htmlFallback) : "");
  return { bodyText, attachments };
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeSubjectHeader(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

async function buildRawMimeEmail(opts: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  files?: File[];
}): Promise<string> {
  const to = sanitizeHeaderValue(opts.to);
  const subject = encodeSubjectHeader(opts.subject);
  const files = opts.files ?? [];
  const baseHeaders = [`To: ${to}`, `Subject: ${subject}`, "MIME-Version: 1.0"];
  if (opts.inReplyTo) {
    const cleanReply = sanitizeHeaderValue(opts.inReplyTo);
    baseHeaders.push(`In-Reply-To: ${cleanReply}`, `References: ${cleanReply}`);
  }

  if (files.length === 0) {
    const raw = [
      ...baseHeaders,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      opts.body,
    ].join("\r\n");
    return encodeBase64Url(raw);
  }

  const boundary = `balu_gmail_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const chunks: string[] = [
    ...baseHeaders,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    opts.body,
  ];

  for (const file of files) {
    const safeName = sanitizeHeaderValue(file.name || "attachment").replace(/"/g, "");
    const mimeType = sanitizeHeaderValue(file.type || "application/octet-stream");
    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    const wrapped = base64.replace(/.{1,76}/g, "$&\r\n");
    chunks.push(
      `--${boundary}`,
      `Content-Type: ${mimeType}; name="${safeName}"`,
      `Content-Disposition: attachment; filename="${safeName}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrapped,
    );
  }

  chunks.push(`--${boundary}--`, "");
  return encodeBase64Url(chunks.join("\r\n"));
}

export async function GET(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const action = searchParams.get("action") ?? "list";

  try {
    if (action === "profile") {
      const [profileRes, labelsRes] = await Promise.all([
        fetch(`${GMAIL_API}/profile`, {
          headers: { Authorization: authorization },
          cache: "no-store",
        }),
        fetch(`${GMAIL_API}/labels`, {
          headers: { Authorization: authorization },
          cache: "no-store",
        }),
      ]);

      const profileData = await profileRes.json();
      if (!profileRes.ok) {
        return NextResponse.json(
          { error: profileData?.error?.message ?? "Failed to read Gmail profile." },
          { status: profileRes.status },
        );
      }

      const labelsData = labelsRes.ok ? await labelsRes.json() : { labels: [] };
      return NextResponse.json({
        emailAddress: profileData.emailAddress,
        messagesTotal: profileData.messagesTotal,
        threadsTotal: profileData.threadsTotal,
        labels: Array.isArray(labelsData.labels) ? labelsData.labels : [],
      });
    }

    if (action === "message") {
      const id = (searchParams.get("id") ?? "").trim();
      if (!VALID_GMAIL_ID.test(id)) {
        return NextResponse.json({ error: "Invalid message ID." }, { status: 400 });
      }

      const res = await fetch(`${GMAIL_API}/messages/${encodeURIComponent(id)}?format=full`, {
        headers: { Authorization: authorization },
        cache: "no-store",
      });
      const msg = (await res.json()) as GmailMessageResponse & { error?: { message?: string } };
      if (!res.ok) {
        return NextResponse.json(
          { error: msg?.error?.message ?? "Failed to load email message." },
          { status: res.status },
        );
      }

      const headers = msg.payload?.headers;
      const { bodyText, attachments } = extractBodyAndAttachments(msg.payload);

      return NextResponse.json({
        message: {
          id: msg.id,
          threadId: msg.threadId ?? "",
          labelIds: msg.labelIds ?? [],
          snippet: msg.snippet ?? "",
          internalDate: msg.internalDate ?? "",
          subject: getHeader(headers, "Subject") || "(No subject)",
          from: getHeader(headers, "From") || "Unknown sender",
          to: getHeader(headers, "To"),
          date: getHeader(headers, "Date"),
          messageIdHeader: getHeader(headers, "Message-ID"),
          replyTo: getHeader(headers, "Reply-To"),
          unread: (msg.labelIds ?? []).includes("UNREAD"),
          starred: (msg.labelIds ?? []).includes("STARRED"),
          bodyText: bodyText || msg.snippet || "",
          attachments,
        },
      });
    }

    const folder = (searchParams.get("folder") ?? "inbox").trim().toLowerCase();
    const search = (searchParams.get("q") ?? "").trim().slice(0, 160);
    const pageToken = (searchParams.get("pageToken") ?? "").trim();
    const rawMax = Number.parseInt(searchParams.get("maxResults") ?? "20", 10);
    const maxResults = Number.isFinite(rawMax) ? Math.max(1, Math.min(30, rawMax)) : 20;

    const params = new URLSearchParams({ maxResults: String(maxResults) });
    const qParts: string[] = [];

    if (folder === "inbox") params.append("labelIds", "INBOX");
    else if (folder === "starred") params.append("labelIds", "STARRED");
    else if (folder === "sent") params.append("labelIds", "SENT");
    else if (folder === "drafts") params.append("labelIds", "DRAFT");
    else if (folder === "attachments") qParts.push("has:attachment");

    if (search) qParts.push(search);
    if (qParts.length > 0) params.set("q", qParts.join(" "));
    if (pageToken) params.set("pageToken", pageToken);

    const listRes = await fetch(`${GMAIL_API}/messages?${params.toString()}`, {
      headers: { Authorization: authorization },
      cache: "no-store",
    });
    const listData = (await listRes.json()) as {
      messages?: { id: string; threadId?: string }[];
      nextPageToken?: string;
      resultSizeEstimate?: number;
      error?: { message?: string };
    };
    if (!listRes.ok) {
      return NextResponse.json(
        { error: listData?.error?.message ?? "Failed to list Gmail messages." },
        { status: listRes.status },
      );
    }

    const refs = listData.messages ?? [];
    const summaries = await Promise.all(
      refs.map(async (ref) => {
        const metaParams = new URLSearchParams({ format: "metadata" });
        for (const header of ["From", "To", "Subject", "Date"]) {
          metaParams.append("metadataHeaders", header);
        }
        const msgRes = await fetch(
          `${GMAIL_API}/messages/${encodeURIComponent(ref.id)}?${metaParams.toString()}`,
          {
            headers: { Authorization: authorization },
            cache: "no-store",
          },
        );
        if (!msgRes.ok) return null;
        const msg = (await msgRes.json()) as GmailMessageResponse;
        const headers = msg.payload?.headers;
        const labelIds = msg.labelIds ?? [];
        return {
          id: msg.id,
          threadId: msg.threadId ?? "",
          labelIds,
          snippet: msg.snippet ?? "",
          internalDate: msg.internalDate ?? "",
          subject: getHeader(headers, "Subject") || "(No subject)",
          from: getHeader(headers, "From") || "Unknown sender",
          to: getHeader(headers, "To"),
          date: getHeader(headers, "Date"),
          unread: labelIds.includes("UNREAD"),
          starred: labelIds.includes("STARRED"),
        };
      }),
    );

    return NextResponse.json({
      messages: summaries.filter(Boolean),
      nextPageToken: listData.nextPageToken ?? null,
      resultSizeEstimate: listData.resultSizeEstimate ?? 0,
    });
  } catch {
    return NextResponse.json({ error: "Unable to reach Gmail right now." }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const contentType = req.headers.get("content-type") ?? "";

  try {
    let action = "send";
    let to = "";
    let subject = "";
    let body = "";
    let threadId = "";
    let inReplyTo = "";
    let files: File[] = [];

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      action = String(formData.get("action") ?? "send").trim();
      to = String(formData.get("to") ?? "").trim();
      subject = String(formData.get("subject") ?? "").trim();
      body = String(formData.get("body") ?? "");
      threadId = String(formData.get("threadId") ?? "").trim();
      inReplyTo = String(formData.get("inReplyTo") ?? "").trim();
      files = formData.getAll("files").filter((entry): entry is File => entry instanceof File);

      const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
      if (totalBytes > MAX_ATTACHMENT_BYTES) {
        return NextResponse.json(
          { error: "Total attachments exceed the 18 MB limit." },
          { status: 400 },
        );
      }
    } else {
      const json = (await req.json()) as {
        action?: string;
        to?: string;
        subject?: string;
        body?: string;
        threadId?: string;
        inReplyTo?: string;
      };
      action = (json.action ?? "send").trim();
      to = (json.to ?? "").trim();
      subject = (json.subject ?? "").trim();
      body = json.body ?? "";
      threadId = (json.threadId ?? "").trim();
      inReplyTo = (json.inReplyTo ?? "").trim();
    }

    if (action !== "send" && action !== "draft") {
      return NextResponse.json({ error: "Unsupported Gmail action." }, { status: 400 });
    }
    if (action === "send" && (!to || !to.includes("@"))) {
      return NextResponse.json({ error: "Please enter a valid recipient email address." }, { status: 400 });
    }
    if (threadId && !VALID_GMAIL_ID.test(threadId)) {
      return NextResponse.json({ error: "Invalid thread ID." }, { status: 400 });
    }

    const raw = await buildRawMimeEmail({
      to,
      subject: subject || "(No subject)",
      body,
      inReplyTo: inReplyTo || undefined,
      files,
    });

    if (action === "draft") {
      const draftPayload: { message: { raw: string; threadId?: string } } = {
        message: { raw },
      };
      if (threadId) draftPayload.message.threadId = threadId;

      const res = await fetch(`${GMAIL_API}/drafts`, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(draftPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message ?? "Failed to save Gmail draft." },
          { status: res.status },
        );
      }
      return NextResponse.json({ draft: data }, { status: 201 });
    }

    const sendPayload: { raw: string; threadId?: string } = { raw };
    if (threadId) sendPayload.threadId = threadId;

    const res = await fetch(`${GMAIL_API}/messages/send`, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(sendPayload),
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to send email via Gmail." },
        { status: res.status },
      );
    }
    return NextResponse.json({ message: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Unable to complete Gmail compose request." },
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
      id?: string;
      action?: "markRead" | "markUnread" | "star" | "unstar" | "archive" | "trash";
    };

    const id = (body.id ?? "").trim();
    if (!VALID_GMAIL_ID.test(id)) {
      return NextResponse.json({ error: "Invalid message ID." }, { status: 400 });
    }

    if (body.action === "trash") {
      const res = await fetch(`${GMAIL_API}/messages/${encodeURIComponent(id)}/trash`, {
        method: "POST",
        headers: { Authorization: authorization },
      });
      const data = await res.json();
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.error?.message ?? "Failed to move email to Trash." },
          { status: res.status },
        );
      }
      return NextResponse.json({ message: data });
    }

    let addLabelIds: string[] = [];
    let removeLabelIds: string[] = [];

    if (body.action === "markRead") removeLabelIds = ["UNREAD"];
    else if (body.action === "markUnread") addLabelIds = ["UNREAD"];
    else if (body.action === "star") addLabelIds = ["STARRED"];
    else if (body.action === "unstar") removeLabelIds = ["STARRED"];
    else if (body.action === "archive") removeLabelIds = ["INBOX"];
    else {
      return NextResponse.json({ error: "Unsupported message update action." }, { status: 400 });
    }

    const res = await fetch(`${GMAIL_API}/messages/${encodeURIComponent(id)}/modify`, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ addLabelIds, removeLabelIds }),
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to update email." },
        { status: res.status },
      );
    }
    return NextResponse.json({ message: data });
  } catch {
    return NextResponse.json({ error: "Unable to update Gmail message." }, { status: 502 });
  }
}

export async function DELETE(req: NextRequest) {
  const authorization = getBearerHeader(req);
  if (!authorization) {
    return NextResponse.json({ error: "Missing or invalid authorization token." }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!VALID_GMAIL_ID.test(id)) {
    return NextResponse.json({ error: "Invalid message ID." }, { status: 400 });
  }

  try {
    const res = await fetch(`${GMAIL_API}/messages/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { Authorization: authorization },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(
        { error: data?.error?.message ?? "Failed to permanently delete email." },
        { status: res.status },
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Unable to delete Gmail message." }, { status: 502 });
  }
}
