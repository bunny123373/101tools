/**
 * Single source of truth for app color themes.
 *
 * Each theme defines its CSS token block in `app/globals.css` under
 * `[data-theme="<id>"]` and declares whether its base polarity is `"dark"` or
 * `"light"` so native controls, scrollbars, toasts, and icon visibility stay
 * in sync automatically via `[data-theme-mode="<mode>"]`.
 */

export type ThemeMode = "dark" | "light";

export type Theme =
  | "dark"
  | "light"
  | "gemini"
  | "claude"
  | "claude-light"
  | "chatgpt"
  | "cursor"
  | "opencode"
  | "linear"
  | "perplexity"
  | "nord"
  | "tokyo-night";

export type ThemeGroup = "core" | "ai" | "editor";

export interface ThemeMeta {
  id: Theme;
  label: string;
  description: string;
  mode: ThemeMode;
  group: ThemeGroup;
  /** Preview swatches: [canvas, card, accent]. */
  swatches: readonly [string, string, string];
}

export const THEMES: readonly ThemeMeta[] = [
  {
    id: "dark",
    label: "Obsidian",
    description: "Pure black with red accent",
    mode: "dark",
    group: "core",
    swatches: ["#050505", "#121212", "#ff3b30"],
  },
  {
    id: "light",
    label: "Daylight",
    description: "Crisp neutral light mode",
    mode: "light",
    group: "core",
    swatches: ["#f7f7f8", "#ffffff", "#ff3b30"],
  },
  {
    id: "gemini",
    label: "Gemini",
    description: "Midnight indigo & starlight blue",
    mode: "dark",
    group: "ai",
    swatches: ["#0b1020", "#131b33", "#4c8df6"],
  },
  {
    id: "claude",
    label: "Claude",
    description: "Warm charcoal & terracotta",
    mode: "dark",
    group: "ai",
    swatches: ["#1c1915", "#26221c", "#c96442"],
  },
  {
    id: "claude-light",
    label: "Claude Paper",
    description: "Warm alabaster & clay",
    mode: "light",
    group: "ai",
    swatches: ["#faf6f0", "#ffffff", "#b85636"],
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    description: "Neutral graphite & emerald teal",
    mode: "dark",
    group: "ai",
    swatches: ["#212121", "#2f2f2f", "#10a37f"],
  },
  {
    id: "perplexity",
    label: "Perplexity",
    description: "Deep slate & crisp cyan",
    mode: "dark",
    group: "ai",
    swatches: ["#101618", "#182226", "#1fa3b5"],
  },
  {
    id: "cursor",
    label: "Cursor",
    description: "Sleek IDE slate & cool cobalt",
    mode: "dark",
    group: "editor",
    swatches: ["#141417", "#1d1d22", "#5582ff"],
  },
  {
    id: "opencode",
    label: "OpenCode",
    description: "Terminal carbon & warm amber",
    mode: "dark",
    group: "editor",
    swatches: ["#0c0d10", "#171920", "#df804c"],
  },
  {
    id: "linear",
    label: "Linear",
    description: "Refined obsidian & violet indigo",
    mode: "dark",
    group: "editor",
    swatches: ["#0d0f14", "#161a24", "#5e6ad2"],
  },
  {
    id: "nord",
    label: "Nord",
    description: "Arctic slate & frost blue",
    mode: "dark",
    group: "editor",
    swatches: ["#242933", "#2e3440", "#5e81ac"],
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    description: "Deep twilight & periwinkle",
    mode: "dark",
    group: "editor",
    swatches: ["#16161e", "#1f2335", "#6585e8"],
  },
] as const;

export const THEME_IDS: readonly Theme[] = THEMES.map((t) => t.id);

export const LIGHT_THEME_IDS: readonly Theme[] = THEMES.filter((t) => t.mode === "light").map(
  (t) => t.id,
);

const THEME_MAP = new Map<string, ThemeMeta>(THEMES.map((t) => [t.id, t]));

export function isValidTheme(value: unknown): value is Theme {
  return typeof value === "string" && THEME_MAP.has(value);
}

export function getThemeMeta(theme: Theme): ThemeMeta {
  return THEME_MAP.get(theme) ?? THEMES[0];
}

export function getThemeMode(theme: Theme): ThemeMode {
  return getThemeMeta(theme).mode;
}
