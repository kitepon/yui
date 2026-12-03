# Changelog

## 2026-11-30（夜）

本番 image `yuihome:20261130-d026ad1`（Webアプリ・Tuya LAN の受け役・準備用の容器）と `yuihome-switchbot-ble:20261130-d026ad1`。全容器を作り直した（PR #17）。

- ホスト再起動時に `yuihome` が認証モジュールソケット `/auth/yuihome.sock` より先に起動した際、1回目の `unwrap` 失敗で旧 `HOME_SECRETS_KEY` へフォールバックしていた障害を修正した（`home_key` 行があるローテーション済み DB では最大 2 分バックオフ付きでリトライし、上限超過時はフォールバックせず Nitro プラグインから `process.exit(1)` で終了して Docker の再起動ポリシーで自動復旧させる）。
- 本番の `op.env` から `HOME_SECRETS_KEY` を削除し、コンテナに `HOME_SECRETS_KEY` が無い状態で `/auth/yuihome.sock` から鍵を解いて起動すること・`backup ok`（homes 16）・復号エラー 0 件・`/` `/login` `/privacy` `/terms` の HTTP 200 を確認した。
- 鍵作り直し前の控え `/data/pre-rotation-20261128.sqlite` を本番容器から削除した。

## 2026-11-28（深夜）

本番 image `yuihome:20261128-a328437` → `yuihome:20261128-f91be74`。

- 家の鍵（`HOME_SECRETS_KEY`）を認証仲介の `wrapkey yui-home` で包む新しい鍵へ作り直した（15軒と Apple 更新トークン 5件を再暗号化、`home_key` 行 `yuihome:home-secrets-v2`）。
- ビルドで `home-secrets.ts` が複数チャンクに複製され API 側が解いた鍵を見られなかった不具合を、`globalThis` 共有で直した（`f91be74`）。

## 2026-11-28（夜）

本番 image `yuihome:20261128-cf7e3e7`（Webアプリ・Tuya LAN の受け役・準備用の容器）と `yuihome-switchbot-ble:20261128-cf7e3e7`。全容器を作り直した。

- 依存の脆弱性を直した。TanStack Start のサーバー関数の反射型XSS（重大）と、better-auth の他人としてログインされるおそれ（重大・高）、vite・zod・seroval。`npm audit` は 0 件。
- better-auth 1.7 へ上げると、起動時のスキーマ確認が結の SQLite の接続口で表を読めず、ログインが全部止まっていた。行を返す文の見分け方を直した。
- 切替後に、容器3つの稼働（再起動 0）、公開ページ 200、未ログインの家の API 401、Google のログイン開始（scope は email profile openid のまま）、間違ったパスワード 401、よその origin 403 を確認した。実際のアカウントでのログインは試していない。

## 2026-11-28

本番 image `yuihome:20261128-4b281e6`（Webアプリ・Tuya LAN の受け役・準備用の容器）と `yuihome-switchbot-ble:20261128-4b281e6`。全容器を作り直した。

- トップページの読み込み中の表示に、サービス名「Yui（結）」と目的の1文を足した。JavaScript を動かさない巡回（Google のブランド確認など）にも読める。
- プライバシーポリシーに「Googleでのログイン」の段落を足した。受け取るのは本人確認用の識別子・メール・名前で、Google のトークンは保存しない。
- 切替後に、容器3つの稼働（再起動 0）、公開ページの本文、/login の 200 を確認した。

## 2026-11-26

- `deploy/up.sh` takes the host's keys from the BellTeam authentication broker (`~/.local/bin/auth exec <full path of up.sh> -- <arguments>`) instead of `dotagents-op-run`, which no longer works there (the old 1Password items are archived). Ordinary self-hosts keep the `op run` path. Same change as the main-server copy Sakura installed; the launcher-only change does not rebuild or restart containers.

## 2026-11-24（夜）

本番 image `yuihome:20261124-1db02e4`（Webアプリ・Tuya LAN の受け役と準備用の容器）と `yuihome-switchbot-ble:20261124-1db02e4`。全容器を作り直した（午後に派生 image で動かしていた受け役も、通常のビルドへ戻した）。

