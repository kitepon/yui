import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { collectUsage } from "./hosted-metrics.mjs";

test("home利用proxyと支払日の件数は集計値だけを返す", () => {
  const db = new DatabaseSync(":memory:");
  const now = Date.parse("2026-08-23T00:00:00.000Z");
  const day = 24 * 60 * 60 * 1000;
  db.exec(`
    CREATE TABLE "user" (id TEXT PRIMARY KEY);
    CREATE TABLE homes (updated_at TEXT NOT NULL, has_enabled_automation INTEGER NOT NULL, paid_until INTEGER);
    INSERT INTO "user" VALUES ('user-secret-1'), ('user-secret-2');
  `);
  const insert = db.prepare("INSERT INTO homes VALUES (?, ?, ?)");
  insert.run("2026-08-20T00:00:00.000Z", 1, now + 30 * day); // paid ahead
  insert.run("2026-06-01T00:00:00.000Z", 0, now - 6 * day); // in grace
  insert.run("2026-06-01T00:00:00.000Z", 0, now - 8 * day); // lapsed
  insert.run("2026-06-01T00:00:00.000Z", 0, null); // never paid
  const result = collectUsage(db, "2026-08-23T00:00:00.000Z");
  db.close();

  assert.deepEqual(result, {
    registered_users: 2,
    homes: 4,
    homes_updated_30d: 1,
    automation_enabled_homes: 1,
    paid_homes: 2,
  });
  assert.doesNotMatch(JSON.stringify(result), /user-secret/);
});
