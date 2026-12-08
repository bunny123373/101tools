"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { getToolByRoute } from "@/lib/tools/registry";

/**
 * Safe, zero-HTML-injection Markdown renderer tailored for AI Chat replies on
 * both narrow phones (320px–430px) and desktop screens.
 *
 * Handles:
 *  - Fenced code blocks (```lang ... ```) with 1-tap copy & horizontal scroll
 *  - Markdown tables with isolated horizontal scroll (never widens the page)
 *  - Headings (#..####), bullet lists, ordered lists, blockquotes, dividers
 *  - Inline bold, italic, code spans, safe https/mailto links, and Balu Tools routes
 */
export function ChatMarkdown({
  content,
  variant = "chat",
  className,
}: {
  content: string;
  variant?: "chat" | "docs";
  className?: string;
}) {
  const blocks = React.useMemo(() => parseBlocks(content), [content]);
  const isDocs = variant === "docs";

  return (
    <div
      className={cn(
        "min-w-0 max-w-full text-[14.5px] text-[var(--text-ink)] [overflow-wrap:anywhere] sm:text-[15px]",
        isDocs ? "space-y-3.5 leading-[1.72] sm:space-y-4 sm:leading-[1.78]" : "space-y-2.5 leading-[1.66] sm:space-y-3 sm:leading-[1.7]",
        className,
      )}
    >
      {blocks.map((block, index) => {
        switch (block.type) {
          case "code":
            return <CodeBlock key={index} language={block.language} code={block.code} />;

          case "heading": {
            const headingClass = isDocs
              ? block.level === 1
                ? "border-b border-[var(--surface-line)] pb-2 text-[21px] font-bold tracking-[-0.02em] leading-snug text-[var(--text-ink)] sm:text-[24px]"
                : block.level === 2
                  ? "pt-2 text-[17.5px] font-semibold tracking-[-0.015em] leading-snug text-[var(--text-ink)] sm:text-[18.5px]"
                  : "pt-1 text-[15.5px] font-semibold leading-snug text-[var(--text-ink)]"
              : block.level === 1
                ? "pt-1 text-[18px] font-semibold tracking-[-0.015em] leading-snug text-[var(--text-ink)]"
                : block.level === 2
                  ? "pt-1 text-[16.5px] font-semibold tracking-[-0.01em] leading-snug text-[var(--text-ink)]"
                  : "pt-0.5 text-[15px] font-semibold leading-snug text-[var(--text-ink)]";
            return (
              <p key={index} className={headingClass}>
                {renderInline(block.text)}
              </p>
            );
          }

          case "hr":
            return <hr key={index} className="my-4 border-t border-[var(--surface-line)]" />;

          case "blockquote":
            return (
              <blockquote
                key={index}
                className="rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]/65 px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--text-muted)]"
              >
                {block.lines.map((line, lineIdx) => (
                  <p key={lineIdx} className={lineIdx > 0 ? "mt-1.5" : undefined}>
                    {renderInline(line)}
                  </p>
                ))}
              </blockquote>
            );

          case "ul":
            return (
              <ul key={index} className="space-y-1.5 pl-5 text-[15px] leading-[1.68]">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="list-disc break-words [overflow-wrap:anywhere]">
                    {renderInline(item)}
                  </li>
                ))}
              </ul>
            );

          case "ol":
            return (
              <ol key={index} className="space-y-1.5 pl-5 text-[15px] leading-[1.68]">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="list-decimal break-words [overflow-wrap:anywhere]">
                    {renderInline(item)}
                  </li>
                ))}
              </ol>
            );

          case "table":
            return (
              <div
                key={index}
                className="w-full min-w-0 max-w-full overflow-x-auto rounded-xl border border-[var(--surface-line)]"
              >
                <table className="w-full border-collapse text-left text-[12.5px] leading-relaxed sm:text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--surface-line)] bg-[var(--surface-card-2)]">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className="whitespace-nowrap px-2.5 py-2 font-semibold text-[var(--text-ink)] sm:px-3"
                        >
                          {renderInline(header)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--surface-line)]">
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="bg-[var(--surface-card)]">
                        {block.headers.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className="break-words px-2.5 py-2 align-top text-[var(--text-ink)]/90 [overflow-wrap:anywhere] sm:px-3"
                          >
                            {renderInline(row[cIdx] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case "paragraph":
            return (
              <p
                key={index}
                className="whitespace-pre-wrap break-words leading-[1.72] [overflow-wrap:anywhere]"
              >
                {renderInline(block.text)}
              </p>
            );
        }
      })}
    </div>
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <div className="w-full max-w-full overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--surface-line)] px-3 py-1.5">
        <span className="truncate font-mono text-[11px] font-medium text-[var(--text-muted)]">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy code block"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-card)] hover:text-[var(--text-ink)]"
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-emerald-500" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="size-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="w-full min-w-0 max-w-full overflow-x-auto">
        <pre className="p-2.5 font-mono text-[12px] leading-[1.6] text-[var(--text-ink)] sm:p-3 sm:text-[13px]">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

