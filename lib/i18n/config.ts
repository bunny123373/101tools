export type Locale =
  | "en"
  | "hi"
  | "te"
  | "ta"
  | "es"
  | "fr"
  | "de"
  | "pt"
  | "ar"
  | "zh"
  | "ja";

export interface LocaleMeta {
  code: Locale;
  label: string;
  nativeLabel: string;
  dir: "ltr" | "rtl";
  htmlLang: string;
  regionHint: string;
}

export const LOCALE_STORAGE_KEY = "balu:lang:v1";
export const DEFAULT_LOCALE: Locale = "en";

export const LOCALES: readonly LocaleMeta[] = [
  { code: "en", label: "English", nativeLabel: "English", dir: "ltr", htmlLang: "en", regionHint: "Global" },
  { code: "hi", label: "Hindi", nativeLabel: "हिन्दी", dir: "ltr", htmlLang: "hi", regionHint: "India" },
  { code: "te", label: "Telugu", nativeLabel: "తెలుగు", dir: "ltr", htmlLang: "te", regionHint: "India" },
  { code: "ta", label: "Tamil", nativeLabel: "தமிழ்", dir: "ltr", htmlLang: "ta", regionHint: "India" },
  { code: "es", label: "Spanish", nativeLabel: "Español", dir: "ltr", htmlLang: "es", regionHint: "España / LatAm" },
  { code: "fr", label: "French", nativeLabel: "Français", dir: "ltr", htmlLang: "fr", regionHint: "France" },
  { code: "de", label: "German", nativeLabel: "Deutsch", dir: "ltr", htmlLang: "de", regionHint: "Deutschland" },
  { code: "pt", label: "Portuguese", nativeLabel: "Português", dir: "ltr", htmlLang: "pt", regionHint: "Brasil / PT" },
  { code: "ar", label: "Arabic", nativeLabel: "العربية", dir: "rtl", htmlLang: "ar", regionHint: "RTL" },
  { code: "zh", label: "Chinese", nativeLabel: "简体中文", dir: "ltr", htmlLang: "zh-CN", regionHint: "简体" },
  { code: "ja", label: "Japanese", nativeLabel: "日本語", dir: "ltr", htmlLang: "ja", regionHint: "日本" },
] as const;

const LOCALE_MAP: Readonly<Record<Locale, LocaleMeta>> = Object.fromEntries(
  LOCALES.map((item) => [item.code, item]),
) as Record<Locale, LocaleMeta>;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && value in LOCALE_MAP;
}

export function getLocaleMeta(locale: Locale): LocaleMeta {
  return LOCALE_MAP[locale] ?? LOCALE_MAP[DEFAULT_LOCALE];
}

export function resolveBrowserLocale(languages?: readonly string[]): Locale {
  if (!languages || languages.length === 0) return DEFAULT_LOCALE;
  for (const raw of languages) {
    const normalized = raw.toLowerCase();
    if (isLocale(normalized)) return normalized;
    const base = normalized.split("-")[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