- Tuya のクラウドで「オフライン」と出ている機器への操作は、成功と返さない。クラウドはオフラインの機器の命令も受け付けるため、結は `sent` と記録して Alexa にも成功と返していた。機器の `online` が false なら「届きません」の失敗にする。状態が読めない時は止めない（`tuyaControl` の契約は変えない）。
- 切替後に、Webアプリ 200（公開・サーバー内）、受け役が一般ユーザー（uid 1001）・`cap_drop: ALL`・`no-new-privileges`・CapEff 0、王子様のアカウントの免除、受け役のソケットへの接続を確認した。

## 2026-11-24（午後）

Tuya LAN の受け役 `yuihome-tuya-lan` と準備用の `yuihome-tuya-relay-init` だけを、`yuihome:20261124-4139e79` へ作り直した（Webアプリと Bluetooth の容器は `20261120-bb6e6a7` のまま動かしていない。この image は旧 image に `src/lib/home/lan-udp.ts` だけを足した派生）。

- Smart Life の LAN 読取・操作で、機器の応答が揃っていても、機器が通信を閉じるのを待って5秒の期限切れ（「5 秒以内に応答しません」）にしていた不具合を直した。3.1 の差込口は応答後も接続を閉じないことがあり、分ごとの読取の約半分と操作が失敗していた。応答が揃った時点で成功にする。`exchangeLanTcp` の契約（全応答を返す）は変えない。機器が閉じない場面の試験を足した（直す前は5秒で失敗、直した後は通る）。
- 切替前の17分は11件、切替後の6分は0件（ログの「5 秒以内に応答しません」）。非 root・`cap_drop: ALL`・`no-new-privileges` は変えていない。
- 同日の早い時間に、王子様のアカウントを `YUI_BILLING_EXEMPT` へ足し、Webアプリだけを作り直した（11月20日の Stripe 切替で契約行を消し、操作が止まっていたため）。

## 2026-11-24

本番 image は `yuihome:20261120-bb6e6a7` のまま（composeだけの変更）。Tuya LAN の受け役 `yuihome-tuya-lan` だけを作り直した。Webアプリと Bluetooth の容器は動かしていない。

- 受け役を root から一般ユーザー（uid 1001）へ、`cap_drop: ALL`・`no-new-privileges` で動かすようにした（監査 SEC-089）。host network は LAN の名乗りを受けるため変えない。
- 共有ソケットの置き場 `/relay` は、起動のたびに `tuya-relay-init`（CHOWN だけを持つ一回きりの容器）が yui の持ち物へ直す。古い volume は root の持ち物で作られていたため。
- 切替後に、実行ユーザー・権限（CapEff 0）・UDP 6666/6667 の待受・ソケットの権限・Webアプリ容器からソケットへの接続・Webアプリ容器の起動時刻が変わっていないこと、公開ページの応答 200 を確認した。実家電は押していない。

## 2026-11-20

本番 image `yuihome:20261120-93dbbd2`（Webアプリ）と `yuihome-switchbot-ble:20261120-93dbbd2`。Stripeの請求先を新しい口座へ切り替えた。

- 本番の `STRIPE_SECRET_KEY`・`STRIPE_WEBHOOK_SECRET`・月額/年額の価格IDを新口座のものへ差し替えた。切替後に、鍵が有効であること、口座が一致すること、2つの価格が引けることを確認した。
- 旧口座の顧客を指す `billing_customers` の1行を消した（Stripeの購入手続きは0件で、決済中の利用者はいなかった）。旧契約は期末解約済み。
- 公開ページ（/、/login、/legal、/terms、/privacy）の応答と、3つの容器の稼働を確認した。
- 同日、本番を `yuihome:20261120-ac9d19f` へ更新した。付属規約とプライバシーポリシーに「制定日 2026年11月20日」を出した（Stripeの設定は変えていない）。

## 2026-11-14

- Deployment uses the host's `dotagents-op-run` when installed, discarding the inherited service-account token before resolving references. Ordinary self-hosts keep the existing `op run` path. This launcher-only change does not rebuild or restart application containers.

## 2026-10-25

本番のBluetooth中継を `yuihome-switchbot-ble:sec021-20261025` へ更新した。WebアプリとTuya LAN中継の容器は保持した。

- Pythonの基底イメージ、CAパッケージ、BLE依存の版を固定し、ビルド時に通常のTLS信頼ストアを検査する。古い証明書束が残らないよう、ビルド専用のpipを実行イメージから取り除いた。
- 稼働中のCA修正版、TLS検証の有効化、アプリからのhealth応答、環境変数・D-Busマウント・権限・ポートの保持を確認した。実家電の押下は行っていない。

## 2026-10-24

