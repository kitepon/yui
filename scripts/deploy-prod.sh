#!/bin/sh
# 手元で image を焼き、SSH で届くサーバーへ運んで compose up する。
# サーバー側では build しない（非力なミニ PC でも配れるように）。
#
# 使い方:
#   DEPLOY_HOST=user@host [DEPLOY_REMOTE_DIR=/home/user/yuihome] ./scripts/deploy-prod.sh
#
# 手元に Docker が無いときは DEPLOY_BUILD_ON_HOST=1 を付ける。npm の build は手元で行い、
# できた .output をサーバーへ送って、image だけサーバーで焼く（Dockerfile は COPY だけ）。
#
# 家に固有の設定（公開 URL、LAN 直結の宛先、秘密）はサーバーの deploy/.env が持つ。
# このスクリプトも compose.yaml も、それらの値を知らない。
# サーバーに deploy/op.env がある時は、秘密を 1Password から読む置き場として扱う。
# .env は作らず、deploy/up.sh で起こす（deploy/README.md）。
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
NAME=yuihome

if [ -z "${DEPLOY_HOST:-}" ]; then
  echo "DEPLOY_HOST が要る（例: DEPLOY_HOST=user@192.168.0.2 $0）" >&2
  exit 1
fi
HOST=$DEPLOY_HOST
REMOTE_DIR=${DEPLOY_REMOTE_DIR:-yuihome}
# 公開する URL。サーバーの .env にも要るが、ビルド時にも埋める（og:image / canonical に使う）。
PUBLIC_HOSTNAME=${DEPLOY_PUBLIC_HOSTNAME:-yuihome.kitepon.dev}
# サーバーの CPU に合わせる（ミニ PC は amd64、Raspberry Pi は arm64）。
PLATFORM=${DEPLOY_PLATFORM:-linux/amd64}
BUILD_ON_HOST=${DEPLOY_BUILD_ON_HOST:-}
# 鍵を入れ替える配備だけ、入れ替える変数名を up.sh へ渡す（up.sh の YUI_ACCEPT_CHANGED と同じ）。
ACCEPT=${YUI_ACCEPT_CHANGED:-}
case $ACCEPT in *[!A-Z0-9_,\ ]*) echo "YUI_ACCEPT_CHANGED には変数名だけを書く" >&2; exit 1;; esac

cd "$ROOT"

# Docker Desktop 同梱の buildx が `docker buildx` で出ない環境があるため、両方見る。
if [ -n "$BUILD_ON_HOST" ]; then
  BUILDX=""
elif command -v docker-buildx >/dev/null 2>&1; then
  BUILDX="docker-buildx"
elif docker buildx version >/dev/null 2>&1; then
  BUILDX="docker buildx"
else
  echo "buildx が無い。Docker Desktop か docker-buildx を入れる（無いまま配るなら DEPLOY_BUILD_ON_HOST=1）" >&2
  exit 1
fi

SHA=$(git -C "$ROOT" rev-parse --short HEAD)
TAG=$(date +%Y%m%d)-$SHA
IMAGE="$NAME:$TAG"

# 結のサーバーが使う共通ライブラリ（非公開）を、決めた版と sha256 で node_modules に置く。
"$ROOT/scripts/fetch-login-billing.sh"

echo "[deploy] vite build (node-server)"
export NITRO_PRESET=node-server
export VITE_AUTH_ENABLED=true
export VITE_YUI_HOSTED=1
export VITE_HOSTED_GOOGLE_WEB_CLIENT_ID="${VITE_HOSTED_GOOGLE_WEB_CLIENT_ID:-916284233737-d1526ubmm33ba181rsk68vk91jk3248c.apps.googleusercontent.com}"
if [ -n "$PUBLIC_HOSTNAME" ]; then
  export VITE_PUBLIC_HOSTNAME="$PUBLIC_HOSTNAME"
fi
npm run build

BLE_IMAGE="yuihome-switchbot-ble:$TAG"
if [ -n "$BUILD_ON_HOST" ]; then
  # .dockerignore が通す物だけを送る。
  CONTEXT="$REMOTE_DIR/image-context"
  echo "[deploy] image $IMAGE on $HOST ($PLATFORM)"
  ssh "$HOST" "rm -rf $CONTEXT && mkdir -p $CONTEXT"
  tar -C "$ROOT" -cf - Dockerfile .dockerignore .output package.json certs/apple \
    scripts/hosted-metrics.mjs src/lib/home/lan-udp.ts src/lib/home/tuya-lan-forward.ts node_modules/@kitepon |
    ssh "$HOST" "tar -C $CONTEXT -xf -"
  ssh "$HOST" "docker build --pull --platform $PLATFORM -t $IMAGE $CONTEXT"
  ssh "$HOST" "rm -rf $CONTEXT"
else
  echo "[deploy] image $IMAGE ($PLATFORM)"
  $BUILDX build --pull --platform "$PLATFORM" --load -t "$IMAGE" "$ROOT"

  echo "[deploy] load $IMAGE on $HOST"
  docker save "$IMAGE" | ssh "$HOST" docker load
fi
ssh "$HOST" "docker image inspect $IMAGE >/dev/null"

