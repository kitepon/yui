import m_ja from "./ja.json";
import m_en from "./en.json";
import m_zh_Hans from "./zh-Hans.json";
import m_zh_Hant from "./zh-Hant.json";
import m_ko from "./ko.json";
import m_es from "./es.json";
import m_es_419 from "./es-419.json";
import m_fr from "./fr.json";
import m_fr_CA from "./fr-CA.json";
import m_de from "./de.json";
import m_it from "./it.json";
import m_pt_BR from "./pt-BR.json";
import m_pt_PT from "./pt-PT.json";
import m_nl from "./nl.json";
import m_ru from "./ru.json";
import m_uk from "./uk.json";
import m_pl from "./pl.json";
import m_tr from "./tr.json";
import m_vi from "./vi.json";
import m_th from "./th.json";
import m_id from "./id.json";
import m_ms from "./ms.json";
import m_hi from "./hi.json";
import m_bn from "./bn.json";
import m_ta from "./ta.json";
import m_te from "./te.json";
import m_mr from "./mr.json";
import m_gu from "./gu.json";
import m_kn from "./kn.json";
import m_ml from "./ml.json";
import m_pa from "./pa.json";
import m_ca from "./ca.json";
import m_cs from "./cs.json";
import m_da from "./da.json";
import m_el from "./el.json";
import m_fi from "./fi.json";
import m_hr from "./hr.json";
import m_hu from "./hu.json";
import m_nb from "./nb.json";
import m_ro from "./ro.json";
import m_sk from "./sk.json";
import m_sl from "./sl.json";
import m_sv from "./sv.json";
import type { LocaleId } from "../locales";
import ja from "./ja.json";

export type Messages = typeof ja;

const MESSAGES: Record<LocaleId, Messages> = {
  "ja": m_ja,
  "en": m_en,
  "zh-Hans": m_zh_Hans,
  "zh-Hant": m_zh_Hant,
  "ko": m_ko,
  "es": m_es,
  "es-419": m_es_419,
  "fr": m_fr,
  "fr-CA": m_fr_CA,
  "de": m_de,
  "it": m_it,
  "pt-BR": m_pt_BR,
  "pt-PT": m_pt_PT,
  "nl": m_nl,
  "ru": m_ru,
  "uk": m_uk,
  "pl": m_pl,
  "tr": m_tr,
  "vi": m_vi,
  "th": m_th,
  "id": m_id,
  "ms": m_ms,
  "hi": m_hi,
  "bn": m_bn,
  "ta": m_ta,
  "te": m_te,
  "mr": m_mr,
  "gu": m_gu,
  "kn": m_kn,
  "ml": m_ml,
  "pa": m_pa,
  "ca": m_ca,
  "cs": m_cs,
  "da": m_da,
  "el": m_el,
  "fi": m_fi,
  "hr": m_hr,
  "hu": m_hu,
  "nb": m_nb,
  "ro": m_ro,
  "sk": m_sk,
  "sl": m_sl,
  "sv": m_sv,
};

export function getMessages(locale: LocaleId): Messages {
  return MESSAGES[locale] ?? ja;
}
