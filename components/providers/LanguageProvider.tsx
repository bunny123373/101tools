"use client";

import * as React from "react";
import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_STORAGE_KEY,
  getLocaleMeta,
  isLocale,
  resolveBrowserLocale,
  type Locale,
  type LocaleMeta,
} from "@/lib/i18n/config";
import { MESSAGES, formatMessage, type Messages } from "@/lib/i18n/messages";

interface LanguageContextValue {
  locale: Locale;
  meta: LocaleMeta;
  dir: "ltr" | "rtl";
  messages: Messages;
  setLocale: (next: Locale) => void;
  fmt: (template: string, vars?: Record<string, string | number>) => string;
  /** False until client reads localStorage/navigator.language. */
  mounted: boolean;
}

const LanguageContext = React.createContext<LanguageContextValue | null>(null);

function applyLocaleToDocument(locale: Locale) {
  const meta = getLocaleMeta(locale);
  const root = document.documentElement;
  root.lang = meta.htmlLang;
  root.dir = meta.dir;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Always start in default locale on SSR and first client pass to prevent hydration mismatches.
  const [locale, setLocaleState] = React.useState<Locale>(DEFAULT_LOCALE);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    let initial: Locale = DEFAULT_LOCALE;
    try {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(stored)) {
        initial = stored;
      } else {
        const navLangs =
          navigator.languages && navigator.languages.length > 0
            ? navigator.languages
            : navigator.language
              ? [navigator.language]
              : [];
        initial = resolveBrowserLocale(navLangs);
      }
    } catch {
      initial = DEFAULT_LOCALE;
    }

    setLocaleState(initial);
    applyLocaleToDocument(initial);
    setMounted(true);
  }, []);

  const setLocale = React.useCallback((next: Locale) => {
    setLocaleState(next);
    applyLocaleToDocument(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Private mode: language still applies for this session.
    }
  }, []);

  const meta = React.useMemo(() => getLocaleMeta(locale), [locale]);
  const messages = MESSAGES[locale] ?? MESSAGES[DEFAULT_LOCALE];

  const value = React.useMemo<LanguageContextValue>(
    () => ({
      locale,
      meta,
      dir: meta.dir,
      messages,
      setLocale,
      fmt: formatMessage,
      mounted,
    }),
    [locale, meta, messages, setLocale, mounted],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const context = React.useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used inside <LanguageProvider>");
  }
  return context;
}

const LOCALE_CODES_JSON = JSON.stringify(LOCALES.map((l) => l.code));
const RTL_CODES_JSON = JSON.stringify(LOCALES.filter((l) => l.dir === "rtl").map((l) => l.code));

/**
 * Sets <html lang> and <html dir> before first paint so Arabic (RTL) users
 * never see a layout flip on load.
 */
export const LANGUAGE_INIT_SCRIPT = `
(function(){try{
  var valid=${LOCALE_CODES_JSON};
  var rtl=${RTL_CODES_JSON};
  var s=localStorage.getItem('${LOCALE_STORAGE_KEY}');
  var chosen='';
  if(s&&valid.indexOf(s)!==-1){chosen=s;}
  else if(navigator){
    var langs=(navigator.languages&&navigator.languages.length)?navigator.languages:(navigator.language?[navigator.language]:[]);
    for(var i=0;i<langs.length;i++){
      var c=String(langs[i]||'').toLowerCase();
      if(valid.indexOf(c)!==-1){chosen=c;break;}
      var b=c.split('-')[0];
      if(valid.indexOf(b)!==-1){chosen=b;break;}
    }
  }
  if(!chosen){chosen='${DEFAULT_LOCALE}';}
  document.documentElement.lang=(chosen==='zh'?'zh-CN':chosen);
  document.documentElement.dir=(rtl.indexOf(chosen)!==-1?'rtl':'ltr');
}catch(e){document.documentElement.lang='en';document.documentElement.dir='ltr';}})();
`;
