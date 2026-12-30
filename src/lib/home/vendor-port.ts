import { createHash, createHmac, randomUUID } from "node:crypto";
import type { Credentials } from "./types.ts";

/**
 * The one way to a vendor (docs/vendor-key-contract.md). Two implementations of the same typed actions:
 * directPort here (self-hosted, the key is in this process) and sealedPort in server/vendor-keys.ts (hosted, the authentication module opens the key).
 */
export type VendorKind = "switchbot" | "remo" | "tuya";
export type VendorRead = { action: string; args: Record<string, unknown> };
export type VendorAnswer = { ok: true; data: unknown } | { ok: false; code: string; message?: string };
type Purpose = "poll" | "sync";

export interface VendorPort {
  /** Names the home in in-memory caches. */
  home: string;
  /** One answer per read, in order. Never throws: a failure is a code. */
  read(purpose: Purpose, reads: VendorRead[], signal?: AbortSignal): Promise<VendorAnswer[]>;
  /** Sent once. Throws a VendorError. */
  command(action: string, args: Record<string, unknown>): Promise<void>;
}

export class VendorError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** The command may have been carried out: not a failure, and not to be repeated blindly. By code: the build copies this file into more than one chunk. */
export function isUnknownResult(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === "unknown";
}

export function switchbotErrorMessage(statusCode: number, message: string) {
  if (statusCode === 161) {
    return "機器がオフラインです。ボットはハブ経由でないとクラウドから動かせません";
  }
  if (statusCode === 171) return "ハブがオフラインです";
  if (statusCode === 160) return "その操作には対応していません";
  return message ? `SwitchBot ${statusCode}: ${message}` : `SwitchBot ${statusCode}`;
}

function explainTuya(code?: number, msg?: string) {
  const text = (msg || "").trim();
  if (code === 1004 || /sign/i.test(text)) {
    return "署名エラーです。Access Secret が違うか、データセンターが合っていません。";
  }
  if (code === 1010 || /token/i.test(text)) {
    return "トークンの取得に失敗しました。Access ID / Secret を確認してください。";
  }
  if (code === 1106 || /permission/i.test(text)) {
    return "権限がありません。プロジェクトで Smart Life アカウントを QR 連携し、そのユーザーの UID を使ってください。";
  }
  if (code === 2008 || /not exist/i.test(text) || /user/i.test(text)) {
    return "UID が見つかりません。連携した Smart Life ユーザーの UID をコピーしてください。";
  }
  if (/data center|datacenter|region/i.test(text)) {
    return "データセンターが違います。接続タブでリージョンを切り替えてください。";
  }
  if (text) return `Tuya: ${text}${code != null ? ` (${code})` : ""}`;
  return code != null ? `Tuya: エラー ${code}` : "Tuya の同期に失敗しました";
}

/** Only bad_blob asks for the key again; every other fault on our side says that the saved key stays good. */
export function vendorMessage(action: string, code: string): string {
  const [, source, digits] = /^(vendor|http)_(\d+)$/.exec(code) ?? [];
  if (source === "vendor") {
    return action.startsWith("switchbot.") ? switchbotErrorMessage(Number(digits), "") : explainTuya(Number(digits));
  }
  if (source === "http") {
    if (!action.startsWith("remo.")) return `${action.startsWith("switchbot.") ? "SwitchBot" : "Tuya"}: HTTP ${digits}`;
    return digits === "401" ? "Nature Remo 401: アクセストークンを確認してください" : `Nature Remo ${digits}`;
  }
  if (code === "bad_blob") return "保存した鍵を開けませんでした。接続の設定で、この鍵をもう一度入れてください";
  if (code === "unknown") return "操作が届いたか確かめられませんでした。機器を見て確かめてください";
  if (code === "no_key") return "この接続の鍵がまだ保存されていません。鍵を入れてから同期してください";
  if (code === "timeout") return "時間内に返事がありませんでした。少し待ってからもう一度お試しください";
  return "いまは送れませんでした。保存した鍵はそのまま使えます。少し待ってからもう一度お試しください";
}

export function vendorFailure(read: VendorRead, answer: { code: string; message?: string }) {
  return new VendorError(answer.code, answer.message ?? vendorMessage(read.action, answer.code));
}

/** The module's bound of one call. */
const MAX_READS = 256;

/** Splits a long list, and in a sync asks once more for the reads that came back late. */
export async function readVendor(port: VendorPort, purpose: Purpose, reads: VendorRead[], signal?: AbortSignal) {
  const ask = async (list: VendorRead[]) => {
    const out: VendorAnswer[] = [];
    for (let i = 0; i < list.length; i += MAX_READS) out.push(...(await port.read(purpose, list.slice(i, i + MAX_READS), signal)));
    return out;
  };
  const answers = await ask(reads);
  if (purpose === "poll") return answers;
  const late = answers.flatMap((a, i) => (!a.ok && a.code === "timeout" ? [i] : []));
  if (late.length) {
    const again = await ask(late.map((i) => reads[i]));
    late.forEach((i, n) => { answers[i] = again[n]; });
  }
  return answers;
}

