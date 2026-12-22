"use client";

import * as React from "react";
import { Languages, Upload } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { ToolError } from "@/components/tools/states";
import { UpgradeNotice } from "@/components/billing/UpgradeNotice";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import { getOptionalAuthHeaders, type QuotaExceededMeta } from "@/components/tools/workspaces/ai/ai-client";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form";

interface SubtitleCue {
  id: string;
  timing: string;
  text: string;
  translated?: string;
}

const LANGUAGES = [
  "Spanish",
  "French",
  "German",
  "Italian",
  "Portuguese",
  "Dutch",
  "Russian",
  "Arabic",
  "Hindi",
  "Tamil",
  "Telugu",
  "Bengali",
  "Chinese (Simplified)",
  "Japanese",
  "Korean",
  "Turkish",
  "Vietnamese",
  "Thai",
];

function parseSubtitles(raw: string): { isVtt: boolean; cues: SubtitleCue[] } {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  const isVtt = normalized.startsWith("WEBVTT");
  const body = isVtt ? normalized.replace(/^WEBVTT[^\n]*\n+/, "") : normalized;
  const blocks = body.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const lines = (blocks[i] ?? "").split("\n").map((l) => l.trimEnd());
    if (lines.length === 0) continue;
    const timingIdx = lines.findIndex((line) => line.includes("-->"));
    if (timingIdx < 0) continue;
    const id = timingIdx > 0 ? lines[0]!.trim() : String(cues.length + 1);
    const timing = lines[timingIdx]!.trim();
    const text = lines.slice(timingIdx + 1).join("\n").trim();
    if (text) {
      cues.push({ id, timing, text });
    }
  }
  return { isVtt, cues };
}

function formatOutput(cues: SubtitleCue[], isVtt: boolean): string {
  const body = cues
    .map((cue, idx) => {
      const content = cue.translated?.trim() || cue.text;
      const timing = isVtt ? cue.timing.replace(/,/g, ".") : cue.timing.replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, "$1,$2");
      return isVtt ? `${timing}\n${content}` : `${idx + 1}\n${timing}\n${content}`;
    })
    .join("\n\n");
  return isVtt ? `WEBVTT\n\n${body}\n` : `${body}\n`;
}

