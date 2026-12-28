"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  CornerDownLeft,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Keyboard,
  LogIn,
  LogOut,
  MessageSquareText,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";
import { toast } from "@/lib/utils/toast";
import {
  clearAll,
  getFavorites,
  getHistory,
  setFavorites,
  type FavoriteEntry,
} from "@/lib/user/store";
import {
  ACCENT_OPTIONS,
  DEFAULT_APP_SETTINGS,
  MAX_CHAT_PERSONA_CHARS,
  saveAppSettings,
  sanitizeAppSettings,
  useAppSettings,
  type AppSettings,
  type FontScale,
  type UiDensity,
} from "@/lib/user/settings";
import {
  loadLocalChatThreads,
  mergeThreads,
  saveLocalChatThreads,
  type SavedChatThread,
} from "@/lib/ai/chat-threads";
import { clearLocalAiImages, loadLocalAiImages } from "@/lib/ai/image-gallery";
import type { AiImageStyle, AiImageType, AiSize } from "@/lib/ai/schemas";
import { THEMES, getThemeMeta } from "@/lib/themes";
import { useTheme } from "@/components/layout/theme-provider";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { GoogleProfileAvatar } from "@/components/layout/GoogleProfileAvatar";
import {
  DETAIL_CHOICES,
  IMAGE_TYPE_CHOICES,
  SIZE_CHOICES,
  STYLE_CHOICES,
} from "@/components/tools/workspaces/ai/controls";
import { Button } from "@/components/ui/button";
import { Field, Segmented, Select, Switch, Textarea } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

const SECTION_LINKS = [
  { id: "settings-appearance", label: "Appearance" },
  { id: "settings-chat", label: "AI Chat" },
  { id: "settings-image", label: "AI Image" },
  { id: "settings-interface", label: "Interface" },
  { id: "settings-shortcuts", label: "Shortcuts" },
  { id: "settings-data", label: "Data" },
] as const;

const KEYBOARD_SHORTCUTS = [
  { keys: ["Ctrl / ⌘", "K"], description: "Open tool search anywhere" },
  { keys: ["/"], description: "Jump straight to search when not typing" },
  { keys: ["Ctrl / ⌘", "J"], description: "Toggle the corner AI Tools Assistant" },
  { keys: ["Ctrl / ⌘", "Shift", "H"], description: "Toggle saved threads drawer in AI Chat" },
  { keys: ["Ctrl / ⌘", "Shift", "O"], description: "Start a fresh AI Chat thread" },
  { keys: ["Ctrl / ⌘", "."], description: "Show or hide the live Docs pane" },
] as const;

function SettingsRow({
  id,
  title,
  description,
  checked,
  onChange,
  icon,
}: {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-ink)]">
          {icon}
          {title}
        </p>
        <p className="mt-0.5 max-w-xl text-[12px] leading-relaxed text-[var(--text-muted)]">
          {description}
        </p>
      </div>
      <Switch
        id={id}
        label={title}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

