#!/usr/bin/env node

import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

// Same grace as homePaid (src/lib/server/hosted/paid.ts); the date is the only billing fact the server keeps.
const GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export function collectUsage(db, nowIso = new Date().toISOString()) {
  const one = (sql, ...params) => db.prepare(sql).get(...params);
  return {
    registered_users: Number(one('SELECT COUNT(*) AS value FROM "user"').value),
    homes: Number(one("SELECT COUNT(*) AS value FROM homes").value),
    homes_updated_30d: Number(
      one(
        "SELECT COUNT(*) AS value FROM homes WHERE julianday(updated_at) >= julianday(?, '-30 days')",
        nowIso,
      ).value,
    ),
    automation_enabled_homes: Number(
      one("SELECT COUNT(*) AS value FROM homes WHERE has_enabled_automation = 1").value,
    ),
    paid_homes: Number(
      one("SELECT COUNT(*) AS value FROM homes WHERE paid_until + ? > ?", GRACE_MS, Date.parse(nowIso)).value,
    ),
  };
}

export function collectHostedMetrics() {
  const dbPath = process.env.YUI_SQLITE_PATH?.trim() || "/data/yui.sqlite";
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA query_only = ON");
  try {
    return {
      schema: "yui.hosted_metrics.v1",
      collected_at: new Date().toISOString(),
      definition:
        "Yui SQLiteのhome保存状態。homes_updated_30dは実操作人数ではなく、30日内に保存更新されたhome件数。paid_homesは支払日（猶予7日込み）が先にあるhome件数。契約はストアと端末が持ち、サーバーは契約を数えない",
      privacy: "集計値だけを出力し、氏名、email、user ID、home IDを出力しない",
      usage: collectUsage(db),
    };
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${JSON.stringify(collectHostedMetrics())}\n`);
}
