import assert from "node:assert/strict";
import { test } from "node:test";
import { ANNUAL_YEN_LABEL, BILLING, HOSTED_PRICE_COPY, MONTHLY_YEN_LABEL } from "./billing-plan.ts";

test("hostedの入る前の案内はストア課金・自動更新の正本どおり", () => {
  assert.equal(MONTHLY_YEN_LABEL, "100円");
  assert.equal(ANNUAL_YEN_LABEL, "1,000円");
  assert.equal(BILLING.trialDays, 30);
  assert.equal(
    HOSTED_PRICE_COPY,
    "月額100円または年額1,000円（税込・自動更新）。App Store（iPhone・iPad・Mac）または Google Play（Android）のアプリ内でお申し込みください（無料体験の有無と条件は各ストアの購入画面に表示されます）。",
  );
});
