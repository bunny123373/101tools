"use client";

import * as React from "react";
import {
  AI_IMAGE_STYLES,
  AI_IMAGE_TYPES,
  AI_SIZES,
  type AiImageStyle,
  type AiImageType,
  type AiSize,
} from "@/lib/ai/schemas";

export const APP_SETTINGS_KEY = "balu:settings:v1";
const SETTINGS_EVENT = "balu:settings-changed";

export const ACCENT_COLORS = ["red", "blue", "emerald", "violet", "amber"] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];

export const ACCENT_OPTIONS: {
  value: AccentColor;
  label: string;
  swatch: string;
}[] = [
  { value: "red", label: "Crimson", swatch: "#ff3b30" },
  { value: "blue", label: "Cobalt", swatch: "#3b82f6" },
  { value: "emerald", label: "Emerald", swatch: "#10b981" },
  { value: "violet", label: "Violet", swatch: "#8b5cf6" },
  { value: "amber", label: "Amber", swatch: "#f59e0b" },
];

export const UI_DENSITIES = ["comfortable", "compact"] as const;
export type UiDensity = (typeof UI_DENSITIES)[number];

export const FONT_SCALES = ["small", "default", "large"] as const;
export type FontScale = (typeof FONT_SCALES)[number];

export const MAX_CHAT_PERSONA_CHARS = 2000;

export interface AppSettings {
  reduceMotion: boolean;
  usageAnalytics: boolean;
  processingNotifications: boolean;
  productNotifications: boolean;
  /** Live accent color palette applied across interactive highlights. */
  accentColor: AccentColor;
  /** Spacing density across cards and tool workspaces. */
  density: UiDensity;
  /** Global reading text scale. */
  fontScale: FontScale;
  /** Show or hide the corner AI Tools Assistant launcher button. */
  showFloatingAssistant: boolean;
  /** Default AI Chat output mode when opening a fresh chat. */
  defaultChatStyle: "docs" | "chat";
  /** Automatically open the side-by-side live document pane on desktop in Docs mode. */
  autoOpenDocsPane: boolean;
  /** Sync saved AI Chat threads to Firestore when signed in with a verified Google account. */
  cloudSyncChatThreads: boolean;
  /** Send AI Chat message on Enter (off = Ctrl/Cmd+Enter sends, Enter adds a newline). */
  chatEnterToSend: boolean;
  /** Optional custom tone or system instruction prefilled in fresh AI Chat sessions. */
  defaultChatPersona: string;
  /** Default creativity / temperature (0..2) saved from AI Chat settings. */
  defaultChatTemperature: number;
  /** Automatically store generated/edited AI images in the saved gallery. */
  autoSaveImages: boolean;
  /** Default aspect ratio preset for AI Image Generator. */
  defaultImageSize: AiSize;
  /** Default image type preset for AI Image Generator. */
  defaultImageType: AiImageType;
  /** Default visual style preset for AI Image Generator. */
  defaultImageStyle: AiImageStyle;
  /** Default detail level for AI Image Generator. */
  defaultImageDetail: "standard" | "high";
  /** Default creativity slider value (0..1) for AI Image Generator. */
  defaultImageCreativity: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  reduceMotion: false,
  usageAnalytics: false,
  processingNotifications: true,
  productNotifications: false,
  accentColor: "red",
  density: "comfortable",
  fontScale: "default",
  showFloatingAssistant: true,
  defaultChatStyle: "docs",
  autoOpenDocsPane: true,
  cloudSyncChatThreads: true,
  chatEnterToSend: true,
  defaultChatPersona: "",
  defaultChatTemperature: 0.7,
  autoSaveImages: true,
  defaultImageSize: "1024x1024",
  defaultImageType: "photo",
  defaultImageStyle: "photographic",
  defaultImageDetail: "high",
  defaultImageCreativity: 0.55,
};

function isAllowed<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

