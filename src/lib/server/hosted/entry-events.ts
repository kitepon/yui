import type { DatabaseSync } from "node:sqlite";

function ensureLanOwnerTable(db: DatabaseSync): void {
  db.exec("CREATE TABLE IF NOT EXISTS lan_owner_entries (entry TEXT PRIMARY KEY)");
}

export type EntryEvent =
  | { type: "joined"; from: string; into: string }
  | { type: "emptied"; entry: string }
  | { type: "added" | "removed"; entry: string; key: string; role: "parent" | "child" };

/** A deleted home's random id is kept this long so that a restore of a backup written just before the deletion does not bring it back. */
export const TOMBSTONE_KEEP_MS = 2 * 24 * 60 * 60 * 1000;

/** Delete a home and every way into it. The home's history goes with it (cascade). The tombstone holds only the random id and the date. */
export function deleteHomeOf(db: DatabaseSync, owner: string, now = Date.now()) {
  ensureLanOwnerTable(db);
  const gone = Number(db.prepare("DELETE FROM homes WHERE owner_user_id = ?").run(owner).changes);
  db.prepare("DELETE FROM alexa_tokens WHERE user_id = ?").run(owner);
  db.prepare("DELETE FROM alexa_auth_codes WHERE user_id = ?").run(owner);
  db.prepare("DELETE FROM link_codes WHERE entry_id = ?").run(owner);
  db.prepare("DELETE FROM lan_owner_entries WHERE entry = ?").run(owner);
  if (gone) db.prepare("INSERT INTO deleted_users (user_id, deleted_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET deleted_at = excluded.deleted_at").run(owner, new Date(now).toISOString());
  return gone > 0;
}

/**
 * The library sends one "emptied" event whatever emptied the entry, so an emptied entry's home is deleted at once: nobody can reach it
 * and holding it would be holding it "just in case" (Miranda, 2026-11-28). The app says so before the last device leaves.
 */
export function handleEntryEvent(db: DatabaseSync, event: EntryEvent, now = Date.now()) {
  if (event.type !== "joined" && event.type !== "emptied") return;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (event.type === "emptied") {
      deleteHomeOf(db, event.entry, now);
    } else {
      const { from, into } = event as { from: string; into: string };
      if (db.prepare("SELECT 1 FROM homes WHERE owner_user_id = ?").get(into)) {
        deleteHomeOf(db, from, now);
      } else {
        ensureLanOwnerTable(db);
        db.prepare("UPDATE homes SET owner_user_id = ? WHERE owner_user_id = ?").run(into, from);
        db.prepare("UPDATE alexa_tokens SET user_id = ? WHERE user_id = ?").run(into, from);
        db.prepare("UPDATE alexa_auth_codes SET user_id = ? WHERE user_id = ?").run(into, from);
        db.prepare("UPDATE link_codes SET entry_id = ? WHERE entry_id = ?").run(into, from);
        db.prepare("UPDATE OR IGNORE lan_owner_entries SET entry = ? WHERE entry = ?").run(into, from);
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Account deletion, step 1: everything of this entry at once. */
export function deleteAccountData(db: DatabaseSync, entry: string, now = Date.now()) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const gone = deleteHomeOf(db, entry, now);
    db.exec("COMMIT");
    return gone;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** DELETE /api/account-data: only a parent device may wipe household data (child returns 403 not_parent). */
export function deleteAccountDataForOwner(db: DatabaseSync, owner: { id: string; role: string }, now = Date.now()): Response {
  if (owner.role !== "parent") {
    return Response.json({ error: "not_parent" }, { status: 403 });
  }
  const deleted = deleteAccountData(db, owner.id, now);
  return Response.json({ deleted }, { status: deleted ? 200 : 404 });
}

export function purgeTombstones(db: DatabaseSync, now = Date.now()) {
  return Number(db.prepare("DELETE FROM deleted_users WHERE deleted_at < ?").run(new Date(now - TOMBSTONE_KEEP_MS).toISOString()).changes);
}
