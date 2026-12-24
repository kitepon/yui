import m_ja from "../../../i18n/app-messages/ja.json" with { type: "json" };
import m_en from "../../../i18n/app-messages/en.json" with { type: "json" };
import m_zh_Hans from "../../../i18n/app-messages/zh-Hans.json" with { type: "json" };
import m_zh_Hant from "../../../i18n/app-messages/zh-Hant.json" with { type: "json" };
import m_ko from "../../../i18n/app-messages/ko.json" with { type: "json" };
import m_es from "../../../i18n/app-messages/es.json" with { type: "json" };
import m_es_419 from "../../../i18n/app-messages/es-419.json" with { type: "json" };
import m_fr from "../../../i18n/app-messages/fr.json" with { type: "json" };
import m_fr_CA from "../../../i18n/app-messages/fr-CA.json" with { type: "json" };
import m_de from "../../../i18n/app-messages/de.json" with { type: "json" };
import m_it from "../../../i18n/app-messages/it.json" with { type: "json" };
import m_pt_BR from "../../../i18n/app-messages/pt-BR.json" with { type: "json" };
import m_pt_PT from "../../../i18n/app-messages/pt-PT.json" with { type: "json" };
import m_nl from "../../../i18n/app-messages/nl.json" with { type: "json" };
import m_ru from "../../../i18n/app-messages/ru.json" with { type: "json" };
import m_uk from "../../../i18n/app-messages/uk.json" with { type: "json" };
import m_pl from "../../../i18n/app-messages/pl.json" with { type: "json" };
import m_tr from "../../../i18n/app-messages/tr.json" with { type: "json" };
import m_vi from "../../../i18n/app-messages/vi.json" with { type: "json" };
import m_th from "../../../i18n/app-messages/th.json" with { type: "json" };
import m_id from "../../../i18n/app-messages/id.json" with { type: "json" };
import m_ms from "../../../i18n/app-messages/ms.json" with { type: "json" };
import m_hi from "../../../i18n/app-messages/hi.json" with { type: "json" };
import m_bn from "../../../i18n/app-messages/bn.json" with { type: "json" };
import m_ta from "../../../i18n/app-messages/ta.json" with { type: "json" };
import m_te from "../../../i18n/app-messages/te.json" with { type: "json" };
import m_mr from "../../../i18n/app-messages/mr.json" with { type: "json" };
import m_gu from "../../../i18n/app-messages/gu.json" with { type: "json" };
import m_kn from "../../../i18n/app-messages/kn.json" with { type: "json" };
import m_ml from "../../../i18n/app-messages/ml.json" with { type: "json" };
import m_pa from "../../../i18n/app-messages/pa.json" with { type: "json" };
import m_ca from "../../../i18n/app-messages/ca.json" with { type: "json" };
import m_cs from "../../../i18n/app-messages/cs.json" with { type: "json" };
import m_da from "../../../i18n/app-messages/da.json" with { type: "json" };
import m_el from "../../../i18n/app-messages/el.json" with { type: "json" };
import m_fi from "../../../i18n/app-messages/fi.json" with { type: "json" };
import m_hr from "../../../i18n/app-messages/hr.json" with { type: "json" };
import m_hu from "../../../i18n/app-messages/hu.json" with { type: "json" };
import m_nb from "../../../i18n/app-messages/nb.json" with { type: "json" };
import m_ro from "../../../i18n/app-messages/ro.json" with { type: "json" };
import m_sk from "../../../i18n/app-messages/sk.json" with { type: "json" };
import m_sl from "../../../i18n/app-messages/sl.json" with { type: "json" };
import m_sv from "../../../i18n/app-messages/sv.json" with { type: "json" };
import type { LocaleId } from "./locales.ts";
import { DEFAULT_LOCALE, resolveAppLocale } from "./locales.ts";

export { resolveAppLocale };

const CATALOGS: Record<LocaleId, Record<string, string>> = {
  ja: m_ja,
  en: m_en,
  "zh-Hans": m_zh_Hans,
  "zh-Hant": m_zh_Hant,
  ko: m_ko,
  es: m_es,
  "es-419": m_es_419,
  fr: m_fr,
  "fr-CA": m_fr_CA,
  de: m_de,
  it: m_it,
  "pt-BR": m_pt_BR,
  "pt-PT": m_pt_PT,
  nl: m_nl,
  ru: m_ru,
  uk: m_uk,
  pl: m_pl,
  tr: m_tr,
  vi: m_vi,
  th: m_th,
  id: m_id,
  ms: m_ms,
  hi: m_hi,
  bn: m_bn,
  ta: m_ta,
  te: m_te,
  mr: m_mr,
  gu: m_gu,
  kn: m_kn,
  ml: m_ml,
  pa: m_pa,
  ca: m_ca,
  cs: m_cs,
  da: m_da,
  el: m_el,
  fi: m_fi,
  hr: m_hr,
  hu: m_hu,
  nb: m_nb,
  ro: m_ro,
  sk: m_sk,
  sl: m_sl,
  sv: m_sv,
};

export function getAppCatalog(locale: LocaleId): Record<string, string> {
  return CATALOGS[locale] ?? CATALOGS.en ?? CATALOGS[DEFAULT_LOCALE];
}

export function tApp(
  locale: LocaleId,
  key: string,
  params?: Record<string, string | number>,
): string {
  const cat = getAppCatalog(locale);
  let text = cat[key] ?? CATALOGS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
