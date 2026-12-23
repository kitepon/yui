import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildLocaleHead,
  DEFAULT_LOCALE,
  isLocale,
  LOCALES,
  LOCALE_IDS,
  localizedPath,
  parseLocaleFromPathname,
} from "./locales.ts";

const EXPECTED_43 = [
  "ja", "en", "zh-Hans", "zh-Hant", "ko", "es", "es-419", "fr", "fr-CA", "de",
  "it", "pt-BR", "pt-PT", "nl", "ru", "uk", "pl", "tr", "vi", "th", "id", "ms",
  "hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "ca", "cs", "da", "el",
  "fi", "hr", "hu", "nb", "ro", "sk", "sl", "sv",
];

const ARROW_RE = /[→←↗↘↖↙↑↓]/;
const JP_KANA_KANJI_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const ALLOWED_SAME_AS_EN = new Set(["appName"]);

function loadCatalog(id: string): Record<string, string> {
  const url = new URL(`./messages/${id}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Record<string, string>;
}

test("43-locale registry matches BellTeam exact 43 LTR locale list", () => {
  assert.equal(LOCALES.length, 43);
  assert.deepEqual([...LOCALE_IDS], EXPECTED_43);
  assert.equal(DEFAULT_LOCALE, "ja");
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("ar"), false);
  assert.equal(isLocale("invalid"), false);
});

test("all 43 locale catalogs pass completeness, untranslated leak, regional distinction, and brand lint checks", () => {
  const ja = loadCatalog("ja");
  const en = loadCatalog("en");
  const expectedKeys = Object.keys(ja).sort();
  assert.deepEqual(Object.keys(en).sort(), expectedKeys);

  const loaded = new Map<string, Record<string, string>>();
  for (const id of LOCALE_IDS) {
    const cat = loadCatalog(id);
    loaded.set(id, cat);
    const keys = Object.keys(cat).sort();
    assert.deepEqual(keys, expectedKeys, `locale ${id} key parity`);
    for (const k of expectedKeys) {
      const val = cat[k];
      assert.equal(typeof val, "string", `${id}.${k} must be string`);
      assert.ok(val.trim().length > 0, `${id}.${k} must not be empty`);
      assert.equal(ARROW_RE.test(val), false, `${id}.${k} must not contain arrow glyphs: ${val}`);
      if (id !== "ja" && id !== "zh-Hans" && id !== "zh-Hant") {
        assert.equal(JP_KANA_KANJI_RE.test(val), false, `${id}.${k} leaked Japanese characters: ${val}`);
      }
      if (id !== "ja" && id !== "en" && !ALLOWED_SAME_AS_EN.has(k)) {
        assert.notEqual(val, en[k], `${id}.${k} appears untranslated (identical to en)`);
      }
    }
  }

  for (const [a, b] of [
    ["es", "es-419"],
    ["fr", "fr-CA"],
    ["pt-BR", "pt-PT"],
    ["zh-Hans", "zh-Hant"],
  ] as const) {
    const ca = loaded.get(a)!;
    const cb = loaded.get(b)!;
    const diffs = expectedKeys.filter((k) => ca[k] !== cb[k]);
    assert.ok(diffs.length >= 2, `regional variants ${a} and ${b} must be genuinely distinct`);
  }
});

test("localizedPath, parseLocaleFromPathname, and buildLocaleHead emit exact 43 hreflang + x-default", () => {
  assert.equal(localizedPath("ja", "/login"), "/login");
  assert.equal(localizedPath("en", "/login"), "/en/login");
  assert.equal(localizedPath("en", "/"), "/en/");
  assert.deepEqual(parseLocaleFromPathname("/login"), { locale: "ja", basePath: "/login" });
  assert.deepEqual(parseLocaleFromPathname("/ta/login"), { locale: "ta", basePath: "/login" });
  assert.deepEqual(parseLocaleFromPathname("/zh-Hans/terms"), { locale: "zh-Hans", basePath: "/terms" });

  const head = buildLocaleHead("de", "/login", "T", "D", "https://yuihome.kitepon.dev");
  const canonical = head.links.find((l) => l.rel === "canonical");
  assert.equal(canonical?.href, "https://yuihome.kitepon.dev/de/login");
  const alternates = head.links.filter((l) => l.rel === "alternate");
  assert.equal(alternates.length, 44, "43 locales + x-default");
  const xdef = alternates.find((l) => "hrefLang" in l && l.hrefLang === "x-default");
  assert.equal(xdef?.href, "https://yuihome.kitepon.dev/login");
});