export default function VideoSubtitleTranslatorWorkspace() {
  const [rawInput, setRawInput] = React.useState(
    `1\n00:00:01,000 --> 00:00:04,000\nWelcome back to the channel.\n\n2\n00:00:04,500 --> 00:00:08,000\nToday we are exploring three quick editing tips.`,
  );
  const [targetLang, setTargetLang] = React.useState("Spanish");
  const [cues, setCues] = React.useState<SubtitleCue[]>([]);
  const [isVtt, setIsVtt] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [quotaError, setQuotaError] = React.useState<({ message: string } & QuotaExceededMeta) | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawInput(text);
    setCues([]);
    setError(null);
  };

  const translateAll = async () => {
    const parsed = parseSubtitles(rawInput);
    if (parsed.cues.length === 0) {
      setError("Could not find any subtitle cues. Make sure timestamps include '-->'.");
      return;
    }
    setIsVtt(parsed.isVtt);
    setCues(parsed.cues);
    setBusy(true);
    setError(null);
    setQuotaError(null);

    try {
      const updated = [...parsed.cues];
      const batchSize = 25;

      for (let start = 0; start < parsed.cues.length; start += batchSize) {
        const batch = parsed.cues.slice(start, start + batchSize);
        const payload = batch.map((c, idx) => ({ i: idx, text: c.text }));

        const headers = await getOptionalAuthHeaders({ "Content-Type": "application/json" });
        const response = await fetch("/api/ai/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            task: "translator",
            system: `Translate each subtitle cue into ${targetLang}. Keep phrasing concise for screen reading. Return ONLY valid JSON array of objects [{"i": number, "text": string}] with matching indices. Do not include markdown fences or commentary.`,
            prompt: JSON.stringify(payload),
            options: { language: targetLang },
          }),
        });

        const data = (await response.json()) as {
          ok?: boolean;
          output?: string;
          error?: { code?: string; message?: string; used?: number; limit?: number; creditBalance?: number };
        };
        if (!response.ok || !data.ok || !data.output) {
          const msg = data.error?.message || "AI translation failed.";
          if (response.status === 402 || data.error?.code === "quota_exceeded") {
            setQuotaError({
              message: msg,
              used: data.error?.used,
              limit: data.error?.limit,
              creditBalance: data.error?.creditBalance,
            });
            return;
          }
          throw new Error(msg);
        }

        const cleaned = data.output
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();
        const translatedBatch = JSON.parse(cleaned) as { i: number; text: string }[];
        for (const item of translatedBatch) {
          const targetIdx = start + item.i;
          if (updated[targetIdx] && typeof item.text === "string") {
            updated[targetIdx] = { ...updated[targetIdx]!, translated: item.text };
          }
        }
        setCues([...updated]);
        emitBillingRefresh();
      }
    } catch (err) {
      setError((err as Error).message || "Could not translate subtitles.");
    } finally {
      setBusy(false);
    }
  };

  const srtOutput = React.useMemo(() => {
    if (cues.length === 0) return null;
    return formatOutput(cues, false);
  }, [cues]);

  const vttOutput = React.useMemo(() => {
    if (cues.length === 0) return null;
    return formatOutput(cues, true);
  }, [cues]);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode="ai" />
        <AiUsageStrip />

        <div className="grid gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Source subtitles (.SRT or .VTT)</h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".srt,.vtt,text/plain"
                className="sr-only"
                onChange={(e) => void handleFile(e)}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="size-3.5" aria-hidden="true" />
                Upload .SRT / .VTT
              </Button>
            </div>
          </div>

          <Textarea
            rows={7}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Paste SRT or WebVTT subtitles here…"
            className="font-mono text-base sm:text-xs"
          />

          <div className="flex flex-wrap items-end gap-3">
            <Field label="Target language" className="min-w-[200px] flex-1 max-w-xs">
              {({ id }) => (
                <Select id={id} value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button
              type="button"
              variant="primary"
              size="lg"
              loading={busy}
              onClick={() => void translateAll()}
            >
              <Languages className="size-4" aria-hidden="true" />
              Translate subtitles
            </Button>
          </div>
        </div>

        {quotaError ? (
          <UpgradeNotice
            message={quotaError.message}
            used={quotaError.used}
            limit={quotaError.limit}
            creditBalance={quotaError.creditBalance}
          />
        ) : error ? (
          <ToolError title="Translation failed" detail={error} />
        ) : null}

        {cues.length > 0 ? (
          <section className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                Translated cues ({cues.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <CopyButton
                  value={isVtt ? vttOutput : srtOutput}
                  label="Copy output"
                  what="Translated subtitles copied"
                />
                <DownloadButton
                  size="sm"
                  variant="secondary"
                  text={srtOutput}
                  filename={`subtitles-${targetLang.toLowerCase().replace(/[^a-z]+/g, "-")}.srt`}
                  mime="text/plain"
                  label="Download .SRT"
                  workspaceActions={false}
                />
                <DownloadButton
                  size="sm"
                  variant="secondary"
                  text={vttOutput}
                  filename={`subtitles-${targetLang.toLowerCase().replace(/[^a-z]+/g, "-")}.vtt`}
                  mime="text/vtt"
                  label="Download .VTT"
                  workspaceActions={false}
                />
              </div>
            </div>

            <div className="max-h-96 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)]">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="border-b border-[var(--surface-line)] text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Timestamp</th>
                    <th className="px-3 py-2 font-medium">Original</th>
                    <th className="px-3 py-2 font-medium">{targetLang}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--surface-line)]">
                  {cues.map((cue, idx) => (
                    <tr key={`${cue.id}-${idx}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {cue.timing}
                      </td>
                      <td className="px-3 py-2 text-[var(--text-muted)]">{cue.text}</td>
                      <td className="px-3 py-2 text-[var(--text-ink)]">
                        {cue.translated ?? "…"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </ToolShell>
  );
}
