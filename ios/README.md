# 結 Appleアプリ

SwiftUI製のiPhone・iPadアプリとMac Catalyst版。接続先は `https://yuihome.kitepon.dev`。
一般向けのiPhone・iPad版は[日本のApp Store](https://apps.apple.com/jp/app/id6816410748)から導入する。Mac版も同じアプリ登録で公開した。ストアへの反映と実機確認の状況は[iPhone・iPad版](../docs/apple-platform-release.md#iphoneipad版の一般公開)と[Mac版](../docs/apple-platform-release.md#mac版の一般公開)の配布記録を参照する。

センサー条件の戻り幅と分析の打ち切り記録への対応、検証結果、サーバー配備後に配布する順序は[対応記録](../docs/native-automation-conditions.md)を参照する。

```bash
cd ios
xcodegen generate
xcodebuild -project Yui.xcodeproj -scheme Yui -destination 'platform=iOS Simulator,name=iPhone 17 Pro' CODE_SIGNING_ALLOWED=NO build
```

iPadはiPadシミュレーターをdestinationに指定する。Macは`platform=macOS,variant=Mac Catalyst`を指定する。プロジェクト設定の正本は`project.yml`で、生成した`Yui.xcodeproj`も同じコミットへ含める。

広い画面はサイドバー、狭い画面はタブで切り替える。Macのサイドバーは⌘1〜⌘4でも切り替えられる。機器一覧は画面幅に応じて列数が変わり、iPadは縦横の両方に対応する。

開発実行とApp Store配布には、それぞれ対応する署名プロファイルを使う。Macの権限はApp Sandbox、送信ネットワーク、Sign in with Apple。アプリとサブスクリプションの登録はiPhone・iPad・Macで共有する。

起動検証の環境と機器詳細の修理は[検証記録](../rag/mac-catalyst-launch-verification.md)、審査の結果は[配布記録](../docs/apple-platform-release.md)を参照する。

## 43言語の表示

画面の文は[共通の文言表](../i18n/app-messages/)（[契約](../docs/i18n-app-contract.md)）だけから `AppStrings` が読む。Swiftのコードに利用者向けの文は書かない。言語はiPhone・iPad・Macの設定に従い、対応していない言語は英語になる。確かめる時は起動引数 `-yuiLocale <id>`（例 `-yuiLocale ta`）で切り替える。

ホーム画面の名前と権限の説明は `Yui/InfoPlist.xcstrings` に入る。このファイルは `xcodegen generate` が `generate-infoplist-strings.mjs`（Node.jsが要る）で文言表から作るため、手で直さない。

## ログインと端末

認証と契約は共通ライブラリ login-billing の Swift 部分を使う。端末の鍵は Keychain（この端末のみ）に置き、家への呼び出しはすべて `Login-Billing-Key` の署名つきで送る。サーバーはメールもトークンも持たない。

- 「この端末で始める・再開」から、Apple でのログインを挟まずに利用を始める。既存の家には「別の端末から参加する」から入る。親の端末は設定から QR を読むか、参加コードを貼り付けて承認する。Mac では参加コードを使う。親の引き継ぎは、登録済みの端末の設定から行う。
- 以前の結のアカウントは、引き継ぎの受付中（`GET /api/claim` が open）だけ、始めた直後の画面で Apple・Google・メールのどれかで確かめて引き継ぐ（Google は yui-hosted の iOS クライアントでこの画面だけに使う）。
- 契約は端末の StoreKit で読み、終わりの日を `/api/home/paid-until` へ送る（起動時、前面に戻った時、購入・復元後）。サーバーは Apple も Google も呼ばない。
- 構造とデータの流れの正本は [`docs/apple-function-dataflow.md`](docs/apple-function-dataflow.md)、契約は [`../docs/hosted-login-billing-contract.md`](../docs/hosted-login-billing-contract.md)。

## ログインボタンの素材

Appleは`ASAuthorizationAppleIDButton`の白い標準ボタンを使う。[表示基準の確認](../rag/ios-app-store-review.md)。

実機へのビルドと導入は [INSTALL-DEVICE.md](INSTALL-DEVICE.md)。

## 購入処理の自動試験

`YuiBilling`テストプランは、StoreKitのローカル商品と試験用HTTP応答を使い、`SessionStore`と`YuiClient`をシミュレーター上で実行する。Apple Accountの入力や実機の操作は要らない。

```bash
cd ios
xcodegen generate
xcodebuild -project Yui.xcodeproj -scheme Yui -testPlan YuiBilling \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO test
```

確認するのは、購入後に契約の終わりを送ること、記録せずに終了しても次の起動で送ること、キャンセルと承認待ちで何も送らないこと、契約が無い端末は日付を送らないこと、削除・引き継ぎ・リンクコード・書き出しの応答の扱い。購入を伴う4件はStoreKitの購入画面を出すため、ウィンドウのあるSimulatorが無い環境ではスキップする（理由つき）。

StoreKit設定はテストプランとテスト用bundleにだけ置く。HTTPは試験内で置き換えるため、本番の利用者情報は変更しない。端末の鍵と署名つき呼び出しの通し確認は、検証用サーバーに対するシミュレーター実行で行う。
