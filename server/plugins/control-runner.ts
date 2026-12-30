/**
 * 自動制御のタイマーをサーバー起動時に着火する。
 *
 * 本番の着火点はここだけ。`src/routes/api/home.ts` は server と ssr の両方に
 * 入るので、そこで呼ぶと runner が二重になり、名乗りを知らない側が古い値で
 * 上書きする。dev だけ home.ts からも起こす（Nitro プラグインが動かない）。
 * ルートモジュールの初回リクエスト待ちにしない（実測: 再起動後 160 秒間
 * tick せず、リクエストの 9 秒後に再開した）。
 *
 * vite.config.ts の `nitro({ plugins: [...] })` で明示登録している。
 * Nitro v3 beta は server/plugins/ を自動では読まない。
 */
import { definePlugin } from "nitro";
import { initHomeSecrets } from "../../src/lib/server/home-secrets";
import { pushBackup } from "../../src/lib/server/home-backup";
import { sealStoredKeys } from "../../src/lib/server/vendor-keys";
import { startControlRunner } from "../../src/lib/server/runner";

async function start() {
  try {
    const result = await initHomeSecrets();
    await sealStoredKeys();
    startControlRunner();
    // The backup object is encrypted under the home key: after a rotation the next hourly push would leave the old one unreadable for up to an hour.
    if (result === "rotated") void pushBackup().catch((err) => console.error("[yui] backup after key rotation failed", err));
  } catch (err) {
    // Nitro traps unhandled rejections without exiting; exit explicitly so Docker restarts the container.
    console.error("[yui] home secrets initialization failed; exiting for restart", err);
    process.exit(1);
  }
}

// The home key is unwrapped (or a lost database restored) before the first request and the first tick.
// Nitro calls a plugin without awaiting it and then listens, so requests wait here: an app takes a 401 from a half-started server as "signed out".
export default definePlugin((app) => {
  const ready = start();
  app.hooks!.hook("request", () => ready);
});
