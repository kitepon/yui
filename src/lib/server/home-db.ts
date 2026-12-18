import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { emptySnapshot, type HomeSnapshot } from "@/lib/home/snapshot";
import { migrateAutomation } from "@/lib/home/types";
import type { Device } from "@/lib/home/types";
import { normalizeDeviceGroups, pruneGroupStates, stampGroupOperation, type DeviceGroupStates } from "@/lib/home/device-group";
import { applyOverrides } from "@/lib/home/overrides";
import { daikinConfigured, isRetiredDaikinOutdoorId } from "@/lib/home/daikin";
import { tuyaLanDiscoveryStatus } from "@/lib/home/tuya-lan";
import {
  credentialFlags,
  decryptJson,
  encryptJson,
  mergeIncomingCredentials,
  normalizeCredentials,
  publicCredentials,
  secretsKeyFromEnv,
} from "./home-secrets";
import { getSqlite } from "./sqlite";
import { HOME_REFRESH_SECONDS } from "@/lib/home/control-tick";

type HomeRow = {
  id: string;
  owner_user_id: string;
  pair_pin: string;
  credentials_enc: string;
  body_json: string;
  has_enabled_automation: number;
};

function newPin() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function bodyOf(snap: HomeSnapshot) {
  const deviceGroups = normalizeDeviceGroups(snap.deviceGroups);
  return {
    devices: snap.devices,
    climate: snap.climate,
    connectors: snap.connectors,
    rooms: snap.rooms,
    overrides: snap.overrides,
    deviceOrder: snap.deviceOrder,
    scenes: snap.scenes,
    automations: snap.automations.map(migrateAutomation).filter((a): a is NonNullable<typeof a> => a != null),
    lastScene: snap.lastScene,
    lastRanAutomationId: snap.lastRanAutomationId ?? null,
    deviceGroups,
    deviceGroupStates: pruneGroupStates(deviceGroups, snap.deviceGroupStates),
    savedAt: snap.savedAt,
  };
}

function decodeRow(row: HomeRow): { id: string; ownerUserId: string; snap: HomeSnapshot } {
  const key = secretsKeyFromEnv();
  const body = JSON.parse(row.body_json) as Partial<HomeSnapshot>;
  const credentials = normalizeCredentials(
    decryptJson<Partial<HomeSnapshot["credentials"]>>(key, row.credentials_enc),
  );
  const base = emptySnapshot();
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    snap: {
      ...base,
      ...body,
      devices: (body.devices ?? base.devices).filter((d) => !isRetiredDaikinOutdoorId(d.id)),
      credentials,
      automations: (body.automations ?? []).map(migrateAutomation).filter((a): a is NonNullable<typeof a> => a != null),
      deviceGroups: normalizeDeviceGroups(body.deviceGroups),
      deviceGroupStates: body.deviceGroupStates ?? {},
      pairPin: row.pair_pin,
    },
  };
}

/**
 * 人が付けた名前と場所を機器へ当て直す。
 *
 * 各社の同期は毎回それぞれの元の名前で機器を差し替えるので、保存の直前に
 * 当て直さないと改名が静かに元へ戻る。結の画面だけでなく Alexa の表示も
 * 元に戻ってしまうため、保存の入口すべてがここを通る。
 */
function withOverrides(snap: HomeSnapshot): HomeSnapshot {
  return {
    ...snap,
    devices: applyOverrides(
      snap.devices.filter((d) => !isRetiredDaikinOutdoorId(d.id)),
      snap.overrides,
    ),
  };
}

function persistRow(id: string, ownerUserId: string, snap: HomeSnapshot) {
  const key = secretsKeyFromEnv();
  const now = new Date().toISOString();
  const has = snap.automations.some((a) => a.enabled) ? 1 : 0;
  getSqlite()
    .prepare(
      `INSERT INTO homes (id, owner_user_id, pair_pin, credentials_enc, body_json, has_enabled_automation, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         pair_pin = excluded.pair_pin,
         credentials_enc = excluded.credentials_enc,
         body_json = excluded.body_json,
         has_enabled_automation = excluded.has_enabled_automation,
         updated_at = excluded.updated_at`,
    )
    .run(
      id,
      ownerUserId,
      snap.pairPin,
      encryptJson(key, snap.credentials),
      JSON.stringify(bodyOf(snap)),
      has,
      now,
      now,
    );
}

/**
 * LAN 直結（ダイキン・オーデリック）は宛先をサーバーが持つので、
 * この結の持ち主にだけ見せる。他の利用者にはカードごと出さない。
 */
export function clientHome(snap: HomeSnapshot, host?: string | null, isOwner = false) {
  return {
    ...snap,
    credentials: publicCredentials(),
    tuyaRegion: snap.credentials.tuyaRegion,
    credentialFlags: credentialFlags(snap.credentials),
    host: host ?? snap.host,
    runner: true,
    refreshSeconds: HOME_REFRESH_SECONDS,
    odelicBridge: isOwner && Boolean(process.env.YUI_ODELIC_BRIDGE_URL),
    daikinDirect: isOwner && daikinConfigured(),
    tuyaLan: tuyaLanDiscoveryStatus(),
  };
}

