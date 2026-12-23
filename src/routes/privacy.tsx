import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import { DEFAULT_LOCALE, type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "プライバシーポリシー | 結 Yui" }] }),
  component: () => <PrivacyPage locale={DEFAULT_LOCALE} />,
});

export function PrivacyPage({ locale = DEFAULT_LOCALE }: { locale?: LocaleId }) {
  const t = getMessages(locale);
  return (
    <LegalPage title={t.privacy} locale={locale} basePath="/privacy">
      <p className="text-xs text-muted">
        制定日：2026年11月20日／改定日：2026年12月18日（サインイン不要の利用開始・端末鍵方式、ストア課金への統一およびアプリ内タブ表記に合わせました）
      </p>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">1. 取得する情報</h2>
        <p>
          公式hosted版の結（Yui）では、1台目の利用開始や定期購読の開始に、アカウント登録や Apple・Google でのサインインは要りません。運営サーバーが保存する情報は次のとおりです。
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            端末の公開鍵、端末の役割、利用者のまとまり（家）を区別するランダムな識別子（エントリ番号）。氏名、メールアドレス、パスワード、Apple・Google のアカウント識別子は運営サーバーへ送らず、保存しません。
          </li>
          <li>
            同じ要求の二重送信を防ぐための、短期間だけの要求番号（2分で削除）および端末追加の一方向ハッシュ（10分で削除）。
          </li>
          <li>
            家の設定（部屋、機器、機器グループ、場面、オートメーション）、家電クラウドへ接続するためのトークン（サーバー上で暗号化して保存し、画面や API 応答へ平文を出しません）、最後に使った日付、作成・更新日時。
          </li>
          <li>
            契約が有効な期限の日付（端末が App Store または Google Play の購読状態から知らせます）。カード番号、ストアの領収書、取引 ID は運営サーバーに保存しません。
          </li>
          <li>
            Alexa と連携する場合のみ、連携コード（10分で失効）および Alexa 連携トークンの一方向ハッシュ。
          </li>
          <li>センサー値と操作履歴（14日後に自動で削除します）。</li>
        </ul>
        <p>
          広告や追跡のための情報は集めず、第三者に販売しません。運営サーバーのデータベースおよびアクセスログに、利用者の IP アドレスや端末情報（User-Agent）は記録しません。契約と支払いは App Store または Google Play が扱います。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">2. 利用目的</h2>
        <p>
          家電の操作、場面・オートメーションの実行、Alexa 連携、契約状態の確認、障害対応、法令上の義務の履行に使います。広告には使わず、第三者に販売しません。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">3. 使っている外部サービスと、情報が扱われる国</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Apple Inc.（米国）：App Store での課金・契約管理、および複数端末の追加・引き継ぎ・復旧時の Sign in with Apple（端末内で処理され、運営サーバーへ識別子・氏名・メールアドレスは送りません）
          </li>
          <li>
            Google LLC（米国）：Google Play での課金・契約管理、複数端末の追加・引き継ぎ・復旧時の Google サインイン（同上）、Google Fonts（Web版を開いた際に、ブラウザがフォント取得のため Google LLC へ直接接続します）
          </li>
          <li>
            Cloudflare, Inc.（米国）：Web・API の配信と攻撃対策、Apple Web サインイン戻りページ（login-billing.kitepon.dev/apple-return）の静的配信、暗号化したバックアップ（1世代）の保管
          </li>
          <li>
            Amazon（Alexa 連携時）、SwitchBot、Nature Remo、Tuya（Smart Life）、ダイキン：利用者が登録した家電を操作するため、利用者が登録した鍵で接続します。情報は各社のポリシーに従って扱われます。
          </li>
        </ul>
        <p>
          それぞれ必要な範囲だけ利用します。共通の外部サービスや越境移転の説明は、
          <a href="https://kitepon.dev/privacy/" className="underline underline-offset-4">
            kitepon.dev のプライバシーポリシー
          </a>
          にもあります。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">4. ブラウザの保存領域と Cookie</h2>
        <p>
          公式hosted版の Web ブラウザ版は、承認済みブラウザの端末鍵と一時的なサインイン処理のため、ブラウザ内の保存領域（IndexedDB・sessionStorage）だけを使います。広告や追跡のための Cookie は使いません。（利用者が自分のサーバーで動かす self-hosted 版では、ログイン維持のための必須 Cookie のみを使います。）
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">5. 削除と保存期間</h2>
        <p>
          iPhone・iPad・Mac または Android アプリの「接続」→「アカウントを削除」から、いつでも家とデータを削除できます（手順の詳細：
          <a href="/delete-account" className="underline underline-offset-4">
            アカウントとデータの削除
          </a>
          ）。削除すると、家の設定、部屋・場面・オートメーション、暗号化して保存している家電トークン、センサー値と操作履歴、Alexa 連携トークン・連携コード、登録済みの端末鍵をサーバーからただちに削除します。
        </p>
        <p>
          過去の暗号化バックアップからの巻き戻りを防ぐため、ランダムな削除済み識別子と日付だけを 2 日間保持し、その後自動で削除します。暗号化したバックアップは 1 世代のみで定期的に上書きするため、削除した情報は次の上書きで消えます。
        </p>
        <p>
          登録済みの端末をすべて紛失したなどで誰もアクセスできなくなった家のデータは、最後の利用から 180 日が経過し、かつ利用期限を過ぎた時点でサーバーから自動で削除します。
        </p>
        <p>
          アプリ内でアカウントを削除しても、App Store または Google Play の定期購読は自動では解約されません。必ず各ストアのサブスクリプション管理から別途解約してください。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">6. すべての端末をなくしたとき</h2>
        <p>
          登録したすべての端末をなくした場合、運営サーバーにある家の内容は取り戻せません。これは、運営サーバーに個人を特定できる情報（氏名・メールアドレス・アカウント識別子など）を暗号化の有無にかかわらず一切持たないという、個人情報保護の方針のためです。本人確認による復旧手段はありません。備えとして、別の端末を 1 台以上登録しておくことをおすすめします。ストアの定期購読は残るため、解約や復元は App Store または Google Play で行ってください（共通のプライバシーポリシー第3条の2）。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">7. 旧アカウントからの引き継ぎ（2027年1月2日まで）</h2>
        <p>
          旧方式（メールアドレスとパスワード、Apple、Google で作成したアカウント）をご利用だった方は、2027年1月2日 9:00（日本時間）まで、アプリから旧アカウントを 1 回だけ確認して新しい端末鍵方式へ家のデータを引き継げます。引き継ぎが完了した時点で、旧アカウントのメールアドレス、名前、パスワードのハッシュ、ログイン情報、Apple のトークンはただちに削除します。期限になると、引き継がれなかった家および旧方式のログイン・課金記録はすべて削除し、データベース領域を上書き消去します。期限後は旧アカウントのデータを復元できません。
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium text-fg">8. 問い合わせ</h2>
        <p>
          開示・削除のご相談その他のお問い合わせは、
          <a href="mailto:contact@kitepon.dev" className="underline underline-offset-4">
            contact@kitepon.dev
          </a>
          までご連絡ください。共通の窓口・お問い合わせメールの保管期間などは
          <a href="https://kitepon.dev/privacy/" className="underline underline-offset-4">
            kitepon.dev のプライバシーポリシー
          </a>
          のとおりです。
        </p>
      </section>
    </LegalPage>
  );
}