function downloadBackupJson(settings: AppSettings) {
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings,
    favorites: getFavorites(),
    history: getHistory(),
    chatThreads: loadLocalChatThreads(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `balu-tools-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isFavoriteArray(raw: unknown): raw is FavoriteEntry[] {
  return (
    Array.isArray(raw) &&
    raw.every(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        typeof (entry as FavoriteEntry).toolId === "string" &&
        typeof (entry as FavoriteEntry).addedAt === "number",
    )
  );
}

export function SettingsWorkspace({ embedded = false }: { embedded?: boolean }) {
  const { theme, setTheme } = useTheme();
  const { messages } = useLanguage();
  const {
    user,
    authReady,
    workspaceConnected,
    needsWorkspaceReconnect,
    connectedServices,
    signingIn,
    signIn,
    logOut,
  } = useAuth();
  const { settings, update, reset } = useAppSettings();

  const importInputRef = React.useRef<HTMLInputElement | null>(null);
  const [confirmWipe, setConfirmWipe] = React.useState(false);
  const [confirmClearChats, setConfirmClearChats] = React.useState(false);
  const [confirmClearImages, setConfirmClearImages] = React.useState(false);
  const [savedThreadCount, setSavedThreadCount] = React.useState(0);
  const [savedImageCount, setSavedImageCount] = React.useState(0);
  const [favoriteCount, setFavoriteCount] = React.useState(0);
  const [historyCount, setHistoryCount] = React.useState(0);

  const refreshCounts = React.useCallback(() => {
    setSavedThreadCount(loadLocalChatThreads().length);
    setSavedImageCount(loadLocalAiImages().length);
    setFavoriteCount(getFavorites().length);
    setHistoryCount(getHistory().length);
  }, []);

  React.useEffect(() => {
    refreshCounts();
  }, [refreshCounts]);

  const handleImportBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      toast.rejected("Backup file is larger than 5 MB.");
      return;
    }

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Invalid backup format");
      }
      const data = parsed as Record<string, unknown>;
      const restoredParts: string[] = [];

      if (data.settings && typeof data.settings === "object") {
        saveAppSettings(sanitizeAppSettings(data.settings));
        restoredParts.push("preferences");
      }

      if (isFavoriteArray(data.favorites)) {
        const existing = getFavorites();
        const byToolId = new Map<string, FavoriteEntry>();
        for (const fav of [...existing, ...data.favorites]) {
          if (fav.toolId.trim() && !byToolId.has(fav.toolId)) {
            byToolId.set(fav.toolId, {
              toolId: fav.toolId.slice(0, 120),
              addedAt: Number.isFinite(fav.addedAt) ? fav.addedAt : Date.now(),
            });
          }
        }
        setFavorites([...byToolId.values()].slice(0, 120));
        restoredParts.push("favourites");
      }

      if (Array.isArray(data.chatThreads)) {
        const incoming = data.chatThreads.filter(
          (item): item is SavedChatThread =>
            Boolean(
              item &&
                typeof item === "object" &&
                typeof (item as SavedChatThread).id === "string" &&
                typeof (item as SavedChatThread).title === "string" &&
                Array.isArray((item as SavedChatThread).messages),
            ),
        );
        if (incoming.length > 0) {
          saveLocalChatThreads(mergeThreads(loadLocalChatThreads(), incoming));
          restoredParts.push(`${incoming.length} chat ${incoming.length === 1 ? "thread" : "threads"}`);
        }
      }

      refreshCounts();
      if (restoredParts.length === 0) {
        toast.warning("Nothing imported", "No supported Balu Tools backup fields were found.");
        return;
      }
      toast.success("Backup restored", `Updated ${restoredParts.join(", ")}.`);
    } catch {
      toast.error("Import failed", "Please choose a valid Balu Tools backup JSON file.");
    }
  };

  const hasNonDefaultPrefs =
    settings.accentColor !== DEFAULT_APP_SETTINGS.accentColor ||
    settings.density !== DEFAULT_APP_SETTINGS.density ||
    settings.fontScale !== DEFAULT_APP_SETTINGS.fontScale ||
    settings.showFloatingAssistant !== DEFAULT_APP_SETTINGS.showFloatingAssistant ||
    settings.defaultChatStyle !== DEFAULT_APP_SETTINGS.defaultChatStyle ||
    settings.autoOpenDocsPane !== DEFAULT_APP_SETTINGS.autoOpenDocsPane ||
    settings.cloudSyncChatThreads !== DEFAULT_APP_SETTINGS.cloudSyncChatThreads ||
    settings.chatEnterToSend !== DEFAULT_APP_SETTINGS.chatEnterToSend ||
    settings.defaultChatPersona !== DEFAULT_APP_SETTINGS.defaultChatPersona ||
    Math.abs(settings.defaultChatTemperature - DEFAULT_APP_SETTINGS.defaultChatTemperature) > 0.01 ||
    settings.autoSaveImages !== DEFAULT_APP_SETTINGS.autoSaveImages ||
    settings.defaultImageSize !== DEFAULT_APP_SETTINGS.defaultImageSize ||
    settings.defaultImageType !== DEFAULT_APP_SETTINGS.defaultImageType ||
    settings.defaultImageStyle !== DEFAULT_APP_SETTINGS.defaultImageStyle ||
    settings.defaultImageDetail !== DEFAULT_APP_SETTINGS.defaultImageDetail ||
    settings.defaultImageCreativity !== DEFAULT_APP_SETTINGS.defaultImageCreativity;

  return (
    <div className="flex flex-col gap-8">
      {/* Quick section jump bar */}
      <nav
        aria-label="Settings sections"
        className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {SECTION_LINKS.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className="inline-flex h-9 shrink-0 items-center rounded-lg border border-[var(--surface-line)] bg-[var(--surface-card)] px-3 text-[12.5px] font-medium whitespace-nowrap text-[var(--text-muted)] transition-colors hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)] sm:h-8"
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* Appearance */}
      <section id="settings-appearance" className="scroll-mt-24">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-ink)]">
          <Palette className="size-4 text-brand-500" aria-hidden="true" />
          Appearance
        </h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Customize theme, accent color, density, and text size. Stored locally in this browser.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-3">
          {THEMES.map((item) => {
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={(event) => setTheme(item.id, event)}
                className={cn(
                  "group flex min-w-0 flex-col gap-2 rounded-[14px] border p-2.5 text-start transition-colors sm:gap-2.5 sm:p-3",
                  active
                    ? "border-brand-500 bg-brand-500/[0.08]"
                    : "border-[var(--surface-line)] bg-[var(--surface-card)] hover:border-[var(--surface-line-strong)] hover:bg-[var(--surface-card-2)]",
                )}
              >
                <span
                  aria-hidden="true"
                  className="flex h-9 w-full overflow-hidden rounded-lg border border-black/15 p-1 sm:h-12 sm:p-1.5"
                  style={{ backgroundColor: item.swatches[0] }}
                >
                  <span
                    className="flex h-full w-full items-center justify-between rounded-[5px] px-2 sm:rounded-[6px] sm:px-2.5"
                    style={{ backgroundColor: item.swatches[1] }}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-2 rounded-full sm:size-2.5"
                        style={{ backgroundColor: item.swatches[2] }}
                      />
                      <span
                        className="h-1.5 w-7 rounded-full opacity-45 sm:w-10"
                        style={{ backgroundColor: item.mode === "dark" ? "#f1f5f9" : "#1e293b" }}
                      />
                    </span>
                    <span
                      className="h-3.5 w-5 rounded-[3px] sm:h-4 sm:w-7 sm:rounded-[4px]"
                      style={{ backgroundColor: item.swatches[2] }}
                    />
                  </span>
                </span>
                <span className="flex items-start justify-between gap-1.5 sm:gap-2">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 text-[12.5px] font-medium text-[var(--text-ink)] sm:gap-1.5 sm:text-[13px]">
                      <span className="truncate">{item.label}</span>
                      <span className="hidden text-[11px] font-normal text-[var(--text-muted)] sm:inline">
                        · {item.mode === "dark" ? "Dark" : "Light"}
                      </span>
                    </span>
                    <span className="mt-0.5 hidden truncate text-[12px] text-[var(--text-muted)] sm:block">
                      {item.description}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[var(--text-muted)] sm:hidden">
                      {item.mode === "dark" ? "Dark" : "Light"}
                    </span>
                  </span>
                  {active ? (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-brand-500 sm:size-4" aria-hidden="true" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-col gap-4 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[13px] font-medium text-[var(--text-ink)]">Accent color</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                {theme === "dark" || theme === "light"
                  ? "Updates buttons, active tabs, and highlights across Obsidian & Daylight."
                  : `${getThemeMeta(theme).label} uses its own curated accent. Switch to Obsidian or Daylight to customize.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Accent color">
              {ACCENT_OPTIONS.map((option) => {
                const active = settings.accentColor === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => update({ accentColor: option.value })}
                    aria-pressed={active}
                    aria-label={option.label}
                    title={option.label}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-lg border px-2.5 text-[12px] font-medium transition-colors sm:h-8",
                      active
                        ? "border-brand-500/60 bg-brand-500/[0.08] text-[var(--text-ink)]"
                        : "border-[var(--surface-line)] bg-[var(--surface-card-2)]/60 text-[var(--text-muted)] hover:border-[var(--surface-line-strong)] hover:text-[var(--text-ink)]",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="size-3 rounded-full"
                      style={{ backgroundColor: option.swatch }}
                    />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 border-t border-[var(--surface-line)] pt-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[13px] font-medium text-[var(--text-ink)]">Layout density</p>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  Choose roomier cards or tighter spacing.
                </p>
              </div>
              <Segmented
                label="Layout density"
                size="sm"
                className="sm:w-auto sm:shrink-0"
                value={settings.density}
                onChange={(value) => update({ density: value as UiDensity })}
                options={[
                  { value: "comfortable", label: "Comfortable" },
                  { value: "compact", label: "Compact" },
                ]}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[13px] font-medium text-[var(--text-ink)]">Text size</p>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  Adjust reading scale across pages and docs.
                </p>
              </div>
              <Segmented
                label="Text size"
                size="sm"
                className="sm:w-auto sm:shrink-0"
                value={settings.fontScale}
                onChange={(value) => update({ fontScale: value as FontScale })}
                options={[
                  { value: "small", label: "Small" },
                  { value: "default", label: "Default" },
                  { value: "large", label: "Large" },
                ]}
              />
            </div>
          </div>
        </div>

        <div className="mt-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
          <p className="text-[13px] font-medium text-[var(--text-ink)]">
            {messages.settings.languageTitle}
          </p>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            {messages.settings.languageDesc}
          </p>
          <LanguageSwitcher variant="settings" className="mt-3" />
        </div>
      </section>

      {/* Account & Workspace Sync */}
      {!embedded ? (
        <section>
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">
            Google Account &amp; Workspace Sync
          </h2>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            One sign-in powers Google Drive, Gmail, Calendar, Docs export, and saved AI Chat &amp; Image cloud sync.
          </p>

          <div className="mt-3 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4 sm:p-5">
            {authReady && user ? (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <GoogleProfileAvatar
                    user={user}
                    size="lg"
                    status={workspaceConnected ? "connected" : "paused"}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-[var(--text-ink)]">
                      {user.displayName ?? "Google Account"}
                    </p>
                    <p className="truncate text-[12.5px] text-[var(--text-muted)]">
                      {user.email ?? "Signed in"}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
                      <CheckCircle2
                        className={cn(
                          "size-3.5 shrink-0",
                          workspaceConnected ? "text-emerald-500" : "text-amber-400",
                        )}
                        aria-hidden="true"
                      />
                      <span>
                        {workspaceConnected
                          ? "Drive, Gmail, Calendar & cloud sync active"
                          : "Cloud sync active — refresh once for Workspace tools"}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {needsWorkspaceReconnect ? (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={signingIn}
                      onClick={() => void signIn()}
                    >
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                      Sync Workspace
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={signingIn}
                    onClick={() => void signIn({ forceAccountPicker: true })}
                  >
                    Switch account
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void logOut()}>
                    <LogOut className="size-3.5" aria-hidden="true" />
                    Sign out
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-[var(--text-ink)]">
                    Not signed in
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                    Local tools and browser-saved data work without an account. Sign in once to sync across devices and connect Workspace.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  loading={signingIn}
                  onClick={() => void signIn()}
                  className="shrink-0"
                >
                  <LogIn className="size-3.5" aria-hidden="true" />
                  Sign in with Google
                </Button>
              </div>
            )}

            {authReady && user ? (
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-[var(--surface-line)] pt-3 text-[12px] text-[var(--text-muted)]">
                <span>Drive: {connectedServices.drive ? "Active" : "Standby"}</span>
                <span>Gmail: {connectedServices.gmail ? "Active" : "Standby"}</span>
                <span>Calendar: {connectedServices.calendar ? "Active" : "Standby"}</span>
                <span>Docs: {connectedServices.docs ? "Active" : "Standby"}</span>
                <span>Cloud sync: {connectedServices.cloudSync ? "Active" : "Off"}</span>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* AI Chat Defaults */}
      <section id="settings-chat" className="scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-ink)]">
              <MessageSquareText className="size-4 text-brand-500" aria-hidden="true" />
              AI Chat defaults
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Controls how new conversations start, send behavior, and default instructions.
            </p>
          </div>
          <Link
            href="/tools/ai/chat"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-500 hover:underline"
          >
            Open AI Chat
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-3 flex flex-col gap-4 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[13px] font-medium text-[var(--text-ink)]">Default output mode</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Choose whether new chats start in structured Docs mode or conversational Chat mode.
              </p>
            </div>
            <Segmented
              label="Default AI Chat output mode"
              size="sm"
              value={settings.defaultChatStyle}
              onChange={(value) =>
                update({ defaultChatStyle: value === "chat" ? "chat" : "docs" })
              }
              options={[
                { value: "docs", label: "Docs" },
                { value: "chat", label: "Chat" },
              ]}
            />
          </div>

          <div className="border-t border-[var(--surface-line)] pt-3">
            <SettingsRow
              id="setting-chat-enter-send"
              title="Send message on Enter"
              description="When off, pressing Enter inserts a new line and Ctrl/Cmd + Enter sends your message."
              checked={settings.chatEnterToSend}
              onChange={(value) => update({ chatEnterToSend: value })}
              icon={<CornerDownLeft className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
            />
            <SettingsRow
              id="setting-auto-open-docs-pane"
              title="Auto-open live document pane on desktop"
              description="When a Docs-mode reply finishes on wide screens, open the side-by-side preview and editor automatically."
              checked={settings.autoOpenDocsPane}
              onChange={(value) => update({ autoOpenDocsPane: value })}
              icon={<FileText className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
            />
            <SettingsRow
              id="setting-cloud-sync-chats"
              title="Sync chat threads to your Google account"
              description="When off, saved conversations stay strictly in this browser's local storage."
              checked={settings.cloudSyncChatThreads}
              onChange={(value) => update({ cloudSyncChatThreads: value })}
              icon={<Cloud className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
            />
          </div>

          <div className="border-t border-[var(--surface-line)] pt-4">
            <div className="flex flex-col gap-2">
              <label
                htmlFor="setting-chat-temperature"
                className="flex items-baseline justify-between gap-3 text-[13px] font-medium text-[var(--text-ink)]"
              >
                <span>Default creativity (temperature)</span>
                <span className="font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
                  {settings.defaultChatTemperature.toFixed(1)}
                </span>
              </label>
              <input
                id="setting-chat-temperature"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={settings.defaultChatTemperature}
                onChange={(event) =>
                  update({ defaultChatTemperature: Number(event.target.value) })
                }
                className="w-full accent-brand-500"
              />
              <p className="text-[12px] text-[var(--text-muted)]">
                Lower values (0.0–0.4) stay focused and factual; higher values (0.8–2.0) explore more creative replies.
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--surface-line)] pt-4">
            <Field
              label="Default tone & custom instructions"
              hint={`${formatNumber(settings.defaultChatPersona.length)} / ${formatNumber(MAX_CHAT_PERSONA_CHARS)} characters · prefilled automatically in fresh AI Chat sessions`}
            >
              {({ id, describedBy }) => (
                <Textarea
                  id={id}
                  aria-describedby={describedBy}
                  rows={3}
                  maxLength={MAX_CHAT_PERSONA_CHARS}
                  placeholder="Example: Be concise, skip filler, prefer bullet points, and highlight risks or next actions."
                  value={settings.defaultChatPersona}
                  onChange={(event) => update({ defaultChatPersona: event.target.value })}
                />
              )}
            </Field>
          </div>
        </div>
      </section>

      {/* AI Image Generator Defaults */}
      <section id="settings-image" className="scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-ink)]">
              <ImageIcon className="size-4 text-brand-500" aria-hidden="true" />
              AI Image defaults
            </h2>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Pre-selected canvas, style, quality, and gallery saving preferences for AI Image tools.
            </p>
          </div>
          <Link
            href="/tools/ai/image-generator"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-500 hover:underline"
          >
            Open Image Generator
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-3 flex flex-col gap-4 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Default aspect ratio">
              {({ id }) => (
                <Select
                  id={id}
                  value={settings.defaultImageSize}
                  onChange={(event) =>
                    update({ defaultImageSize: event.target.value as AiSize })
                  }
                >
                  {SIZE_CHOICES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field label="Default image type">
              {({ id }) => (
                <Select
                  id={id}
                  value={settings.defaultImageType}
                  onChange={(event) =>
                    update({ defaultImageType: event.target.value as AiImageType })
                  }
                >
                  {IMAGE_TYPE_CHOICES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field label="Default visual style">
              {({ id }) => (
                <Select
                  id={id}
                  value={settings.defaultImageStyle}
                  onChange={(event) =>
                    update({ defaultImageStyle: event.target.value as AiImageStyle })
                  }
                >
                  {STYLE_CHOICES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <div className="grid gap-4 border-t border-[var(--surface-line)] pt-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[13px] font-medium text-[var(--text-ink)]">Default detail level</p>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  Applied to new generations.
                </p>
              </div>
              <Segmented
                label="Default image detail"
                size="sm"
                value={settings.defaultImageDetail}
                onChange={(value) =>
                  update({ defaultImageDetail: value === "standard" ? "standard" : "high" })
                }
                options={DETAIL_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[13px]">
                <label htmlFor="setting-image-creativity" className="font-medium text-[var(--text-ink)]">
                  Default creativity
                </label>
                <span className="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
                  {Math.round(settings.defaultImageCreativity * 100)}%
                </span>
              </div>
              <input
                id="setting-image-creativity"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.defaultImageCreativity}
                onChange={(event) =>
                  update({ defaultImageCreativity: Number(event.target.value) })
                }
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-[var(--surface-line)] accent-[var(--color-brand-500)]"
              />
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>Literal</span>
                <span>Expressive</span>
              </div>
            </div>
          </div>

          <div className="border-t border-[var(--surface-line)] pt-3">
            <SettingsRow
              id="setting-auto-save-images"
              title="Auto-save generated images to gallery"
              description="Stores a compact thumbnail and remix recipe locally (and in the cloud when signed in) after each generation."
              checked={settings.autoSaveImages}
              onChange={(value) => update({ autoSaveImages: value })}
            />
          </div>
        </div>
      </section>

      {/* Privacy, Notifications & Interface */}
      <section id="settings-interface" className="scroll-mt-24">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">
          Interface, notifications &amp; privacy
        </h2>
        <div className="mt-3 grid gap-1 rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-4">
          <SettingsRow
            id="setting-floating-assistant"
            title="Show corner AI assistant button"
            description="Toggle the floating Ask AI quick-launcher button visible across pages (Ctrl/Cmd + J shortcut stays available when shown)."
            checked={settings.showFloatingAssistant}
            onChange={(value) => update({ showFloatingAssistant: value })}
            icon={<Sparkles className="size-3.5 text-brand-500" aria-hidden="true" />}
          />
          <SettingsRow
            id="setting-reduce-motion"
            title="Reduce motion"
            description="Minimise transitions, sweeps, and card lifts immediately across every page."
            checked={settings.reduceMotion}
            onChange={(value) => update({ reduceMotion: value })}
            icon={<Monitor className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
          />
          <SettingsRow
            id="setting-processing-toasts"
            title="Processing notifications"
            description="Show toasts when a job finishes, a file compresses, or a download is ready."
            checked={settings.processingNotifications}
            onChange={(value) => update({ processingNotifications: value })}
            icon={<Bell className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
          />
          <SettingsRow
            id="setting-product-toasts"
            title="Product updates"
            description="Occasional toasts when new tools ship. There is no mailing list."
            checked={settings.productNotifications}
            onChange={(value) => update({ productNotifications: value })}
          />
          <SettingsRow
            id="setting-analytics"
            title="Send anonymous usage counters"
            description="Off by default. Sends only anonymous tool open counts if configured — never files, prompts, or identifiers."
            checked={settings.usageAnalytics}
            onChange={(value) => update({ usageAnalytics: value })}
            icon={<Shield className="size-3.5 text-[var(--text-muted)]" aria-hidden="true" />}
          />
        </div>

        {hasNonDefaultPrefs ? (
          <div className="mt-3 flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                reset();
                toast.success("Preferences reset", "All app settings restored to defaults.");
              }}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset all preferences
            </Button>
          </div>
        ) : null}
      </section>

      {/* Keyboard Shortcuts */}
      <section id="settings-shortcuts" className="scroll-mt-24">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-ink)]">
          <Keyboard className="size-4 text-brand-500" aria-hidden="true" />
          Keyboard shortcuts
        </h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Built-in shortcuts for navigating tools and working inside AI Chat.
        </p>

        <div className="mt-3 divide-y divide-[var(--surface-line)] rounded-[14px] border border-[var(--surface-line)] bg-[var(--surface-card)]">
          {KEYBOARD_SHORTCUTS.map((shortcut) => (
            <div
              key={shortcut.description}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <span className="text-[13px] text-[var(--text-ink)]">{shortcut.description}</span>
              <span className="flex items-center gap-1">
                {shortcut.keys.map((key) => (
                  <kbd
                    key={key}
                    className="inline-flex min-w-[26px] items-center justify-center rounded-md border border-[var(--surface-line)] bg-[var(--surface-card-2)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-ink)]"
                  >
                    {key}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Data & Storage */}
      <section
        id="settings-data"
        className="scroll-mt-24 rounded-[14px] border border-brand-500/25 bg-brand-500/[0.04] p-5"
      >
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Your data &amp; storage</h2>
        <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-[var(--text-muted)]">
          Local counts in this browser:{" "}
          <span className="font-medium text-[var(--text-ink)] tabular-nums">
            {formatNumber(favoriteCount)}
          </span>{" "}
          {favoriteCount === 1 ? "favourite" : "favourites"},{" "}
          <span className="font-medium text-[var(--text-ink)] tabular-nums">
            {formatNumber(savedThreadCount)}
          </span>{" "}
          chat {savedThreadCount === 1 ? "thread" : "threads"},{" "}
          <span className="font-medium text-[var(--text-ink)] tabular-nums">
            {formatNumber(savedImageCount)}
          </span>{" "}
          saved {savedImageCount === 1 ? "image" : "images"}, and{" "}
          <span className="font-medium text-[var(--text-ink)] tabular-nums">
            {formatNumber(historyCount)}
          </span>{" "}
          history {historyCount === 1 ? "entry" : "entries"}.
        </p>

        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => void handleImportBackup(event)}
        />

        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              downloadBackupJson(settings);
              toast.success("Backup downloaded", "Saved preferences, favourites, history, and local threads.");
            }}
          >
            <Download className="size-4" aria-hidden="true" />
            Export backup
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => importInputRef.current?.click()}
          >
            <Upload className="size-4" aria-hidden="true" />
            Import backup
          </Button>
          {savedThreadCount > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirmClearChats(true)}>
              Clear local chats
            </Button>
          ) : null}
          {savedImageCount > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirmClearImages(true)}>
              Clear local images
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_CACHES" });
              toast.success("Offline cache cleared");
            }}
          >
            Clear offline cache
          </Button>
          <Button variant="danger" size="sm" onClick={() => setConfirmWipe(true)}>
            <Trash2 className="size-4" aria-hidden="true" />
            Delete all local data
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmClearChats}
        onClose={() => setConfirmClearChats(false)}
        onConfirm={() => {
          saveLocalChatThreads([]);
          setSavedThreadCount(0);
          setConfirmClearChats(false);
          toast.info("Local chat threads cleared");
        }}
        title="Clear local chat threads?"
        message="This removes saved AI Chat threads from this browser only. Cloud-synced threads remain in your Google account."
        confirmLabel="Clear local chats"
        destructive
      />

      <ConfirmDialog
        open={confirmClearImages}
        onClose={() => setConfirmClearImages(false)}
        onConfirm={() => {
          clearLocalAiImages();
          setSavedImageCount(0);
          setConfirmClearImages(false);
          toast.info("Local image gallery cleared");
        }}
        title="Clear local image gallery?"
        message="This removes saved AI image thumbnails from this browser only. Cloud-synced images remain in your Google account."
        confirmLabel="Clear local images"
        destructive
      />

      <ConfirmDialog
        open={confirmWipe}
        onClose={() => setConfirmWipe(false)}
        onConfirm={() => {
          clearAll();
          saveLocalChatThreads([]);
          clearLocalAiImages();
          refreshCounts();
          setConfirmWipe(false);
          toast.info("Local data deleted", "Favourites, recents, history, chats, and local images are gone.");
        }}
        title="Delete all local data?"
        message="This permanently removes your favourites, recently used list, processing history, usage counters, local chat threads, and saved image gallery from this browser. It cannot be undone."
        confirmLabel="Delete everything"
        destructive
      />
    </div>
  );
}
