import { createHash, randomInt } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export const LINK_CODE_MS = 10 * 60 * 1000;
const PER_ENTRY_PER_HOUR = 5;
const FAILS_PER_WINDOW = 30;
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const MAX_SOURCES = 4096;

const hash = (code: string) => createHash("sha256").update(code.toUpperCase()).digest("hex");
const failsBySource = new Map<string, number[]>();

function pruneSource(source: string, now: number): number[] {
  const list = failsBySource.get(source);
  if (!list) return [];
  const cutoff = now - FAIL_WINDOW_MS;
  const kept = list.filter((ts) => ts >= cutoff);
  if (kept.length === 0) failsBySource.delete(source);
  else if (kept.length !== list.length) failsBySource.set(source, kept);
  return kept;
}

/** Made in the app by a signed request; typed on the Alexa linking page. One use, 10 minutes. */
export function makeLinkCode(db: DatabaseSync, entry: string, now = Date.now()) {
  const recent = db.prepare("SELECT COUNT(*) AS n FROM link_codes WHERE entry_id = ? AND created_at > ?").get(entry, now - 3600_000) as { n: number };
  if (recent.n >= PER_ENTRY_PER_HOUR) return null;
  // Used and expired rows stay for an hour so the hourly count sees them.
  db.prepare("DELETE FROM link_codes WHERE created_at < ?").run(now - 3600_000);
  let code = "";
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  db.prepare("INSERT INTO link_codes (code_hash, entry_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(hash(code), entry, now, now + LINK_CODE_MS);
  return code;
}

/**
 * The entry id the code was made for, or null (wrong, used, expired, or too many wrong tries from this source).
 * Failures are tracked per client source so one caller cannot block another user's valid code (SEC-239).
 */
export function consumeLinkCode(db: DatabaseSync, code: string, now = Date.now(), source = "default") {
  const key = source.trim() || "default";
  const fails = pruneSource(key, now);
  if (fails.length >= FAILS_PER_WINDOW) return null;
  const row = db.prepare("UPDATE link_codes SET used = 1 WHERE code_hash = ? AND used = 0 RETURNING entry_id AS e, expires_at AS x").get(hash(code)) as
    | { e: string; x: number }
    | undefined;
  if (!row || row.x < now) {
    if (!failsBySource.has(key) && failsBySource.size >= MAX_SOURCES) {
      const cutoff = now - FAIL_WINDOW_MS;
      for (const [k, list] of failsBySource) {
        const kept = list.filter((ts) => ts >= cutoff);
        if (kept.length === 0) failsBySource.delete(k);
        else if (kept.length !== list.length) failsBySource.set(k, kept);
      }
      if (failsBySource.size >= MAX_SOURCES) {
        const oldest = failsBySource.keys().next().value;
        if (oldest !== undefined) failsBySource.delete(oldest);
      }
    }
    fails.push(now);
    failsBySource.set(key, fails);
    return null;
  }
  return row.e;
}

export function resetLinkCodeFailuresForTests() {
  failsBySource.clear();
}
