import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { directPort, VendorError, vendorMessage, type VendorAnswer, type VendorKind, type VendorPort } from "../home/vendor-port.ts";
import type { LanVaults } from "../home/tuya-lan.ts";
import { moduleVendor, type VendorReply } from "./auth-module.ts";
import { isSealed, mergeIncomingCredentials, packCredentials, unpackCredentials, type SecretFields } from "./home-secrets.ts";
import { homeBelongsToLanOwner } from "./lan-owner.ts";
import { getSqlite } from "./sqlite.ts";

/**
 * The users' vendor keys: how they are stored, and the port that uses them (docs/vendor-key-contract.md).
 * Self-hosted: encrypted under the home key and used in this process. Hosted: blobs that only the authentication module opens.
 */
const FIELDS = {
  switchbot: { switchbotToken: "token", switchbotSecret: "secret" },
  remo: { natureToken: "token" },
  tuya: { tuyaAccessId: "accessId", tuyaSecret: "secret", tuyaUid: "uid" },
} as const;
const KINDS = Object.keys(FIELDS) as VendorKind[];
type KeyField = "switchbotToken" | "switchbotSecret" | "natureToken" | "tuyaAccessId" | "tuyaSecret" | "tuyaUid";
const fieldsOf = (kind: VendorKind) => Object.entries(FIELDS[kind]) as [KeyField, string][];

/** Longer than the module's own limits (a batch 20 s, a command 10 s), so its typed answer arrives first. */
const BATCH_MS = 30_000;
const CALL_MS = 15_000;

const authSock = () => process.env.YUI_AUTH_SOCK?.trim() || "";
const isId = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const isCode = (value: unknown): value is string => typeof value === "string" && /^[a-z_]{1,16}(_\d{1,6})?$/.test(value);

/** The code of an answer that is not "granted"; undefined when the module gave none. */
function codeOf(reply: VendorReply) {
  return isCode(reply.code) ? reply.code : undefined;
}

/* ---------- the stored value ---------- */

/** Reads, decides (which may take a call to the module) and writes only if nobody wrote in between; otherwise decides again on the newer value. */
async function changeCredentials(homeId: string, decide: (current: SecretFields) => SecretFields | null | Promise<SecretFields | null>) {
  const db = getSqlite();
  for (let i = 0; i < 5; i++) {
    const row = db.prepare("SELECT credentials_enc AS c FROM homes WHERE id = ?").get(homeId) as { c: string } | undefined;
    if (!row) throw new Error("家が無い");
    const next = await decide(unpackCredentials(row.c));
    if (!next) return;
    const done = db
      .prepare("UPDATE homes SET credentials_enc = ?, updated_at = ? WHERE id = ? AND credentials_enc = ?")
      .run(packCredentials(next), new Date().toISOString(), homeId, row.c);
    if (done.changes) return;
  }
  throw new VendorError("not_saved", "鍵の保存が重なりました。もう一度お試しください");
}

async function seal(sock: string, home: string, args: Record<string, unknown>): Promise<string> {
  let reply: VendorReply;
  try {
    reply = await moduleVendor(sock, { action: "seal", home, args }, CALL_MS);
  } catch {
    throw new VendorError("unavailable", "鍵を保存できませんでした。少し待ってからもう一度お試しください");
  }
  const sealed = (reply.result as { sealed?: unknown } | undefined)?.sealed;
  if (reply.outcome === "granted" && typeof sealed === "string") return sealed;
  // Refused by the grant (any outcome but "error") is a fault on our side; only an "error" can say that the value itself was not taken.
  const code = (reply.outcome === "error" && codeOf(reply)) || "unavailable";
  if (code === "refused") throw new VendorError(code, "この鍵は保存できない形です。コピーし直して、もう一度入れてください");
  throw new VendorError(code, code === "bad_blob" ? vendorMessage("", code) : "鍵を保存できませんでした。少し待ってからもう一度お試しください");
}

/** Keys as the user typed them; an empty field keeps what is saved. Hosted: sealed at once, merged with the saved blob inside the module. */
export async function saveTypedKeys(homeId: string, typed: Partial<SecretFields>) {
  await changeCredentials(homeId, async (current) => {
    const merged = mergeIncomingCredentials(current, typed);
    if (!current.sealed) return isDeepStrictEqual(merged, current) ? null : merged;
    if (merged.tuyaRegion === current.tuyaRegion && !KINDS.some((kind) => fieldsOf(kind).some(([field]) => merged[field]))) return null;
    const next = { ...current, tuyaRegion: merged.tuyaRegion, sealed: { ...current.sealed } };
    for (const kind of KINDS) {
      const filled = fieldsOf(kind).filter(([field]) => merged[field]);
      if (!filled.length) continue;
      const args = { kind, ...Object.fromEntries(filled.map(([field, name]) => [name, merged[field]])) };
      const base = next.sealed[kind];
      try {
        next.sealed[kind] = await seal(authSock(), homeId, base ? { ...args, base } : args);
      } catch (err) {
        // The saved blob no longer opens: a complete new set replaces it, a partial one cannot.
        if ((err as VendorError).code !== "bad_blob" || filled.length < fieldsOf(kind).length) throw err;
        next.sealed[kind] = await seal(authSock(), homeId, args);
      }
      next.sealed.saved = [...new Set([...next.sealed.saved, ...filled.map(([field]) => field)])];
    }
    return next;
  });
}