# BLE 口は BlueZ を使う小さな image。手元の disk を食わないようサーバーで焼く。
echo "[deploy] image $BLE_IMAGE on $HOST"
ssh "$HOST" "mkdir -p $REMOTE_DIR/switchbot-ble"
scp -q "$ROOT/services/switchbot-ble/Dockerfile" "$ROOT/services/switchbot-ble/requirements.txt" "$ROOT/services/switchbot-ble/server.py" "$ROOT/services/switchbot-ble/verify_trust_store.py" "$HOST:$REMOTE_DIR/switchbot-ble/"
ssh "$HOST" "docker build --pull -t $BLE_IMAGE $REMOTE_DIR/switchbot-ble"
ssh "$HOST" "docker image inspect $BLE_IMAGE >/dev/null"

echo "[deploy] compose $REMOTE_DIR/deploy"
ssh "$HOST" "mkdir -p $REMOTE_DIR/deploy"
if ssh "$HOST" "[ -f $REMOTE_DIR/deploy/op.env ]"; then
  # 秘密は 1Password にある。新しい鍵を作ると、動いている鍵と食い違う。
  CONF=op.env
  echo "[deploy] op.env がある。秘密は 1Password から読む"
else
  CONF=.env
  # 初回だけ、鍵を持つ .env を作る。既にあれば触らない。
  ssh "$HOST" "umask 077; if [ ! -f $REMOTE_DIR/deploy/.env ]; then printf 'BETTER_AUTH_SECRET=%s\nHOME_SECRETS_KEY=%s\n' \"\$(openssl rand -hex 32)\" \"\$(openssl rand -hex 32)\" > $REMOTE_DIR/deploy/.env; echo '[deploy] wrote new deploy/.env — BETTER_AUTH_URL などを書き足すこと'; fi"
fi
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
sed -e "s|image: yuihome:local|image: $IMAGE|" -e "s|image: yuihome-switchbot-ble:local|image: $BLE_IMAGE|" "$ROOT/deploy/compose.yaml" >"$TMP"
scp -q "$TMP" "$HOST:$REMOTE_DIR/deploy/compose.yaml"
if [ "$CONF" = op.env ]; then
  scp -q "$ROOT/deploy/up.sh" "$HOST:$REMOTE_DIR/deploy/up.sh"
  ssh "$HOST" "chmod 755 $REMOTE_DIR/deploy/up.sh"
fi

# 時刻オートメーションは分ごとに判定する。止まっている間に分をまたぐと、その分の判定が飛ぶことがある。
# 分の頭を待って入れ替え、同じ分のうちに起こし直す。
echo "[deploy] up"
if [ "$CONF" = op.env ]; then
  # The login shell supplies runtime paths; up.sh selects host or ordinary op credentials.
  ssh "$HOST" "cd $REMOTE_DIR/deploy && s=\$(date +%S) && sleep \$(( 61 - \${s#0} )) && YUI_ACCEPT_CHANGED='$ACCEPT' \"\$SHELL\" -lc './up.sh --force-recreate'"
else
  ssh "$HOST" "cd $REMOTE_DIR/deploy && s=\$(date +%S) && sleep \$(( 61 - \${s#0} )) && docker compose up -d --force-recreate"
fi
ssh "$HOST" "docker ps --filter name=^/${NAME}$ --format '{{.Names}}\t{{.Status}}\t{{.Image}}'"

echo "[deploy] probe"
ssh "$HOST" "cd $REMOTE_DIR/deploy && . ./$CONF 2>/dev/null; curl -fsS -o /dev/null -w '%{http_code}\n' --max-time 10 http://\${YUI_BIND:-127.0.0.1}:\${YUI_PORT:-18861}/"
if ssh "$HOST" "cd $REMOTE_DIR/deploy && . ./$CONF 2>/dev/null; grep -q '^COMPOSE_PROFILES=.*ble' $CONF"; then
  # BLE のポートはホストへ公開しない。結が設定された接続先へ届くことを確かめる。
  # The bridge answers only on its Unix socket (YUI_SWITCHBOT_BLE_URL=unix:<path>), and 200 only when BlueZ answers.
  # It may still be starting, so ask for up to 30 s. The new version already runs when this fails.
  n=0
  until ssh "$HOST" "docker exec $NAME node -e 'const p = (process.env.YUI_SWITCHBOT_BLE_URL || \"\").replace(/^unix:/, \"\"); const r = require(\"node:http\").get({ socketPath: p, path: \"/health\", timeout: 5000 }, (res) => { let b = \"\"; res.on(\"data\", (d) => (b += d)); res.on(\"end\", () => { if (res.statusCode !== 200) { console.error(\"Bluetooth 確認失敗: HTTP \" + res.statusCode + \" \" + b); process.exit(1); } console.log(b); }); }); r.on(\"timeout\", () => r.destroy(new Error(\"timeout\"))); r.on(\"error\", (e) => { console.error(\"Bluetooth 確認失敗: \" + e.message); process.exit(1); });'"; do
    n=$((n + 1))
    [ "$n" -lt 10 ] || exit 1
    sleep 3
  done
fi
echo "[deploy] done $IMAGE"
