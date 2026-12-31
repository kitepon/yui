import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LOCALE_IDS } from "./i18n/locales.ts";
import { ANNUAL_YEN_LABEL, BILLING, fillPrice, HOSTED_PRICE_COPY, MONTHLY_YEN_LABEL } from "./billing-plan.ts";

test("hostedの入る前の案内はストア課金・自動更新の正本どおり", () => {
  assert.equal(MONTHLY_YEN_LABEL, "100円");
  assert.equal(ANNUAL_YEN_LABEL, "1,000円");
  assert.equal(BILLING.trialDays, 30);
  assert.equal(
    HOSTED_PRICE_COPY,
    "月額100円または年額1,000円（税込・自動更新）。App Store（iPhone・iPad・Mac）または Google Play（Android）のアプリ内でお申し込みください（無料体験の有無と条件は各ストアの購入画面に表示されます）。",
  );
});

test("43言語の料金案内は金額を手書きせず、BILLING の金額だけを出す", () => {
  for (const id of LOCALE_IDS) {
    const { priceCopy } = JSON.parse(readFileSync(new URL(`./i18n/messages/${id}.json`, import.meta.url), "utf8")) as { priceCopy: string };
    assert.equal(/\d/.test(priceCopy), false, `${id}: figures come from BILLING`);
    assert.deepEqual(fillPrice(priceCopy).match(/\d+/g), ["100", "1000"], id);
    if (id === "ja") assert.equal(fillPrice(priceCopy), HOSTED_PRICE_COPY.replace("1,000", "1000"));
  }
});