/** What a Smart Life sync learned. The user's keys are not touched: one saved during the sync stays. */
export async function saveSyncedTuya(homeId: string, region: string, local: SecretFields["tuyaLocal"]) {
  await changeCredentials(homeId, (current) => ({ ...current, tuyaRegion: region, tuyaLocal: Object.keys(local).length ? local : current.tuyaLocal }));
}

/** The module renewed a blob because its key was replaced. Kept only if the stored blob is still the one that was sent. */
function keepResealed(homeId: string, sent: string, resealed: unknown) {
  if (typeof resealed !== "string" || !resealed) return;
  changeCredentials(homeId, (current) => {
    if (!current.sealed) return null;
    const kind = KINDS.find((k) => current.sealed?.[k] === sent);
    if (kind) return { ...current, sealed: { ...current.sealed, [kind]: resealed } };
    const device = Object.entries(current.tuyaLocal).find(([, entry]) => entry.sealed === sent);
    return device ? { ...current, tuyaLocal: { ...current.tuyaLocal, [device[0]]: { ...device[1], sealed: resealed } } } : null;
  }).catch((err) => console.error("[yui] renewed vendor key not kept", homeId, err instanceof Error ? err.message : err));
}

/* ---------- the port ---------- */

export function vendorPort(homeId: string, credentials: SecretFields): VendorPort {
  return credentials.sealed ? sealedPort(authSock(), homeId, credentials.sealed) : directPort(homeId, credentials);
}

function sealedPort(sock: string, home: string, blobs: NonNullable<SecretFields["sealed"]>): VendorPort {
  const blobOf = (action: string) => blobs[action.split(".")[0] as VendorKind];
  return {
    home,
    async read(purpose, reads) {
      // One id the module does not take would refuse the whole batch, so it is answered here.
      const out: VendorAnswer[] = reads.map(({ action, args }) =>
        ({ ok: false, code: !blobOf(action) ? "no_key" : [args.id ?? "x", ...((args.ids as unknown[]) ?? [])].every(isId) ? "" : "refused" }));
      const asked = reads.flatMap((read, i) => ((out[i] as { code: string }).code === "" ? [i] : []));
      if (!asked.length) return out;
      let reply: VendorReply;
      try {
        reply = await moduleVendor(sock, { action: "batch", home, args: { purpose, reads: asked.map((i) => ({ ...reads[i], sealed: blobOf(reads[i].action) })) } }, BATCH_MS);
      } catch {
        reply = { outcome: "error", code: "unavailable" };
      }
      const answers = reply.outcome === "granted" && Array.isArray(reply.result) ? reply.result as Array<{ ok?: boolean; data?: unknown; code?: unknown; resealed?: unknown }> : [];
      asked.forEach((i, n) => {
        const answer = answers[n];
        out[i] = answer?.ok === true
          ? { ok: true, data: answer.data }
          : { ok: false, code: isCode(answer?.code) ? answer.code : codeOf(reply) ?? "unavailable" };
      });
      const renewed = new Map(asked.map((i, n) => [blobOf(reads[i].action)!, answers[n]?.resealed]));
      for (const [sent, resealed] of renewed) keepResealed(home, sent, resealed);
      return out;
    },
    async command(action, args) {
      const sealed = blobOf(action);
      const fail = (code: string) => new VendorError(code, vendorMessage(action, code));
      if (!sealed) throw fail("no_key");
      let reply: VendorReply;
      try {
        reply = await moduleVendor(sock, { action, home, args, sealed }, CALL_MS);
      } catch (err) {
        throw fail((err as { sent?: boolean }).sent ? "unknown" : "not_sent");
      }
      keepResealed(home, sealed, reply.resealed);
      // An answer without a code says nothing about a command that was handed over.
      if (reply.outcome !== "granted") throw fail(codeOf(reply) ?? "unknown");
    },
  };
}