本番 image `yuihome:20261024-0a24bd3`（Webアプリのみ）。LAN中継とBluetoothの容器は保持した。

- サポート、プライバシーポリシー、利用規約、特商法表記、設定画面の問い合わせ先を `quolu@kitepon.dev` へ更新した。
- 公開4ページの新しい表示とメールリンク、設定画面の配信asset、基本応答200/401を確認した。外部サービスのログイン・復旧・通知先は変更していない。
- Appleアプリ内の問い合わせ先は別のビルド・配布工程で更新する。

## 2026-10-23

本番 image `yuihome:20261023-5b7187d`（app・tuya-lan、Node.js 22.23.4）。Bluetooth押しのimageと容器は変更していない。

- DockerのNode.jsとCIを22.23.4へ更新し、Brotliのリモートコード実行などを修理した[Node.jsの保安更新](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)を含む版を使う。対応するNode.jsの最低版をpackage.jsonと配備手順に記載した
- 配備時は基底imageを取得し直してから作る。既存の容器へ適用するにはimageの作り直しと入れ替えが必要。公式hosted版では反映後の公開Web・未認証API・Stripeへの認証付き読取を確認した。秘密・保存データの置き場・公開ポートは維持した

## 2026-10-14

本番 image `yuihome:20261014-fc99015`。Bluetooth 押し `yuihome-switchbot-ble:20261014-fc99015`。

### 変わったこと

- 「条件成立で下の判定を打ち切る」で判定されなかったオートメーションのうち、条件を満たしていたものを、分析に「上のオートメーションが下の判定を打ち切った」として残す。打ち切った行の名前と、いつまで続いたかが出る。打ち切りが続くあいだは1行にまとめる。別の記録を挟んだ時、打ち切る行が替わった時、5分より間が空いた時は、別の行にする
- センサー条件に戻り幅を付けられる（小数点第一位、既定は 0）。成立したあとは、値が境目から戻り幅を超えて戻るまで成立を続ける。値が境目を行き来するたびに機器の入切が替わるのを防ぐ。Web の編集画面で入れる
- iPhone・Mac の保存口（`automation-save`）は、センサー条件の `hysteresis`（0〜100）を受け取る。送らない版で保存しても、同じ値の条件なら Web で入れた戻り幅は消えない。消す時は 0 を送る
- Google ログインは、前に与えた権限をまとめる指定（`include_granted_scopes`）を付けずに認可を求める。受け取った Google のトークンは保存せず、本人へも返さない。保存したトークンを取り出す・更新する標準の口（`/get-access-token`・`/refresh-token`・`/account-info`・`/link-social`）を閉じ、`/sign-in/social` の `scopes` を断る。今ある Google の行のトークン欄は、起動時の移行（`0009_google_tokens_blank.sql`）で空へ戻す。連携・scope の記録・Apple の行・メールとパスワードの行は変えない

### 限界

- 打ち切られたあいだ、下のオートメーションの判定の状態は更新しない（今までどおり）。「条件を外れた」の記録は、次に判定された回に付く
- 境目で行が入れ替わる家では、入れ替わるたびに「打ち切られた」記録が1行増える
- 戻り幅は、最後の判定で成立していたあいだだけ効く。編集して保存すると、元の境目から判定し直す
- iPhone・Mac のアプリは、戻り幅の入力と、分析の新しい理由の表示にまだ対応していない。分析には理由の名前（`stopped_by`）がそのまま出る
- Google が実際に返す権限が、求めた3つ（email・profile・openid）だけになるかは、本物のログインではまだ確かめていない。Google の側に残っている認可は取り消していない
- 移行で空にした欄は戻らない。入っていたのは期限の切れたトークンで、結は使っていなかった。前のバックアップには残る

## 2026-10-13

本番 image は `yuihome:20261010-b537dd8` のまま。容器は作り直していない。

### 変わったこと

- 秘密を `.env` に平文で置かず、起こす時に 1Password から読める（`deploy/up.sh` と `deploy/op.env`。手順は `deploy/README.md`）。`.env` で動かす置き場は今までどおり
- `up.sh` は、`op` が読めない時と値が空の時は起こさない。1Password から読んだ値が動いている結の値と違う時も、変数名を指定するまで起こさない
- 配備スクリプトは、サーバーに `op.env` があれば `.env` を作らず `up.sh` で起こす
- 公式 hosted 版の秘密9個を 1Password から読む形へ替えた。値は変えていない

