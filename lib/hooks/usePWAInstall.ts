"use client";

import * as React from "react";

/** Chromium's BeforeInstallPromptEvent, not yet included in TypeScript lib.dom. */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

declare global {
  interface Window {
    __baluDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export type InstallPlatform = "ios" | "android" | "desktop";

interface PwaStoreSnapshot {
  hasDeferredPrompt: boolean;
  platform: InstallPlatform;
  isStandalone: boolean;
  installed: boolean;
  isInIframe: boolean;
}

const SERVER_SNAPSHOT: PwaStoreSnapshot = {
  hasDeferredPrompt: false,
  platform: "desktop",
  isStandalone: false,
  installed: false,
  isInIframe: false,
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
let listenersAttached = false;
let cachedSnapshot: PwaStoreSnapshot | null = null;
const subscribers = new Set<() => void>();

function detectPlatform(): InstallPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    return "ios";
  }
  if (/Android/i.test(ua)) {
    return "android";
  }
  return "desktop";
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    nav.standalone === true
  );
}

function detectIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function recomputeSnapshot(): PwaStoreSnapshot {
  const next: PwaStoreSnapshot = {
    hasDeferredPrompt: deferredPrompt !== null,
    platform: detectPlatform(),
    isStandalone: detectStandalone(),
    installed: installedFlag,
    isInIframe: detectIframe(),
  };
  if (
    cachedSnapshot &&
    cachedSnapshot.hasDeferredPrompt === next.hasDeferredPrompt &&
    cachedSnapshot.platform === next.platform &&
    cachedSnapshot.isStandalone === next.isStandalone &&
    cachedSnapshot.installed === next.installed &&
    cachedSnapshot.isInIframe === next.isInIframe
  ) {
    return cachedSnapshot;
  }
  cachedSnapshot = next;
  return next;
}

function notify() {
  recomputeSnapshot();
  for (const listener of subscribers) {
    listener();
  }
}

function attachGlobalListeners() {
  if (listenersAttached || typeof window === "undefined") return;
  listenersAttached = true;

  // Pick up any beforeinstallprompt captured by the beforeInteractive inline script.
  if (window.__baluDeferredInstallPrompt && !deferredPrompt) {
    deferredPrompt = window.__baluDeferredInstallPrompt;
    window.__baluDeferredInstallPrompt = null;
  }

  const onBeforeInstallPrompt = (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    window.__baluDeferredInstallPrompt = null;
    notify();
  };

  const onAppInstalled = () => {
    deferredPrompt = null;
    window.__baluDeferredInstallPrompt = null;
    installedFlag = true;
    notify();
    window.dispatchEvent(new Event("balutools:pwa-installed"));
  };

  const displayQueries = [
    window.matchMedia("(display-mode: standalone)"),
    window.matchMedia("(display-mode: minimal-ui)"),
    window.matchMedia("(display-mode: window-controls-overlay)"),
  ];
  const onDisplayModeChange = () => {
    notify();
  };

  window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
  window.addEventListener("appinstalled", onAppInstalled);
  for (const mq of displayQueries) {
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onDisplayModeChange);
    }
  }
}

function subscribe(listener: () => void): () => void {
  attachGlobalListeners();
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function getClientSnapshot(): PwaStoreSnapshot {
  return recomputeSnapshot();
}

function getServerSnapshot(): PwaStoreSnapshot {
  return SERVER_SNAPSHOT;
}

export interface UsePWAInstallResult {
  /** True whenever the app can show an install CTA (not already standalone or installed). */
  canShowInstall: boolean;
  /** True when Chromium's native one-tap install prompt is ready to trigger. */
  isChromiumInstallable: boolean;
  /** True on iPhone/iPad when running in a browser tab rather than standalone. */
  isIOS: boolean;
  /** Detected platform category (`ios` | `android` | `desktop`). */
  platform: InstallPlatform;
  /** True when running inside an embedded preview iframe where native install prompts are blocked. */
  isInIframe: boolean;
  /** True when launched from the Home Screen / installed app shell. */
  isStandalone: boolean;
  /** True after an install completes during this session. */
  installed: boolean;
  /** True while the Chromium prompt dialog is awaiting user choice. */
  installing: boolean;
  /** Controls the guided install instruction modal (iOS Safari or manual browser install). */
  showInstallGuide: boolean;
  setShowInstallGuide: React.Dispatch<React.SetStateAction<boolean>>;
  /** Triggers the native Chromium install prompt when available, or opens the guided install modal. */
  promptInstall: () => Promise<"accepted" | "dismissed" | "guide" | "unavailable">;
}

export function usePWAInstall(): UsePWAInstallResult {
  const snapshot = React.useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const [installing, setInstalling] = React.useState(false);
  const [showInstallGuide, setShowInstallGuide] = React.useState(false);

  const canShowInstall = !snapshot.isStandalone && !snapshot.installed;

  const promptInstall = React.useCallback(async () => {
    if (snapshot.isStandalone || snapshot.installed) {
      return "unavailable" as const;
    }

    if (deferredPrompt) {
      setInstalling(true);
      const activePrompt = deferredPrompt;
      try {
        await activePrompt.prompt();
        const choice = await activePrompt.userChoice;
        deferredPrompt = null;
        window.__baluDeferredInstallPrompt = null;
        if (choice.outcome === "accepted") {
          installedFlag = true;
          notify();
          return "accepted" as const;
        }
        notify();
        return "dismissed" as const;
      } catch {
        deferredPrompt = null;
        window.__baluDeferredInstallPrompt = null;
        notify();
        setShowInstallGuide(true);
        return "guide" as const;
      } finally {
        setInstalling(false);
      }
    }

    setShowInstallGuide(true);
    return "guide" as const;
  }, [snapshot.isStandalone, snapshot.installed]);

  return {
    canShowInstall,
    isChromiumInstallable: snapshot.hasDeferredPrompt && canShowInstall,
    isIOS: snapshot.platform === "ios",
    platform: snapshot.platform,
    isInIframe: snapshot.isInIframe,
    isStandalone: snapshot.isStandalone,
    installed: snapshot.installed,
    installing,
    showInstallGuide,
    setShowInstallGuide,
    promptInstall,
  };
}