/* ---------- direct: the vendors called from this process ---------- */

const READ_MS = 20_000;
const COMMAND_MS = 10_000;
const PARALLEL = 5;
const SWITCHBOT = "https://api.switch-bot.com/v1.1";
const REMO = "https://api.nature.global/1";

export const TUYA_REGIONS = [
  { id: "us", label: "Western America (tuyaus)", host: "https://openapi.tuyaus.com" },
  { id: "eu", label: "Central Europe (tuyaeu)", host: "https://openapi.tuyaeu.com" },
  { id: "jp", label: "Japan (tuyajp)", host: "https://openapi.tuyajp.com" },
  { id: "we", label: "Western Europe", host: "https://openapi-weaz.tuyaeu.com" },
  { id: "in", label: "India (tuyain)", host: "https://openapi.tuyain.com" },
  { id: "cn", label: "China (tuyacn)", host: "https://openapi.tuyacn.com" },
] as const;

type Call = { action: string; command: boolean; signal: AbortSignal };
type Keys = Omit<Credentials, "tuyaLocal">;

const NEVER_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);

async function request(url: string, init: RequestInit, call: Call) {
  const fail = (code: string) => new VendorError(code, vendorMessage(call.action, code));
  if (call.signal.aborted) throw fail(call.command ? "not_sent" : "timeout");
  try {
    const res = await fetch(url, { ...init, signal: call.signal });
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      /* the caller decides what an answer without JSON means */
    }
    return { ok: res.ok, status: res.status, statusText: res.statusText, text, json };
  } catch (err) {
    if (NEVER_SENT.has(String((err as { cause?: { code?: string } }).cause?.code))) throw fail(call.command ? "not_sent" : "unavailable");
    throw fail(call.command ? "unknown" : call.signal.aborted ? "timeout" : "unavailable");
  }
}

/** An answer that is not the vendor's shape says nothing about a command. */
function unclear(res: { ok: boolean; status: number }, call: Call) {
  const code = !res.ok ? `http_${res.status}` : call.command ? "unknown" : "unavailable";
  return new VendorError(code, vendorMessage(call.action, code));
}

async function switchbot(keys: Keys, path: string, body: unknown, call: Call) {
  const token = keys.switchbotToken;
  const t = Date.now().toString();
  const nonce = randomUUID();
  const sign = createHmac("sha256", keys.switchbotSecret).update(token + t + nonce).digest("base64");
  const res = await request(SWITCHBOT + path, {
    headers: { Authorization: token, sign, t, nonce, "Content-Type": "application/json; charset=utf8" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  }, call);
  const json = res.json as { statusCode?: number; message?: string; body?: unknown } | undefined;
  const code = json?.statusCode;
  if (code !== undefined && code !== 100) throw new VendorError(`vendor_${code}`, switchbotErrorMessage(code, json?.message || res.statusText));
  if (!res.ok || code !== 100) throw unclear(res, call);
  return json?.body;
}

async function remo(keys: Keys, path: string, form: Record<string, string> | undefined, call: Call) {
  const res = await request(REMO + path, {
    headers: { Authorization: `Bearer ${keys.natureToken}` },
    ...(form ? { method: "POST", body: new URLSearchParams(form) } : {}),
  }, call);
  if (!res.ok) throw new VendorError(`http_${res.status}`, `Nature Remo ${res.status}: ${res.text.slice(0, 180)}`);
  if (!call.command && res.json === undefined) throw unclear(res, call);
  return res.json;
}

// Phase-3 F9: cache the Tuya access token per (host, accessId, secret) in memory until expiry.
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function tuyaRequest(host: string, keys: Keys, method: string, path: string, accessToken: string, payload: unknown, call: Call) {
  const t = Date.now().toString();
  const nonce = randomUUID();
  const body = payload === undefined ? "" : JSON.stringify(payload);
  const stringToSign = [method, createHash("sha256").update(body).digest("hex"), "", path].join("\n");
  const sign = createHmac("sha256", keys.tuyaSecret)
    .update(keys.tuyaAccessId + accessToken + t + nonce + stringToSign)
    .digest("hex")
    .toUpperCase();
  const res = await request(host + path, {
    method,
    headers: {
      client_id: keys.tuyaAccessId,
      sign,
      t,
      nonce,
      sign_method: "HMAC-SHA256",
      ...(accessToken ? { access_token: accessToken } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body } : {}),
  }, call);
  const json = res.json as { success?: boolean; code?: number; msg?: string; result?: unknown } | undefined;
  if (json?.success === false) throw new VendorError(`vendor_${json.code ?? 0}`, explainTuya(json.code, json.msg));
  if (json?.success !== true) throw unclear(res, call);
  return json.result;
}

/** Only "token invalid" (1010, not executed) is repeated once, with a new token. */
async function tuya(region: unknown, keys: Keys, method: string, path: string, payload: unknown, call: Call) {
  const host = TUYA_REGIONS.find((r) => r.id === region)?.host;
  if (!host) throw new VendorError("refused", "Smart Life のデータセンターが未確定です。接続タブで一度同期してください。");
  const cacheKey = createHash("sha256").update([host, keys.tuyaAccessId, keys.tuyaSecret].join("\0")).digest("hex");
  const token = async () => {
    const cached = tokenCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) return cached.token;
    const got = await tuyaRequest(host, keys, "GET", "/v1.0/token?grant_type=1", "", undefined, { ...call, command: false }) as { access_token: string; expire_time?: number };
    tokenCache.set(cacheKey, { token: got.access_token, expiresAt: Date.now() + Math.max(60_000, ((got.expire_time ?? 7200) - 60) * 1000) });
    return got.access_token;
  };
  try {
    return await tuyaRequest(host, keys, method, path, await token(), payload, call);
  } catch (err) {
    if (!(err instanceof VendorError) || err.code !== "vendor_1010") throw err;
    tokenCache.delete(cacheKey);
    return tuyaRequest(host, keys, method, path, await token(), payload, call);
  }
}

