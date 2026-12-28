"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import {
  LIGHT_THEME_IDS,
  THEME_IDS,
  getThemeMode,
  isValidTheme,
  type Theme,
  type ThemeMode,
} from "@/lib/themes";

export type { Theme, ThemeMode };

export type ThemeOrigin =
  | { x: number; y: number }
  | Pick<React.MouseEvent<HTMLElement>, "clientX" | "clientY" | "currentTarget">
  | undefined;

interface ThemeContextValue {
  theme: Theme;
  /** Effective base polarity (`"dark"` or `"light"`). */
  resolvedTheme: ThemeMode;
  setTheme: (theme: Theme, origin?: ThemeOrigin) => void;
  toggle: (origin?: ThemeOrigin) => void;
  /** False until the client has read localStorage — use to avoid mismatches. */
  mounted: boolean;
}

const STORAGE_KEY = "balu:theme:v1";
const LAST_DARK_KEY = "balu:theme:last-dark:v1";
const LAST_LIGHT_KEY = "balu:theme:last-light:v1";
const TRANSITION_MS = 460;
const FALLBACK_FADE_MS = 320;
const ThemeContext = React.createContext<ThemeContextValue | null>(null);

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (update: () => void) => ViewTransitionLike;
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  if (document.documentElement.dataset.reduceMotion === "true") return true;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function resolveOrigin(origin?: ThemeOrigin): { x: number; y: number } {
  const fallback = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  if (!origin) return fallback;
  if ("x" in origin && "y" in origin) {
    return { x: origin.x, y: origin.y };
  }
  if (origin.currentTarget) {
    const rect = origin.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
  }
  if (origin.clientX || origin.clientY) {
    return { x: origin.clientX, y: origin.clientY };
  }
  return fallback;
}

/**
 * Obsidian dark is the product default. All 12 presets are persisted locally.
 *
 * The initial paint is handled by `THEME_INIT_SCRIPT` in the root layout,
 * which sets both `data-theme` and `data-theme-mode` on <html> before React
 * hydrates to avoid flashing the wrong surface polarity.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<Theme>("dark");
  const [mounted, setMounted] = React.useState(false);
  const fadeTimerRef = React.useRef<number | null>(null);
  const currentThemeRef = React.useRef<Theme>("dark");

  React.useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const initial: Theme = isValidTheme(stored)
      ? stored
      : window.matchMedia?.("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark";
    currentThemeRef.current = initial;
    document.documentElement.dataset.theme = initial;
    document.documentElement.dataset.themeMode = getThemeMode(initial);
    setThemeState(initial);
    setMounted(true);

    return () => {
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
      }
    };
  }, []);

  const applyTheme = React.useCallback((next: Theme) => {
    const mode = getThemeMode(next);
    currentThemeRef.current = next;
    document.documentElement.dataset.theme = next;
    document.documentElement.dataset.themeMode = mode;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.localStorage.setItem(mode === "dark" ? LAST_DARK_KEY : LAST_LIGHT_KEY, next);
    } catch {
      // Private mode: the theme still applies for this session.
    }
    setThemeState(next);
  }, []);

  const setTheme = React.useCallback(
    (next: Theme, origin?: ThemeOrigin) => {
      if (next === currentThemeRef.current) return;

      const root = document.documentElement;
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }

      if (prefersReducedMotion()) {
        delete root.dataset.themeTransitioning;
        applyTheme(next);
        return;
      }

      const doc = document as DocumentWithViewTransition;
      if (typeof doc.startViewTransition === "function") {
        const { x, y } = resolveOrigin(origin);
        const endRadius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y),
        );

        root.dataset.themeTransitioning = "vt";
        const transition = doc.startViewTransition(() => {
          flushSync(() => {
            applyTheme(next);
          });
        });

        transition.ready
          .then(() => {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: TRANSITION_MS,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                pseudoElement: "::view-transition-new(root)",
              },
            );
          })
          .catch(() => {
            // View transition aborted (e.g. rapid toggles or hidden tab).
          });

        transition.finished
          .catch(() => {})
          .finally(() => {
            if (root.dataset.themeTransitioning === "vt") {
              delete root.dataset.themeTransitioning;
            }
          });
        return;
      }

      root.dataset.themeTransitioning = "fade";
      void root.offsetWidth;
      applyTheme(next);
      fadeTimerRef.current = window.setTimeout(() => {
        if (root.dataset.themeTransitioning === "fade") {
          delete root.dataset.themeTransitioning;
        }
        fadeTimerRef.current = null;
      }, FALLBACK_FADE_MS);
    },
    [applyTheme],
  );

  const toggle = React.useCallback(
    (origin?: ThemeOrigin) => {
      const currentMode = getThemeMode(currentThemeRef.current);
      if (currentMode === "dark") {
        const storedLight = (() => {
          try {
            return window.localStorage.getItem(LAST_LIGHT_KEY);
          } catch {
            return null;
          }
        })();
        const nextLight: Theme =
          isValidTheme(storedLight) && getThemeMode(storedLight) === "light"
            ? storedLight
            : "light";
        setTheme(nextLight, origin);
      } else {
        const storedDark = (() => {
          try {
            return window.localStorage.getItem(LAST_DARK_KEY);
          } catch {
            return null;
          }
        })();
        const nextDark: Theme =
          isValidTheme(storedDark) && getThemeMode(storedDark) === "dark" ? storedDark : "dark";
        setTheme(nextDark, origin);
      }
    },
    [setTheme],
  );

  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.themeMode = getThemeMode(theme);
  }, [theme]);

  const resolvedTheme = React.useMemo<ThemeMode>(() => getThemeMode(theme), [theme]);

  const value = React.useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme, toggle, mounted }),
    [theme, resolvedTheme, setTheme, toggle, mounted],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = React.useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used inside <ThemeProvider>");
  }
  return context;
}

/**
 * Runs before first paint. Kept as a string so it can be inlined in <head>
 * without becoming a blocking request.
 */
export const THEME_INIT_SCRIPT = `
(function(){try{
  var allowed=${JSON.stringify(THEME_IDS)};
  var lights=${JSON.stringify(LIGHT_THEME_IDS)};
  var s=localStorage.getItem('${STORAGE_KEY}');
  var t=(s&&allowed.indexOf(s)!==-1)?s:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
  document.documentElement.dataset.theme=t;
  document.documentElement.dataset.themeMode=lights.indexOf(t)!==-1?'light':'dark';
}catch(e){document.documentElement.dataset.theme='dark';document.documentElement.dataset.themeMode='dark';}})();
`;