export async function ensureHome(ownerUserId: string): Promise<{ id: string; snap: HomeSnapshot }> {
  const db = getSqlite();
  const existing = db.prepare("SELECT * FROM homes WHERE owner_user_id = ?").get(ownerUserId) as HomeRow | undefined;
  if (existing) return decodeRow(existing);

  const imported = await maybeImportLegacy(ownerUserId);
  if (imported) return imported;

  const snap = { ...emptySnapshot(), pairPin: newPin(), devices: [], automations: [] };
  const id = randomUUID();
  persistRow(id, ownerUserId, snap);
  return { id, snap };
}

async function maybeImportLegacy(ownerUserId: string): Promise<{ id: string; snap: HomeSnapshot } | null> {
  if (process.env.YUI_ALLOW_LEGACY_IMPORT?.trim() !== "1") return null;
  const count = getSqlite().prepare("SELECT COUNT(*) AS n FROM homes").get() as { n: number };
  if (count.n > 0) return null;
  const file = process.env.YUI_IMPORT_JSON?.trim() || process.env.YUI_DATA_FILE?.trim();
  if (!file) return null;
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as Partial<HomeSnapshot>;
    const base = emptySnapshot();
    const snap: HomeSnapshot = {
      ...base,
      ...raw,
      credentials: { ...base.credentials, ...raw.credentials },
      automations: (raw.automations ?? []).map(migrateAutomation).filter((a): a is NonNullable<typeof a> => a != null),
      pairPin: raw.pairPin || newPin(),
    };
    const id = randomUUID();
    persistRow(id, ownerUserId, snap);
    return { id, snap };
  } catch {
    return null;
  }
}

export async function loadHome(ownerUserId: string): Promise<{ id: string; snap: HomeSnapshot }> {
  return ensureHome(ownerUserId);
}

export async function saveHome(ownerUserId: string, patch: Partial<HomeSnapshot>): Promise<HomeSnapshot> {
  const cur = await ensureHome(ownerUserId);
  const next: HomeSnapshot = {
    ...cur.snap,
    ...patch,
    credentials: patch.credentials
      ? mergeIncomingCredentials(cur.snap.credentials, patch.credentials)
      : cur.snap.credentials,
    savedAt: new Date().toISOString(),
  };
  const saved = withOverrides(next);
  persistRow(cur.id, ownerUserId, saved);
  return saved;
}

/** `lan` と `live` 機器の識別子はサーバー同期・探索だけが付ける。クライアントからの差し替え・偽造を防ぐ（SEC-128）。 */
function keepServerDeviceIdentity(prev: HomeSnapshot["devices"], next: HomeSnapshot["devices"]) {
  const prevById = new Map(prev.map((d) => [d.id, d]));
  return next.map((d) => {
    const existing = prevById.get(d.id);
    if (existing?.source === "live") {
      return {
        ...d,
        ...deviceStateOf(existing),
        source: existing.source,
        connector: existing.connector,
        kind: existing.kind,
        nativeId: existing.nativeId,
        lan: existing.lan,
      };
    }
    // Never accept client-forged `lan` routing targets on non-live or newly pushed devices.
    const { lan: _ignoredLan, ...withoutLan } = d;
    return existing?.lan ? { ...withoutLan, lan: existing.lan } : withoutLan;
  });
}

export async function replaceHome(ownerUserId: string, next: HomeSnapshot): Promise<HomeSnapshot> {
  const home = await ensureHome(ownerUserId);
  const cur = readHomeRecord(home.id);
  if (!cur) throw new Error("家が無い");
  const prevById = new Map(cur.snap.automations.map((a) => [a.id, a]));
  const snap: HomeSnapshot = {
    ...next,
    devices: keepServerDeviceIdentity(cur.snap.devices, next.devices),
    credentials: mergeIncomingCredentials(cur.snap.credentials, next.credentials),
    pairPin: cur.snap.pairPin,
    lastRanAutomationId: next.lastRanAutomationId ?? cur.snap.lastRanAutomationId ?? null,
    // グループを知らない古い画面は項目ごと送ってこない。そのときは消さない。
    deviceGroups: next.deviceGroups ?? cur.snap.deviceGroups,
    deviceGroupStates: cur.snap.deviceGroupStates,
    automations: (next.automations ?? []).map((a) => {
      const prev = prevById.get(a.id);
      return {
        ...a,
        lastFiredKey: a.lastFiredKey ?? prev?.lastFiredKey,
        lastExecutedKey: a.lastExecutedKey ?? prev?.lastExecutedKey,
      };
    }),
    savedAt: new Date().toISOString(),
  };
  const saved = withOverrides(snap);
  persistRow(cur.id, ownerUserId, saved);
  return saved;
}

function readHomeRecord(homeId: string) {
  const row = getSqlite().prepare("SELECT * FROM homes WHERE id = ?").get(homeId) as HomeRow | undefined;
  return row ? decodeRow(row) : null;
}

export async function loadHomeRecord(homeId: string) {
  return readHomeRecord(homeId);
}

