import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { collectUsage } from "./hosted-metrics.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const MIGRATIONS_DIR = join(REPO_ROOT, "migrations", "sqlite");
const SCRIPT_PATH = join(REPO_ROOT, "scripts", "hosted-metrics.mjs");

function applyAllMigrations(db) {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.ok(files.length >= 15, `expected >= 15 SQLite migrations, got ${files.length}`);
  for (const file of files) {
    db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
  }
}

test("hosted-metrics CLI and collectUsage match current SQLite schema after all migrations", () => {
  const dir = mkdtempSync(join(tmpdir(), "yui-metrics-smoke-"));
  const dbPath = join(dir, "yui.sqlite");
  try {
    const db = new DatabaseSync(dbPath);
    try {
      applyAllMigrations(db);

      const nowMs = Date.parse("2026-12-28T00:00:00.000Z");
      const nowIso = new Date(nowMs).toISOString();
      const recentIso = new Date(nowMs - 5 * 86_400_000).toISOString();
      const staleIso = new Date(nowMs - 45 * 86_400_000).toISOString();
      const futurePaidMs = nowMs + 10 * 86_400_000;
      const gracePaidMs = nowMs - 3 * 86_400_000; // inside 7-day grace
      const expiredPaidMs = nowMs - 10 * 86_400_000; // past 7-day grace

      db.prepare(
        `INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt)
         VALUES ('u1', 'Test', 'u1@example.test', 1, ?, ?)`,
      ).run(nowIso, nowIso);

      const insertHome = db.prepare(
        `INSERT INTO homes (id, owner_user_id, pair_pin, credentials_enc, body_json, has_enabled_automation, paid_until, created_at, updated_at)
         VALUES (?, ?, '123456', '{}', '{}', ?, ?, ?, ?)`,
      );
      insertHome.run("h1", "e1", 1, futurePaidMs, recentIso, recentIso);
      insertHome.run("h2", "e2", 0, gracePaidMs, recentIso, recentIso);
      insertHome.run("h3", "e3", 1, expiredPaidMs, staleIso, staleIso);

      const usage = collectUsage(db, nowIso);
      assert.deepEqual(usage, {
        registered_users: 1,
        homes: 3,
        homes_updated_30d: 2,
        automation_enabled_homes: 2,
        paid_homes: 2,
      });
    } finally {
      db.close();
    }

    // Smoke-test the actual CLI entrypoint that Site Intelligence runs inside the container.
    const stdout = execFileSync(process.execPath, [SCRIPT_PATH], {
      env: { ...process.env, YUI_SQLITE_PATH: dbPath },
      encoding: "utf8",
    });
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.schema, "yui.hosted_metrics.v1");
    assert.equal(typeof parsed.collected_at, "string");
    assert.equal(parsed.usage.registered_users, 1);
    assert.equal(parsed.usage.homes, 3);
    assert.equal(parsed.usage.automation_enabled_homes, 2);
    assert.equal(typeof parsed.usage.paid_homes, "number");
    assert.equal(stdout.includes("u1@example.test"), false, "metrics output must contain zero PII");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
