import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { remoControl } from "../home/remo.ts";
import { EMPTY_CREDENTIALS, type Device } from "../home/types.ts";
import { isUnknownResult, readVendor, VendorError, type VendorAnswer, type VendorPort } from "../home/vendor-port.ts";
import { pushBackup } from "./home-backup.ts";
import { storedHomeKey, writeHomeKey } from "./home-key.ts";
import { credentialFlags, decryptJson, encryptJson, initHomeSecrets, resetHomeSecretsForTests, secretsKeyFromEnv, unpackCredentials } from "./home-secrets.ts";
import { fakeAuthModule } from "./hosted/fake-auth-module.ts";
import { addHome, addUser, testDb } from "./hosted/test-db.ts";
import { saveSyncedTuya, saveTypedKeys, sealStoredKeys, vendorPort } from "./vendor-keys.ts";

type Db = ReturnType<typeof testDb>;
const g = globalThis as { __yuiSqlite__?: Db };
const KEY = "ab".repeat(32);
const LOCAL = { d1: { localKey: "0123456789abcdef", dps: { "1": "switch_1" } } };
const KEYS = { ...EMPTY_CREDENTIALS, natureToken: "remo-secret", tuyaAccessId: "tuya-id", tuyaSecret: "tuya-secret", tuyaUid: "tuya-uid", tuyaRegion: "jp", tuyaLocal: LOCAL };
let mod: Awaited<ReturnType<typeof fakeAuthModule>>;
let db: Db;

const stored = (id: string) => (db.prepare("SELECT credentials_enc c FROM homes WHERE id = ?").get(id) as { c: string }).c;
const load = (id: string) => unpackCredentials(stored(id));
const setKeys = (id: string, value: object) => db.prepare("UPDATE homes SET credentials_enc = ? WHERE id = ?").run(encryptJson(secretsKeyFromEnv(), value), id);

beforeEach(async () => {
  mod = await fakeAuthModule();
  process.env.YUI_AUTH_SOCK = mod.sock;
  process.env.HOME_SECRETS_KEY = KEY;
  process.env.YUI_LAN_OWNER = "h1-owner";
  db = g.__yuiSqlite__ = testDb();
  for (const id of ["h1", "h2"]) {
    addHome(db, `${id}-owner`, id);
    setKeys(id, KEYS);
  }
});
afterEach(() => {
  mod.close();
  g.__yuiSqlite__ = undefined;
  resetHomeSecretsForTests();
  for (const name of ["YUI_AUTH_SOCK", "HOME_SECRETS_KEY", "YUI_LAN_OWNER", "YUI_SEAL_VENDOR_KEYS"]) delete process.env[name];
});
async function sealEverything() {
  process.env.YUI_SEAL_VENDOR_KEYS = "all";
  assert.deepEqual(await sealStoredKeys(), { sealed: 2, refused: 0, left: 0 });
}

test("the switch seals the named home only, then all; no key is left readable and local keys stay only with the LAN owner", async () => {
  assert.deepEqual(await sealStoredKeys(), { sealed: 0, refused: 0, left: 0 }, "nothing is sealed until told");
  process.env.YUI_SEAL_VENDOR_KEYS = "h1";
  await sealStoredKeys();
  assert.deepEqual([stored("h1").startsWith("{"), stored("h2").startsWith("{")], [true, false]);
  process.env.YUI_SEAL_VENDOR_KEYS = "all";
  assert.equal((await sealStoredKeys()).sealed, 1);
  const [own, other] = [load("h1"), load("h2")];
  for (const c of [own, other]) {
    assert.deepEqual([c.natureToken, c.tuyaSecret, c.tuyaUid, c.tuyaRegion], ["", "", "", "jp"]);
    assert.deepEqual([credentialFlags(c).natureToken, credentialFlags(c).tuyaUid, credentialFlags(c).switchbotToken], [true, true, false]);
  }
  assert.doesNotMatch(stored("h1") + stored("h2"), /remo-secret|tuya-secret|tuya-uid|0123456789abcdef/);
  assert.deepEqual(own.tuyaLocal.d1.dps, LOCAL.d1.dps);
  assert.equal(own.tuyaLocal.d1.localKey, undefined);
  assert.equal(mod.state.vendor.open(own.tuyaLocal.d1.sealed)?.localKey, LOCAL.d1.localKey);
  assert.deepEqual(other.tuyaLocal, {});
});

