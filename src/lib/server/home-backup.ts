import { HOME_KEY_NAME, RETIRED_HOME_KEY_NAME, moduleHttp, unwrapHomeKey } from "./auth-module.ts";
import { HOME_KEY_AAD_V2, storedHomeKey, writeHomeKey } from "./home-key.ts";
import { decryptJson, encryptJson, keepHomeKey, secretsKeyFromEnv } from "./home-secrets.ts";
import { claimWindowOpen, hostedEnabled } from "./hosted/config.ts";
import { ensureLanOwnerTable } from "./lan-owner.ts";
import { getSqlite } from "./sqlite.ts";

export const BACKUP_VERSION = 4;
const LATEST_KEY = "yuihome/latest.enc";

type Row = Record<string, unknown>;

export type HomeDump = {
  version: 1 | 2 | 3 | typeof BACKUP_VERSION;
  takenAt: string;
  user: Row[];
  account: Row[];
  homes: Row[];
  billing_customers?: Row[];
  apple_billing_accounts?: Row[];
  apple_subscriptions?: Row[];
  apple_notification_events?: Row[];
  billing_purchase_attempts?: Row[];
  apple_deleted_transactions?: Row[];
  apple_login_tokens?: Row[];
  deleted_users?: Row[];
  /** Hosted: the device keys that open each home, and the entries that may use LAN devices. */
  keyholes?: Row[];
  lan_owner_entries?: Row[];
};

type Table = "user" | "account" | "homes" | "billing_customers" |
  "apple_billing_accounts" | "apple_subscriptions" | "apple_notification_events" |
  "billing_purchase_attempts" | "apple_deleted_transactions" | "apple_login_tokens" |
  "deleted_users" | "keyholes" | "lan_owner_entries";

/** Hosted build: the authentication module holds the backup URL and secret (item "yui-backup"); the key never enters this process. */
const BACKUP_ITEM = "yui-backup";

function authSock() {
  return process.env.YUI_AUTH_SOCK?.trim() || "";
}

export function backupConfigured() {
  return Boolean(authSock() || (process.env.YUI_BACKUP_URL?.trim() && process.env.YUI_BACKUP_SECRET?.trim()));
}

