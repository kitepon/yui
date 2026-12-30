# 結（Yui）を自分のサーバーで動かす

家の機器と同じ LAN にいる小さなサーバー（ミニ PC、NAS、Raspberry Pi など）に置き、
リバースプロキシ越しに外から使う想定。ダイキン直結のような LAN 越しの操作は、
結が家の中にいないと届かない。

## 用意するもの

- Docker が動くサーバー（`linux/amd64` か `linux/arm64`）
- 外から使うなら、TLS を張るリバースプロキシ（Caddy、nginx、Cloudflare Tunnel など）
- ドメイン 1 つ（`BETTER_AUTH_URL` に書く）

ビルドには Node.js 22.23.4 以降の22系を使う。24系なら24.22.1以降、26系なら26.12.1以降が必要。
DockerfileとCIは22.23.4を使う。[2026年10月のNode.js保安更新](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)を含む版で、
古いimageは作り直してから容器を入れ替える。ホストのNode.jsを更新するだけでは、動いている容器のNode.jsは更新されない。

## 秘密

`deploy/.env` に置く。リポジトリには入れない。平文で置かずに 1Password から読む形は、下の「秘密を 1Password から読む」。

| 変数 | 要否 | 用途 |
|---|---|---|
| `BETTER_AUTH_SECRET` | 必須 | セッションの署名鍵。`openssl rand -hex 32` |
| `HOME_SECRETS_KEY` | 必須 | 家電トークンの暗号化鍵（32 バイト）。`openssl rand -hex 32` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 任意（self-hosted のみ） | self-hosted 版で Google ログインを使う場合 |
| `YUI_HOSTED` | 公式 hosted 版で `1` | 端末鍵方式（`@kitepon/login-billing`）を有効にし、`/api/auth/*` を閉じる |
| `YUI_CLAIM_UNTIL` | 公式 hosted 版で任意 | 旧アカウント引き継ぎ窓の終了時刻（ISO 8601、既定 `2027-01-02T00:00:00Z`） |
| `YUI_HOSTED_GOOGLE_CLAIM_AUDIENCES` | 公式 hosted 版の引き継ぎ期間中 | `POST /api/claim` の Google ID Token 検証で許可する `aud`（カンマ区切り） |
| `APPLE_SIGNIN_TEAM_ID` / `APPLE_SIGNIN_KEY_ID` / `APPLE_SIGNIN_PRIVATE_KEY_BASE64` | 公式 hosted 版の引き継ぎ期間中のみ任意 | 旧アカウントの Apple ログイン取り消しトークン解除 |
| `ALEXA_CLIENT_ID` / `ALEXA_CLIENT_SECRET` | 任意 | Echo から使う場合（[docs/alexa.md](../docs/alexa.md)） |
| `YUI_BACKUP_URL` / `YUI_BACKUP_SECRET` | 任意 | 家データを外部へ定期退避する場合（`YUI_AUTH_SOCK` がある公式の配備では使わない。認証モジュールの項目 `yui-backup` が宛先と鍵を持ち、op `http` で送る） |
| `YUI_OPS_BACKUP_SECRET` | 任意 | `/api/ops/backup` で予備を手で押す・戻すための合言葉。無い間、この口は 401 を返す |
| `YUI_RESTORE_BACKUP` | 公式 hosted 版で一度だけ | データベースを失った後、`1` を付けて一度起こすと予備から戻す（下の「予備の復旧」） |
| `YUI_SEAL_VENDOR_KEYS` | 公式 hosted 版だけ | 起動時に、家電サービスの鍵を認証モジュールだけが開ける形へ替える家。家の ID 1つ（試す時）か `all`。替えた家は元に戻らない（[docs/vendor-key-contract.md](../docs/vendor-key-contract.md)） |
| `YUI_AUTH_SOCK` / `YUI_AUTH_CALLER_DIR` | 任意 | BellTeam の認証仲介が家の鍵を解く場合だけ。ソケットの場所と、そのフォルダ（[docs/home-key-contract.md](../docs/home-key-contract.md)） |
| `BETTER_AUTH_URL` | 必須 | 外から見た公開 URL（例 `https://yui.example.com`） |
| `YUI_LAN_OWNER` | LAN 直結を使うなら必須 | この結の持ち主のメール。**この人だけ**が LAN 直結を使える |
| `YUI_DAIKIN_ADDRS` | 任意 | ダイキン直結の宛先。`部屋=IP` をカンマ区切り |
| `YUI_ODELIC_BRIDGE_URL` | 任意 | 自作オーデリックブリッジの URL（この repo には含まれない） |
| `YUI_SWITCHBOT_BLE_URL` | 任意 | SwitchBot Bot をサーバーの Bluetooth で押す口。`unix:/ble/switchbot-ble.sock`（共有 volume `ble-relay` の、結の容器だけが開けるソケット。合言葉は要らない） |
| `COMPOSE_PROFILES` | 任意 | Bot 直結を使うなら `ble`。`switchbot-ble` サービスが起きる |
| `YUI_BIND` / `YUI_PORT` | 任意 | 受けるアドレスとポート（既定 `127.0.0.1:18861`） |
| `YUI_SUBNET` | 任意 | 容器の帯（既定 `172.16.240.0/24`） |
| `YUI_APP_ADDR` | 任意 | 容器の固定アドレス（既定 `172.16.240.10`）。`YUI_SUBNET` の中の空きにする。Smart Life の通知はここへ渡す |

