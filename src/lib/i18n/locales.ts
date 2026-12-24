export type LocaleMeta = {
  readonly id: LocaleId;
  readonly englishName: string;
  readonly nativeName: string;
  readonly ogLocale: string;
};

/** Exact 43 LTR locales mandated across kitepon public web surfaces (BellTeam canonical list). */
export const LOCALES = [
  { id: "ja", englishName: "Japanese", nativeName: "日本語", ogLocale: "ja_JP" },
  { id: "en", englishName: "English", nativeName: "English", ogLocale: "en_US" },
  { id: "zh-Hans", englishName: "Chinese (Simplified)", nativeName: "简体中文", ogLocale: "zh_CN" },
  { id: "zh-Hant", englishName: "Chinese (Traditional)", nativeName: "繁體中文", ogLocale: "zh_TW" },
  { id: "ko", englishName: "Korean", nativeName: "한국어", ogLocale: "ko_KR" },
  { id: "es", englishName: "Spanish (Spain)", nativeName: "Español (España)", ogLocale: "es_ES" },
  { id: "es-419", englishName: "Spanish (Latin America)", nativeName: "Español (Latinoamérica)", ogLocale: "es_419" },
  { id: "fr", englishName: "French (France)", nativeName: "Français (France)", ogLocale: "fr_FR" },
  { id: "fr-CA", englishName: "French (Canada)", nativeName: "Français (Canada)", ogLocale: "fr_CA" },
  { id: "de", englishName: "German", nativeName: "Deutsch", ogLocale: "de_DE" },
  { id: "it", englishName: "Italian", nativeName: "Italiano", ogLocale: "it_IT" },
  { id: "pt-BR", englishName: "Portuguese (Brazil)", nativeName: "Português (Brasil)", ogLocale: "pt_BR" },
  { id: "pt-PT", englishName: "Portuguese (Portugal)", nativeName: "Português (Portugal)", ogLocale: "pt_PT" },
  { id: "nl", englishName: "Dutch", nativeName: "Nederlands", ogLocale: "nl_NL" },
  { id: "ru", englishName: "Russian", nativeName: "Русский", ogLocale: "ru_RU" },
  { id: "uk", englishName: "Ukrainian", nativeName: "Українська", ogLocale: "uk_UA" },
  { id: "pl", englishName: "Polish", nativeName: "Polski", ogLocale: "pl_PL" },
  { id: "tr", englishName: "Turkish", nativeName: "Türkçe", ogLocale: "tr_TR" },
  { id: "vi", englishName: "Vietnamese", nativeName: "Tiếng Việt", ogLocale: "vi_VN" },
  { id: "th", englishName: "Thai", nativeName: "ไทย", ogLocale: "th_TH" },
  { id: "id", englishName: "Indonesian", nativeName: "Bahasa Indonesia", ogLocale: "id_ID" },
  { id: "ms", englishName: "Malay", nativeName: "Bahasa Melayu", ogLocale: "ms_MY" },
  { id: "hi", englishName: "Hindi", nativeName: "हिन्दी", ogLocale: "hi_IN" },
  { id: "bn", englishName: "Bengali", nativeName: "বাংলা", ogLocale: "bn_BD" },
  { id: "ta", englishName: "Tamil", nativeName: "தமிழ்", ogLocale: "ta_IN" },
  { id: "te", englishName: "Telugu", nativeName: "తెలుగు", ogLocale: "te_IN" },
  { id: "mr", englishName: "Marathi", nativeName: "मराठी", ogLocale: "mr_IN" },
  { id: "gu", englishName: "Gujarati", nativeName: "ગુજરાતી", ogLocale: "gu_IN" },
  { id: "kn", englishName: "Kannada", nativeName: "ಕನ್ನಡ", ogLocale: "kn_IN" },
  { id: "ml", englishName: "Malayalam", nativeName: "മലയാളം", ogLocale: "ml_IN" },
  { id: "pa", englishName: "Punjabi", nativeName: "ਪੰਜਾਬੀ", ogLocale: "pa_IN" },
  { id: "ca", englishName: "Catalan", nativeName: "Català", ogLocale: "ca_ES" },
  { id: "cs", englishName: "Czech", nativeName: "Čeština", ogLocale: "cs_CZ" },
  { id: "da", englishName: "Danish", nativeName: "Dansk", ogLocale: "da_DK" },
  { id: "el", englishName: "Greek", nativeName: "Ελληνικά", ogLocale: "el_GR" },
  { id: "fi", englishName: "Finnish", nativeName: "Suomi", ogLocale: "fi_FI" },
  { id: "hr", englishName: "Croatian", nativeName: "Hrvatski", ogLocale: "hr_HR" },
  { id: "hu", englishName: "Hungarian", nativeName: "Magyar", ogLocale: "hu_HU" },
  { id: "nb", englishName: "Norwegian Bokmål", nativeName: "Norsk bokmål", ogLocale: "nb_NO" },
  { id: "ro", englishName: "Romanian", nativeName: "Română", ogLocale: "ro_RO" },
  { id: "sk", englishName: "Slovak", nativeName: "Slovenčina", ogLocale: "sk_SK" },
  { id: "sl", englishName: "Slovenian", nativeName: "Slovenščina", ogLocale: "sl_SI" },
  { id: "sv", englishName: "Swedish", nativeName: "Svenska", ogLocale: "sv_SE" },
] as const;

