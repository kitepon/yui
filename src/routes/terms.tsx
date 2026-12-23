import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { DEFAULT_LOCALE, type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";

export const Route = createFileRoute("/terms")({
  head: () => ({ meta: [{ title: "利用規約 | 結 Yui" }] }),
  component: () => <TermsPage locale={DEFAULT_LOCALE} />,
});

export function TermsPage({ locale = DEFAULT_LOCALE }: { locale?: LocaleId }) {
  const t = getMessages(locale);
  return (
    <LegalPage title={t.terms} locale={locale} basePath="/terms">
      <section className="space-y-2">
        <h2 className="font-medium text-fg">サービスの内容</h2>
        <p>
          結（Yui）は、利用者が登録した家電クラウド（SwitchBot、Nature Remo、Smart Life 等）と、同じ宅内ネットワークにある対応機器を、結のサーバー経由で操作するサービスです。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">料金・契約・無料体験・解約・返金</h2>
        <p>
          公式hosted版の有料契約は、App Store（iPhone・iPad・Mac）または Google Play（Android）のアプリ内定期購読のみで提供します。Web上での新規購入や契約管理は行っていません。
        </p>
        <p>
          料金、支払い、初回無料体験、自動更新、解約、返金は、各ストアの規約と購入画面、ならびに
          <a href="https://kitepon.dev/terms/" className="underline underline-offset-4">
            kitepon.dev の利用規約
          </a>
          および
          <a
            href="https://kitepon.dev/specified-commercial-transactions/#yui"
            className="underline underline-offset-4"
          >
            特定商取引法に基づく表記（結）
          </a>
          のとおりです。解約はいつでも App Store または Google Play の定期購入管理から行えます。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">利用停止</h2>
        <p>
          有効な契約（初回無料期間を含む）がない場合、家電の操作、オートメーションの実行、Alexa 連携はできません。閲覧と契約の開始・再開だけできます。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">すべての端末をなくしたとき</h2>
        <p>
          登録したすべての端末をなくした場合、運営サーバーに個人を特定できる情報を保存しない方針のため、サーバー上の家の内容は復旧できません（kitepon.dev 利用規約第10条）。ストアの定期購読は App Store または Google Play で管理してください。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">旧アカウントからの引き継ぎ</h2>
        <p>
          旧方式アカウントからのデータ引き継ぎは 2027年1月2日 9:00（日本時間）までです。期限を過ぎると、引き継がれなかった家と旧アカウント情報は削除され、復元できません。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">安全のための注意</h2>
        <p>
          家電クラウドや機器の仕様変更、通信の障害、サーバーの停止によって操作できないことがあります。次の用途には結を頼らないでください。
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>人がいない時の暖房・冷房など、動かないと困る家電の運転</li>
          <li>医療や健康の管理に関わる機器</li>
          <li>防犯や施錠</li>
        </ul>
        <p>純正のリモコンとアプリは、必ず手元に残してください。</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">提供の終了</h2>
        <p>
          サービスの変更と終了は、kitepon.dev の利用規約（第11条）のとおりです。結はオープンソース（MIT）なので、終了後も自分のサーバーで動かし続けられます。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">問い合わせ</h2>
        <p>
          <a href="mailto:contact@kitepon.dev" className="underline underline-offset-4">
            contact@kitepon.dev
          </a>
        </p>
      </section>
    </LegalPage>
  );
}
