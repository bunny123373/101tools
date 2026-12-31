"use client";

import * as React from "react";
import {
  AlignLeft,
  Bell,
  Clapperboard,
  Info,
  MessageSquareText,
  Plus,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { ToolShell, PrivacyNote } from "@/components/tools/ToolShell";
import {
  FileStage,
  ResultsPanel,
  WorkspaceColumns,
} from "@/components/tools/workspaces/shared/FileStage";
import { VideoPreview } from "@/components/tools/FilePreview";
import { CopyButton, DownloadButton } from "@/components/tools/DownloadButton";
import { ProgressBar, type ProcessingStage } from "@/components/tools/ProgressBar";
import { Notice, ToolEmptyState, ToolError } from "@/components/tools/states";
import { UpgradeNotice } from "@/components/billing/UpgradeNotice";
import { AiUsageStrip } from "@/components/billing/AiUsageStrip";
import { emitBillingRefresh } from "@/components/billing/useBilling";
import {
  getOptionalAuthHeaders,
  type QuotaExceededMeta,
} from "@/components/tools/workspaces/ai/ai-client";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Segmented, Select, Stat, Textarea } from "@/components/ui/form";
import { useFiles, useObjectUrl } from "@/lib/hooks";
import { formatBytes, formatDuration } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { recordJob } from "@/components/user/recordJob";
import { ACCEPTED_EXTENSIONS } from "@/lib/tools/engines/ffmpeg-mp3";
import {
  MAX_INPUT_BYTES,
  alignLyricsToCues,
  buildFfmpegCaptionCommandPreview,
  buildOutputCaptionName,
  formatCaptions,
  formatLrcTimestamp,
  formatSrtTimestamp,
  parseAnyCaptions,
  parseOfficialLyricsLines,
  prepareAudioForCaptions,
  sanitizeCueSequence,
  segmentsToCues,
  shiftCues,
  splitLongCues,
  type CaptionExportFormat,
  type CaptionPrepBitrate,
  type CaptionPrepResult,
  type RawTranscriptSegment,
  type SubtitleCue,
} from "@/lib/tools/engines/audio-captions";
import {
  drawCaptionOverlay,
  findActiveCue,
  type CaptionStyle,
} from "@/lib/tools/engines/subtitle-burn";

const MAX_GEMINI_BYTES = 18 * 1024 * 1024;
const MAX_WHISPER_BYTES = 25 * 1024 * 1024;

type CaptionEngine =
  | "auto"
  | "gemini"
  | "openai"
  | "groq"
  | "deepgram"
  | "elevenlabs"
  | "custom"
  | "whisper";
type VideoAspect = "16:9" | "9:16" | "1:1";
type BackdropTheme = "obsidian" | "midnight" | "emerald" | "sunset";

interface ProviderStatusItem {
  id: Exclude<CaptionEngine, "auto">;
  label: string;
  configured: boolean;
  maxBytes: number;
  model: string | null;
  envHint: string;
  requiresAuth: boolean;
}

interface GroqQuotaSnapshot {
  dateKey: string;
  requestsLimit: number | null;
  requestsRemaining: number | null;
  requestsReset: string | null;
  audioSecondsUsedEstimate: number;
  audioSecondsDailyLimit: number;
  lastRetryAfterSec: number | null;
  rateLimited: boolean;
  updatedAt: string | null;
  source: "headers" | "estimate";
}

type GroqReminderThreshold = "20" | "10" | "off";

const GROQ_LOCAL_QUOTA_KEY = "balutools.groq_caption_quota_v1";
const GROQ_REMINDER_PREF_KEY = "balutools.groq_caption_reminder_v1";
const GROQ_DEFAULT_AUDIO_DAILY_SEC = 7200;

function todayUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatCompactDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  if (mins > 0) return secs > 0 && mins < 5 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

const DEFAULT_PROVIDER_LIST: ReadonlyArray<{ id: Exclude<CaptionEngine, "auto">; label: string; envHint: string; maxBytes: number }> = [
  { id: "gemini", label: "Gemini Audio", envHint: "GEMINI_API_KEY", maxBytes: MAX_GEMINI_BYTES },
  { id: "openai", label: "OpenAI Whisper", envHint: "OPENAI_API_KEY", maxBytes: MAX_WHISPER_BYTES },
  { id: "groq", label: "Groq Whisper", envHint: "GROQ_API_KEY", maxBytes: MAX_WHISPER_BYTES },
  { id: "deepgram", label: "Deepgram", envHint: "DEEPGRAM_API_KEY", maxBytes: MAX_WHISPER_BYTES },
  { id: "elevenlabs", label: "ElevenLabs Scribe", envHint: "ELEVENLABS_API_KEY", maxBytes: MAX_WHISPER_BYTES },
  { id: "custom", label: "Custom API", envHint: "TRANSCRIPTION_API_URL (+ optional TRANSCRIPTION_API_KEY, TRANSCRIPTION_MODEL)", maxBytes: MAX_WHISPER_BYTES },
  { id: "whisper", label: "FastAPI Whisper", envHint: "WHISPER_API_URL", maxBytes: MAX_WHISPER_BYTES },
];

const CAPTION_LANGUAGE_OPTIONS: ReadonlyArray<{ code: string; label: string }> = [
  { code: "", label: "Auto-detect language" },
  { code: "en", label: "English (en)" },
  { code: "ta", label: "Tamil — தமிழ் (ta)" },
  { code: "hi", label: "Hindi — हिन्दी (hi)" },
  { code: "te", label: "Telugu — తెలుగు (te)" },
  { code: "ml", label: "Malayalam — മലയാളം (ml)" },
  { code: "kn", label: "Kannada — ಕನ್ನಡ (kn)" },
  { code: "bn", label: "Bengali — বাংলা (bn)" },
  { code: "mr", label: "Marathi — मराठी (mr)" },
  { code: "gu", label: "Gujarati — ગુજરાતી (gu)" },
  { code: "pa", label: "Punjabi — ਪੰਜਾਬੀ (pa)" },
  { code: "ur", label: "Urdu — اردو (ur)" },
  { code: "es", label: "Spanish — Español (es)" },
  { code: "fr", label: "French — Français (fr)" },
  { code: "de", label: "German — Deutsch (de)" },
  { code: "it", label: "Italian — Italiano (it)" },
  { code: "pt", label: "Portuguese — Português (pt)" },
  { code: "ru", label: "Russian — Русский (ru)" },
  { code: "ja", label: "Japanese — 日本語 (ja)" },
  { code: "ko", label: "Korean — 한국어 (ko)" },
  { code: "zh", label: "Chinese — 中文 (zh)" },
  { code: "ar", label: "Arabic — العربية (ar)" },
  { code: "tr", label: "Turkish — Türkçe (tr)" },
  { code: "id", label: "Indonesian — Bahasa Indonesia (id)" },
  { code: "vi", label: "Vietnamese — Tiếng Việt (vi)" },
  { code: "th", label: "Thai — ไทย (th)" },
  { code: "nl", label: "Dutch — Nederlands (nl)" },
  { code: "pl", label: "Polish — Polski (pl)" },
  { code: "sv", label: "Swedish — Svenska (sv)" },
];

const BITRATE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "32", label: "32 kbps" },
  { value: "48", label: "48 kbps" },
  { value: "64", label: "64 kbps" },
];

const EXPORT_FORMAT_OPTIONS: ReadonlyArray<{ value: CaptionExportFormat; label: string }> = [
  { value: "srt", label: ".SRT" },
  { value: "vtt", label: ".VTT" },
  { value: "lrc", label: ".LRC" },
  { value: "txt", label: ".TXT" },
];

const VIDEO_ASPECT_OPTIONS: ReadonlyArray<{ value: VideoAspect; label: string }> = [
  { value: "16:9", label: "16:9" },
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
];

