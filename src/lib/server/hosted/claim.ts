import type { DatabaseSync } from "node:sqlite";
import { isLanOwner, recordLanOwnerEntry } from "../lan-owner.ts";
import { deleteHomeOf } from "./entry-events.ts";

export class ClaimError extends Error {
  readonly status: 403 | 404 | 409;
  constructor(status: 403 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Move one legacy home to an entry. `legacyUserId` is already proven by the caller (the old login, once).
 * One transaction: re-key the home and the Alexa rows, then delete the legacy user (its sessions, accounts and Apple login tokens go with it).
 */
export function claimLegacyHome(db: DatabaseSync, entry: string, legacyUserId: string, now = Date.now()) {
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("SELECT 1 FROM homes WHERE owner_user_id = ?").get(entry)) throw new ClaimError(409, "entry_has_home");
    if (!db.prepare("SELECT 1 FROM homes WHERE owner_user_id = ?").get(legacyUserId)) throw new ClaimError(404, "no_legacy_home");
    const legacyUser = db.prepare('SELECT email FROM "user" WHERE id = ?').get(legacyUserId) as { email?: string } | undefined;
    if (isLanOwner(legacyUser?.email)) recordLanOwnerEntry(db, entry);
    db.prepare("UPDATE homes SET owner_user_id = ? WHERE owner_user_id = ?").run(entry, legacyUserId);
    db.prepare("UPDATE alexa_tokens SET user_id = ? WHERE user_id = ?").run(entry, legacyUserId);
    db.prepare("UPDATE alexa_auth_codes SET user_id = ? WHERE user_id = ?").run(entry, legacyUserId);
    db.prepare("INSERT INTO deleted_users (user_id, deleted_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET deleted_at = excluded.deleted_at").run(legacyUserId, new Date(now).toISOString());
    db.prepare('DELETE FROM "user" WHERE id = ?').run(legacyUserId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Tables of the old login and billing that hold nothing on hosted once the window has ended. */
const EMPTIED_AT_WINDOW_END = [
  "billing_customers", "billing_purchase_attempts", "apple_subscriptions", "apple_billing_accounts",
  "apple_deleted_transactions", "apple_notification_events", "stripe_webhook_events", "verification",
  "session", "account", "apple_login_tokens",
];

function existingTable(db: DatabaseSync, name: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

export function hasUnclaimedLegacyData(db: DatabaseSync): boolean {
  if (existingTable(db, "user") && db.prepare('SELECT 1 FROM "user" LIMIT 1').get()) return true;
  for (const t of EMPTIED_AT_WINDOW_END) {
    if (existingTable(db, t) && db.prepare(`SELECT 1 FROM "${t}" LIMIT 1`).get()) return true;
  }
  return false;
}

/**
 * The end of the claim window, run by code on the fixed end date: every unclaimed legacy home is deleted with the legacy rows,
 * the emptied tables are emptied, and the freed pages are overwritten (VACUUM). No legacy subject, e-mail, token or home remains.
 */
export function endClaimWindow(db: DatabaseSync, now = Date.now()) {
  db.exec("BEGIN IMMEDIATE");
  let users = 0;
  try {
    if (existingTable(db, "user")) {
      const ids = db.prepare('SELECT id FROM "user"').all() as { id: string }[];
      users = ids.length;
      for (const { id } of ids) deleteHomeOf(db, id, now);
      db.prepare('DELETE FROM "user"').run();
    }
    for (const t of EMPTIED_AT_WINDOW_END) {
      if (existingTable(db, t)) db.prepare(`DELETE FROM "${t}"`).run();
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.exec("VACUUM");
  return users;
}