/** The LAN protocol of a device whose local key is sealed: the module makes and reads the frames, Yui only moves them. */
export function lanVaults(home: string): LanVaults {
  return (id, sealed) => {
    const ask = async (action: string, items: Record<string, unknown>[]) => {
      let reply: VendorReply;
      try {
        reply = await moduleVendor(authSock(), { action, home, args: { items: items.map((item) => ({ id, sealed, ...item })) } }, CALL_MS);
      } catch {
        reply = { outcome: "error", code: "unavailable" };
      }
      const answers = reply.outcome === "granted" && Array.isArray(reply.result) ? reply.result as Array<Record<string, unknown>> : [];
      keepResealed(home, sealed, answers[0]?.resealed);
      return items.map((_, i) => {
        const answer = answers[i];
        if (answer?.ok === true) return answer;
        const code = isCode(answer?.code) ? answer.code : codeOf(reply) ?? "unavailable";
        if (code === "bad_key" || code === "bad_blob") throw new VendorError(code, "Smart Life 直結: 状態の暗号文を復号できません。接続タブで Smart Life を同期してください");
        if (code === "bad_frame") throw new VendorError(code, "Smart Life 直結: 応答を読めません");
        throw new VendorError(code, vendorMessage(action, code));
      });
    };
    return {
      async frames(version, requests) {
        const answers = await ask("tuya.lan.frame", requests.map(({ seq, dps }) => ({ version, seq, cmd: dps ? "control" : "query", ...(dps ? { dps } : {}) })));
        return answers.map((answer) => Buffer.from(String(answer.frame), "base64"));
      },
      async decode(version, frame) {
        const [answer] = await ask("tuya.lan.decode", [{ version, frame: frame.toString("base64") }]);
        return answer.dps as Record<string, unknown>;
      },
    };
  };
}

/* ---------- the switch ---------- */

/** `YUI_SEAL_VENDOR_KEYS`: one home id (the trial), then "all". Self-hosted Yui has no module and never seals. */
function sealing(homeId: string) {
  const value = authSock() && process.env.YUI_SEAL_VENDOR_KEYS?.trim();
  return value === "all" || value === homeId;
}

/** The first stored value of a new home. */
export function newCredentials(homeId: string, credentials: SecretFields): SecretFields {
  return sealing(homeId) ? { ...credentials, sealed: { saved: [] } } : credentials;
}

async function sealAll(sock: string, home: string, owner: string, old: SecretFields, db: DatabaseSync): Promise<SecretFields> {
  const sealed: NonNullable<SecretFields["sealed"]> = { saved: [] };
  for (const kind of KINDS) {
    const filled = fieldsOf(kind).filter(([field]) => old[field]);
    if (!filled.length) continue;
    sealed[kind] = await seal(sock, home, { kind, ...Object.fromEntries(filled.map(([field, name]) => [name, old[field]])) });
    sealed.saved.push(...filled.map(([field]) => field));
  }
  // Only the LAN owner's home can use local keys; the others lose theirs here.
  const tuyaLocal: SecretFields["tuyaLocal"] = {};
  if (homeBelongsToLanOwner(owner, db)) {
    for (const [deviceId, { localKey, dps }] of Object.entries(old.tuyaLocal)) {
      if (localKey) tuyaLocal[deviceId] = { sealed: await seal(sock, home, { kind: "tuya-local", deviceId, localKey }), dps };
    }
  }
  return { ...mergeIncomingCredentials({} as SecretFields, { tuyaRegion: old.tuyaRegion }), tuyaLocal, sealed };
}

/** At server start, before requests: each named home in one write. A home whose keys are sealed never goes back. */
export async function sealStoredKeys(db: DatabaseSync = getSqlite()) {
  const sock = authSock();
  const rows = (db.prepare("SELECT id, owner_user_id AS owner, credentials_enc AS c FROM homes").all() as { id: string; owner: string; c: string }[])
    .filter((row) => !isSealed(row.c) && sealing(row.id));
  const result = { sealed: 0, refused: 0, left: 0 };
  for (const [i, row] of rows.entries()) {
    try {
      const next = await sealAll(sock, row.id, row.owner, unpackCredentials(row.c), db);
      db.prepare("UPDATE homes SET credentials_enc = ? WHERE id = ? AND credentials_enc = ?").run(packCredentials(next), row.id, row.c);
      result.sealed++;
    } catch (err) {
      if (err instanceof VendorError && err.code === "unavailable") {
        // Requests wait for the start to end, so it does not wait for the module: the next start goes on from here.
        result.left = rows.length - i;
        break;
      }
      result.refused++;
      console.error("[yui] vendor keys of one home not sealed", row.id, err instanceof VendorError ? err.code : "unreadable");
    }
  }
  if (rows.length) console.warn(`[yui] vendor keys sealed: ${result.sealed} homes, refused ${result.refused}, left for the next start ${result.left}`);
  return result;
}