**`HOME_SECRETS_KEY` を失うと、保存済みの家電トークンは復号できない。** 必ず控えを取る。

**LAN 直結（ダイキン・オーデリック・SwitchBot の Bluetooth 押し）は `YUI_LAN_OWNER` に書いた人だけが使える。**
これらは宛先をサーバーが持ち、利用者ごとの認証情報が無い。誰でも登録できる結で
開いたままにすると、登録した他人が家主の機器を操作できてしまう。書かなければ
LAN 直結は誰にも開かない。

Smart Life（Tuya）の機器は、接続タブの同期で機器ごとの鍵を受け取ったあと、結と同じ LAN にいるものは
クラウドを通さず直接読み書きする（Tuya ローカル version 3.1 と 3.3 の機器。3.4 / 3.5 はクラウドのまま）。
初回同期と新しい機器の鍵取得には Tuya IoT Platform が必要。保存済みの鍵は、クラウドの試用枠を使い切っても LAN 操作に使える。
機器は LAN へ UDP 6666（3.1）/ 6667（3.3 以降）で名乗る。`tuya-lan` がホストの LAN にその口を直接開き、受け取った datagram を容器（`YUI_APP_ADDR`）へ渡し、機器への TCP 6668 もホスト側で中継する。容器から家の LAN へは届かないので、受け役とのやりとりは共有の Unix ソケットだけを使う。ルーターの再起動でアドレスやリンクが変わると、口を閉じて開き直す。ウェブの待受は `127.0.0.1` のまま。`tuya-lan` は host network でも非 root（uid 1001）・`cap_drop: ALL`・`no-new-privileges` で動く。共有ソケットの置き場は、起動のたびに `tuya-relay-init` が yui の持ち物へ直す。
ホストに firewall があるなら LAN からの UDP 6666 と 6667 を通す（ufw なら
`ufw allow from 192.168.1.0/24 to any port 6666:6667 proto udp`。帯は自宅に合わせる）。
3.1 の古い機器は LAN 接続を 1 本しか受けず、Smart Life アプリが握っている間は結からの操作が失敗する（画面に理由が出る）。
結からの操作は同じ機器の定期読取より優先する。読取中に操作が来たら読取を中止し、操作中と操作後 60 秒はその機器の定期読取を見送る。操作同士は順番に送る。
入／切は保存済みの DP 対応から直接送り、同じ TCP 接続で操作後の実状態を確認する。状態を持たない受領応答と操作後の通知は、読取要求への応答と区別する。操作した機器だけを最新の家へ保存し、操作開始前の読取結果や画面の設定保存で実状態を戻さない。
Web と iPhone は表示中にサーバーの保存状態を自動取得する。この再取得は機器へのポーリングを増やさない。周期の正本は `src/lib/home/control-tick.ts` の `HOME_REFRESH_SECONDS`。iPhone はサーバーが返す `refreshSeconds` に従い、背景へ移ったら止める。
どの機器が LAN で動いているかは接続タブの Smart Life カードに出る。この経路は利用者ごとの鍵で動くので
`YUI_LAN_OWNER` の制限は受けない。

接続タブと機器カードの表示は次のとおり。

| 表示 | 意味 |
|---|---|
| `LAN` | 直近30分以内に機器から読めた。名乗りが一時的に途切れても最後に読めた宛先で LAN を試す |
| `LAN不可` と理由 | 名乗りはあるが直結できない。鍵不足、未対応版、読取失敗などの理由を表示する |
| `クラウド（LAN に見つかりません）` | 有効な LAN の宛先が無い。Tuya のクラウド経路を使う |

対応版で鍵を持つ機器が LAN 読取に失敗した場合はクラウドへ切り替えない。鍵が無い機器と版 3.4 / 3.5 の機器はクラウドを使う。
`IoT Core trial quota is exhausted (28841004)` が出たらクラウド経路の枠を確認する。保存済みの鍵がある 3.1 / 3.3 機器で `LAN不可` が出る場合は、ホストから機器の TCP 6668 へ届くかと、`tuya-lan` の UDP 6666 / 6667・共有 Unix ソケットを確認する。アプリ容器からホストや家の LAN へ直接 TCP する構成にはしない。