export function sanitizeAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_APP_SETTINGS;
  const obj = raw as Record<string, unknown>;

  const creativity =
    typeof obj.defaultImageCreativity === "number" && Number.isFinite(obj.defaultImageCreativity)
      ? Math.max(0, Math.min(1, Number(obj.defaultImageCreativity.toFixed(2))))
      : DEFAULT_APP_SETTINGS.defaultImageCreativity;

  const chatTemperature =
    typeof obj.defaultChatTemperature === "number" && Number.isFinite(obj.defaultChatTemperature)
      ? Math.max(0, Math.min(2, Number(obj.defaultChatTemperature.toFixed(1))))
      : DEFAULT_APP_SETTINGS.defaultChatTemperature;

  return {
    reduceMotion:
      typeof obj.reduceMotion === "boolean"
        ? obj.reduceMotion
        : DEFAULT_APP_SETTINGS.reduceMotion,
    usageAnalytics:
      typeof obj.usageAnalytics === "boolean"
        ? obj.usageAnalytics
        : DEFAULT_APP_SETTINGS.usageAnalytics,
    processingNotifications:
      typeof obj.processingNotifications === "boolean"
        ? obj.processingNotifications
        : DEFAULT_APP_SETTINGS.processingNotifications,
    productNotifications:
      typeof obj.productNotifications === "boolean"
        ? obj.productNotifications
        : DEFAULT_APP_SETTINGS.productNotifications,
    accentColor: isAllowed(ACCENT_COLORS, obj.accentColor)
      ? obj.accentColor
      : DEFAULT_APP_SETTINGS.accentColor,
    density: isAllowed(UI_DENSITIES, obj.density)
      ? obj.density
      : DEFAULT_APP_SETTINGS.density,
    fontScale: isAllowed(FONT_SCALES, obj.fontScale)
      ? obj.fontScale
      : DEFAULT_APP_SETTINGS.fontScale,
    showFloatingAssistant:
      typeof obj.showFloatingAssistant === "boolean"
        ? obj.showFloatingAssistant
        : DEFAULT_APP_SETTINGS.showFloatingAssistant,
    defaultChatStyle:
      obj.defaultChatStyle === "chat" || obj.defaultChatStyle === "docs"
        ? obj.defaultChatStyle
        : DEFAULT_APP_SETTINGS.defaultChatStyle,
    autoOpenDocsPane:
      typeof obj.autoOpenDocsPane === "boolean"
        ? obj.autoOpenDocsPane
        : DEFAULT_APP_SETTINGS.autoOpenDocsPane,
    cloudSyncChatThreads:
      typeof obj.cloudSyncChatThreads === "boolean"
        ? obj.cloudSyncChatThreads
        : DEFAULT_APP_SETTINGS.cloudSyncChatThreads,
    chatEnterToSend:
      typeof obj.chatEnterToSend === "boolean"
        ? obj.chatEnterToSend
        : DEFAULT_APP_SETTINGS.chatEnterToSend,
    defaultChatPersona:
      typeof obj.defaultChatPersona === "string"
        ? obj.defaultChatPersona.slice(0, MAX_CHAT_PERSONA_CHARS)
        : DEFAULT_APP_SETTINGS.defaultChatPersona,
    defaultChatTemperature: chatTemperature,
    autoSaveImages:
      typeof obj.autoSaveImages === "boolean"
        ? obj.autoSaveImages
        : DEFAULT_APP_SETTINGS.autoSaveImages,
    defaultImageSize: isAllowed(AI_SIZES, obj.defaultImageSize)
      ? obj.defaultImageSize
      : DEFAULT_APP_SETTINGS.defaultImageSize,
    defaultImageType: isAllowed(AI_IMAGE_TYPES, obj.defaultImageType)
      ? obj.defaultImageType
      : DEFAULT_APP_SETTINGS.defaultImageType,
    defaultImageStyle: isAllowed(AI_IMAGE_STYLES, obj.defaultImageStyle)
      ? obj.defaultImageStyle
      : DEFAULT_APP_SETTINGS.defaultImageStyle,
    defaultImageDetail:
      obj.defaultImageDetail === "standard" || obj.defaultImageDetail === "high"
        ? obj.defaultImageDetail
        : DEFAULT_APP_SETTINGS.defaultImageDetail,
    defaultImageCreativity: creativity,
  };
}

export function loadAppSettings(): AppSettings {
  if (typeof window === "undefined") return DEFAULT_APP_SETTINGS;
  try {
    const raw = window.localStorage.getItem(APP_SETTINGS_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    return sanitizeAppSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function saveAppSettings(next: AppSettings): AppSettings {
  const clean = sanitizeAppSettings(next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(clean));
    } catch {
      // Ignore quota / private-mode storage errors.
    }
    window.dispatchEvent(new CustomEvent<AppSettings>(SETTINGS_EVENT, { detail: clean }));
  }
  return clean;
}

export function updateAppSettings(patch: Partial<AppSettings>): AppSettings {
  return saveAppSettings({ ...loadAppSettings(), ...patch });
}

export function resetAppSettings(): AppSettings {
  return saveAppSettings(DEFAULT_APP_SETTINGS);
}

/**
 * Hydration-safe hook for reading and updating shared Balu Tools preferences.
 * Stays synchronized across components in the same tab and across open tabs.
 */
export function useAppSettings() {
  const [settings, setSettingsState] = React.useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    setSettingsState(loadAppSettings());
    setHydrated(true);

    const onLocalChange = (event: Event) => {
      const detail = (event as CustomEvent<AppSettings>).detail;
      setSettingsState(sanitizeAppSettings(detail));
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === APP_SETTINGS_KEY) {
        setSettingsState(loadAppSettings());
      }
    };

    window.addEventListener(SETTINGS_EVENT, onLocalChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SETTINGS_EVENT, onLocalChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = React.useCallback((patch: Partial<AppSettings>) => {
    const next = saveAppSettings({ ...loadAppSettings(), ...patch });
    setSettingsState(next);
  }, []);

  const reset = React.useCallback(() => {
    const next = resetAppSettings();
    setSettingsState(next);
  }, []);

  return { settings, hydrated, update, reset };
}