export async function saveHomeRecord(homeId: string, patch: Partial<HomeSnapshot>): Promise<HomeSnapshot> {
  const cur = readHomeRecord(homeId);
  if (!cur) throw new Error("家が無い");
  const next: HomeSnapshot = {
    ...cur.snap,
    ...patch,
    credentials: patch.credentials
      ? mergeIncomingCredentials(cur.snap.credentials, patch.credentials)
      : cur.snap.credentials,
    savedAt: new Date().toISOString(),
  };
  const saved = withOverrides(next);
  persistRow(homeId, cur.ownerUserId, saved);
  return saved;
}

const DEVICE_STATE_KEYS = ["on", "brightness", "temperature", "targetTemp", "targetHumidity", "fanSpeed", "fanSwing", "mode", "humidity", "outdoorTemp", "lux", "position", "online", "lan", "kind", "extra", "acModes", "botMode"] as const;

function deviceStateOf(device: Device): Partial<Device> {
  return Object.fromEntries(DEVICE_STATE_KEYS.map((key) => [key, device[key]]));
}

export function deviceStateChanges(before: Device, after: Device): Partial<Device> {
  return Object.fromEntries(DEVICE_STATE_KEYS.filter((key) => !isDeepStrictEqual(before[key], after[key])).map((key) => [key, after[key]]));
}

/**
 * 操作した機器の項目だけを、最新の家へ保存する。読取と書込の間に await を置かない。
 * 機器がグループに入っていれば、グループを動かした時刻も同じ書込で残す。
 */
export async function saveDeviceState(homeId: string, deviceId: string, patch: Partial<Device>): Promise<HomeSnapshot> {
  const cur = readHomeRecord(homeId);
  if (!cur) throw new Error("家が無い");
  if (!cur.snap.devices.some((device) => device.id === deviceId)) throw new Error("機器が無い");
  const now = new Date().toISOString();
  const saved = withOverrides({
    ...cur.snap,
    devices: cur.snap.devices.map((device) => device.id === deviceId ? { ...device, ...patch } : device),
    deviceGroupStates: stampGroupOperation(cur.snap.deviceGroups, cur.snap.deviceGroupStates, deviceId, now),
    savedAt: now,
  });
  persistRow(homeId, cur.ownerUserId, saved);
  return saved;
}

/**
 * グループの実行時の記録だけを、最新の家へ保存する。読取と書込の間に await を置かない。
 * `update` は最新の家を見て決める。null を返したら書かない。
 */
export async function saveDeviceGroupStates(
  homeId: string,
  update: (snap: HomeSnapshot) => DeviceGroupStates | null,
): Promise<HomeSnapshot> {
  const cur = readHomeRecord(homeId);
  if (!cur) throw new Error("家が無い");
  const deviceGroupStates = update(cur.snap);
  if (!deviceGroupStates) return cur.snap;
  const saved = withOverrides({ ...cur.snap, deviceGroupStates, savedAt: new Date().toISOString() });
  persistRow(homeId, cur.ownerUserId, saved);
  return saved;
}

/** Phase-3 F5: read id + updated_at without decrypting credentials or parsing body_json (for ETag / 304). */
export function readHomeMeta(ownerUserId: string): { id: string; updatedAt: string } | null {
  const row = getSqlite()
    .prepare("SELECT id, updated_at FROM homes WHERE owner_user_id = ?")
    .get(ownerUserId) as { id: string; updated_at: string } | undefined;
  return row ? { id: row.id, updatedAt: row.updated_at } : null;
}

/** 読取開始後に状態が更新された機器と、読み飛ばした機器の実状態を上書きしない。 */
export async function saveDeviceReadings(homeId: string, before: Device[], after: Device[], extra: Partial<Pick<HomeSnapshot, "climate">> = {}): Promise<HomeSnapshot> {
  const cur = readHomeRecord(homeId);
  if (!cur) throw new Error("家が無い");
  const baseline = new Map(before.map((device) => [device.id, device]));
  const incoming = new Map(after.map((device) => [device.id, device]));
  const devices = cur.snap.devices.map((device) => {
    const prev = baseline.get(device.id);
    const read = incoming.get(device.id);
    if (!prev || !read || !isDeepStrictEqual(deviceStateOf(device), deviceStateOf(prev))) return device;
    return { ...device, ...deviceStateChanges(prev, read) };
  });
  const additions = after.filter((device) => !baseline.has(device.id) && !cur.snap.devices.some((current) => current.id === device.id));
  const nextDevices = [...devices, ...additions];
  const candidate = withOverrides({ ...cur.snap, ...extra, devices: nextDevices });
  // Phase-3 F7: skip row rewrite + re-encryption when nothing actually changed.
  if (isDeepStrictEqual(bodyOf(candidate), bodyOf(cur.snap))) return cur.snap;
  const saved = { ...candidate, savedAt: new Date().toISOString() };
  persistRow(homeId, cur.ownerUserId, saved);
  return saved;
}

export function listAutomationHomeIds(): string[] {
  const rows = getSqlite()
    .prepare("SELECT id FROM homes WHERE has_enabled_automation = 1")
    .all() as Array<{ id: string }>;
  return rows.map((row) => row.id);
}