SwitchBot の押すボットをハブ無しで動かすときは、サーバーに Bluetooth アダプタがあり、
ボットが電波の届くところにあること。`.env` に `COMPOSE_PROFILES=ble` と
`YUI_SWITCHBOT_BLE_URL=unix:/ble/switchbot-ble.sock` を書く。中継は TCP の口を開けず、結の容器のグループだけが開けるソケットで受ける。権限と限界は [docs/switchbot-ble-contract.md](../docs/switchbot-ble-contract.md)。

BLE中継を使う場合は `docker build -t yuihome-switchbot-ble:local services/switchbot-ble`
で専用イメージも作る。Pythonのベースはバージョンとdigest、CAパッケージと
Python依存はバージョンを固定している。更新時はDockerfileの固定値を確認し、
`verify_trust_store.py` による通常のPython TLS信頼ストアの検査を通す。
古いCAや失効対象のルートが残る場合、ビルドは失敗する。TLS検証を無効にして回避しない。
ビルドに使ったpipは、独自の古い証明書束を実行環境へ残さないよう依存導入後に取り除く。

## 起動

```bash
docker build -t yuihome:local .
```

```bash
cd deploy && docker compose up -d
```

家に固有の値はすべて `.env` が持つので、`compose.yaml` は書き換えなくていい。
状態は named volume `yuihome_yui-data`（`/data/yui.sqlite`）に残り、image を入れ替えても消えない。

手元の Mac などから焼いて送り込むなら、同梱のスクリプトが使える。

```bash
DEPLOY_HOST=user@192.168.0.2 ./scripts/deploy-prod.sh
```

手元に Docker が無いときは `DEPLOY_BUILD_ON_HOST=1` を付ける。`npm run build` は手元で行い、できた `.output` をサーバーへ送って、image だけサーバーで焼く。
入れ替えは分の頭まで待ってから行う（最大約1分）。時刻オートメーションは分ごとに判定するので、止まっている間に分をまたがないようにする。

## 更新

新しい image を焼いて `docker compose up -d` する。tag を `日付-短sha` のように固定しておくと、
戻したいときに `image:` を古い tag へ書き換えるだけで済む。`latest` は使わない方がいい。

## 秘密を 1Password から読む（任意）

### Launch contract (function and data-flow diagrams)

This section is the canonical contract for `deploy/up.sh` and its caller,
`scripts/deploy-prod.sh`.

| Function | Input / owner | Output / connection |
|---|---|---|
| Deploy caller | Operator or `scripts/deploy-prod.sh`; deploy directory, Compose arguments, optional `YUI_ACCEPT_CHANGED` (variable names only) | `up.sh`; regular image deployments may request `--force-recreate`; the acknowledgement is forwarded unchanged |
| Prepare configuration | `up.sh`; names in `op.env` | Names-only `compose.op.yaml`; no resolved values on disk |
| Resolve configuration | Executable `${HOME:-}/.local/bin/auth` (BellTeam authentication broker), otherwise `op run`; `op.env` names | Re-enter `up.sh` with resolved environment and unchanged arguments; helper failure never falls back |
| Host credential selection | `auth exec <full path of up.sh> -- <arguments>`, when installed | Remove inherited `OP_SERVICE_ACCOUNT_TOKEN` before the broker; the broker's item is named by the script's full path and supplies the values; `op.env` is not passed (it still names the variables and marks the references checked below); resolved values retain whitespace |
| Protect existing keys | Resolved `up.sh`; referenced values and running `yuihome` configuration | Compare values without printing them; a mismatch requires existing `YUI_ACCEPT_CHANGED` acknowledgement |
| Start containers | Resolved `up.sh`; Compose files and arguments | Docker Compose with `.env` disabled and token/stage/acknowledgement variables removed |
| Restart containers | Docker's saved configuration | Restart existing containers without resolving references |

Data flow: `op.env` references -> selected resolver -> secrets in child process
environment -> comparison with Docker's existing container configuration ->
Docker Compose -> container environment. Literal settings follow the same path.
Only names enter `compose.op.yaml`. Docker owns the saved container configuration;
automatic restarts do not call the resolver. The host runner owns its credential
bootstrap; Yui neither copies its token nor modifies that store.
Token flow on a host with the helper: login-shell token -> removed by `env -u`;
existing `unattended.cred` -> external helper's `op` processes only -> never the
resolved child or container.

