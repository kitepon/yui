import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { DEFAULT_LOCALE, type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";

export const Route = createFileRoute("/support")({
  head: () => ({ meta: [{ title: "サポート | 結 Yui" }] }),
  component: () => <SupportPage locale={DEFAULT_LOCALE} />,
});

export function SupportPage({ locale = DEFAULT_LOCALE }: { locale?: LocaleId }) {
  const t = getMessages(locale);
  return (
    <LegalPage title={t.support} locale={locale} basePath="/support">
      <section className="space-y-2">
        <h2 className="font-medium text-fg">お問い合わせ</h2>
        <p>
          利用開始、家電の接続、操作、契約について、状況とお使いの端末を添えて{" "}
          <a href="mailto:contact@kitepon.dev" className="underline underline-offset-4">
            contact@kitepon.dev
          </a>{" "}
          へご連絡ください。パスワードや家電のアクセストークンは送らないでください。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">契約の確認・解約・復元</h2>
        <p>
          公式hosted版の契約は、すべて App Store または Google Play のアプリ内定期購読で管理されます（Web上での契約管理画面はありません）。
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            App Store（iPhone・iPad・Mac）：
            <a
              href="https://apps.apple.com/account/subscriptions"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              Apple のサブスクリプション管理
            </a>
            から確認・解約できます。
          </li>
          <li>
            Google Play（Android）：
            <a
              href="https://play.google.com/store/account/subscriptions"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-4"
            >
              Google Play の定期購入
            </a>
            から確認・解約できます。
          </li>
        </ul>
        <p>契約が反映されない時は、アプリの「接続」タブから購入（購読）の復元をお試しください。</p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">返金のご相談</h2>
        <p>
          App Store・Google Play で購入した定期購読の返金は、各ストアへ申請してください。二重請求や運営者側の不具合等については{" "}
          <a href="mailto:contact@kitepon.dev" className="underline underline-offset-4">
            contact@kitepon.dev
          </a>{" "}
          へご連絡ください（詳しくは{" "}
          <a href="https://kitepon.dev/terms/" className="underline underline-offset-4">
            kitepon.dev の利用規約
          </a>
          ・
          <a
            href="https://kitepon.dev/specified-commercial-transactions/#yui"
            className="underline underline-offset-4"
          >
            特定商取引法に基づく表記（結）
          </a>
          をご覧ください）。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">各社の接続方法</h2>
        <p>
          <a href="/help/remo" className="underline underline-offset-4">
            Nature Remo
          </a>
          、
          <a href="/help/switchbot" className="underline underline-offset-4">
            SwitchBot
          </a>
          、
          <a href="/help/tuya" className="underline underline-offset-4">
            Smart Life
          </a>
          の設定手順をご案内しています。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">アカウントとデータの削除</h2>
        <p>
          iPhone・iPad・Mac または Android アプリの「接続」→「アカウントを削除」からいつでも削除できます（詳細：
          <a href="/delete-account" className="underline underline-offset-4">
            アカウントとデータの削除
          </a>
          ）。アカウントを削除しても App Store・Google Play の定期購読は自動では止まらないため、必ず各ストアのサブスクリプション管理から解約してください。
        </p>
      </section>
    </LegalPage>
  );
}