const CAPTION_STYLE_OPTIONS: ReadonlyArray<{ value: CaptionStyle; label: string }> = [
  { value: "box", label: "Box" },
  { value: "outline", label: "Outline" },
  { value: "pill", label: "Pill" },
];

const BACKDROP_THEMES: ReadonlyArray<{
  value: BackdropTheme;
  label: string;
  from: string;
  to: string;
  bar: string;
  pill: string;
}> = [
  { value: "obsidian", label: "Obsidian", from: "#09090b", to: "#18181b", bar: "#a1a1aa", pill: "#27272a" },
  { value: "midnight", label: "Midnight", from: "#0b1120", to: "#1e1b4b", bar: "#818cf8", pill: "#312e81" },
  { value: "emerald", label: "Emerald", from: "#041f1c", to: "#0f2e2b", bar: "#34d399", pill: "#065f46" },
  { value: "sunset", label: "Sunset", from: "#1f1215", to: "#3b1d2e", bar: "#fb923c", pill: "#7c2d12" },
];

function videoSizeForAspect(aspect: VideoAspect): { width: number; height: number } {
  if (aspect === "9:16") return { width: 720, height: 1280 };
  if (aspect === "1:1") return { width: 720, height: 720 };
  return { width: 1280, height: 720 };
}

function parseOptionalSeconds(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

export default function AudioCaptionGeneratorWorkspace() {
  const { files, add, remove, clear } = useFiles({
    category: "audio",
    maxBytes: MAX_INPUT_BYTES,
    extAllow: [...ACCEPTED_EXTENSIONS],
  });
  const source = files[0] ?? null;
  const sourceUrl = useObjectUrl(source);

  // FFmpeg speech-prep state
  const [startInput, setStartInput] = React.useState("");
  const [endInput, setEndInput] = React.useState("");
  const [bitrateKbps, setBitrateKbps] = React.useState<CaptionPrepBitrate>(48);
  const [stripMetadata, setStripMetadata] = React.useState(true);
  const [prepStage, setPrepStage] = React.useState<ProcessingStage | "idle">("idle");
  const [prepPercent, setPrepPercent] = React.useState<number | null>(null);
  const [prepCaption, setPrepCaption] = React.useState("");
  const [prepResult, setPrepResult] = React.useState<CaptionPrepResult | null>(null);
  const prepResultUrl = useObjectUrl(prepResult?.blob ?? null);
  const prepAbortRef = React.useRef<AbortController | null>(null);

  // Transcription & captions state
  const [engine, setEngine] = React.useState<CaptionEngine>("auto");
  const [providers, setProviders] = React.useState<ProviderStatusItem[]>([]);
  const [autoProviderId, setAutoProviderId] = React.useState<Exclude<CaptionEngine, "auto"> | null>(null);
  const [providersLoaded, setProvidersLoaded] = React.useState(false);
  const [usedModelLabel, setUsedModelLabel] = React.useState("");
  const [vadFilter, setVadFilter] = React.useState(true);
  const [language, setLanguage] = React.useState("");
  const [customLanguageMode, setCustomLanguageMode] = React.useState(false);
  const [officialLyrics, setOfficialLyrics] = React.useState("");
  const [enhanced, setEnhanced] = React.useState(true);
  const [transcribing, setTranscribing] = React.useState(false);
  const [transcribeStage, setTranscribeStage] = React.useState<
    "idle" | "uploading" | "connecting" | "transcribing" | "normalizing" | "complete"
  >("idle");
  const [transcribeMessage, setTranscribeMessage] = React.useState("");
  const [transcribeElapsedMs, setTranscribeElapsedMs] = React.useState(0);
  const transcribeAbortRef = React.useRef<AbortController | null>(null);
  const [quotaError, setQuotaError] = React.useState<({ message: string } & QuotaExceededMeta) | null>(null);
  const [groqQuota, setGroqQuota] = React.useState<GroqQuotaSnapshot | null>(null);
  const [groqLocalAudioUsed, setGroqLocalAudioUsed] = React.useState(0);
  const [groqReminderThreshold, setGroqReminderThreshold] = React.useState<GroqReminderThreshold>("20");
  const [error, setError] = React.useState<string | null>(null);
  const [errorDetail, setErrorDetail] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      const savedPref = window.localStorage.getItem(GROQ_REMINDER_PREF_KEY);
      if (savedPref === "20" || savedPref === "10" || savedPref === "off") {
        setGroqReminderThreshold(savedPref);
      }
      const rawLocal = window.localStorage.getItem(GROQ_LOCAL_QUOTA_KEY);
      if (rawLocal) {
        const parsed = JSON.parse(rawLocal) as { dateKey?: string; audioSeconds?: number };
        if (parsed.dateKey === todayUtcDateKey() && typeof parsed.audioSeconds === "number") {
          setGroqLocalAudioUsed(Math.max(0, Math.round(parsed.audioSeconds)));
        }
      }
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  React.useEffect(() => {
    let alive = true;
    void fetch("/api/ai/transcribe-provider")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            providers?: ProviderStatusItem[];
            autoProvider?: Exclude<CaptionEngine, "auto"> | null;
            groqQuota?: GroqQuotaSnapshot | null;
          } | null,
        ) => {
          if (!alive || !data) return;
          if (Array.isArray(data.providers)) setProviders(data.providers);
          setAutoProviderId(data.autoProvider ?? null);
          if (data.groqQuota) setGroqQuota(data.groqQuota);
          setProvidersLoaded(true);
        },
      )
      .catch(() => {
        if (alive) setProvidersLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const persistGroqLocalAudio = React.useCallback((nextUsedSec: number) => {
    const safe = Math.max(0, Math.round(nextUsedSec));
    setGroqLocalAudioUsed(safe);
    try {
      window.localStorage.setItem(
        GROQ_LOCAL_QUOTA_KEY,
        JSON.stringify({ dateKey: todayUtcDateKey(), audioSeconds: safe }),
      );
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const handleReminderChange = React.useCallback((next: GroqReminderThreshold) => {
    setGroqReminderThreshold(next);
    try {
      window.localStorage.setItem(GROQ_REMINDER_PREF_KEY, next);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const effectiveProviderId: Exclude<CaptionEngine, "auto"> | null =
    engine === "auto" ? autoProviderId : engine;
  const selectedProviderInfo = React.useMemo(() => {
    if (!effectiveProviderId) return null;
    return providers.find((p) => p.id === effectiveProviderId) ?? null;
  }, [effectiveProviderId, providers]);
  const selectedConfigured = providersLoaded
    ? engine === "auto"
      ? autoProviderId !== null
      : Boolean(selectedProviderInfo?.configured)
    : true;
  const activeMaxBytes =
    effectiveProviderId === "gemini"
      ? MAX_GEMINI_BYTES
      : (selectedProviderInfo?.maxBytes ?? MAX_WHISPER_BYTES);
  const activeLimitLabel = `${Math.round(activeMaxBytes / (1024 * 1024))} MB`;
  const isWhisperLike = effectiveProviderId === "whisper" || effectiveProviderId === "custom";

  const [cues, setCues] = React.useState<SubtitleCue[]>([]);
  const [exportFormat, setExportFormat] = React.useState<CaptionExportFormat>("srt");
  const [detectedLang, setDetectedLang] = React.useState("");
  const [durationSec, setDurationSec] = React.useState(0);
  const [currentTime, setCurrentTime] = React.useState(0);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const importInputRef = React.useRef<HTMLInputElement | null>(null);

  // Caption video export state
  const [videoAspect, setVideoAspect] = React.useState<VideoAspect>("9:16");
  const [captionStyle, setCaptionStyle] = React.useState<CaptionStyle>("box");
  const [backdropTheme, setBackdropTheme] = React.useState<BackdropTheme>("obsidian");
  const [renderingVideo, setRenderingVideo] = React.useState(false);
  const [renderPercent, setRenderPercent] = React.useState<number | null>(null);
  const [videoBlob, setVideoBlob] = React.useState<Blob | null>(null);
  const [videoFilename, setVideoFilename] = React.useState("captioned-audio.webm");
  const videoUrl = useObjectUrl(videoBlob);
  const renderCancelRef = React.useRef<(() => void) | null>(null);

  const prepRunning =
    prepStage === "preparing" || prepStage === "processing" || prepStage === "finalizing";
  const busy = prepRunning || transcribing || renderingVideo;

  const activeAudioUrl = prepResultUrl ?? sourceUrl;
  const activeUploadFile = React.useMemo<File | null>(() => {
    if (prepResult) {
      return new File([prepResult.blob], prepResult.filename, { type: "audio/mpeg" });
    }
    return source;
  }, [prepResult, source]);

  React.useEffect(() => {
    setPrepResult(null);
    setPrepStage("idle");
    setPrepPercent(null);
    setPrepCaption("");
    setError(null);
    setErrorDetail(null);
    setQuotaError(null);
    setVideoBlob(null);
    setCurrentTime(0);
    setDurationSec(0);
    setDetectedLang("");
    setUsedModelLabel("");
    setTranscribeStage("idle");
    setTranscribeMessage("");
    setTranscribeElapsedMs(0);
  }, [sourceUrl]);

  React.useEffect(() => {
    return () => {
      prepAbortRef.current?.abort();
      transcribeAbortRef.current?.abort();
      renderCancelRef.current?.();
    };
  }, []);

  React.useEffect(() => {
    if (!transcribing) return;
    const start = Date.now();
    const id = window.setInterval(() => {
      setTranscribeElapsedMs(Date.now() - start);
    }, 250);
    return () => window.clearInterval(id);
  }, [transcribing]);

  const commandPreview = React.useMemo(() => {
    const startSec = parseOptionalSeconds(startInput);
    const endSec = parseOptionalSeconds(endInput);
    const name = source?.name ?? "episode.mp3";
    return buildFfmpegCaptionCommandPreview(name, buildOutputCaptionName(name, "speech.mp3"), {
      startSec,
      endSec,
      bitrateKbps,
      stripMetadata,
    });
  }, [source, startInput, endInput, bitrateKbps, stripMetadata]);

  const activeCue = React.useMemo(() => findActiveCue(cues, currentTime), [cues, currentTime]);
  const formattedOutput = React.useMemo(
    () => formatCaptions(cues, exportFormat),
    [cues, exportFormat],
  );
  const baseFilename = source?.name ?? "audio.mp3";
  const exportFilename = buildOutputCaptionName(baseFilename, exportFormat);

  const handlePrepare = React.useCallback(async () => {
    if (!source || busy) return;
    const startSec = parseOptionalSeconds(startInput);
    const endSec = parseOptionalSeconds(endInput);
    if (startSec !== undefined && endSec !== undefined && endSec <= startSec) {
      setError("Trim end time must be greater than start time.");
      return;
    }

    setError(null);
    setErrorDetail(null);
    setQuotaError(null);
    setPrepResult(null);
    setPrepStage("preparing");
    setPrepPercent(null);
    setPrepCaption("Loading FFmpeg core...");

    const controller = new AbortController();
    prepAbortRef.current = controller;

    try {
      const outcome = await prepareAudioForCaptions(
        source,
        { startSec, endSec, bitrateKbps, stripMetadata },
        {
          signal: controller.signal,
          onPhase: (phase) => {
            if (phase === "loading") {
              setPrepStage("preparing");
              setPrepCaption("Loading FFmpeg core (~31 MB cached)...");
            } else if (phase === "analyzing") {
              setPrepStage("preparing");
              setPrepCaption("Reading audio stream...");
            } else if (phase === "converting") {
              setPrepStage("processing");
              setPrepCaption("Encoding mono 16 kHz speech MP3...");
            }
          },
          onProgress: (ratio) => setPrepPercent(Math.round(ratio * 100)),
        },
      );
      setPrepResult(outcome);
      setPrepStage("complete");
      setPrepPercent(100);
      setPrepCaption(
        `Prepared ${formatBytes(outcome.bytes)} in ${(outcome.elapsedMs / 1000).toFixed(1)}s`,
      );
    } catch (caught) {
      if (caught instanceof Error && caught.message === "Cancelled.") {
        setPrepStage("idle");
        setPrepPercent(null);
        return;
      }
      setPrepStage("idle");
      setPrepPercent(null);
      setError(caught instanceof Error ? caught.message : "FFmpeg preparation failed.");
      const cause =
        caught && typeof caught === "object" && "cause" in caught && typeof caught.cause === "string"
          ? caught.cause
          : null;
      setErrorDetail(cause);
    } finally {
      prepAbortRef.current = null;
    }
  }, [source, busy, startInput, endInput, bitrateKbps, stripMetadata]);

  const handleGenerateCaptions = React.useCallback(async () => {
    if (!activeUploadFile || busy) return;
    if (activeUploadFile.size > activeMaxBytes) {
      setError(
        `This file is ${formatBytes(activeUploadFile.size)}. Run "Prepare with FFmpeg" first (or lower bitrate / trim) to bring it under ${activeLimitLabel}.`,
      );
      return;
    }

    setError(null);
    setErrorDetail(null);
    setQuotaError(null);
    setTranscribing(true);
    setTranscribeStage("uploading");
    setTranscribeMessage("Uploading audio to server…");
    setTranscribeElapsedMs(0);

    const controller = new AbortController();
    transcribeAbortRef.current = controller;

    type TranscribePayload = {
      ok?: boolean;
      status?: number;
      provider?: string;
      model?: string;
      text?: string;
      transcript?: string;
      language?: string;
      duration?: number;
      elapsedMs?: number;
      groqQuota?: GroqQuotaSnapshot;
      segments?: RawTranscriptSegment[];
      error?:
        | string
        | { code?: string; message?: string; used?: number; limit?: number; creditBalance?: number };
    };

    const applyResult = (data: TranscribePayload, skipAuth: boolean) => {
      const nextCues = segmentsToCues(
        Array.isArray(data.segments) ? data.segments : [],
        data.transcript ?? data.text ?? "",
        durationSec > 0 ? durationSec : undefined,
      );
      if (data.groqQuota) {
        setGroqQuota(data.groqQuota);
      }
      if (data.provider === "groq") {
        const clipSec =
          typeof data.duration === "number" && data.duration > 0
            ? data.duration
            : durationSec > 0
              ? durationSec
              : 0;
        const baseUsed = Math.max(
          groqLocalAudioUsed,
          data.groqQuota?.audioSecondsUsedEstimate ?? 0,
        );
        if (clipSec > 0) {
          persistGroqLocalAudio(
            data.groqQuota && data.groqQuota.audioSecondsUsedEstimate > groqLocalAudioUsed
              ? data.groqQuota.audioSecondsUsedEstimate
              : baseUsed + clipSec,
          );
        } else if (data.groqQuota?.audioSecondsUsedEstimate) {
          persistGroqLocalAudio(Math.max(groqLocalAudioUsed, data.groqQuota.audioSecondsUsedEstimate));
        }
      }
      if (nextCues.length === 0) {
        setTranscribeStage("idle");
        setError("No speech was detected in this audio clip.");
        return;
      }
      setCues(nextCues);
      setDetectedLang(data.language ?? "");
      const labelParts = [data.provider, data.model].filter(Boolean);
      setUsedModelLabel(labelParts.join(" · "));
      setTranscribeStage("complete");
      if (typeof data.elapsedMs === "number") setTranscribeElapsedMs(data.elapsedMs);
      setTranscribeMessage(
        `Generated ${nextCues.length} caption ${nextCues.length === 1 ? "cue" : "cues"}`,
      );
      if (!skipAuth) emitBillingRefresh();
      recordJob(
        {
          id: "audio-caption-generator",
          category: "audio",
          processing: effectiveProviderId === "whisper" ? "server" : "ai",
        },
        {
          status: "success",
          fileName: activeUploadFile.name,
          outputName: buildOutputCaptionName(baseFilename, exportFormat),
          inputBytes: activeUploadFile.size,
          outputBytes: formatCaptions(nextCues, exportFormat).length,
        },
      );
    };

    const applyFailure = (status: number, data: TranscribePayload) => {
      setTranscribeStage("idle");
      if (data.groqQuota) {
        setGroqQuota(data.groqQuota);
      }
      const errObj = typeof data.error === "object" && data.error ? data.error : null;
      const msg =
        typeof data.error === "string"
          ? data.error
          : errObj?.message || "Could not generate captions for this audio file.";
      if (status === 402 || errObj?.code === "quota_exceeded") {
        setQuotaError({
          message: msg,
          used: errObj?.used,
          limit: errObj?.limit,
          creditBalance: errObj?.creditBalance,
        });
      } else {
        setError(msg);
      }
    };

    try {
      const formData = new FormData();
      formData.append("file", activeUploadFile);
      formData.append("provider", engine);
      if (language.trim()) formData.append("language", language.trim());
      if (officialLyrics.trim()) {
        formData.append("official_lyrics", officialLyrics.trim().slice(0, 12_000));
      }
      if (isWhisperLike) {
        formData.append("vad_filter", vadFilter ? "true" : "false");
      } else if (enhanced) {
        formData.append("quality", "enhanced");
      }

      const skipAuth = effectiveProviderId === "whisper";
      const headers = await getOptionalAuthHeaders();
      const response = await fetch("/api/ai/transcribe-provider?stream=1", {
        method: "POST",
        headers: skipAuth ? { Accept: "text/event-stream" } : { ...headers, Accept: "text/event-stream" },
        body: formData,
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.includes("text/event-stream") || !response.body) {
        const data = (await response.json().catch(() => ({}))) as TranscribePayload;
        if (!response.ok || data.ok === false) {
          applyFailure(response.status, data);
          return;
        }
        applyResult(data, skipAuth);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;

      const handleEvent = (eventName: string, rawJson: string) => {
        let parsed: TranscribePayload & { stage?: string; message?: string };
        try {
          parsed = JSON.parse(rawJson) as TranscribePayload & { stage?: string; message?: string };
        } catch {
          return;
        }
        if (eventName === "stage" || eventName === "progress") {
          if (
            parsed.stage === "connecting" ||
            parsed.stage === "transcribing" ||
            parsed.stage === "normalizing"
          ) {
            setTranscribeStage(parsed.stage);
          }
          if (typeof parsed.message === "string" && parsed.message) {
            setTranscribeMessage(parsed.message);
          }
          if (typeof parsed.elapsedMs === "number") {
            setTranscribeElapsedMs(parsed.elapsedMs);
          }
        } else if (eventName === "result") {
          finished = true;
          applyResult(parsed, skipAuth);
        } else if (eventName === "error") {
          finished = true;
          applyFailure(parsed.status ?? 502, parsed);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length > 0) handleEvent(eventName, dataLines.join("\n"));
          boundary = buffer.indexOf("\n\n");
        }
      }

      if (!finished && !controller.signal.aborted) {
        setTranscribeStage("idle");
        setError("Connection closed before captions finished. Please retry.");
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") {
        setTranscribeStage("idle");
        setTranscribeMessage("");
        return;
      }
      setTranscribeStage("idle");
      setError("Network error while generating captions. Check your connection and retry.");
    } finally {
      transcribeAbortRef.current = null;
      setTranscribing(false);
    }
  }, [
    activeUploadFile,
    activeMaxBytes,
    activeLimitLabel,
    busy,
    engine,
    effectiveProviderId,
    isWhisperLike,
    language,
    officialLyrics,
    vadFilter,
    enhanced,
    durationSec,
    baseFilename,
    exportFormat,
    groqLocalAudioUsed,
    persistGroqLocalAudio,
  ]);

  const officialLyricsLineCount = React.useMemo(
    () => (officialLyrics.trim() ? parseOfficialLyricsLines(officialLyrics).length : 0),
    [officialLyrics],
  );

  const handleAlignOfficialLyrics = React.useCallback(() => {
    if (cues.length === 0 || officialLyricsLineCount === 0) return;
    const aligned = alignLyricsToCues(cues, officialLyrics);
    setCues(aligned);
    setTranscribeMessage(
      `Aligned ${officialLyricsLineCount} official lyric ${officialLyricsLineCount === 1 ? "line" : "lines"} while keeping all timestamps`,
    );
    setError(null);
  }, [cues, officialLyrics, officialLyricsLineCount]);

  const handleImportSubtitle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void file.text().then((text) => {
      const parsed = parseAnyCaptions(text);
      if (parsed.length === 0) {
        setError("Could not parse any timed cues from that file. Expected .SRT, .VTT, or .LRC.");
        return;
      }
      setError(null);
      setCues(parsed);
    });
    event.target.value = "";
  };

  const updateCue = (index: number, patch: Partial<Pick<SubtitleCue, "startSec" | "endSec" | "text">>) => {
    setCues((prev) => {
      const next = prev.map((cue, idx) => (idx === index ? { ...cue, ...patch } : cue));
      return next;
    });
  };

  const removeCue = (index: number) => {
    setCues((prev) => sanitizeCueSequence(prev.filter((_, idx) => idx !== index)));
  };

  const addCue = () => {
    setCues((prev) => {
      const lastEnd = prev.length > 0 ? prev[prev.length - 1].endSec : currentTime;
      const startSec = Number(lastEnd.toFixed(2));
      return sanitizeCueSequence([
        ...prev,
        { index: prev.length + 1, startSec, endSec: startSec + 3, text: "New caption line" },
      ]);
    });
  };

  const seekTo = (sec: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    void el.play().catch(() => {
      // Autoplay might be blocked on some devices.
    });
  };

  const handleRenderVideo = React.useCallback(async () => {
    if (!activeAudioUrl || cues.length === 0 || busy) return;
    const mime = pickRecorderMime();
    if (!mime) {
      setError("Your browser does not support MediaRecorder video export.");
      return;
    }

    setError(null);
    setVideoBlob(null);
    setRenderingVideo(true);
    setRenderPercent(0);

    const { width, height } = videoSizeForAspect(videoAspect);
    const theme = BACKDROP_THEMES.find((t) => t.value === backdropTheme) ?? BACKDROP_THEMES[0];

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setRenderingVideo(false);
      setError("Canvas 2D rendering is unavailable in this browser.");
      return;
    }

    const audio = new Audio(activeAudioUrl);
    audio.crossOrigin = "anonymous";
    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let stopped = false;

    const cleanup = () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      audio.pause();
      audio.src = "";
      if (audioCtx && audioCtx.state !== "closed") {
        void audioCtx.close().catch(() => {});
      }
      renderCancelRef.current = null;
    };

    try {
      await new Promise<void>((resolve, reject) => {
        if (audio.readyState >= 1) {
          resolve();
          return;
        }
        audio.onloadedmetadata = () => resolve();
        audio.onerror = () => reject(new Error("Could not load audio for video rendering."));
      });

      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtxCtor();
      await audioCtx.resume();
      const mediaSource = audioCtx.createMediaElementSource(audio);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      const dest = audioCtx.createMediaStreamDestination();
      mediaSource.connect(analyser);
      analyser.connect(dest);

      const canvasStream = canvas.captureStream(30);
      const combined = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      const recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(";")[0] || "video/webm" }));
        recorder.onerror = () => reject(new Error("MediaRecorder failed while creating caption video."));
      });

      renderCancelRef.current = () => {
        cleanup();
        if (recorder.state !== "inactive") recorder.stop();
        setRenderingVideo(false);
        setRenderPercent(null);
      };

      const bins = new Uint8Array(analyser.frequencyBinCount);
      const titleText = baseFilename.replace(/\.[^.]+$/, "").slice(0, 48);

      const drawFrame = () => {
        if (stopped) return;
        const t = audio.currentTime;
        const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 1;
        setRenderPercent(Math.min(100, Math.round((t / total) * 100)));

        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, theme.from);
        grad.addColorStop(1, theme.to);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        // Subtle track title header
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.62)";
        ctx.font = `600 ${Math.max(16, Math.round(height * 0.028))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(titleText, width / 2, Math.round(height * 0.14));
        ctx.restore();

        // Live frequency bars
        analyser.getByteFrequencyData(bins);
        const barCount = 32;
        const totalBarW = width * 0.68;
        const gap = Math.max(3, Math.round(width * 0.008));
        const barW = Math.max(3, (totalBarW - gap * (barCount - 1)) / barCount);
        const startX = (width - totalBarW) / 2;
        const baseY = videoAspect === "9:16" ? height * 0.44 : height * 0.48;
        const maxBarH = height * 0.18;

        ctx.fillStyle = theme.bar;
        for (let i = 0; i < barCount; i += 1) {
          const val = (bins[i] ?? 0) / 255;
          const barH = Math.max(6, val * maxBarH);
          const x = startX + i * (barW + gap);
          ctx.globalAlpha = 0.35 + val * 0.6;
          ctx.fillRect(x, baseY - barH / 2, barW, barH);
        }
        ctx.globalAlpha = 1;

        const cue = findActiveCue(cues, t);
        if (cue) {
          drawCaptionOverlay(ctx, cue, width, height, {
            position: videoAspect === "9:16" ? "middle" : "bottom",
            style: captionStyle,
            fontScale: videoAspect === "9:16" ? 1.1 : 1.0,
            textColor: "#ffffff",
            accentColor: theme.pill,
            marginPercent: 12,
          });
        }

        rafId = requestAnimationFrame(drawFrame);
      };

      recorder.start(250);
      await audio.play();
      drawFrame();

      await new Promise<void>((resolve) => {
        audio.onended = () => resolve();
      });

      if (!stopped) {
        stopped = true;
        cancelAnimationFrame(rafId);
        if (recorder.state !== "inactive") recorder.stop();
        const blob = await donePromise;
        const ext = mime.includes("mp4") ? "mp4" : "webm";
        setVideoBlob(blob);
        setVideoFilename(buildOutputCaptionName(baseFilename, `captions.${ext}`));
        setRenderPercent(100);
      }
    } catch (caught) {
      if (!stopped) {
        setError(caught instanceof Error ? caught.message : "Could not render caption video.");
      }
    } finally {
      cleanup();
      setRenderingVideo(false);
    }
  }, [activeAudioUrl, cues, busy, videoAspect, backdropTheme, captionStyle, baseFilename]);

  const handleReset = React.useCallback(() => {
    prepAbortRef.current?.abort();
    renderCancelRef.current?.();
    setPrepResult(null);
    setPrepStage("idle");
    setPrepPercent(null);
    setPrepCaption("");
    setCues([]);
    setError(null);
    setErrorDetail(null);
    setQuotaError(null);
    setVideoBlob(null);
    setDetectedLang("");
    clear();
  }, [clear]);

  return (
    <ToolShell
      footer={
        <div className="flex flex-col gap-3">
          <PrivacyNote mode="ai" />
          <Notice tone="info" icon={<Info className="size-3.5" />}>
            Step 1 (FFmpeg trim &amp; 16 kHz mono compression), caption editing, SRT/VTT/LRC export, and video rendering run 100% locally in your browser. Only Step 2 (&ldquo;Generate captions&rdquo;) sends the prepared audio clip to your selected server-side transcription API (Gemini, OpenAI Whisper, Groq Whisper, Deepgram, ElevenLabs, Custom API, or FastAPI Whisper).
          </Notice>
        </div>
      }
    >
      <WorkspaceColumns
        left={
          <div className="flex flex-col gap-4">
            <AiUsageStrip />

            <FileStage
              files={files}
              onAdd={add}
              onRemove={remove}
              onClear={handleReset}
              category="audio"
              maxBytes={MAX_INPUT_BYTES}
              extAllow={[...ACCEPTED_EXTENSIONS]}
              dropzoneLabel="Drop an MP3, WAV, M4A, or video file"
              dropzoneHint="Up to 300 MB locally. Large files are shrunk with FFmpeg before captioning."
              lockWhileRunning
            />

            {/* Step 1: FFmpeg speech prep */}
            <section className="grid min-w-0 gap-3 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5 sm:p-4">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                  <Scissors className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                  1. Prepare audio with FFmpeg
                </h2>
                <span className="text-[11px] font-medium text-[var(--text-muted)]">
                  Local · Optional for small MP3s
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <Field label="Start (sec)" hint="Blank = 0">
                  {(ids) => (
                    <Input
                      id={ids.id}
                      type="number"
                      min={0}
                      step={0.5}
                      value={startInput}
                      onChange={(e) => setStartInput(e.target.value)}
                      placeholder="0"
                      disabled={busy}
                    />
                  )}
                </Field>
                <Field label="End (sec)" hint="Blank = end">
                  {(ids) => (
                    <Input
                      id={ids.id}
                      type="number"
                      min={0}
                      step={0.5}
                      value={endInput}
                      onChange={(e) => setEndInput(e.target.value)}
                      placeholder="Full length"
                      disabled={busy}
                    />
                  )}
                </Field>
              </div>

              <Field label="Speech MP3 bitrate (16 kHz mono)">
                {() => (
                  <Segmented
                    label="Speech bitrate"
                    options={BITRATE_OPTIONS}
                    value={String(bitrateKbps)}
                    onChange={(v) => setBitrateKbps(Number(v) as CaptionPrepBitrate)}
                    disabled={busy}
                  />
                )}
              </Field>

              <Checkbox
                label="Strip container metadata (-map_metadata -1)"
                checked={stripMetadata}
                onChange={(e) => setStripMetadata(e.target.checked)}
                disabled={busy}
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handlePrepare()}
                  disabled={!source || busy}
                  loading={prepRunning}
                  className="w-full sm:w-auto"
                >
                  <Scissors className="size-4" aria-hidden="true" />
                  Prepare with FFmpeg
                </Button>
                {prepRunning ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => prepAbortRef.current?.abort()}
                    className="w-full sm:w-auto"
                  >
                    <Square className="size-3.5" aria-hidden="true" />
                    Cancel
                  </Button>
                ) : null}
              </div>

              {prepRunning || prepStage === "complete" ? (
                <ProgressBar stage={prepStage} percent={prepPercent} caption={prepCaption} />
              ) : null}

              {prepResult ? (
                <dl className="grid grid-cols-2 gap-3 pt-1">
                  <Stat label="Original" value={formatBytes(prepResult.inputBytes)} />
                  <Stat label="Speech MP3" value={formatBytes(prepResult.bytes)} />
                </dl>
              ) : null}

              <details className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2 text-xs">
                <summary className="cursor-pointer font-medium text-[var(--text-muted)]">
                  Equivalent FFmpeg &amp; ffmpeg-skill commands
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>Raw FFmpeg (speech prep)</span>
                      <CopyButton value={commandPreview.ffmpeg} label="Copy" what="Command copied" />
                    </div>
                    <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded bg-[var(--surface-card-2)] p-2 font-mono text-[11px] leading-relaxed text-[var(--text-ink)]">
                      {commandPreview.ffmpeg}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>ffmpeg-skill (desktop auto-captions)</span>
                      <CopyButton value={commandPreview.ffmpegSkill} label="Copy" what="Command copied" />
                    </div>
                    <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded bg-[var(--surface-card-2)] p-2 font-mono text-[11px] leading-relaxed text-[var(--text-ink)]">
                      {commandPreview.ffmpegSkill}
                    </pre>
                  </div>
                </div>
              </details>
            </section>

            {/* Step 2: Generate captions */}
            <section className="grid min-w-0 gap-3 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5 sm:p-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                <Sparkles className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                2. Generate timestamped captions
              </h2>

              <Field
                label="Transcription API provider"
                hint={
                  usedModelLabel
                    ? `Last used: ${usedModelLabel}`
                    : selectedProviderInfo?.configured
                      ? `Ready · max ${activeLimitLabel}`
                      : undefined
                }
              >
                {(ids) => (
                  <Select
                    id={ids.id}
                    value={engine}
                    onChange={(e) => setEngine(e.target.value as CaptionEngine)}
                    disabled={busy}
                  >
                    <option value="auto">
                      Auto (any configured API
                      {autoProviderId
                        ? ` — ${providers.find((p) => p.id === autoProviderId)?.label ?? autoProviderId}`
                        : ""}
                      )
                    </option>
                    {(providers.length > 0 ? providers : DEFAULT_PROVIDER_LIST.map((p) => ({ ...p, configured: false, model: null, requiresAuth: p.id !== "whisper" }))).map(
                      (item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                          {providersLoaded ? (item.configured ? " — Ready" : " — Setup required") : ""}
                        </option>
                      ),
                    )}
                  </Select>
                )}
              </Field>

              {providersLoaded && !selectedConfigured ? (
                <Notice tone="info" icon={<Info className="size-3.5" />}>
                  {engine === "auto" ? (
                    <span className="break-words">
                      No transcription API is configured yet. Add any one server key or URL in environment
                      settings: <span className="break-all font-mono text-[11px]">GEMINI_API_KEY</span>,{" "}
                      <span className="break-all font-mono text-[11px]">OPENAI_API_KEY</span>,{" "}
                      <span className="break-all font-mono text-[11px]">GROQ_API_KEY</span>,{" "}
                      <span className="break-all font-mono text-[11px]">DEEPGRAM_API_KEY</span>,{" "}
                      <span className="break-all font-mono text-[11px]">ELEVENLABS_API_KEY</span>,{" "}
                      <span className="break-all font-mono text-[11px]">TRANSCRIPTION_API_URL</span>, or{" "}
                      <span className="break-all font-mono text-[11px]">WHISPER_API_URL</span>. Or import{" "}
                      .SRT/.VTT/.LRC offline below.
                    </span>
                  ) : (
                    <span className="break-words">
                      {selectedProviderInfo?.label ?? engine} is not configured yet. Set{" "}
                      <span className="break-all font-mono text-[11px]">
                        {selectedProviderInfo?.envHint ??
                          DEFAULT_PROVIDER_LIST.find((p) => p.id === engine)?.envHint}
                      </span>{" "}
                      on the server, or pick a ready provider above.
                    </span>
                  )}
                </Notice>
              ) : null}

              {effectiveProviderId === "groq" && selectedConfigured ? (() => {
                const audioLimitSec = groqQuota?.audioSecondsDailyLimit ?? GROQ_DEFAULT_AUDIO_DAILY_SEC;
                const audioUsedSec = Math.max(
                  groqLocalAudioUsed,
                  groqQuota?.audioSecondsUsedEstimate ?? 0,
                );
                const audioRemainingSec = Math.max(0, audioLimitSec - audioUsedSec);
                const audioRemainingPct = Math.round((audioRemainingSec / audioLimitSec) * 100);
                const reqLimit = groqQuota?.requestsLimit ?? null;
                const reqRemaining = groqQuota?.requestsRemaining ?? null;
                const reqRemainingPct =
                  reqLimit && reqLimit > 0 && reqRemaining !== null
                    ? Math.round((reqRemaining / reqLimit) * 100)
                    : null;
                const thresholdNum = groqReminderThreshold === "off" ? -1 : Number(groqReminderThreshold);
                const isLowReq = reqRemainingPct !== null && thresholdNum >= 0 && reqRemainingPct <= thresholdNum;
                const isLowAudio = thresholdNum >= 0 && audioRemainingPct <= thresholdNum;
                const showReminder = Boolean(groqQuota?.rateLimited) || isLowReq || isLowAudio;

                return (
                  <div className="grid gap-2.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-[var(--text-ink)]">
                        <Bell className="size-3.5 text-brand-500" aria-hidden="true" />
                        Groq free daily quota remainder
                      </span>
                      <select
                        aria-label="Groq low quota reminder threshold"
                        value={groqReminderThreshold}
                        onChange={(e) => handleReminderChange(e.target.value as GroqReminderThreshold)}
                        className="rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2 py-1 text-[11px] text-[var(--text-ink)] outline-none focus:border-brand-500"
                      >
                        <option value="20">Remind at ≤ 20%</option>
                        <option value="10">Remind at ≤ 10%</option>
                        <option value="off">Reminder off</option>
                      </select>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="grid gap-1 rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2.5 py-2">
                        <span className="text-[11px] text-[var(--text-muted)]">Requests left today</span>
                        <span className="font-semibold tabular-nums text-[var(--text-ink)]">
                          {reqRemaining !== null && reqLimit !== null
                            ? `${reqRemaining} / ${reqLimit}`
                            : "Live count after 1st run"}
                        </span>
                        {groqQuota?.requestsReset ? (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            Resets in {groqQuota.requestsReset}
                          </span>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            Baseline free tier: ~100/day
                          </span>
                        )}
                      </div>

                      <div className="grid gap-1 rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-2.5 py-2">
                        <span className="text-[11px] text-[var(--text-muted)]">Audio time left (est.)</span>
                        <span className="font-semibold tabular-nums text-[var(--text-ink)]">
                          {formatCompactDuration(audioRemainingSec)} / {formatCompactDuration(audioLimitSec)}
                        </span>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-line)]">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              audioRemainingPct <= 10
                                ? "bg-rose-500"
                                : audioRemainingPct <= 20
                                  ? "bg-amber-500"
                                  : "bg-brand-500",
                            )}
                            style={{ width: `${Math.min(100, Math.max(0, audioRemainingPct))}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {showReminder ? (
                      <Notice tone="warning" icon={<Bell className="size-3.5" />}>
                        <span className="break-words">
                          {groqQuota?.rateLimited
                            ? groqQuota.lastRetryAfterSec
                              ? `Groq free daily limit reached. Resets in about ${formatCompactDuration(groqQuota.lastRetryAfterSec)}. Switch to Gemini Audio or FastAPI Whisper to keep going.`
                              : "Groq free daily limit reached. Switch to Gemini Audio or FastAPI Whisper until your daily quota resets."
                            : `Reminder: Groq free daily quota is running low (${
                                isLowReq && reqRemaining !== null
                                  ? `${reqRemaining} requests left`
                                  : `${formatCompactDuration(audioRemainingSec)} audio left`
                              }). You can switch to Gemini Audio or FastAPI Whisper anytime.`}
                        </span>
                      </Notice>
                    ) : null}
                  </div>
                );
              })() : null}

              <Field
                label="Audio language"
                hint={
                  customLanguageMode
                    ? "Enter an ISO code such as es-MX, zh-TW, fil, or sw"
                    : "Selecting the exact language (with Groq Whisper or Gemini) gives the highest accuracy"
                }
              >
                {(ids) => (
                  <div className="grid gap-2">
                    <Select
                      id={ids.id}
                      value={
                        customLanguageMode
                          ? "__custom__"
                          : CAPTION_LANGUAGE_OPTIONS.some((opt) => opt.code === language)
                            ? language
                            : "__custom__"
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "__custom__") {
                          setCustomLanguageMode(true);
                          if (CAPTION_LANGUAGE_OPTIONS.some((opt) => opt.code === language)) {
                            setLanguage("");
                          }
                        } else {
                          setCustomLanguageMode(false);
                          setLanguage(val);
                        }
                      }}
                      disabled={busy}
                    >
                      {CAPTION_LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code || "auto"} value={opt.code}>
                          {opt.label}
                        </option>
                      ))}
                      <option value="__custom__">Other (custom ISO code)…</option>
                    </Select>
                    {customLanguageMode ? (
                      <Input
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                        placeholder="e.g. es-MX, zh-TW, fil, sw"
                        aria-label="Custom language ISO code"
                        disabled={busy}
                      />
                    ) : null}
                  </div>
                )}
              </Field>

              <Field
                label="Official lyrics (optional)"
                hint={
                  officialLyricsLineCount > 0
                    ? `${officialLyricsLineCount} lyric ${officialLyricsLineCount === 1 ? "line" : "lines"} ready — aligns singing accuracy while keeping timestamps`
                    : "Paste official lyrics in any language to align singing spelling & accuracy while keeping timestamps (ignores [Verse]/[Chorus] tags)"
                }
              >
                {(ids) => (
                  <div className="grid gap-2">
                    <Textarea
                      id={ids.id}
                      value={officialLyrics}
                      onChange={(e) => setOfficialLyrics(e.target.value)}
                      placeholder={"Paste official lyrics here (one line per sung phrase)…\n[Chorus]\nYour exact sung words here"}
                      rows={4}
                      maxLength={12000}
                      disabled={busy}
                      className="min-h-[96px] text-xs leading-relaxed"
                    />
                    {officialLyrics.trim() ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {cues.length > 0 ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={handleAlignOfficialLyrics}
                            disabled={busy || officialLyricsLineCount === 0}
                            className="w-full sm:w-auto"
                          >
                            <AlignLeft className="size-3.5" aria-hidden="true" />
                            Align to existing timestamps
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setOfficialLyrics("")}
                          disabled={busy}
                          className="w-full sm:w-auto"
                        >
                          Clear lyrics
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </Field>

              {isWhisperLike ? (
                <Checkbox
                  label="Voice activity filter (skip long silences)"
                  checked={vadFilter}
                  onChange={(e) => setVadFilter(e.target.checked)}
                  disabled={busy}
                />
              ) : effectiveProviderId === "gemini" ? (
                <Checkbox
                  label="Enhanced punctuation & segment timing"
                  checked={enhanced}
                  onChange={(e) => setEnhanced(e.target.checked)}
                  disabled={busy}
                />
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void handleGenerateCaptions()}
                  disabled={!activeUploadFile || busy || (providersLoaded && !selectedConfigured)}
                  loading={transcribing}
                  className="w-full sm:w-auto"
                >
                  <MessageSquareText className="size-4" aria-hidden="true" />
                  Generate captions
                </Button>

                {transcribing ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => transcribeAbortRef.current?.abort()}
                    className="w-full sm:w-auto"
                  >
                    <Square className="size-3.5" aria-hidden="true" />
                    Cancel
                  </Button>
                ) : null}

                <input
                  ref={importInputRef}
                  type="file"
                  accept=".srt,.vtt,.lrc,text/plain"
                  onChange={handleImportSubtitle}
                  className="sr-only"
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => importInputRef.current?.click()}
                  disabled={busy}
                  className="w-full sm:w-auto"
                >
                  <Upload className="size-4" aria-hidden="true" />
                  Import .SRT / .VTT / .LRC
                </Button>
              </div>

              {transcribing || transcribeStage === "complete" ? (
                <div className="grid min-w-0 gap-2.5 rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] p-3">
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <span className="min-w-0 break-words font-medium leading-snug text-[var(--text-ink)]">
                      {transcribeMessage || "Processing captions…"}
                    </span>
                    <span className="shrink-0 pt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {(transcribeElapsedMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <ProgressBar
                    showSteps={false}
                    stage={
                      transcribeStage === "complete"
                        ? "complete"
                        : transcribeStage === "transcribing" || transcribeStage === "normalizing"
                          ? "processing"
                          : "preparing"
                    }
                    percent={
                      transcribeStage === "complete"
                        ? 100
                        : transcribeStage === "normalizing"
                          ? 90
                          : transcribeStage === "transcribing"
                            ? Math.min(84, 30 + Math.floor(transcribeElapsedMs / 900))
                            : transcribeStage === "connecting"
                              ? 20
                              : 10
                    }
                    caption={
                      transcribeStage === "complete"
                        ? "Ready to edit & export below"
                        : effectiveProviderId === "whisper" && transcribeElapsedMs >= 5000
                          ? "First run on Render CPU can take 30–50s to load the Whisper model"
                          : "Streaming live status from server"
                    }
                  />
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-medium sm:grid-cols-4 sm:gap-1 sm:text-[10px]">
                    {(
                      [
                        ["uploading", "Upload"],
                        ["connecting", "Connect"],
                        ["transcribing", "Transcribe"],
                        ["normalizing", "Sync cues"],
                      ] as const
                    ).map(([id, label], idx) => {
                      const order = ["uploading", "connecting", "transcribing", "normalizing", "complete"];
                      const currentIdx = order.indexOf(transcribeStage);
                      const active = transcribeStage === id;
                      const done = currentIdx > idx || transcribeStage === "complete";
                      return (
                        <span
                          key={id}
                          className={cn(
                            "rounded-md px-2 py-1.5 text-center leading-tight transition-colors sm:rounded sm:px-1.5 sm:py-1",
                            done
                              ? "bg-emerald-500/15 text-emerald-500"
                              : active
                                ? "bg-brand-500/15 text-brand-500"
                                : "bg-[var(--surface-card-2)] text-[var(--text-muted)]",
                          )}
                        >
                          {idx + 1}. {label}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {activeUploadFile && activeUploadFile.size > activeMaxBytes ? (
                <p className="text-xs text-amber-500">
                  Current file is {formatBytes(activeUploadFile.size)} (over {activeLimitLabel} limit).
                  Run Step 1 first to compress it locally.
                </p>
              ) : null}
            </section>

            {/* Step 3: Optional caption video */}
            <section className="grid min-w-0 gap-3 overflow-hidden rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card-2)] p-3.5 sm:p-4">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-ink)]">
                  <Clapperboard className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
                  3. Export caption video (optional)
                </h2>
                <span className="text-[11px] font-medium text-[var(--text-muted)]">Real-time Canvas</span>
              </div>

              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <Field label="Aspect ratio">
                  {() => (
                    <Segmented
                      label="Video aspect ratio"
                      options={VIDEO_ASPECT_OPTIONS}
                      value={videoAspect}
                      onChange={setVideoAspect}
                      disabled={busy}
                    />
                  )}
                </Field>
                <Field label="Caption style">
                  {() => (
                    <Segmented
                      label="Caption style"
                      options={CAPTION_STYLE_OPTIONS}
                      value={captionStyle}
                      onChange={setCaptionStyle}
                      disabled={busy}
                    />
                  )}
                </Field>
              </div>

              <div className="flex flex-wrap gap-2">
                {BACKDROP_THEMES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setBackdropTheme(t.value)}
                    disabled={busy}
                    aria-pressed={backdropTheme === t.value}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors sm:min-h-0",
                      backdropTheme === t.value
                        ? "border-brand-500/60 bg-brand-500/10 text-[var(--text-ink)]"
                        : "border-[var(--surface-line)] bg-[var(--surface-card)] text-[var(--text-muted)]",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="size-3 rounded-full border border-white/20"
                      style={{ background: `linear-gradient(135deg, ${t.from}, ${t.bar})` }}
                    />
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleRenderVideo()}
                  disabled={!activeAudioUrl || cues.length === 0 || busy}
                  loading={renderingVideo}
                  className="w-full sm:w-auto"
                >
                  <Clapperboard className="size-4" aria-hidden="true" />
                  Render caption video
                </Button>
                {renderingVideo ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => renderCancelRef.current?.()}
                    className="w-full sm:w-auto"
                  >
                    <Square className="size-3.5" aria-hidden="true" />
                    Cancel
                  </Button>
                ) : null}
              </div>

              {renderingVideo ? (
                <ProgressBar
                  stage="processing"
                  percent={renderPercent}
                  caption={`Recording live caption video · ${renderPercent ?? 0}%`}
                />
              ) : null}
            </section>

            {quotaError ? (
              <UpgradeNotice
                message={quotaError.message}
                used={quotaError.used}
                limit={quotaError.limit}
                creditBalance={quotaError.creditBalance}
              />
            ) : error ? (
              <ToolError title={error} detail={errorDetail ?? undefined} />
            ) : null}
          </div>
        }
        right={
          <div className="flex flex-col gap-4">
            {!source && cues.length === 0 ? (
              <ToolEmptyState
                icon={<MessageSquareText className="size-5" />}
                title="Generate synced MP3 captions"
                description="Drop an MP3 to trim or shrink it locally with FFmpeg, generate timestamped SRT/VTT/LRC captions, edit lines synced to playback, or render a lyric/caption video."
              />
            ) : (
              <>
                {activeAudioUrl ? (
                  <ResultsPanel title="Synced audio preview">
                    <audio
                      ref={audioRef}
                      controls
                      preload="metadata"
                      src={activeAudioUrl}
                      onLoadedMetadata={(e) => setDurationSec(e.currentTarget.duration || 0)}
                      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                      className="w-full"
                    />
                    <div className="flex min-h-[3.5rem] items-center justify-center rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3 text-center">
                      {activeCue ? (
                        <p className="text-sm font-medium leading-snug text-[var(--text-ink)]">
                          {activeCue.text}
                        </p>
                      ) : (
                        <p className="text-xs text-[var(--text-muted)]">
                          {cues.length > 0
                            ? "Press play to highlight captions in sync with audio."
                            : "Generate captions or import an .SRT / .VTT / .LRC file to begin."}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span>
                        Playback: <span className="font-mono tabular-nums">{formatDuration(currentTime)}</span>
                        {durationSec > 0 ? ` / ${formatDuration(durationSec)}` : ""}
                      </span>
                      {detectedLang ? <span>Language: {detectedLang}</span> : null}
                    </div>
                  </ResultsPanel>
                ) : null}

                {cues.length > 0 ? (
                  <ResultsPanel title={`Captions (${cues.length} cues)`}>
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <Segmented
                        label="Export format"
                        options={EXPORT_FORMAT_OPTIONS}
                        value={exportFormat}
                        onChange={setExportFormat}
                        className="sm:w-auto"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <CopyButton value={formattedOutput} label="Copy" what="Captions copied" />
                        <DownloadButton
                          size="sm"
                          variant="primary"
                          text={formattedOutput}
                          filename={exportFilename}
                          mime="text/plain;charset=utf-8"
                          label={`Download .${exportFormat.toUpperCase()}`}
                          workspaceActions={false}
                          className="flex-1 sm:flex-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 border-y border-[var(--surface-line)] py-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setCues((prev) => shiftCues(prev, -0.5))}
                        className="w-full justify-center sm:w-auto"
                      >
                        Shift -0.5s
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setCues((prev) => shiftCues(prev, 0.5))}
                        className="w-full justify-center sm:w-auto"
                      >
                        Shift +0.5s
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setCues((prev) => splitLongCues(prev, 42))}
                        className="w-full justify-center sm:w-auto"
                      >
                        Split long lines
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={addCue}
                        className="w-full justify-center sm:w-auto"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Add cue
                      </Button>
                    </div>

                    <div className="flex max-h-[26rem] flex-col gap-2 overflow-y-auto pr-0.5 sm:pr-1">
                      {cues.map((cue, idx) => {
                        const isActive = activeCue?.index === cue.index;
                        return (
                          <div
                            key={`${cue.index}-${idx}`}
                            className={cn(
                              "flex flex-col gap-2 rounded-lg border p-2.5 transition-colors",
                              isActive
                                ? "border-brand-500/60 bg-brand-500/[0.06]"
                                : "border-[var(--surface-line)] bg-[var(--surface-card)]",
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => seekTo(cue.startSec)}
                                  className="min-h-8 rounded bg-[var(--surface-card-2)] px-2 py-1 font-mono text-[11px] tabular-nums text-brand-500 hover:underline sm:min-h-0 sm:px-1.5 sm:py-0.5"
                                  title="Jump playback to cue"
                                >
                                  #{cue.index} ·{" "}
                                  {exportFormat === "lrc"
                                    ? formatLrcTimestamp(cue.startSec)
                                    : formatSrtTimestamp(cue.startSec).slice(0, 8)}
                                </button>
                                <input
                                  type="number"
                                  step={0.1}
                                  min={0}
                                  value={cue.startSec}
                                  aria-label={`Cue ${cue.index} start seconds`}
                                  onChange={(e) =>
                                    updateCue(idx, { startSec: Math.max(0, Number(e.target.value) || 0) })
                                  }
                                  className="min-h-8 w-[4.5rem] rounded border border-[var(--surface-line)] bg-transparent px-1.5 py-0.5 font-mono text-base tabular-nums text-[var(--text-ink)] sm:min-h-0 sm:w-16 sm:text-[11px]"
                                />
                                <span className="text-[11px] text-[var(--text-muted)]">→</span>
                                <input
                                  type="number"
                                  step={0.1}
                                  min={0}
                                  value={cue.endSec}
                                  aria-label={`Cue ${cue.index} end seconds`}
                                  onChange={(e) =>
                                    updateCue(idx, { endSec: Math.max(0.1, Number(e.target.value) || 0.1) })
                                  }
                                  className="min-h-8 w-[4.5rem] rounded border border-[var(--surface-line)] bg-transparent px-1.5 py-0.5 font-mono text-base tabular-nums text-[var(--text-ink)] sm:min-h-0 sm:w-16 sm:text-[11px]"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => removeCue(idx)}
                                aria-label={`Delete cue ${cue.index}`}
                                className="grid min-h-8 min-w-8 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--surface-card-2)] hover:text-red-500 sm:min-h-0 sm:min-w-0 sm:p-1"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </button>
                            </div>
                            <Textarea
                              rows={2}
                              value={cue.text}
                              onChange={(e) => updateCue(idx, { text: e.target.value })}
                              className="text-base leading-relaxed sm:text-xs"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <details className="rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 py-2 text-xs">
                      <summary className="cursor-pointer font-medium text-[var(--text-muted)]">
                        Raw {exportFormat.toUpperCase()} preview
                      </summary>
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-[var(--surface-card-2)] p-2 font-mono text-[11px] text-[var(--text-ink)]">
                        {formattedOutput}
                      </pre>
                    </details>
                  </ResultsPanel>
                ) : null}

                {videoBlob && videoUrl ? (
                  <ResultsPanel title="Rendered caption video">
                    <VideoPreview
                      file={videoBlob}
                      src={videoUrl}
                      caption={`${videoFilename} · ${formatBytes(videoBlob.size)}`}
                    />
                    <DownloadButton
                      blob={videoBlob}
                      filename={videoFilename}
                      mime={videoBlob.type || "video/webm"}
                      label="Download caption video"
                      caption={formatBytes(videoBlob.size)}
                      className="w-full sm:w-auto"
                    />
                  </ResultsPanel>
                ) : null}
              </>
            )}
          </div>
        }
      />
    </ToolShell>
  );
}
