import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { HOME_KEY_NAME } from "./auth-module.ts";
import { decryptJson, encryptJson, isSealed } from "./home-secrets.ts";

export const HOME_KEY_AAD_V2 = "yuihome:home-secrets-v2";

export function storedHomeKey(db: DatabaseSync) {
  return db.prepare("SELECT wrapped, aad, item FROM home_key WHERE id = 1").get() as { wrapped: string; aad: string; item: string } | undefined;
}

export function writeHomeKey(db: DatabaseSync, wrapped: string, item: string, now = new Date()) {
  db.prepare(
    `INSERT INTO home_key (id, wrapped, aad, item, rotated_at) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET wrapped = excluded.wrapped, aad = excluded.aad, item = excluded.item, rotated_at = excluded.rotated_at`,
  ).run(wrapped, HOME_KEY_AAD_V2, item, now.toISOString());
}

/**
 * Replace the home key: everything that is encrypted under it is re-encrypted and the new wrapped key is stored, in one transaction.
 * `wrap` (the authentication module) runs first: if it fails nothing has changed. The caller then uses the returned new key in memory.
 */
export async function rotateHomeKey(
  db: DatabaseSync,
  oldKey: Buffer,
  wrap: (newKeyHex: string) => Promise<string>,
  now = new Date(),
) {
  const newKey = randomBytes(32);
  const wrapped = await wrap(newKey.toString("hex"));
  db.exec("BEGIN IMMEDIATE");
  try {
    // Sealed vendor keys are not under this key; the module alone opens them.
    const homes = (db.prepare("SELECT id, credentials_enc AS c FROM homes").all() as { id: string; c: string }[]).filter((h) => !isSealed(h.c));
    const setHome = db.prepare("UPDATE homes SET credentials_enc = ? WHERE id = ?");
    for (const h of homes) setHome.run(encryptJson(newKey, decryptJson(oldKey, h.c)), h.id);
    const tokens = db.prepare("SELECT user_id AS u, refresh_token_enc AS t FROM apple_login_tokens").all() as { u: string; t: string }[];
    const setToken = db.prepare("UPDATE apple_login_tokens SET refresh_token_enc = ? WHERE user_id = ?");
    for (const t of tokens) setToken.run(encryptJson(newKey, decryptJson(oldKey, t.t)), t.u);
    writeHomeKey(db, wrapped, HOME_KEY_NAME, now);
    db.exec("COMMIT");
    return { key: newKey, homes: homes.length, tokens: tokens.length };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