### 限界

- 1Password へ届かない間は、容器を作り直せない。動いている容器の自動再起動は 1Password を使わない
- 値は、Docker が保存する容器の設定には残る

## 2026-10-07

本番 image `yuihome:20261007-6006873`。Bluetooth 押し `yuihome-switchbot-ble:20261007-6006873`。

### 変わったこと

- 機器グループを追加。入と切が別々の機器のように、複数で一つの働きをする機器をまとめる。グループのどれかを動かすと、決めた分数（1〜1440）のあいだ、グループの機器へオートメーションの操作を送らない。人の操作・場面・Alexa は止めず、時間を数え直す
- 止めた操作はグループごとに最後の1件だけ覚え、時間が明けたとき条件がまだ成立していれば一度だけ送る。条件が外れた操作は捨てる。止めた回は分析に理由つきで残る
- Web の場面タブに、機器グループの作成・編集・削除と、止めている時刻の表示を追加
- Web で保存した変更が、2秒ごとの画面の再取得で送る前に巻き戻ることがあったのを修正
- CI の `npm ci` が lockfile の不足で止まっていたのを修正
- 配備スクリプトは、手元に Docker が無くても `DEPLOY_BUILD_ON_HOST=1` で使える。入れ替えは分の頭まで待ってから行う

### 限界

- iPhone アプリに機器グループの編集画面は無い。設定は Web で行う。判定はサーバーが持つので、iPhone からの操作にも同じく効く
- 止めた操作を送るのは、時間が明けたあとの最初の確認。最大で確認周期（60秒）遅れる
- 押すたびに入切が替わる機器は、止めた回の分だけ入切がずれる。入と切が別々の機器か、設定を読み返せる機器で使う

## 2026-09-23

本番 image `yuihome:20260923-21c7edb`。Bluetooth 押し `yuihome-switchbot-ble:20260923-21c7edb`。

### 変わったこと

- Smart Life の名乗りが一時的に途切れても、直近30分以内にLANで読めた機器は最後の宛先で操作と読取を試す
- LAN読取に失敗した機器をIoT Coreへ切り替えず、失敗理由を表示する。カードでは失敗時に「LAN不可」、読取記録が古い場合はLAN印を外す
- Tuyaの機器一覧が返す `localKey` / `isOnline` / `productName` と、仕様の `dpId` を同期時に読む。機器一覧はAPIの20台上限に合わせてページを送る
- README、配備・Alexa手順、アプリ内ヘルプに LAN の表示と障害時の確認方法を記載する

### 限界

- 初回同期と新しい機器の鍵取得にはTuya IoT Platformが必要。LANに居ない機器とローカル版3.4 / 3.5はクラウド経路のまま

## 2026-09-22

本番 image `yuihome:20260922-66812c8`。Bluetooth 押し `yuihome-switchbot-ble:20260922-66812c8`。

### 変わったこと

- Smart Life の名乗り（UDP 6666 / 6667）を、ホストの LAN で直接受ける。機器への TCP 6668 もホストの受け役が中継する。容器から家の LAN へは届かない
- 水温計は LAN の実値で毎分更新する。Tuya クラウドの試用枠が切れていても、LAN にいる機器は読む

### 限界

- 機器が名乗りを出すまでの時間は縮まらない。3.1 は Smart Life アプリが LAN を握っているあいだ、数分黙ることがある
- Tuya IoT Core の試用枠が切れていると、LAN に居ない機器（3.4 / 3.5）はクラウドから読めない

## 2026-09-21

本番 image `yuihome:20260921-edfdb2a`。Bluetooth 押し `yuihome-switchbot-ble:20260921-edfdb2a`。

### 変わったこと

- Smart Life（Tuya）の機器を、同期のあとはクラウドを通さず LAN で読み書きする。同期で機器ごとの鍵と dp 対応を受け取って暗号化保存し、機器の LAN 上の居場所は機器自身の名乗り（UDP 6666 / 6667）を結が聞いて覚える。人が宛先や鍵を書く設定は無い
- 同じ LAN にいる 3.1 / 3.3 の機器はセンサー更新・スイッチの入／切の読み取り・操作を LAN で行い、クラウドへ問い合わせない。IoT Core の試用枠を毎分消費しない
- 機器カードに「LAN」の印、接続タブの Smart Life カードに機器ごとの経路・最終読取・失敗理由を出す。一度読めた印は、名乗りが途切れても最終読取から 30 分残る。画面側の保存で印は消えない
- `compose.yaml` が 6666/udp と 6667/udp を公開する。ホストの firewall で LAN からの UDP 6666 / 6667 を通す

