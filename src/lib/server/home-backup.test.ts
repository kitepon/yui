import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { applyHomeDump, backupConfigured, dumpHomeDb, packDump, pushBackup, unpackDump } from "./home-backup.ts";
import { encryptJson, secretsKeyFromEnv } from "./home-secrets.ts";

const keyHex = "ab".repeat(32);
process.env.HOME_SECRETS_KEY = keyHex;
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");

function seed() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(join(root, "migrations/sqlite/0001_auth.sql"), "utf8"));
  db.exec(readFileSync(join(root, "migrations/sqlite/0002_homes.sql"), "utf8"));
  db.exec(readFileSync(join(root, "migrations/sqlite/0003_billing.sql"), "utf8"));
  db.exec(readFileSync(join(root, "migrations/sqlite/0006_apple_billing.sql"), "utf8"));
  db.exec(readFileSync(join(root, "migrations/sqlite/0007_billing_purchase.sql"), "utf8"));
  db.exec(readFileSync(join(root, "migrations/sqlite/0008_account_deletion.sql"), "utf8"));
  db.prepare(
    `INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt)
     VALUES (?, ?, ?, 0, ?, ?)`,
  ).run("user-1", "クオ", "quo@example.com", "2026-01-01", "2026-01-01");
  db.prepare(
    `INSERT INTO "account" (id, accountId, providerId, userId, password, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run("acc-1", "user-1", "credential", "user-1", "hashed", "2026-01-01", "2026-01-01");
  const cred = encryptJson(secretsKeyFromEnv(keyHex), { natureToken: "remo-secret" });
  db.prepare(
    `INSERT INTO homes (id, owner_user_id, pair_pin, credentials_enc, body_json, has_enabled_automation, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(
    "home-1",
    "user-1",
    "123456",
    cred,
    JSON.stringify({ rooms: [{ id: "r1", name: "居間" }] }),
    "2026-01-01",
    "2026-01-01",
  );
  db.prepare("INSERT INTO apple_billing_accounts (user_id, app_account_token, created_at) VALUES (?, ?, ?)")
    .run("user-1", "00000000-0000-0000-0000-000000000001", "2026-01-01");
  db.prepare(`INSERT INTO billing_purchase_attempts
    (user_id, attempt_id, provider, created_at) VALUES (?, ?, ?, ?)`)
    .run("user-1", "attempt-1", "apple", "2026-01-01");
  db.prepare(`INSERT INTO apple_subscriptions (
    original_transaction_id, user_id, transaction_id, product_id, environment, status,
    expires_at_ms, state_as_of_ms, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    "original-1", "user-1", "transaction-1", "dev.kitepon.yuihome.subscription.monthly",
    "Sandbox", 1, 1_800_000_000_000, 1_700_000_000_000, "2026-01-01",
  );
  db.prepare("INSERT INTO apple_login_tokens (user_id, refresh_token_enc, updated_at) VALUES (?, ?, ?)")
    .run("user-1", encryptJson(secretsKeyFromEnv(keyHex), { refreshToken: "apple-refresh-secret" }), "2026-01-01");
  db.prepare("INSERT INTO apple_deleted_transactions (original_transaction_id, deleted_at) VALUES (?, ?)")
    .run("deleted-original", "2026-01-01");
  db.prepare("INSERT INTO deleted_users (user_id, deleted_at) VALUES (?, ?)")
    .run("user-deleted", "2026-01-01");
  return db;
}

test("dump encrypts and restore puts rooms and login rows back", () => {
  const db = seed();
  const dump = dumpHomeDb(db);
  assert.equal(dump.user.length, 1);
  assert.equal(dump.homes.length, 1);
  assert.equal(dump.apple_login_tokens?.length, 1);
  assert.equal(dump.deleted_users?.length, 1);
  const packed = packDump(dump);
  assert.equal(packed.includes("quo@example.com"), false);
  assert.equal(packed.includes("remo-secret"), false);
  assert.equal(packed.includes("apple-refresh-secret"), false);

  db.exec(`DELETE FROM "apple_login_tokens"`);
  db.exec(`DELETE FROM "deleted_users"`);
  db.exec(`DELETE FROM "account"`);
  db.exec(`DELETE FROM "homes"`);
  db.exec(`DELETE FROM "user"`);
  assert.equal(dumpHomeDb(db).user.length, 0);

  applyHomeDump(unpackDump(packed), db);
  const restored = dumpHomeDb(db);
  assert.equal(restored.user[0]?.email, "quo@example.com");
  assert.equal(restored.account[0]?.password, "hashed");
  assert.equal(restored.homes[0]?.id, "home-1");
  assert.equal(restored.apple_login_tokens?.length, 1);
  assert.equal(restored.deleted_users?.[0]?.user_id, "user-deleted");
  assert.equal(String(restored.homes[0]?.body_json).includes("居間"), true);
});

test("削除済みアカウントは古いバックアップから復活しない", () => {
  const db = seed();
  const snapshot = dumpHomeDb(db);
  db.prepare(`DELETE FROM "user" WHERE id = ?`).run("user-1");
  db.prepare("INSERT INTO deleted_users (user_id, deleted_at) VALUES (?, ?)")
    .run("user-1", new Date().toISOString());
  applyHomeDump(snapshot, db);
  assert.equal(dumpHomeDb(db).user.length, 0);
  assert.equal(dumpHomeDb(db).homes.length, 0);
  assert.equal(dumpHomeDb(db).deleted_users?.length, 2);
});

test("hosted 引き継ぎ期限後は user/account/apple_login_tokens をバックアップへ書かない", () => {
  const db = seed();
  const prevHosted = process.env.YUI_HOSTED;
  const prevUntil = process.env.YUI_CLAIM_UNTIL;
  process.env.YUI_HOSTED = "1";
  process.env.YUI_CLAIM_UNTIL = "2020-01-01T00:00:00Z";
  try {
    const dump = dumpHomeDb(db);
    assert.equal(dump.user.length, 0);
    assert.equal(dump.account.length, 0);
    assert.equal(dump.apple_login_tokens?.length ?? 0, 0);
    assert.equal(dump.homes.length, 1);
  } finally {
    if (prevHosted === undefined) delete process.env.YUI_HOSTED;
    else process.env.YUI_HOSTED = prevHosted;
    if (prevUntil === undefined) delete process.env.YUI_CLAIM_UNTIL;
    else process.env.YUI_CLAIM_UNTIL = prevUntil;
  }
});

test("unknown dump version is refused", () => {
  const db = seed();
  assert.throws(() =>
    applyHomeDump({ version: 99, takenAt: "", user: [], account: [], homes: [] } as never, db),
  );
});

test("pushBackup keeps one generation: only latest.enc is written and read back", async () => {
  (globalThis as { __yuiSqlite__?: unknown }).__yuiSqlite__ = seed();
  process.env.YUI_BACKUP_URL = "https://backup.example/";
  process.env.YUI_BACKUP_SECRET = "s";
  const store = new Map<string, string>();
  const puts: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const key = new URL(url).pathname.slice(1);
    if (init?.method === "PUT") {
      puts.push(key);
      store.set(key, new TextDecoder().decode(init.body as Uint8Array));
      return new Response("ok");
    }
    return store.has(key) ? new Response(store.get(key)) : new Response("missing", { status: 404 });
  }) as typeof fetch;
  try {
    const info = await pushBackup();
    assert.deepEqual(puts, ["yuihome/latest.enc"]);
    assert.deepEqual(info.keys, ["yuihome/latest.enc"]);
  } finally {
    globalThis.fetch = realFetch;
    (globalThis as { __yuiSqlite__?: unknown }).__yuiSqlite__ = undefined;
  }
});

test("hosted: with YUI_AUTH_SOCK the backup goes through the module's http op and no secret is read", async () => {
  (globalThis as { __yuiSqlite__?: unknown }).__yuiSqlite__ = seed();
  const sock = join(mkdtempSync(join(tmpdir(), "yui-auth-")), "s.sock");
  const store = new Map<string, string>();
  const seen: string[] = [];
  const server = createServer((c) => {
    let buf = "";
    c.on("data", (d) => {
      buf += d;
      if (!buf.includes("\n")) return;
      const req = JSON.parse(buf.slice(0, buf.indexOf("\n")));
      seen.push(`${req.op} ${req.name} ${req.method} ${req.path}`);
      if (req.method === "PUT") store.set(req.path, req.body);
      const body = store.get(req.path);
      c.end(JSON.stringify(body === undefined ? { outcome: "granted", status: 404, body: "" } : { outcome: "granted", status: 200, body: req.method === "PUT" ? "" : body }) + "\n");
    });
  });
  await new Promise<void>((r) => server.listen(sock, r));
  const prev = { url: process.env.YUI_BACKUP_URL, secret: process.env.YUI_BACKUP_SECRET, sock: process.env.YUI_AUTH_SOCK };
  delete process.env.YUI_BACKUP_URL;
  delete process.env.YUI_BACKUP_SECRET;
  process.env.YUI_AUTH_SOCK = sock;
  try {
    assert.equal(backupConfigured(), true);
    const info = await pushBackup();
    assert.deepEqual(info.keys, ["yuihome/latest.enc"]);
    assert.deepEqual(seen, ["http yui-backup PUT /yuihome/latest.enc", "http yui-backup GET /yuihome/latest.enc"]);
  } finally {
    for (const [k, v] of [["YUI_BACKUP_URL", prev.url], ["YUI_BACKUP_SECRET", prev.secret], ["YUI_AUTH_SOCK", prev.sock]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    server.close();
    (globalThis as { __yuiSqlite__?: unknown }).__yuiSqlite__ = undefined;
  }
});
