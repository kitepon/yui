import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { LOCALE_IDS, resolveAppLocale } from "./locales.ts";

const APP_MESSAGES_DIR = new URL("../../../i18n/app-messages/", import.meta.url);
const ARROW_RE = /[→←↗↘↖↙↑↓]/;
const JP_KANA_KANJI_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const PLACEHOLDER_RE = /\{[a-zA-Z0-9_]+\}/g;

// Short brand/cognate keys that are legitimately identical to English in some languages.
const ALLOWED_SAME_AS_EN = new Set([
  "app.displayName",
  "app.brandHeader",
  "app.title",
  "app.version",
  "common.auto",
  "common.name",
  "common.stop",
  "common.on",
  "common.off",
  "tabs.home",
  "home.pageTitle",
  "home.lanDirect",
  "device.modeFan",
  "device.kindBot",
  "device.kindSensor",
  "device.kindRemote",
  "auto.title",
  "auto.triggerSensor",
  "auto.sceneSummary",
  "analysis.range24h",
  "analysis.parameters",
  "analysis.yMin",
  "analysis.yMax",
  "settings.daikin",
  "settings.daikinLan",
  "settings.odelic",
  "settings.odelicBridge",
  "settings.lanDirectCount",
  "settings.token",
  "settings.secret",
  "settings.cloud",
  "settings.dataSection",
  "settings.sync",
  "start.support",
]);

function loadAppCatalog(id: string): Record<string, string> {
  const url = new URL(`./${id}.json`, APP_MESSAGES_DIR);
  return JSON.parse(readFileSync(url, "utf8")) as Record<string, string>;
}

function placeholders(value: string): string[] {
  return [...new Set(value.match(PLACEHOLDER_RE) ?? [])].sort();
}

test("i18n/app-messages contains exact 43 LTR locale JSON files", () => {
  const files = readdirSync(APP_MESSAGES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();
  assert.deepEqual(files, [...LOCALE_IDS].sort());
});

test("all 43 app UI catalogs pass completeness, placeholder parity, leak, regional, and arrow checks", () => {
  const ja = loadAppCatalog("ja");
  const en = loadAppCatalog("en");
  const expectedKeys = Object.keys(ja).sort();
  assert.ok(expectedKeys.length >= 300, `expected >= 300 app UI keys, got ${expectedKeys.length}`);
  assert.deepEqual(Object.keys(en).sort(), expectedKeys);

  const loaded = new Map<string, Record<string, string>>();
  for (const id of LOCALE_IDS) {
    const cat = loadAppCatalog(id);
    loaded.set(id, cat);
    assert.deepEqual(Object.keys(cat).sort(), expectedKeys, `locale ${id} key parity`);

    let sameAsEnLong = 0;
    for (const k of expectedKeys) {
      const val = cat[k];
      assert.equal(typeof val, "string", `${id}.${k} must be string`);
      assert.ok(val.trim().length > 0, `${id}.${k} must not be empty`);
      assert.equal(ARROW_RE.test(val), false, `${id}.${k} must not contain arrow glyphs: ${val}`);
      assert.deepEqual(
        placeholders(val),
        placeholders(en[k]),
        `${id}.${k} placeholder mismatch: got "${val}", expected placeholders from "${en[k]}"`,
      );
      if (id !== "ja" && id !== "zh-Hans" && id !== "zh-Hant") {
        assert.equal(JP_KANA_KANJI_RE.test(val), false, `${id}.${k} leaked Japanese characters: ${val}`);
      }
      if (id !== "ja" && id !== "en" && !ALLOWED_SAME_AS_EN.has(k) && val === en[k]) {
        const stripped = en[k].replace(PLACEHOLDER_RE, "").replace(/[\s·–—:,./()-]+/g, "");
        // Multi-word strings with real English letters must never remain untranslated English.
        if (stripped.length >= 6 && en[k].includes(" ")) {
          assert.fail(`${id}.${k} appears untranslated English: ${val}`);
        }
        if (stripped.length > 0) {
          sameAsEnLong++;
        }
      }
    }
    assert.ok(
      sameAsEnLong <= 15,
      `${id} has too many single-word values identical to English (${sameAsEnLong})`,
    );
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
    assert.ok(
      diffs.length >= 15,
      `regional variants ${a} and ${b} must be genuinely distinct (only ${diffs.length} diffs)`,
    );
  }
});

test("resolveAppLocale maps BCP-47 tags deterministically to BellTeam 43 LTR locales", () => {
  assert.equal(resolveAppLocale(["ja-JP"]), "ja");
  assert.equal(resolveAppLocale(["en-GB"]), "en");
  assert.equal(resolveAppLocale(["zh-TW"]), "zh-Hant");
  assert.equal(resolveAppLocale(["zh-HK"]), "zh-Hant");
  assert.equal(resolveAppLocale(["zh-CN"]), "zh-Hans");
  assert.equal(resolveAppLocale(["pt-PT"]), "pt-PT");
  assert.equal(resolveAppLocale(["pt-BR"]), "pt-BR");
  assert.equal(resolveAppLocale(["pt"]), "pt-BR");
  assert.equal(resolveAppLocale(["fr-CA"]), "fr-CA");
  assert.equal(resolveAppLocale(["fr-FR"]), "fr");
  assert.equal(resolveAppLocale(["es-MX"]), "es-419");
  assert.equal(resolveAppLocale(["es-ES"]), "es");
  assert.equal(resolveAppLocale(["no-NO"]), "nb");
  assert.equal(resolveAppLocale(["de-AT"]), "de");
  assert.equal(resolveAppLocale(["ar-SA"]), "en");
});