test("the switch stops at an unavailable module, and passes over a home whose keys are refused", async () => {
  process.env.YUI_SEAL_VENDOR_KEYS = "all";
  const before = [stored("h1"), stored("h2")];
  mod.state.silent = true;
  assert.deepEqual(await sealStoredKeys(), { sealed: 0, refused: 0, left: 2 });
  assert.deepEqual([stored("h1"), stored("h2")], before);
  mod.state.silent = false;
  mod.state.vendor.override = (r) => (r.home === "h1" ? { outcome: "error", code: "refused" } : undefined);
  assert.deepEqual(await sealStoredKeys(), { sealed: 1, refused: 1, left: 0 });
  assert.equal(stored("h1"), before[0]);
});

test("a typed key is merged inside the module; without the module nothing is saved", async () => {
  await sealEverything();
  await saveTypedKeys("h1", { tuyaSecret: "new-secret", natureToken: "  " });
  const tuya = mod.state.vendor.open(load("h1").sealed?.tuya);
  assert.deepEqual([tuya?.accessId, tuya?.secret, tuya?.uid], ["tuya-id", "new-secret", "tuya-uid"]);
  assert.equal(mod.state.vendor.open(load("h1").sealed?.remo)?.token, "remo-secret");

  const before = stored("h1");
  mod.state.silent = true;
  await assert.rejects(saveTypedKeys("h1", { natureToken: "x" }), /保存できませんでした/);
  assert.equal(stored("h1"), before);
  await saveTypedKeys("h1", {}); // nothing typed: no call
});

test("a blob that no longer opens is replaced by a complete new set only", async () => {
  await sealEverything();
  mod.state.vendor.override = (r) => (r.args.base ? { outcome: "error", code: "bad_blob" } : undefined);
  await assert.rejects(saveTypedKeys("h1", { tuyaSecret: "s2" }), /もう一度入れて/);
  await saveTypedKeys("h1", { tuyaAccessId: "a2", tuyaSecret: "s2", tuyaUid: "u2" });
  assert.equal(mod.state.vendor.open(load("h1").sealed?.tuya)?.secret, "s2");
});

test("a key saved during a sync or a renewal is not undone", async () => {
  await sealEverything();
  let typed = false;
  mod.state.vendor.override = (r) => {
    if (r.action !== "batch") return undefined;
    typed = true;
    return { outcome: "granted", result: [{ ok: true, data: [], resealed: "v1.k2.old" }] };
  };
  const port = vendorPort("h1", load("h1"));
  await saveTypedKeys("h1", { natureToken: "newer" });
  await port.read("sync", [{ action: "remo.devices", args: {} }]);
  await saveSyncedTuya("h1", "eu", {});
  assert.ok(typed);
  assert.equal(mod.state.vendor.open(load("h1").sealed?.remo)?.token, "newer");
  assert.deepEqual([load("h1").tuyaRegion, Object.keys(load("h1").tuyaLocal)], ["eu", ["d1"]]);

  await vendorPort("h1", load("h1")).read("poll", [{ action: "remo.devices", args: {} }]);
  assert.equal(load("h1").sealed?.remo, "v1.k2.old", "the blob that was sent is renewed");
});

test("a command cut after it was handed over is unknown; before that it was not sent", async () => {
  await sealEverything();
  const port = vendorPort("h1", load("h1"));
  const code = async () => {
    const err = await port.command("remo.signal", { id: "s" }).then(() => undefined, (e) => e);
    return [err?.code, isUnknownResult(err)];
  };
  assert.deepEqual(await code(), [undefined, false]);
  mod.state.vendor.override = () => null;
  assert.deepEqual(await code(), ["unknown", true]);
  mod.state.vendor.override = () => ({ outcome: "error", error: "Timed out." });
  assert.deepEqual(await code(), ["unknown", true]);
  mod.state.vendor.override = () => ({ outcome: "error", code: "http_401" });
  assert.deepEqual(await code(), ["http_401", false]);
  process.env.YUI_AUTH_SOCK = "/nowhere.sock";
  const gone = vendorPort("h1", load("h1"));
  await assert.rejects(gone.command("remo.signal", { id: "s" }), { code: "not_sent" });
  assert.deepEqual(await gone.read("poll", [{ action: "remo.devices", args: {} }]), [{ ok: false, code: "unavailable" }]);
});