### 限界

- Tuya IoT Platform の登録（Access ID / Secret / UID）は初回同期のために要る。鍵は Tuya のサーバーにしかなく、結が受け取る口はこれだけ
- LAN で読み書きできるのは Tuya ローカル version 3.1 と 3.3 の機器。3.4 / 3.5 と LAN に居ない機器はクラウドのまま
- 3.1 の古い機器は LAN 接続を 1 本しか受けない。Smart Life アプリを開いている間は結からの操作が失敗し、理由が接続タブに出る
- 名乗りが届かない環境（別 VLAN・firewall）では LAN は使われず、接続タブに「LAN に見つかりません」と出る

## v0.2.0 — 2026-09-19

v0.1.0 以降、2026-09-17 の本番 image `yuihome:20260917-9968945` までの公開 snapshot。中身は下の日付の記録のとおり。`v0.x` の間は database schema、設定、self-hosted upgrade の長期互換をまだ保証しない。

## 2026-09-17

本番 image `yuihome:20260917-9968945`。Bluetooth 押し `yuihome-switchbot-ble:20260917-9968945`。

### 変わったこと

- SwitchBot の Bluetooth 押しは、プロセスで一つのイベントループを使い、押すたびに D-Bus 接続を増やさない
- ボットが応答したあとの切断失敗は、押せなかったことにしない。空の例外は型名を出す
- オートメーションの「連続では動かさない」は機器ごとに付ける。古い全体設定は読み込み時に各機器へ移す

### 限界

- ボットがサーバーの近くにあること、ホストの bluetoothd が動いていることはこれまでどおり

## 2026-09-12

本番 image `yuihome:20260912-7116d41`。Bluetooth 押しは `yuihome-switchbot-ble:20260912-7116d41`。

### 変わったこと

- 「連続では動かさない」で再送を省く回も、条件成立中の上位ルールが同じ機器への優先権を保つ。上下のルールが交互に機器を切り替える不具合を修正

- オートメーションごとに「条件成立で下の判定を打ち切る」を設定できる。連続実行を省略する回も、条件成立中は下を判定・実行しない
- 配備時の Bluetooth 確認は、結アプリが使う接続先へ行う。ホストへ公開していないポートを確認して失敗する問題を修正

- 分析ページで、室温・湿度・外気温・水温の推移と、オートメーションが送った・動かさなかった判断を見られる
- 分析の項目は折り返して置く。横に流すと選べない
- 分析グラフは下のバーで1時間まで切れ、温度・湿度も同じバーで切る
- センサー範囲条件の上限は含めない。隣の範囲と同じ値で二重に当たらない

### 限界

- グラフは有効なオートメーションがある家だけ。tick が残してから出る
- 履歴は14日で消す。家のバックアップには載せない

## 2026-09-11

本番 image `yuihome:20260911-63ced03`。Bluetooth 押しは `yuihome-switchbot-ble:20260911-63ced03`。

### 変わったこと

- オートメーションに「連続では動かさない」を付けられる。直前に動いたオートメーションが自分自身なら何もしない
- SwitchBot の押すボットを、サーバーの Bluetooth で直接押せる
- SwitchBot の押すモードのボットは「押す」を送る。ハブに繋がっていないボットは「ハブなし」と出す
- ダイキンエアコンのカードは、停止中でも室温・湿度・外気温を出す

### 限界

- Bluetooth 直結は `YUI_SWITCHBOT_BLE_URL` と `COMPOSE_PROFILES=ble` がある結だけ。ボットが電波の届くところにあること。結からは同じ compose ネットワークの `http://switchbot-ble:18862` へ届ける
- クラウドから押すにはハブが要る。ハブ無しクラウドはオフライン
- 外気温は室外機が返すときだけ、エアコンの「値」に出る

## 2026-09-10

本番 image `yuihome:20260910-9c7d009`。

### 変わったこと

- ダイキン直結の外気温を、エアコンのセンサー項目としてオートメーションの条件に使える
- 独立の「外気温」カードはやめた。室温と同じくダイキンエアコンの値
- 条件を満たしたオートメーションが同じ機器を含むとき、一覧の上だけがその機器を動かす。下は残った機器だけ動く。並べ替えできる

### 限界