export type LocaleId = (typeof LOCALES)[number]["id"];
export const DEFAULT_LOCALE: LocaleId = "ja";
export const LOCALE_IDS: readonly LocaleId[] = LOCALES.map((l) => l.id);

const LOCALE_MAP = new Map<string, LocaleMeta>(LOCALES.map((l) => [l.id, l]));

export function isLocale(value: string): value is LocaleId {
  return LOCALE_MAP.has(value);
}

export function getLocaleMeta(locale: LocaleId): LocaleMeta {
  return LOCALE_MAP.get(locale) ?? LOCALES[0];
}

const LATAM_ES_REGIONS = new Set([
  "419", "MX", "AR", "CO", "CL", "PE", "VE", "EC", "GT", "CU",
  "BO", "DO", "HN", "PY", "SV", "NI", "CR", "PA", "UY", "PR", "US",
]);

/**
 * Deterministic BCP-47 -> BellTeam 43-LTR-locale resolver per docs/i18n-app-contract.md.
 */
export function resolveAppLocale(
  preferredTags: readonly string[],
  fallback: LocaleId = "en",
): LocaleId {
  for (const raw of preferredTags) {
    const tag = raw.trim().replace(/_/g, "-");
    if (!tag) continue;
    if (isLocale(tag)) return tag;

    const parts = tag.split("-");
    const lang = parts[0]?.toLowerCase() ?? "";
    const sub1 = parts[1] ?? "";
    const sub1Upper = sub1.toUpperCase();
    const sub2Upper = (parts[2] ?? "").toUpperCase();

    if (lang === "zh") {
      if (
        sub1.toLowerCase() === "hant" ||
        sub1Upper === "TW" ||
        sub1Upper === "HK" ||
        sub1Upper === "MO" ||
        sub2Upper === "TW" ||
        sub2Upper === "HK" ||
        sub2Upper === "MO"
      ) {
        return "zh-Hant";
      }
      return "zh-Hans";
    }
    if (lang === "pt") {
      return sub1Upper === "PT" || sub2Upper === "PT" ? "pt-PT" : "pt-BR";
    }
    if (lang === "fr") {
      return sub1Upper === "CA" || sub2Upper === "CA" ? "fr-CA" : "fr";
    }
    if (lang === "es") {
      if (sub1Upper === "ES" || sub2Upper === "ES") return "es";
      if (LATAM_ES_REGIONS.has(sub1Upper) || LATAM_ES_REGIONS.has(sub2Upper)) return "es-419";
      return "es";
    }
    if (lang === "no" || lang === "nb") return "nb";
    if (isLocale(lang)) return lang;
  }
  return fallback;
}

export function parseLocaleFromPathname(pathname: string): { locale: LocaleId; basePath: string } {
  const clean = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const parts = clean.split("/");
  const first = parts[1] ?? "";
  if (first && first !== DEFAULT_LOCALE && isLocale(first)) {
    const rest = `/${parts.slice(2).join("/")}`;
    const normalized = rest === "/" ? "/" : rest.replace(/\/+$/, "");
    return { locale: first, basePath: normalized || "/" };
  }
  const normalized = clean === "/" ? "/" : clean.replace(/\/+$/, "");
  return { locale: DEFAULT_LOCALE, basePath: normalized || "/" };
}

export function localizedPath(locale: LocaleId, basePath: string): string {
  const normalized = basePath.startsWith("/") ? basePath : `/${basePath}`;
  if (locale === DEFAULT_LOCALE) return normalized;
  if (normalized === "/") return `/${locale}/`;
  return `/${locale}${normalized}`;
}

export const PUBLIC_LOCALIZED_PATHS = [
  "/",
  "/login",
  "/terms",
  "/privacy",
  "/support",
  "/delete-account",
] as const;

export function buildLocaleHead(
  locale: LocaleId,
  basePath: string,
  title: string,
  description: string,
  publicUrl?: string,
) {
  const meta = getLocaleMeta(locale);
  const path = localizedPath(locale, basePath);
  const canonical = publicUrl ? `${publicUrl}${path}` : undefined;
  const defaultUrl = publicUrl ? `${publicUrl}${localizedPath(DEFAULT_LOCALE, basePath)}` : undefined;

  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:locale", content: meta.ogLocale },
      ...(canonical ? [{ property: "og:url", content: canonical }] : []),
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
    links: [
      ...(canonical ? [{ rel: "canonical", href: canonical }] : []),
      ...(publicUrl
        ? [
            ...LOCALES.map((l) => ({
              rel: "alternate",
              hrefLang: l.id,
              href: `${publicUrl}${localizedPath(l.id, basePath)}`,
            })),
            ...(defaultUrl ? [{ rel: "alternate", hrefLang: "x-default", href: defaultUrl }] : []),
          ]
        : []),
    ],
  };
}
