import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Credentials } from "@/lib/home/types";

export type SecretFields = Credentials;

const EMPTY: SecretFields = {
  natureToken: "",
  switchbotToken: "",
  switchbotSecret: "",
  tuyaAccessId: "",
  tuyaSecret: "",
  tuyaUid: "",
  tuyaRegion: "",
  tuyaLocal: {},
};

type StringKey = Exclude<keyof SecretFields, "tuyaLocal" | "sealed">;
const KEYS = (Object.keys(EMPTY) as (keyof SecretFields)[]).filter((k): k is StringKey => k !== "tuyaLocal");

// The home key may come from the authentication module (see initHomeSecrets); until then, or without a module, from the environment.
// Kept on globalThis: the build copies this file into more than one server chunk, and every copy must see the unwrapped key.
const HOME_KEY = Symbol.for("yuihome.unwrappedHomeKey");
const holder = globalThis as { [HOME_KEY]?: string };

type Module = {
  unwrap: (sock: string, wrapped: string, aad: string, item: string) => Promise<string>;
  wrap: (sock: string, keyText: string, aad: string) => Promise<string>;
};

type InitOptions = {
  /** Maximum time to wait for the authentication module socket at startup before failing. */
  waitMs?: number;
  /** Initial delay between unwrap retries. Doubles up to maxRetryDelayMs. */
  retryDelayMs?: number;
  maxRetryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const DEFAULT_AUTH_WAIT_MS = 120_000;
const DEFAULT_RETRY_DELAY_MS = 1_000;
const DEFAULT_MAX_RETRY_DELAY_MS = 5_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function unwrapWithRetry(
  mod: Module,
  sock: string,
  stored: { wrapped: string; aad: string; item: string },
  opts?: InitOptions,
): Promise<string> {
  const waitMs = opts?.waitMs ?? DEFAULT_AUTH_WAIT_MS;
  const maxDelay = opts?.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
  const sleep = opts?.sleep ?? defaultSleep;
  const now = opts?.now ?? Date.now;
  let delay = opts?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const deadline = now() + waitMs;
  let logged = false;

  for (;;) {
    try {
      return await mod.unwrap(sock, stored.wrapped, stored.aad, stored.item);
    } catch (err) {
      const remaining = deadline - now();
      if (remaining <= 0) throw err;
      if (!logged) {
        logged = true;
        console.warn("[yui] waiting for the authentication module to unwrap the home key...");
      }
      await sleep(Math.min(delay, remaining));
      delay = Math.min(delay * 2, maxDelay);
    }
  }
}

/**
 * At server start, before the first request and tick:
 * - YUI_AUTH_SOCK absent: the environment key, as before (self-hosted).
 * - the database holds a wrapped key: wait for the module to unwrap it; it lives in memory only.
 *   Never falls back to HOME_SECRETS_KEY once rotated (the old key cannot decrypt the database);
 *   if the module stays unreachable past the startup wait, startup fails so Docker restarts it.
 * - YUI_RESTORE_BACKUP=1 (one start, run by hand after a lost database), with neither a key nor a home stored: the backup copy is restored with the key
 *   it carries. It wins over a rotation, and a failure ends the start: starting empty instead would hide the loss.
 * - YUI_ROTATE_HOME_KEY=1 (one start, run by hand at the release): a fresh key replaces the old one everywhere, and only the new one is wrapped.
 *   The old one is HOME_SECRETS_KEY, or the stored key while its row still names the retired item and every home's vendor keys are sealed.
 * Before rotation (no wrapped key in the database), if the module cannot answer and HOME_SECRETS_KEY is present, that value is used and a warning is logged.
 */
export async function initHomeSecrets(
  env = process.env,
  mod?: Module,
  db?: import("node:sqlite").DatabaseSync,
  opts?: InitOptions,
) {
  const sock = env.YUI_AUTH_SOCK?.trim();
  if (!sock) return "env";
  const database = db ?? (await import("./sqlite.ts")).getSqlite();
  const { rotateHomeKey, storedHomeKey } = await import("./home-key.ts");
  const { RETIRED_HOME_KEY_NAME } = await import("./auth-module.ts");
  const stored = storedHomeKey(database);
  if (env.YUI_RESTORE_BACKUP === "1" && !stored && !database.prepare("SELECT 1 FROM homes LIMIT 1").get()) {
    const res = await (await import("./home-backup.ts")).restoreLatest(database, { needKey: true });
    console.warn(`[yui] backup restored: ${res.homes} homes, taken ${res.takenAt}. Remove YUI_RESTORE_BACKUP now`);
    return "restored";
  }
  try {
    const m = mod ?? (await loadModule());
    if (env.YUI_ROTATE_HOME_KEY === "1" && !stored) {
      const oldKey = secretsKeyFromEnv(env.HOME_SECRETS_KEY);
      const { HOME_KEY_AAD_V2 } = await import("./home-key.ts");
      const res = await rotateHomeKey(database, oldKey, (hex) => m.wrap(sock, hex, HOME_KEY_AAD_V2));
      holder[HOME_KEY] = res.key.toString("hex");
      console.warn(`[yui] home key rotated: ${res.homes} homes, ${res.tokens} tokens re-encrypted`);
      return "rotated";
    }
    if (!stored) throw new Error("no wrapped home key is stored (new or lost database: deploy/README.md, YUI_RESTORE_BACKUP)");
    const text = await unwrapWithRetry(m, sock, stored, opts);
    keepHomeKey(text);
    if (env.YUI_ROTATE_HOME_KEY === "1" && stored.item === RETIRED_HOME_KEY_NAME) return await replaceRetiredKey(database, sock, m, text);
    return "module";
  } catch (err) {
    if (stored || !env.HOME_SECRETS_KEY?.trim()) throw err;
    console.warn("[yui] the authentication module could not give the home key; using HOME_SECRETS_KEY from the environment");
    return "env";
  }
}

/** Step 3 of the switch (docs/vendor-key-contract.md). On any failure the start goes on with the stored key, and the next start tries again. */
async function replaceRetiredKey(db: import("node:sqlite").DatabaseSync, sock: string, m: Module, text: string) {
  const { rotateHomeKey, HOME_KEY_AAD_V2 } = await import("./home-key.ts");
  const left = (db.prepare("SELECT credentials_enc AS c FROM homes").all() as { c: string }[]).filter((h) => !isSealed(h.c)).length;
  if (left) {
    console.warn(`[yui] home key not replaced: ${left} homes still hold vendor keys in the old form`);
    return "module";
  }
  try {
    const res = await rotateHomeKey(db, secretsKeyFromEnv(text), (hex) => m.wrap(sock, hex, HOME_KEY_AAD_V2));
    keepHomeKey(res.key.toString("hex"));
    console.warn(`[yui] home key replaced: ${res.tokens} tokens re-encrypted`);
  } catch (err) {
    console.error("[yui] home key not replaced; the stored key stays in use", err);
    return "module";
  }
  try {
    // The old wrapped key and the old blobs must not stay readable in freed pages or the log.
    db.exec("VACUUM");
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch (err) {
    console.error("[yui] freed database pages not cleared", err);
  }
  return "rotated";
}

export function keepHomeKey(text: string) {
  secretsKeyFromEnv(text); // a value that is not a key is refused before it is kept
  holder[HOME_KEY] = text;
}

async function loadModule(): Promise<Module> {
  const m = await import("./auth-module.ts");
  return { unwrap: m.unwrapHomeKey, wrap: m.wrapHomeKey };
}

export function resetHomeSecretsForTests() {
  delete holder[HOME_KEY];
}

export function secretsKeyFromEnv(raw = holder[HOME_KEY] ?? process.env.HOME_SECRETS_KEY): Buffer {
  const value = raw?.trim();
  if (!value) {
    throw new Error("HOME_SECRETS_KEY が無い。32バイトの鍵を hex または base64 で渡す");
  }
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  const buf = Buffer.from(value, "base64");
  if (buf.length !== 32) throw new Error("HOME_SECRETS_KEY は 32 バイトである");
  return buf;
}

export function encryptJson(key: Buffer, value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const pt = Buffer.from(JSON.stringify(value), "utf8");
  const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString("base64");
}

export function decryptJson<T>(key: Buffer, packed: string): T {
  const buf = Buffer.from(packed, "base64");
  if (buf.length < 28) throw new Error("暗号文が短すぎる");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(pt.toString("utf8")) as T;
}

/** Hosted homes whose vendor keys only the authentication module can open; everything else is one ciphertext under the home key (base64 never starts with "{"). */
export function isSealed(stored: string) {
  return stored.startsWith("{");
}

/** homes.credentials_enc -> the keys, or the module's blobs in `sealed` (docs/vendor-key-contract.md, "Stored form"). */
export function unpackCredentials(stored: string): SecretFields {
  if (!isSealed(stored)) return normalizeCredentials(decryptJson<Partial<SecretFields>>(secretsKeyFromEnv(), stored));
  const { format, tuyaRegion, tuyaLocal, ...sealed } = JSON.parse(stored) as { format: number; tuyaRegion: string; tuyaLocal: SecretFields["tuyaLocal"] } & NonNullable<SecretFields["sealed"]>;
  if (format !== 2) throw new Error(`unknown credentials format ${format}`);
  return { ...EMPTY, tuyaRegion, tuyaLocal, sealed };
}

export function packCredentials(credentials: SecretFields): string {
  const { sealed, tuyaRegion, tuyaLocal } = credentials;
  return sealed ? JSON.stringify({ format: 2, ...sealed, tuyaRegion, tuyaLocal }) : encryptJson(secretsKeyFromEnv(), credentials);
}

/** 保存済みの行に無い項目（後から増えた tuyaLocal など）を埋める。 */
export function normalizeCredentials(stored: Partial<SecretFields> | undefined): SecretFields {
  return { ...EMPTY, ...stored, tuyaLocal: stored?.tuyaLocal ?? {} };
}

/** 空でない項目だけ上書きする。`tuyaLocal` は同期だけが書くので、画面から来ても取り込まない。 */
export function mergeIncomingCredentials(stored: SecretFields, incoming: Partial<SecretFields>): SecretFields {
  const next = normalizeCredentials(stored);
  for (const key of KEYS) {
    const value = incoming[key]?.trim() ?? "";
    if (value) next[key] = value;
  }
  return next;
}

export function hasKey(credentials: SecretFields, field: StringKey): boolean {
  return Boolean(credentials[field].trim()) || Boolean(credentials.sealed?.saved.includes(field));
}

export function credentialFlags(credentials: SecretFields): Record<Exclude<keyof SecretFields, "sealed">, boolean> {
  const flags = {} as Record<Exclude<keyof SecretFields, "sealed">, boolean>;
  for (const key of KEYS) {
    flags[key] = key === "tuyaRegion" ? hasKey(credentials, "tuyaAccessId") || hasKey(credentials, "tuyaUid") : hasKey(credentials, key);
  }
  flags.tuyaLocal = Object.keys(credentials.tuyaLocal ?? {}).length > 0;
  return flags;
}

export function publicCredentials(): SecretFields {
  return { ...EMPTY };
}
