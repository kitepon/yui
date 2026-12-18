import { moduleHttp } from "./auth-module.ts";
import { decryptJson, encryptJson, secretsKeyFromEnv } from "./home-secrets.ts";
import { claimWindowOpen, hostedEnabled } from "./hosted/config.ts";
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
};

type Table = "user" | "account" | "homes" | "billing_customers" |
  "apple_billing_accounts" | "apple_subscriptions" | "apple_notification_events" |
  "billing_purchase_attempts" | "apple_deleted_transactions" | "apple_login_tokens" |
  "deleted_users";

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

export function applyHomeDump(dump: HomeDump, sqlite = getSqlite()) {
  if (dump.version !== 1 && dump.version !== 2 && dump.version !== 3 && dump.version !== BACKUP_VERSION) {
    throw new Error(`未対応のバックアップ版 ${String(dump.version)}`);
  }
  const deleted = new Map<string, Row>();
  for (const row of [...tableRows(sqlite, "deleted_users"), ...(dump.deleted_users ?? [])]) {
    deleted.set(String(row.user_id), row);
  }
  const activeRows = (rows: Row[] | undefined) => (rows ?? []).filter((row) =>
    !deleted.has(String(row.userId ?? row.user_id ?? row.owner_user_id ?? row.id)));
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
    insertRows(sqlite, "deleted_users", [...deleted.values()]);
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

export function unpackDump(packed: string): HomeDump {
  const dump = decryptJson<HomeDump>(secretsKeyFromEnv(), packed);
  if ((dump.version !== 1 && dump.version !== 2 && dump.version !== 3 && dump.version !== BACKUP_VERSION) || !Array.isArray(dump.user) || !Array.isArray(dump.homes)) {
    throw new Error("バックアップの中身が読めない");
  }
  return dump;
}

// Serialize backup uploads so an older in-flight snapshot never overwrites a newer deletion tombstone (SEC-136).
let pushQueue: Promise<unknown> = Promise.resolve();

async function pushBackupOnce() {
  if (!backupConfigured()) throw new Error("バックアップ先が無い");
  const dump = dumpHomeDb();
  const packed = packDump(dump);
  const body = new TextEncoder().encode(packed);
  // 利用者情報を含むので世代は1つだけ。同じキーの上書きで、古い世代は残らない。
  const res = await backupRequest("PUT", LATEST_KEY, body);
  if (res.status < 200 || res.status > 299) {
    throw new Error(`バックアップ送信に失敗 ${LATEST_KEY} ${res.status} ${res.text}`);
  }
  const stored = await pullLatestDump();
  if (stored.takenAt !== dump.takenAt) throw new Error("置いたバックアップが読み戻せない");
  return { keys: [LATEST_KEY], takenAt: dump.takenAt, users: dump.user.length, homes: dump.homes.length };
}

export function pushBackup() {
  const run = pushQueue.catch(() => undefined).then(() => pushBackupOnce());
  pushQueue = run;
  return run;
}

export async function pullLatestDump(): Promise<HomeDump> {
  if (!backupConfigured()) throw new Error("バックアップ先が無い");
  const res = await backupRequest("GET", LATEST_KEY);
  if (res.status < 200 || res.status > 299) throw new Error(`バックアップ取得に失敗 ${res.status} ${res.text}`);
  return unpackDump(res.text);
}

export async function restoreLatest() {
  applyHomeDump(await pullLatestDump());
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
      .then((info) => console.info("[yui] backup ok", info.takenAt, "homes", info.homes))
      .catch((err) => console.error("[yui] backup failed", err));
  };
  setTimeout(kick, 15_000);
  setInterval(kick, Number.isFinite(interval) && interval > 0 ? interval : 60 * 60 * 1000);
}