type Block =
  | { type: "code"; language: string; code: string }
  | { type: "heading"; level: number; text: string }
  | { type: "hr" }
  | { type: "blockquote"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "paragraph"; text: string };

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function parseBlocks(rawContent: string): Block[] {
  const lines = rawContent.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (also gracefully renders an unclosed fence while streaming)
    const fenceMatch = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length && (lines[i] ?? "").trim().startsWith("```")) {
        i += 1;
      }
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1]?.length ?? 2,
        text: headingMatch[2] ?? "",
      });
      i += 1;
      continue;
    }

    // Markdown table (header row + separator row)
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const candidate = (lines[i] ?? "").trim();
        if (!candidate || !candidate.includes("|")) break;
        rows.push(splitTableRow(candidate));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Plain paragraph (collect consecutive lines until next block token)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const currentRaw = lines[i] ?? "";
      const candidate = currentRaw.trim();
      if (
        !candidate ||
        candidate.startsWith("```") ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(candidate) ||
        /^#{1,4}\s+/.test(candidate) ||
        candidate.startsWith(">") ||
        /^[-*•]\s+/.test(candidate) ||
        /^\d+[.)]\s+/.test(candidate) ||
        (candidate.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(currentRaw);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", text: paraLines.join("\n") });
    }
  }

  return blocks;
}

function isSafeExternalUrl(href: string): boolean {
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

/**
 * Renders inline formatting: `[label](url)`, `**bold**`, `*italic*`, `` `code` ``,
 * and internal Balu Tools routes (`/tools/...`, `/gmail`, `/drive`).
 */
function renderInline(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\[[^\]]+\]\([^)\s]+\)|\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*|\/tools\/[a-z0-9-]+\/[a-z0-9-]+|\b\/(?:drive|gmail)\b)/gi;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(text);
  let key = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    key += 1;

    const mdLink = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
    if (mdLink) {
      const label = mdLink[1] ?? "";
      const href = mdLink[2] ?? "";
      const lowerHref = href.toLowerCase();
      if (
        lowerHref.startsWith("/tools/") ||
        lowerHref === "/gmail" ||
        lowerHref === "/drive" ||
        lowerHref === "/request-tool" ||
        lowerHref === "/contact"
      ) {
        const matchedTool = lowerHref.startsWith("/tools/") ? getToolByRoute(lowerHref) : null;
        nodes.push(
          <Link
            key={key}
            href={matchedTool ? matchedTool.route : lowerHref}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {label || matchedTool?.name || href}
          </Link>,
        );
      } else if (isSafeExternalUrl(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    } else if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text-ink)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      const inner = token.slice(1, -1);
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-[var(--surface-card-2)] px-1.5 py-0.5 font-mono text-[13px] text-[var(--text-ink)] [overflow-wrap:anywhere]"
        >
          {inner}
        </code>,
      );
    } else if (token.toLowerCase().startsWith("/tools/")) {
      const matchedTool = getToolByRoute(token.toLowerCase());
      if (matchedTool) {
        nodes.push(
          <Link
            key={key}
            href={matchedTool.route}
            className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
          >
            {matchedTool.name}
          </Link>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.toLowerCase() === "/gmail" || token.toLowerCase() === "/drive") {
      const targetHref = token.toLowerCase();
      nodes.push(
        <Link
          key={key}
          href={targetHref}
          className="font-medium text-brand-500 underline decoration-brand-500/40 underline-offset-2 hover:decoration-brand-500"
        >
          {targetHref === "/gmail" ? "Gmail" : "Google Drive"}
        </Link>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
    match = tokenRegex.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}
