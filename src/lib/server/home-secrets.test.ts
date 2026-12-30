import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_CREDENTIALS } from "../home/types.ts";
import {
  credentialFlags,
  decryptJson,
  encryptJson,
  mergeIncomingCredentials,
  normalizeCredentials,
  packCredentials,
  publicCredentials,
  secretsKeyFromEnv,
  unpackCredentials,
} from "./home-secrets.ts";

const empty = publicCredentials();
const key = secretsKeyFromEnv("0".repeat(64));

test("32-byte hex key", () => {
  assert.equal(secretsKeyFromEnv("ab".repeat(32)).length, 32);
});

test("encrypt roundtrip", () => {
  const packed = encryptJson(key, { natureToken: "secret-token" });
  assert.equal(packed.includes("secret-token"), false);
  assert.deepEqual(decryptJson(key, packed), { natureToken: "secret-token" });
});

test("empty incoming credentials do not wipe stored tokens", () => {
  const stored = { ...empty, natureToken: "keep-me" };
  const next = mergeIncomingCredentials(stored, { ...empty });
  assert.equal(next.natureToken, "keep-me");
});

test("a screen that never touched the keys does not overwrite the stored Smart Life region", () => {
  const next = mergeIncomingCredentials({ ...empty, tuyaRegion: "eu" }, { ...EMPTY_CREDENTIALS });
  assert.equal(next.tuyaRegion, "eu");
});

test("the region Japan, which does not exist, is taken as auto and never replaces a region that works", () => {
  const region = (stored: string, incoming: string) => mergeIncomingCredentials({ ...empty, tuyaRegion: stored }, { tuyaRegion: incoming }).tuyaRegion;
  assert.deepEqual([region("", "jp"), region("jp", ""), region("us", "jp"), region("jp", "eu")], ["auto", "auto", "us", "eu"]);
  process.env.HOME_SECRETS_KEY = "ab".repeat(32);
  for (const sealed of [undefined, { saved: [] }]) {
    assert.equal(unpackCredentials(packCredentials({ ...empty, tuyaRegion: "jp", sealed })).tuyaRegion, "auto");
  }
  delete process.env.HOME_SECRETS_KEY;
});

test("public credentials are empty and flags mark saved secrets", () => {
  const stored = { ...empty, switchbotToken: "tok", switchbotSecret: "sec" };
  const pub = publicCredentials();
  assert.equal(pub.switchbotToken, "");
  assert.equal(credentialFlags(stored).switchbotToken, true);
  assert.equal(credentialFlags(stored).natureToken, false);
  assert.equal(credentialFlags({ ...empty, tuyaRegion: "us" }).tuyaRegion, false);
});

test("tuyaLocal は画面から来ても取り込まない。古い行には空で埋まる", () => {
  const local = { eb70: { localKey: "0123456789abcdef", dps: { "1": "va_temperature" } } };
  const stored = { ...empty, tuyaAccessId: "id", tuyaLocal: local };
  const afterClient = mergeIncomingCredentials(stored, { tuyaLocal: { eb70: { localKey: "forged", dps: {} } }, tuyaSecret: "s" });
  assert.deepEqual(afterClient.tuyaLocal, local);
  assert.equal(afterClient.tuyaSecret, "s");
  const legacy = normalizeCredentials({ natureToken: "n" });
  assert.deepEqual(legacy.tuyaLocal, {});
  assert.equal(credentialFlags(stored).tuyaLocal, true);
  assert.equal(credentialFlags(empty).tuyaLocal, false);
  assert.deepEqual(publicCredentials().tuyaLocal, {}, "鍵はクライアントへ出さない");
});