function tableExists(sqlite: ReturnType<typeof getSqlite>, table: string): boolean {
  return Boolean(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

function tableRows(
  sqlite: ReturnType<typeof getSqlite>,
  table: Table,
): Row[] {
  if (!tableExists(sqlite, table)) return [];
  return sqlite.prepare(`SELECT * FROM "${table}"`).all() as Row[];
}

export function dumpHomeDb(sqlite = getSqlite()): HomeDump {
  const skipLegacy = hostedEnabled() && !claimWindowOpen();
  return {
    version: BACKUP_VERSION,
    takenAt: new Date().toISOString(),
    user: skipLegacy ? [] : tableRows(sqlite, "user"),
    account: skipLegacy ? [] : tableRows(sqlite, "account"),
    homes: tableRows(sqlite, "homes"),
    billing_customers: [],
    apple_billing_accounts: [],
    apple_subscriptions: [],
    apple_notification_events: [],
    billing_purchase_attempts: [],
    apple_deleted_transactions: [],
    apple_login_tokens: skipLegacy ? [] : tableRows(sqlite, "apple_login_tokens"),
    deleted_users: tableRows(sqlite, "deleted_users"),
    keyholes: tableRows(sqlite, "keyholes"),
    lan_owner_entries: tableRows(sqlite, "lan_owner_entries"),
  };
}

function insertRows(
  sqlite: ReturnType<typeof getSqlite>,
  table: Table,
  rows: Row[],
) {
  if (!rows.length || !tableExists(sqlite, table)) return;
  const cols = Object.keys(rows[0]);
  const quoted = cols.map((col) => `"${col}"`).join(", ");
  const placeholders = cols.map(() => "?").join(", ");
  const stmt = sqlite.prepare(`INSERT INTO "${table}" (${quoted}) VALUES (${placeholders})`);
  for (const row of rows) {
    stmt.run(...cols.map((col) => row[col] as string | number | bigint | null));
  }
}

/** The state at the dump, minus every owner deleted here since. `key` is the wrapped key the dump's credentials are encrypted under. */
export function applyHomeDump(dump: HomeDump, sqlite = getSqlite(), key?: { wrapped: string; item: string }) {
  if (dump.version !== 1 && dump.version !== 2 && dump.version !== 3 && dump.version !== BACKUP_VERSION) {
    throw new Error(`未対応のバックアップ版 ${String(dump.version)}`);
  }
  const here = tableRows(sqlite, "deleted_users");
  const tombstones = new Map([...(dump.deleted_users ?? []), ...here].map((row) => [String(row.user_id), row]));
  // Only a deletion made after the dump removes rows from it; an owner deleted before it may have come back since.
  const deletedSince = new Set(here.filter((row) => String(row.deleted_at) >= dump.takenAt).map((row) => String(row.user_id)));
  const activeRows = (rows: Row[] | undefined) => (rows ?? []).filter((row) =>
    !deletedSince.has(String(row.userId ?? row.user_id ?? row.owner_user_id ?? row.entry ?? row.id)));
  const clear = (t: string) => {
    if (tableExists(sqlite, t)) sqlite.exec(`DELETE FROM "${t}"`);
  };
  sqlite.exec("BEGIN");
  try {
    for (const t of [
      "session", "verification", "account", "billing_customers", "billing_purchase_attempts",
      "apple_login_tokens", "apple_notification_events", "apple_subscriptions",
      "apple_billing_accounts", "homes", "user", "apple_deleted_transactions",
    ]) {
      clear(t);
    }
    insertRows(sqlite, "user", activeRows(dump.user));
    insertRows(sqlite, "account", activeRows(dump.account));
    insertRows(sqlite, "homes", activeRows(dump.homes));
    insertRows(sqlite, "apple_login_tokens", activeRows(dump.apple_login_tokens));
    clear("deleted_users");
    insertRows(sqlite, "deleted_users", [...tombstones.values()]);
    // A dump from before these tables were copied says nothing about them, so the rows here stay.
    if (dump.keyholes) {
      clear("keyholes");
      insertRows(sqlite, "keyholes", activeRows(dump.keyholes));
    }
    if (dump.lan_owner_entries) {
      ensureLanOwnerTable(sqlite);
      clear("lan_owner_entries");
      insertRows(sqlite, "lan_owner_entries", activeRows(dump.lan_owner_entries));
    }
    if (key) writeHomeKey(sqlite, key.wrapped, key.item);
    clear("backup_hold");
    sqlite.exec("COMMIT");
  } catch (err) {
    sqlite.exec("ROLLBACK");
    throw err;
  }
}

function backupUrl(key: string) {
  const base = process.env.YUI_BACKUP_URL?.trim();
  if (!base) throw new Error("YUI_BACKUP_URL が無い");
  return `${base.replace(/\/+$/, "")}/${key}`;
}

function backupHeaders() {
  const secret = process.env.YUI_BACKUP_SECRET?.trim();
  if (!secret) throw new Error("YUI_BACKUP_SECRET が無い");
  return { authorization: `Bearer ${secret}` };
}

async function backupRequest(method: "GET" | "PUT", key: string, body?: Uint8Array<ArrayBuffer>) {
  const sock = authSock();
  if (sock) return moduleHttp(sock, BACKUP_ITEM, method, `/${key}`, body);
  const res = await fetch(backupUrl(key), {
    method,
    headers: body ? { ...backupHeaders(), "content-type": "application/octet-stream" } : backupHeaders(),
    body,
  });
  return { status: res.status, text: await res.text() };
}

export function packDump(dump: HomeDump) {
  return encryptJson(secretsKeyFromEnv(), dump);
}

/**
 * What is stored. Once the home key exists only wrapped, in the database that this copy is meant to survive, the wrapped key goes with the copy
 * (docs/home-key-contract.md); otherwise the bare ciphertext. Base64 never starts with "{".
 */
function packCopy(sqlite: ReturnType<typeof getSqlite>, dump: HomeDump) {
  const key = tableExists(sqlite, "home_key") ? storedHomeKey(sqlite) : undefined;
  const data = packDump(dump);
  return key ? JSON.stringify({ format: 2, item: key.item, wrapped: key.wrapped, aad: key.aad, data }) : data;
}

/** Opens a stored copy using only what the copy itself carries, as a restore after a lost database must. */
async function openCopy(text: string): Promise<{ dump: HomeDump; key?: { wrapped: string; item: string; text: string } }> {
  if (!text.startsWith("{")) return { dump: unpackDump(text) };
  const copy = JSON.parse(text) as Record<string, unknown>;
  if (copy.format !== 2 || (copy.item !== HOME_KEY_NAME && copy.item !== RETIRED_HOME_KEY_NAME) || copy.aad !== HOME_KEY_AAD_V2 || typeof copy.wrapped !== "string" || typeof copy.data !== "string") {
    throw new Error("バックアップの形が違う");
  }
  const sock = authSock();
  if (!sock) throw new Error("このバックアップを開くには YUI_AUTH_SOCK が要る");
  const keyText = await unwrapHomeKey(sock, copy.wrapped, HOME_KEY_AAD_V2, copy.item);
  return { dump: unpackDump(copy.data, secretsKeyFromEnv(keyText)), key: { wrapped: copy.wrapped, item: copy.item, text: keyText } };
}

export function unpackDump(packed: string, key = secretsKeyFromEnv()): HomeDump {
  const dump = decryptJson<HomeDump>(key, packed);
  if ((dump.version !== 1 && dump.version !== 2 && dump.version !== 3 && dump.version !== BACKUP_VERSION) || !Array.isArray(dump.user) || !Array.isArray(dump.homes)) {
    throw new Error("バックアップの中身が読めない");
  }
  return dump;
}

// Serialize backup uploads so an older in-flight snapshot never overwrites a newer deletion tombstone (SEC-136).
// Kept on globalThis: the build copies this file into more than one server chunk, and the runner and the request handlers must share one queue.
type PushInfo = { keys: string[]; takenAt: string; users: number; homes: number; keyholes: number };
const QUEUE = Symbol.for("yuihome.backupQueue");
const queue = ((globalThis as { [QUEUE]?: { last: Promise<unknown>; waiting?: Promise<PushInfo> } })[QUEUE] ??= { last: Promise.resolve() });

/** A database that was just created must not replace the copy of the one it took the place of (sqlite.ts sets the row; data loss). */
async function checkHold(sqlite: ReturnType<typeof getSqlite>) {
  if (!tableExists(sqlite, "backup_hold") || !sqlite.prepare("SELECT 1 FROM backup_hold").get()) return;
  const res = await backupRequest("GET", LATEST_KEY);
  if (res.status === 404) return;
  throw new Error(
    `新しいデータベースなので、前のバックアップを上書きしない（取得 ${res.status}）。戻すなら /api/ops/backup へ {"op":"restore"}、捨てるなら {"op":"backup"} を YUI_OPS_BACKUP_SECRET 付きで送る（deploy/README.md）`,
  );
}

async function pushBackupOnce(replace: boolean): Promise<PushInfo> {
  if (!backupConfigured()) throw new Error("バックアップ先が無い");
  const sqlite = getSqlite();
  if (!replace) await checkHold(sqlite);
  const dump = dumpHomeDb(sqlite);
  const packed = packCopy(sqlite, dump);
  const body = new TextEncoder().encode(packed);
  // 利用者情報を含むので世代は1つだけ。同じキーの上書きで、古い世代は残らない。
  const res = await backupRequest("PUT", LATEST_KEY, body);
  if (res.status < 200 || res.status > 299) {
    throw new Error(`バックアップ送信に失敗 ${LATEST_KEY} ${res.status} ${res.text}`);
  }
  const { dump: stored } = await pullLatest();
  if (stored.takenAt !== dump.takenAt) throw new Error("置いたバックアップが読み戻せない");
  if (tableExists(sqlite, "backup_hold")) sqlite.exec("DELETE FROM backup_hold");
  return { keys: [LATEST_KEY], takenAt: stored.takenAt, users: stored.user.length, homes: stored.homes.length, keyholes: stored.keyholes?.length ?? 0 };
}

/** Requests made while a push has not started yet share it. `replace`: an operator's explicit push, which may replace the copy of another database. */
export function pushBackup({ replace = false } = {}) {
  if (queue.waiting && !replace) return queue.waiting;
  const run: Promise<PushInfo> = queue.last.catch(() => undefined).then(() => {
    if (queue.waiting === run) queue.waiting = undefined;
    return pushBackupOnce(replace);
  });
  queue.waiting = run;
  queue.last = run;
  return run;
}

const RETRY_MS = 10 * 60 * 1000;

/** After a home or a device key was removed: the copy must not keep it until the next interval. A failure is retried until that interval takes over. */
export function pushBackupAfterRemoval(retries = 5) {
  if (!backupConfigured()) return;
  pushBackup().catch((err) => {
    console.error("[yui] backup after a removal failed", err);
    if (retries > 0) setTimeout(() => pushBackupAfterRemoval(retries - 1), RETRY_MS).unref();
  });
}

async function pullLatest() {
  if (!backupConfigured()) throw new Error("バックアップ先が無い");
  const res = await backupRequest("GET", LATEST_KEY);
  if (res.status < 200 || res.status > 299) throw new Error(`バックアップ取得に失敗 ${res.status} ${res.text}`);
  return openCopy(res.text);
}

/** Tables, wrapped key and key in memory change together, so the restored credentials always match the key in use. */
export async function restoreLatest(sqlite = getSqlite(), { needKey = false } = {}) {
  const { dump, key } = await pullLatest();
  if (needKey && !key) throw new Error("バックアップに家の鍵が入っていない");
  applyHomeDump(dump, sqlite, key);
  if (key) keepHomeKey(key.text);
  return { takenAt: dump.takenAt, homes: dump.homes.length };
}

let started = false;

export function startBackupRunner() {
  if (started) return;
  started = true;
  if (!backupConfigured()) {
    console.warn("[yui] backup skipped: YUI_BACKUP_URL / YUI_BACKUP_SECRET が無い");
    return;
  }
  const interval = Number(process.env.YUI_BACKUP_INTERVAL_MS ?? 60 * 60 * 1000);
  const kick = () => {
    void pushBackup()
      .then((info) => console.info("[yui] backup ok", info.takenAt, "homes", info.homes, "keyholes", info.keyholes))
      .catch((err) => console.error("[yui] backup failed", err));
  };
  setTimeout(kick, 15_000);
  setInterval(kick, Number.isFinite(interval) && interval > 0 ? interval : 60 * 60 * 1000);
}
