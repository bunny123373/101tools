"use client";

import * as React from "react";
import { Mic, MicOff, Upload } from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import { FileDropzone } from "@/components/tools/FileDropzone";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { Notice, ToolError } from "@/components/tools/states";
import { UpgradeNotice } from "@/components/billing/UpgradeNotice";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import { getOptionalAuthHeaders, type QuotaExceededMeta } from "@/components/tools/workspaces/ai/ai-client";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Segmented, Textarea } from "@/components/ui/form";

interface TranscriptSegment {
  startSec?: number;
  endSec?: number;
  start?: number;
  end?: number;
  text: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function formatSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(Math.floor(s % 60)).padStart(2, "0");
  const ms = String(Math.floor((s % 1) * 1000)).padStart(3, "0");
  return `${hh}:${mm}:${ss},${ms}`;
}

export default function SpeechToTextWorkspace() {
  const [tab, setTab] = React.useState<"upload" | "mic">("upload");
  const [file, setFile] = React.useState<File | null>(null);
  const [language, setLanguage] = React.useState("");
  const [enhanced, setEnhanced] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [quotaError, setQuotaError] = React.useState<{ message: string } & QuotaExceededMeta | null>(null);
  const [transcript, setTranscript] = React.useState("");
  const [segments, setSegments] = React.useState<TranscriptSegment[]>([]);

  // Live microphone state
  const [listening, setListening] = React.useState(false);
  const [interimText, setInterimText] = React.useState("");
  const recRef = React.useRef<SpeechRecognitionLike | null>(null);

  const runTranscribe = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setQuotaError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (language.trim()) formData.append("language", language.trim());
      if (enhanced) formData.append("quality", "enhanced");

      const headers = await getOptionalAuthHeaders();
      const response = await fetch("/api/ai/transcribe", {
        method: "POST",
        headers,
        body: formData,
      });
      const data = (await response.json()) as {
        ok?: boolean;
        text?: string;
        transcript?: string;
        segments?: TranscriptSegment[];
        error?: string | { code?: string; message?: string; used?: number; limit?: number; creditBalance?: number };
      };
      if (!response.ok || data.ok === false) {
        const errObj = typeof data.error === "object" && data.error ? data.error : null;
        const msg =
          typeof data.error === "string"
            ? data.error
            : errObj?.message || "Could not transcribe this audio file.";
        if (response.status === 402 || errObj?.code === "quota_exceeded") {
          setQuotaError({
            message: msg,
            used: errObj?.used,
            limit: errObj?.limit,
            creditBalance: errObj?.creditBalance,
          });
        } else {
          setError(msg);
        }
        return;
      }
      setTranscript(data.transcript ?? data.text ?? "");
      setSegments(Array.isArray(data.segments) ? data.segments : []);
      emitBillingRefresh();
    } catch {
      setError("Network error while sending audio for transcription.");
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      setError("Live microphone dictation is not supported in this browser. Try Chrome or Edge, or upload a file.");
      return;
    }
    setError(null);
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = language.trim() || "en-US";
    rec.onresult = (event) => {
      let finals = "";
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript ?? "";
        if (res?.isFinal) finals += piece + " ";
        else interim += piece;
      }
      if (finals) {
        setTranscript((prev) => `${prev}${finals}`);
      }
      setInterimText(interim);
    };
    rec.onerror = (event) => {
      setError(`Microphone error: ${event.error}`);
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
      setInterimText("");
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  React.useEffect(() => {
    return () => {
      if (recRef.current) {
        try {
          recRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const srtOutput = React.useMemo(() => {
    if (segments.length > 0) {
      return segments
        .map((seg, i) => {
          const start = seg.startSec ?? seg.start ?? i * 3;
          const end = seg.endSec ?? seg.end ?? start + 3;
          return `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${seg.text.trim()}`;
        })
        .join("\n\n");
    }
    if (!transcript.trim()) return null;
    const chunks = transcript
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter(Boolean);
    return chunks
      .map((line, i) => {
        const start = i * 4;
        return `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(start + 4)}\n${line}`;
      })
      .join("\n\n");
  }, [segments, transcript]);

  return (
    <ToolShell>
      <div className="flex flex-col gap-5">
        <PrivacyNote mode={tab === "upload" ? "ai" : "local"} />
        {tab === "upload" ? <AiUsageStrip /> : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented
            label="Transcription mode"
            value={tab}
            onChange={(v) => {
              if (listening && recRef.current) recRef.current.stop();
              setTab(v as "upload" | "mic");
              setError(null);
            }}
            options={[
              { value: "upload", label: "Upload audio file" },
              { value: "mic", label: "Live microphone" },
            ]}
          />
        </div>

        {tab === "upload" ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <FileDropzone
              category="audio"
              maxBytes={18 * 1024 * 1024}
              files={file ? [file] : []}
              onAdd={(files) => setFile(files[0] ?? null)}
              onRemove={() => setFile(null)}
              label="Drop an audio recording (up to 18 MB)"
              hint="Supports MP3, WAV, M4A, OGG, FLAC, and WebM. Transcribed via server-side Gemini audio model."
            />
            <section className="flex flex-col gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
              <Field label="Language hint (optional)" hint="e.g. en, es, fr, ta, hi, ja">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    placeholder="Auto-detect"
                  />
                )}
              </Field>
              <Checkbox
                label="Enhanced accuracy"
                description="Requests richer punctuation and segment timing."
                checked={enhanced}
                onChange={(e) => setEnhanced(e.target.checked)}
              />
              <Button
                type="button"
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!file}
                onClick={() => void runTranscribe()}
              >
                <Upload className="size-4" aria-hidden="true" />
                Transcribe audio
              </Button>
            </section>
          </div>
        ) : (
          <section className="flex flex-col items-start gap-4 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-5">
            <Field label="Dictation language code" className="w-full max-w-xs">
              {({ id }) => (
                <Input
                  id={id}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="en-US"
                />
              )}
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant={listening ? "secondary" : "primary"}
                size="lg"
                onClick={toggleMic}
              >
                {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                {listening ? "Stop listening" : "Start live dictation"}
              </Button>
              {transcript ? (
                <Button type="button" variant="ghost" onClick={() => { setTranscript(""); setSegments([]); }}>
                  Clear text
                </Button>
              ) : null}
            </div>
            {interimText ? (
              <p className="text-sm italic text-[var(--text-muted)]">{interimText}</p>
            ) : null}
            <Notice tone="info">
              Live dictation uses your browser&apos;s built-in Speech Recognition API (best in Chrome/Edge).
            </Notice>
          </section>
        )}

        {quotaError ? (
          <UpgradeNotice
            message={quotaError.message}
            used={quotaError.used}
            limit={quotaError.limit}
            creditBalance={quotaError.creditBalance}
          />
        ) : error ? (
          <ToolError title="Transcription failed" detail={error} />
        ) : null}

        <section className="flex flex-col gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Transcript</h2>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={transcript || null} label="Copy text" what="Transcript copied" />
              <DownloadButton
                size="sm"
                variant="secondary"
                text={transcript || null}
                filename="transcript.txt"
                mime="text/plain"
                label="Download .TXT"
                workspaceActions={false}
              />
              <DownloadButton
                size="sm"
                variant="secondary"
                text={srtOutput}
                filename="transcript.srt"
                mime="text/plain"
                label="Download .SRT"
                workspaceActions={false}
              />
            </div>
          </div>
          <Textarea
            rows={8}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Your transcribed speech will appear here…"
            className="text-base sm:text-[15px]"
          />
          {segments.length > 0 ? (
            <div className="max-h-56 overflow-auto rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 text-xs">
              <p className="mb-2 font-medium text-[var(--text-muted)]">Timestamped segments</p>
              <ul className="space-y-1.5">
                {segments.map((seg, i) => (
                  <li key={`${i}-${seg.text.slice(0, 10)}`} className="flex gap-3">
                    <span className="shrink-0 font-mono tabular-nums text-[var(--text-muted)]">
                      {formatSrtTime(seg.startSec ?? seg.start ?? 0).slice(0, 8)}
                    </span>
                    <span className="text-[var(--text-ink)]">{seg.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </ToolShell>
  );
}