function tuyaPath(args: Record<string, unknown>, uid: string): string {
  const id = encodeURIComponent(String(args.id ?? ""));
  const user = encodeURIComponent(uid);
  const cursor = (name: string) => (args.cursor ? `&${name}=${encodeURIComponent(String(args.cursor))}` : "");
  switch (args.kind) {
    // Raw commas: Tuya checks the signature against the decoded query and answers 1004 for "%2C".
    case "status_batch": return `/v1.0/iot-03/devices/status?device_ids=${(args.ids as string[]).map(encodeURIComponent).join(",")}`;
    case "status": return `/v1.0/iot-03/devices/${id}/status`;
    case "device": return `/v1.0/iot-03/devices/${id}`;
    case "user_devices": return `/v1.0/users/${user}/devices`;
    case "associated_devices": return `/v1.0/iot-01/associated-users/actions/devices?uid=${user}`;
    case "iot03_devices": return "/v1.0/iot-03/devices?page_no=1&page_size=100";
    case "v13_devices": return `/v1.3/iot-03/devices?page_size=100${cursor("last_row_key")}`;
    case "v2_devices": return `/v2.0/cloud/thing/device?page_size=20${cursor("last_id")}`;
    case "homes": return `/v1.0/users/${user}/homes`;
    case "home_devices": return `/v1.0/homes/${id}/devices`;
    case "rooms": return `/v1.0/homes/${id}/rooms`;
    case "room_devices": return `/v1.0/homes/${id}/rooms/${encodeURIComponent(String(args.room))}/devices`;
    case "specifications": return `/v1.1/devices/${id}/specifications`;
    default: throw new VendorError("refused", vendorMessage("tuya.read", "refused"));
  }
}

function perform(keys: Keys, action: string, args: Record<string, unknown>, call: Call): Promise<unknown> {
  const { id, ...rest } = args;
  switch (action) {
    case "switchbot.devices": return switchbot(keys, "/devices", undefined, call);
    case "switchbot.status": return switchbot(keys, `/devices/${id}/status`, undefined, call);
    case "switchbot.command": return switchbot(keys, `/devices/${id}/commands`, { ...rest, commandType: "command" }, call);
    case "remo.devices": return remo(keys, "/devices", undefined, call);
    case "remo.appliances": return remo(keys, "/appliances", undefined, call);
    case "remo.aircon": return remo(keys, `/appliances/${id}/aircon_settings`, rest as Record<string, string>, call);
    case "remo.light": return remo(keys, `/appliances/${id}/light`, rest as Record<string, string>, call);
    case "remo.signal": return remo(keys, `/signals/${id}/send`, {}, call);
    case "tuya.read": return tuya(args.region, keys, "GET", tuyaPath(args, keys.tuyaUid), undefined, call);
    case "tuya.command": return tuya(args.region, keys, "POST", `/v1.0/iot-03/devices/${id}/commands`, { commands: args.commands }, call);
    default: throw new Error(`unknown vendor action ${action}`);
  }
}

export function directPort(home: string, keys: Keys): VendorPort {
  return {
    home,
    async read(_purpose, reads, outer) {
      const limit = AbortSignal.timeout(READ_MS);
      const signal = outer ? AbortSignal.any([limit, outer]) : limit;
      const out = new Array<VendorAnswer>(reads.length);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(PARALLEL, reads.length) }, async () => {
        while (next < reads.length) {
          const i = next++;
          const { action, args } = reads[i];
          try {
            out[i] = { ok: true, data: await perform(keys, action, args, { action, command: false, signal }) };
          } catch (err) {
            out[i] = { ok: false, code: err instanceof VendorError ? err.code : "unavailable", message: err instanceof Error ? err.message : String(err) };
          }
        }
      }));
      return out;
    },
    async command(action, args) {
      await perform(keys, action, args, { action, command: true, signal: AbortSignal.timeout(COMMAND_MS) });
    },
  };
}
