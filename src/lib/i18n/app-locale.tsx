import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  DEFAULT_LOCALE,
  isLocale,
  parseLocaleFromPathname,
  resolveAppLocale,
  type LocaleId,
} from "./locales";
import { tApp } from "./app-i18n";

const STORAGE_KEY = "yui-locale";

const SCRIPT_FONT_FAMILY: Partial<Record<LocaleId, string>> = {
  "zh-Hans": "Noto+Sans+SC:wght@400;500;600",
  "zh-Hant": "Noto+Sans+TC:wght@400;500;600",
  ko: "Noto+Sans+KR:wght@400;500;600",
  th: "Noto+Sans+Thai:wght@400;500;600",
  hi: "Noto+Sans+Devanagari:wght@400;500;600",
  mr: "Noto+Sans+Devanagari:wght@400;500;600",
  bn: "Noto+Sans+Bengali:wght@400;500;600",
  ta: "Noto+Sans+Tamil:wght@400;500;600",
  te: "Noto+Sans+Telugu:wght@400;500;600",
  gu: "Noto+Sans+Gujarati:wght@400;500;600",
  kn: "Noto+Sans+Kannada:wght@400;500;600",
  ml: "Noto+Sans+Malayalam:wght@400;500;600",
  pa: "Noto+Sans+Gurmukhi:wght@400;500;600",
};

type AppLocaleContextValue = {
  locale: LocaleId;
  setLocale: (next: LocaleId) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
};

const AppLocaleContext = createContext<AppLocaleContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  t: (key, params) => tApp(DEFAULT_LOCALE, key, params),
});

function detectClientLocale(pathname: string): LocaleId {
  const fromPath = parseLocaleFromPathname(pathname).locale;
  if (fromPath !== DEFAULT_LOCALE) return fromPath;
  if (typeof window === "undefined") return DEFAULT_LOCALE;

  const queryLang = new URLSearchParams(window.location.search).get("lang");
  if (queryLang && isLocale(queryLang)) {
    try {
      window.localStorage.setItem(STORAGE_KEY, queryLang);
    } catch {
      // ignore storage failure
    }
    return queryLang;
  }

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored && isLocale(stored)) return stored;
  } catch {
    // ignore storage failure
  }

  const navTags = navigator.languages?.length ? navigator.languages : [navigator.language || DEFAULT_LOCALE];
  return resolveAppLocale(navTags, DEFAULT_LOCALE);
}

export function persistAppLocale(locale: LocaleId) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // ignore storage failure
  }
}

export function AppLocaleProvider({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pathLocale = parseLocaleFromPathname(pathname).locale;
  const [locale, setLocaleState] = useState<LocaleId>(pathLocale);

  useEffect(() => {
    setLocaleState(detectClientLocale(pathname));
  }, [pathname]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = locale;
    document.documentElement.dir = "ltr";
    const family = SCRIPT_FONT_FAMILY[locale];
    if (!family) return;
    const href = `https://fonts.googleapis.com/css2?family=${family}&display=swap`;
    if (document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }, [locale]);

  const setLocale = useCallback((next: LocaleId) => {
    persistAppLocale(next);
    setLocaleState(next);
  }, []);

  const value = useMemo<AppLocaleContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, params) => tApp(locale, key, params),
    }),
    [locale, setLocale],
  );

  return <AppLocaleContext.Provider value={value}>{children}</AppLocaleContext.Provider>;
}

export function useAppLocale() {
  return useContext(AppLocaleContext);
}
