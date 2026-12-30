import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { pushBackup, restoreLatest } from "./home-backup.ts";
import { decryptJson, encryptJson, initHomeSecrets, resetHomeSecretsForTests, secretsKeyFromEnv } from "./home-secrets.ts";
import { deleteHomeOf } from "./hosted/entry-events.ts";
import { fakeAuthModule } from "./hosted/fake-auth-module.ts";
import { addHome, testDb } from "./hosted/test-db.ts";

const LATEST = "/yuihome/latest.enc";
type Db = ReturnType<typeof testDb>;
const setDb = (db: Db | undefined) => ((globalThis as { __yuiSqlite__?: Db }).__yuiSqlite__ = db);
let mod: Awaited<ReturnType<typeof fakeAuthModule>>;

beforeEach(async () => {
  mod = await fakeAuthModule();
  process.env.YUI_AUTH_SOCK = mod.sock;
  delete process.env.HOME_SECRETS_KEY;
});
afterEach(() => {
  mod.close();
  setDb(undefined);
  resetHomeSecretsForTests();
  delete process.env.YUI_AUTH_SOCK;
});

/** A hosted database after the key rotation, with one home, its device key and the LAN owner entry. */
async function hostedDb() {
  const db = testDb();
  await initHomeSecrets({ YUI_AUTH_SOCK: mod.sock, HOME_SECRETS_KEY: "ab".repeat(32), YUI_ROTATE_HOME_KEY: "1" } as never, undefined, db);
  addHome(db, "e1");
  db.prepare("UPDATE homes SET credentials_enc = ?").run(encryptJson(secretsKeyFromEnv(), { natureToken: "t1" }));
  db.prepare("INSERT INTO keyholes (key, entry, role, last_used_date) VALUES ('k1', 'e1', 'parent', '2026-12-30')").run();
  db.exec("CREATE TABLE lan_owner_entries (entry TEXT PRIMARY KEY); INSERT INTO lan_owner_entries VALUES ('e1')");
  setDb(db);
  return db;
}
const restoreStart = (db: Db, env = {}) => initHomeSecrets({ YUI_AUTH_SOCK: mod.sock, YUI_RESTORE_BACKUP: "1", ...env } as never, undefined, db);
const count = (db: Db, table: string) => (db.prepare(`SELECT count(*) n FROM ${table}`).get() as { n: number }).n;

test("hosted: a lost database comes back from the copy alone, with keys, credentials and LAN owner", async () => {
  await hostedDb();
  assert.equal((await pushBackup()).keyholes, 1);
  resetHomeSecretsForTests(); // the process and its database are gone

  const db = testDb();
  db.exec("CREATE TABLE backup_hold (id INTEGER); INSERT INTO backup_hold VALUES (1)");
  assert.equal(await restoreStart(db, { YUI_ROTATE_HOME_KEY: "1", HOME_SECRETS_KEY: "cd".repeat(32) }), "restored");
  const home = db.prepare("SELECT credentials_enc c FROM homes").get() as { c: string };
  assert.deepEqual(decryptJson(secretsKeyFromEnv(), home.c), { natureToken: "t1" });
  assert.deepEqual([count(db, "keyholes"), count(db, "lan_owner_entries"), count(db, "home_key"), count(db, "backup_hold")], [1, 1, 1, 0]);

  resetHomeSecretsForTests();
  assert.equal(await restoreStart(db), "module", "a flag left behind does nothing while the database is there");
});

test("hosted: a restore that cannot open the copy ends the start and leaves database and copy as they were", async () => {
  await hostedDb();
  await pushBackup();
  const good = mod.store.get(LATEST)!;
  const env = { HOME_SECRETS_KEY: "ab".repeat(32) }; // must not fall back to this and start empty
  const edited = (change: object) => JSON.stringify({ ...JSON.parse(good), ...change });
  for (const bad of [undefined, "xx", edited({ item: "other" }), edited({ aad: "other" }), edited({ wrapped: "AAAA" }), encryptJson(secretsKeyFromEnv("ab".repeat(32)), { version: 4, takenAt: "a", user: [], homes: [] })]) {
    if (bad === undefined) mod.store.delete(LATEST);
    else mod.store.set(LATEST, bad);
    const db = testDb();
    await assert.rejects(restoreStart(db, env), String(bad).slice(0, 40));
    assert.equal(count(db, "homes") + count(db, "home_key"), 0);
    assert.equal(mod.store.get(LATEST), bad);
  }
});

test("a push fails when the stored copy cannot be opened with the key it carries", async () => {
  const db = await hostedDb();
  db.exec("UPDATE home_key SET wrapped = 'AAAA'"); // the key in memory still works
  await assert.rejects(pushBackup());
});

test("an explicit restore over a database with another key also takes over the key of the copy", async () => {
  await hostedDb();
  await pushBackup();
  const other = await hostedDb();
  await restoreLatest(other);
  const home = other.prepare("SELECT credentials_enc c FROM homes").get() as { c: string };
  assert.deepEqual(decryptJson(secretsKeyFromEnv(), home.c), { natureToken: "t1" });
  resetHomeSecretsForTests();
  assert.equal(await restoreStart(other), "module");
  assert.deepEqual(decryptJson(secretsKeyFromEnv(), home.c), { natureToken: "t1" });
});

test("only a deletion after the dump keeps an owner out of a restore", async () => {
  const db = await hostedDb();
  deleteHomeOf(db, "e1", Date.now() - 60_000); // deleted, then set up again before the dump
  addHome(db, "e1");
  await pushBackup();
  await restoreLatest(db);
  assert.equal(count(db, "homes"), 1);
  deleteHomeOf(db, "e1", Date.now() + 1);
  await restoreLatest(db);
  assert.deepEqual([count(db, "homes"), count(db, "keyholes"), count(db, "deleted_users")], [0, 0, 1]);
});

test("a new database does not replace an existing copy until it is told to", async () => {
  const db = await hostedDb();
  db.exec("CREATE TABLE backup_hold (id INTEGER); INSERT INTO backup_hold VALUES (1)");
  mod.store.set(LATEST, "the copy of the lost database");
  await assert.rejects(pushBackup(), /YUI_OPS_BACKUP_SECRET/);
  assert.equal(mod.store.get(LATEST), "the copy of the lost database");
  await pushBackup({ replace: true });
  assert.equal(count(db, "backup_hold"), 0);

  db.exec("INSERT INTO backup_hold VALUES (1)");
  mod.store.delete(LATEST);
  await pushBackup();
  assert.equal(count(db, "backup_hold"), 0, "nothing to protect: the first copy is made at once");
});

test("a module that hangs up without an answer fails the push and does not block the next one", async () => {
  await hostedDb();
  mod.state.silent = true;
  await assert.rejects(pushBackup(), /without an answer/);
  mod.state.silent = false;
  await pushBackup();
});

test("pushes asked for while one is waiting share it", async () => {
  await hostedDb();
  const first = pushBackup();
  assert.equal(pushBackup(), first);
  const copy = (await import("./home-backup.ts?copy")) as typeof import("./home-backup.ts");
  const next = pushBackup();
  assert.equal(copy.pushBackup(), next, "a second copy of this file (the build makes one per server chunk) shares the queue");
  await first;
  assert.notEqual(pushBackup(), first);
  await pushBackup();
});
