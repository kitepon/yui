import type { LocaleId } from "./locales.ts";
import { DEFAULT_LOCALE, isLocale, resolveAppLocale } from "./locales.ts";

export { resolveAppLocale };

// Eagerly bundle all 43 app UI catalogs via Vite glob import when running in the Web app.
const catalogModules = import.meta.glob<Record<string, string>>(
  "../../../i18n/app-messages/*.json",
  { eager: true, import: "default" },
);

const CATALOGS = new Map<LocaleId, Record<string, string>>();
for (const [path, mod] of Object.entries(catalogModules)) {
  const match = path.match(/\/([^/]+)\.json$/);
  if (match && isLocale(match[1])) {
    CATALOGS.set(match[1], mod);
  }
}

export function getAppCatalog(locale: LocaleId): Record<string, string> {
  return CATALOGS.get(locale) ?? CATALOGS.get("en") ?? CATALOGS.get(DEFAULT_LOCALE) ?? {};
}

export function tApp(
  locale: LocaleId,
  key: string,
  params?: Record<string, string | number>,
): string {
  const cat = getAppCatalog(locale);
  let text = cat[key] ?? CATALOGS.get("en")?.[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
