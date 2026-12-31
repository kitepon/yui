/**
 * 料金の正本。画面・案内はここから引く。
 * 公式hosted版の契約は App Store / Google Play のアプリ内定期購読のみで提供する。
 */
export const BILLING = {
  monthlyYen: 100,
  annualYen: 1000,
  trialDays: 30,
} as const;

/** 旧テスト互換（セルフホスト版テスト用）。 */
export function firstCharge(plan: "monthly" | "annual", trialEligible: boolean, nowMs: number) {
  const yen = plan === "monthly" ? BILLING.monthlyYen : BILLING.annualYen;
  return { yen, at: nowMs + (trialEligible ? BILLING.trialDays * 86_400_000 : 0) };
}

export const MONTHLY_YEN_LABEL = `${BILLING.monthlyYen.toLocaleString("ja-JP")}円`;
export const ANNUAL_YEN_LABEL = `${BILLING.annualYen.toLocaleString("ja-JP")}円`;

/** 公式hosted版の料金案内（ポリ法務裁定 2026-12-17 正本）。 */
export const HOSTED_PRICE_COPY =
  `月額${MONTHLY_YEN_LABEL}または年額${ANNUAL_YEN_LABEL}（税込・自動更新）。App Store（iPhone・iPad・Mac）または Google Play（Android）のアプリ内でお申し込みください（無料体験の有無と条件は各ストアの購入画面に表示されます）。`;

/** 43言語の案内文に正本の金額を入れる。桁区切りは言語で意味が変わる（1.000 / 1,000）ので付けない。 */
export function fillPrice(copy: string): string {
  return copy.replace("{monthly}", String(BILLING.monthlyYen)).replace("{annual}", String(BILLING.annualYen));
}