test("one batch carries all vendors, each read with its own blob; a bad id does not refuse the others", async () => {
  await sealEverything();
  mod.state.vendor.calls.length = 0;
  const answers = await vendorPort("h1", load("h1")).read("poll", [
    { action: "remo.devices", args: {} },
    { action: "tuya.read", args: { kind: "status_batch", region: "jp", ids: ["d1"] } },
    { action: "tuya.read", args: { kind: "status", region: "jp", id: "../x" } },
    { action: "switchbot.status", args: { id: "s1" } },
  ]);
  assert.deepEqual(answers.map((a) => (a.ok ? "ok" : a.code)), ["ok", "ok", "refused", "no_key"]);
  assert.equal(mod.state.vendor.calls.length, 1);
  const reads = mod.state.vendor.calls[0].args.reads as { sealed: string }[];
  assert.deepEqual(reads.map((r) => mod.state.vendor.open(r.sealed)?.kind), ["remo", "tuya"]);
});

test("a sync asks again only for the reads that came late", async () => {
  const asked: string[][] = [];
  const port: VendorPort = {
    home: "h",
    command: async () => undefined,
    read: async (_p, reads) => {
      asked.push(reads.map((r) => String(r.args.id)));
      return reads.map((r): VendorAnswer => (asked.length === 1 && r.args.id !== "a" ? { ok: false, code: r.args.id === "b" ? "timeout" : "http_500" } : { ok: true, data: r.args.id }));
    },
  };
  const reads = ["a", "b", "c"].map((id) => ({ action: "switchbot.status", args: { id } }));
  assert.deepEqual(await readVendor(port, "sync", reads), [{ ok: true, data: "a" }, { ok: true, data: "b" }, { ok: false, code: "http_500" }]);
  assert.deepEqual(asked, [["a", "b", "c"], ["b"]]);
});

test("an infrared signal is sent again only when the vendor says that it does not exist", async () => {
  const device = { id: "nature:ir", nativeId: "ir", name: "扇風機", kind: "ir", connector: "nature" } as Device;
  let failure: string | undefined;
  let sent = 0;
  const port: VendorPort = {
    home: "h-ir",
    read: async () => [{ ok: true, data: [{ id: "ir", nickname: "扇風機", type: "IR", signals: [{ id: "s1", name: "オン" }] }] }],
    command: async () => {
      sent++;
      if (failure) throw new VendorError(failure, failure);
    },
  };
  await remoControl(port, device, { on: true }); // fills the cache
  sent = 0;
  failure = "unknown";
  await assert.rejects(remoControl(port, device, { on: true }), { code: "unknown" });
  assert.equal(sent, 1);
  failure = "http_404";
  await assert.rejects(remoControl(port, device, { on: true }));
  assert.equal(sent, 3);
});

test("the home key moves to its new item only after every home is sealed; the blobs and the Apple token survive", async () => {
  addUser(db, "u1");
  db.prepare("INSERT INTO apple_login_tokens VALUES ('u1', ?, 'a')").run(encryptJson(secretsKeyFromEnv(), { refreshToken: "r1" }));
  const wrapped = Buffer.from(["yui-home", "yuihome:home-secrets-v2", Buffer.from(KEY).toString("base64")].join("|")).toString("base64");
  writeHomeKey(db, wrapped, "yui-home");
  delete process.env.HOME_SECRETS_KEY;
  const start = () => initHomeSecrets({ YUI_AUTH_SOCK: mod.sock, YUI_ROTATE_HOME_KEY: "1" } as never, undefined, db);
  assert.equal(await start(), "module", "an old form is left");
  assert.equal(storedHomeKey(db)?.item, "yui-home");

  await sealEverything();
  const blobs = [stored("h1"), stored("h2")];
  resetHomeSecretsForTests();
  assert.equal(await start(), "rotated");
  assert.equal(storedHomeKey(db)?.item, "yui-backup");
  assert.notEqual(secretsKeyFromEnv().toString("hex"), KEY);
  assert.deepEqual([stored("h1"), stored("h2")], blobs);
  const token = db.prepare("SELECT refresh_token_enc t FROM apple_login_tokens").get() as { t: string };
  assert.deepEqual(decryptJson(secretsKeyFromEnv(), token.t), { refreshToken: "r1" });
  await pushBackup();
  assert.equal(JSON.parse(mod.store.get("/yuihome/latest.enc")!).item, "yui-backup");
  resetHomeSecretsForTests();
  assert.equal(await start(), "module", "the flag does nothing afterwards");
});