- 外気温は室外機が返すときだけ、エアコンの「値」に出る
- 「今すぐ」は並べ替えの優先を見ない。そのオートメーションの機器を全部動かす
- 条件を満たしているあいだは、一度送ったあとも上のオートメーションが同じ機器を取り続ける。下が奪わない。設定が違えば上の指示を出す

## 2026-08-28

本番 image `yuihome:20260828-f954a15`。

### 変わったこと

- ダイキン直結の風向に「自動」を足した（自動 100000 / 固定 000000 / スイング 0F0000）
- 自動運転で相対温度（p_1F）を読み書きする。外気温を表示する

### 限界

- 風向の固定羽根の多段位置は未解読
- パワフル・ストリーマなど、符号が実測で確定していない項目は出さない

## 2026-08-28

本番 image `yuihome:20260828-e15ff23`。

### 変わったこと

- オートメーションと場面で、画面に出ている初期値を触らなくても保存する。一覧と実行に、見た項目が載る
- センサー条件に「範囲内」を足した。範囲に入っているあいだ、いまの設定と違うときだけ送る
- 範囲条件は、設定を読み返せる機器だけに使える（ダイキン直結、Nature Remo のエアコン・照明、SwitchBot の実機、Smart Life）

### 限界

- すでに空のまま残っているアクションは、編集して保存し直すまで空のまま
- 時刻だけ欠けている記録は、読み込み時に 7:00 毎日とする
- 赤外線リモコン（SwitchBot IR・学習リモコン）とオーデリックには範囲条件を使えない
- 範囲の外では何もしない。以上・以下は、満たしているあいだ一度きり

## 2026-08-27

本番 image `yuihome:20260827-ca64b04`。

### 変わったこと

- オートメーションのセンサーしきい値（気温・湿度・照度）を、小数点第一位まで設定できる
- 室温がしきい値を下回っても、古い pass 記録のまま黙らない
- サーバーの確認周期で SwitchBot のセンサー値も取り直す

### 限界

- 時刻の時・分・間隔は整数のまま
- 条件を満たしているあいだは、一度動いたら、一度しきい値の外側へ出て戻るまで再発火しない

## 2026-08-26

本番 image `yuihome:20260825-b21e822`。

### 変わったこと

- Nature Remo・SwitchBot・Smart Life の機器種別と操作を、Home Assistant の機器表に合わせて広げた
- Nature Remo のエアコンで風量と風向（上下スイング／固定）を読み書きする
- SwitchBot は同期時に状態を取り、IR エアコンは温度・モード・風量をまとめて送る
- Smart Life は照明の明るさ、カーテンの開き、エアコンの温度などを、機器が持つ項目だけ送る
- Smart Life のセンサー（水温計を含む）は、空のときだけでなく毎分 status を取り直す。一覧の古い温度を残さない

### 限界

- Home Assistant 自体は同梱しない
- 掃除機・加湿器など、結に kind が無い機器は詳細操作を出さない
- Nature Remo の風向は左右の独立指定をしない
- Smart Life の表に無い category は other

## v0.1.0 — 2026-08-23

結 Yuiの最初の公開snapshotです。

### 届けるもの

- Nature Remo、SwitchBot、Smart Life（Tuya）を一つのホーム画面へ統合
- 対応するダイキンエアコンへLANから直接接続
- 複数機器を動かす場面と、時刻・機器・sensorを条件にしたserver-side automation
- Alexa Smart HomeとiPhoneのホーム画面追加
- Better Authによる認証、AES-256-GCMによる家電token暗号化、SQLite永続化
- MITのself-hosted版と、`yuihome.kitepon.dev`の公式hosted版

公式hosted版は月額100円または年額1,000円（税込）、初回30日間無料です。
self-hosted版は無料で、機能制限はありません。

### 現在の保証範囲

- ダイキン直結は2020年うるさらX 1機種で実測済み。同世代の他機種は未検証
- 2018年以前の後付けダイキンadapter（旧API）は未対応
- オーデリックのprotocolとprivate bridgeは配布対象外
- native iPhone appとproduction Cloudflare移転は後続工程
- `v0.x`の間はdatabase schema、設定、self-hosted upgradeの長期互換をまだ保証しない

不具合と対応機種の報告は[GitHub Issues](https://github.com/kitepon/yui/issues)、
脆弱性は[非公開の報告窓口](https://github.com/kitepon/yui/security/advisories/new)で受け付けます。
