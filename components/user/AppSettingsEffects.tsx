"use client";

import * as React from "react";
import { useAppSettings } from "@/lib/user/settings";

/**
 * Applies global document-level preferences stored in Balu Tools Settings
 * (`reduceMotion`, `accentColor`, `density`, and `fontScale`) so changes take
 * effect immediately across every route without requiring a reload.
 */
export function AppSettingsEffects() {
  const { settings, hydrated } = useAppSettings();

  React.useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;

    if (settings.reduceMotion) {
      root.dataset.reduceMotion = "true";
    } else {
      delete root.dataset.reduceMotion;
    }

    if (settings.accentColor && settings.accentColor !== "red") {
      root.dataset.accent = settings.accentColor;
    } else {
      delete root.dataset.accent;
    }

    if (settings.density === "compact") {
      root.dataset.density = "compact";
    } else {
      delete root.dataset.density;
    }

    if (settings.fontScale && settings.fontScale !== "default") {
      root.dataset.fontScale = settings.fontScale;
    } else {
      delete root.dataset.fontScale;
    }
  }, [
    hydrated,
    settings.accentColor,
    settings.density,
    settings.fontScale,
    settings.reduceMotion,
  ]);

  return null;
}
