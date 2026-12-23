import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { DEFAULT_LOCALE, type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";

export const Route = createFileRoute("/delete-account")({
  head: () => ({ meta: [{ title: "アカウントとデータの削除 | 結 Yui" }] }),
  component: () => <DeleteAccountPage locale={DEFAULT_LOCALE} />,
});

export function DeleteAccountPage({ locale = DEFAULT_LOCALE }: { locale?: LocaleId }) {
  const t = getMessages(locale);
  return (
    <LegalPage title={t.deleteAccount} locale={locale} basePath="/delete-account">
      <section>
        <h2 className="font-medium text-fg">アプリからの削除手順</h2>
        <p>
          結（Yui）のアカウントとデータは、iPhone・iPad・Mac または Android のアプリ内からいつでも削除できます。アプリを開き、「接続」→「アカウントを削除」を実行してください。
        </p>
      </section>
      <section>
        <h2 className="font-medium text-fg">削除されるデータ</h2>
        <p>
          削除を実行すると、家の設定、部屋・シーン・オートメーション、暗号化して保存している家電サービスの鍵、センサー値と操作履歴、Alexa 連携トークンおよび連携コード、登録済みの端末鍵がサーバーからただちに削除されます。
        </p>
        <p>
          なお、過去の暗号化バックアップからの巻き戻りを防ぐため、ランダムな削除済み識別子と日付だけを 2 日間保持し、その後自動で削除します。
        </p>
      </section>
      <section>
        <h2 className="font-medium text-fg">アプリにログインできない場合</h2>
        <p>
          登録済みの端末をすべて紛失したなどで誰もアクセスできなくなった家のデータは、最後の利用から 180 日が経過し、かつ利用期限を過ぎた時点でサーバーから自動的に削除されます。
        </p>
      </section>
      <section>
        <h2 className="font-medium text-fg">購読の解約</h2>
        <p>
          アプリ内のアカウント削除を行っても、App Store または Google Play の定期購読は自動的には解約されません。購読の停止は、それぞれのストアのアカウント設定から行ってください。
        </p>
      </section>
      <section>
        <h2 className="font-medium text-fg">問い合わせ</h2>
        <p>
          <a href="mailto:contact@kitepon.dev">contact@kitepon.dev</a>
        </p>
      </section>
    </LegalPage>
  );
}