| State | Transition |
|---|---|
| Unresolved | Generate override, select installed host runner or ordinary `op run`, then re-enter once |
| Helper absent | Use the existing `op run` path with the operator's existing authentication |
| Resolution failed | Return nonzero before Docker; running containers continue; a later operator invocation can retry after credentials/connectivity recover |
| Resolved, keys differ | Existing key-protection check returns nonzero; explicit acknowledgement on a later invocation permits intentional rotation |
| Resolved, comparison accepted | Invoke Compose with the original arguments |
| Compose failed | Return its exit status; a later operator invocation can retry after the Compose error is corrected |

For a reference-only vault migration, compare the new resolved values with the
running container in memory first. If they match, replace only references and the
launch script; do not invoke Compose or recreate containers. Changing a vault
reference does not rotate the underlying key.
The migration check treats missing container variables as differences and compares
the resolved Compose app hash with `com.docker.compose.config-hash`. Any key or
hash difference ends the migration without recreation or automatic retry; report
the drift for a corrected follow-up. Retain the old reference file and launcher
with restricted permissions and a documented expiry for rollback.

`.env` に秘密を平文で置かず、起こす時に 1Password CLI（`op`）で読む形にもできる。
サーバーに `op` があり、login shell で `op whoami` が通ること。Docker Compose v5.3.1 と `op` 2.40.0 で確かめた。

When `${HOME:-}/.local/bin/auth` is executable, `up.sh` runs itself through
`auth exec <full path of up.sh> -- <arguments>` only when the deploy directory
explicitly opts in via a `.bellteam-auth-broker` marker file, and removes the
login shell's service-account token first. The broker reads the item named by
the script's full path, so the values are not taken from the `op://` references
in `op.env`; the file still lists the variable names. Otherwise the existing
`op run` authentication is used.

1. 秘密を 1Password の項目へ入れる。
2. `deploy/op.env`（権限 600）を置く。書き方は `.env` と同じで、秘密だけを参照に替える。ほかの設定は値のまま書く。

   ```
   BETTER_AUTH_SECRET=op://<保管庫のID>/<項目のID>/credential
   HOME_SECRETS_KEY=op://<保管庫のID>/<項目のID>/credential
   BETTER_AUTH_URL=https://yui.example.com
   ```

3. `docker compose up -d` の代わりに `./up.sh` で起こす。引数はそのまま `up` へ渡る。
   `scripts/deploy-prod.sh` は、サーバーに `op.env` があれば `.env` を作らず、`up.sh` で起こす。

`up.sh` は次のように動く。

- `op.env` に書いた名前をすべて `app` へ渡す。値が空の名前が一つでもあれば起こさない。
- `op` が読めない時は、Docker まで進まずに終わる。動いている結はそのまま残る。
- 1Password から読んだ値が、動いている結の値と違う時は起こさない。項目が意図せず書き換わった時に、動いている鍵を捨てないため。
  鍵を入れ替えた時は、変数名を書いて通す（`YUI_ACCEPT_CHANGED="BETTER_AUTH_SECRET" ./up.sh --force-recreate`）。
  `HOME_SECRETS_KEY` を入れ替えると、保存済みの家電トークンと予備は復号できなくなる。
- 置き場に `.env` が残っていても読まない。

知っておくこと。

- Reference resolution runs only when `up.sh` is invoked. Docker and host restarts use Docker's saved values without calling either resolver.
- 値は、Docker が保存する容器の設定には残る。無くなるのは置き場の平文のファイル。
- 1Password へ届かない間は、容器を作り直せない。
- To roll back a vault migration, restore the retained `op.env` and launcher together. Keep the reference file at mode 600; no plaintext `.env` is needed.

## 予備の復旧

`YUI_BACKUP_URL` を設定している場合だけ使える。今の家データを上書きするので、自動では走らない。
`YUI_OPS_BACKUP_SECRET` を設定しておく。

```bash
curl -fsS -X POST https://<自分のホスト>/api/ops/backup \
  -H "Authorization: Bearer $YUI_OPS_BACKUP_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"op":"restore"}'
```

`{"op":"backup"}` を送れば、その時点の中身を先に押せる。

新しく作ったデータベースは、前の予備がある間は上書きしない（ログに `backup failed` と理由が出る）。
前の予備から戻すなら `{"op":"restore"}`、要らないなら `{"op":"backup"}` を送る。その後は自動で押す。

公式 hosted 版でデータベースを失った時は、家の鍵も一緒に失うので、そのままでは起動しない。
`YUI_RESTORE_BACKUP=1` を付けて一度だけ起こすと、予備に入っている包まれた鍵を認証モジュールで解いて戻す。
`[yui] backup restored` を見たら、この変数を必ず外す。付けたままだと、次に失った時に人が決める前に戻ってしまう。
Alexa との連携は予備に無いので、つなぎ直しが要る。戻せない予備の時と空から始める時の手順は [docs/home-key-contract.md](../docs/home-key-contract.md)。
