import { tuyaKindFromCategory } from "./ha-catalog.ts";
import type { DevicePatch } from "./device-patch.ts";
import type { AcMode, Device, FanSpeed, TuyaLocalDevice } from "./types";
import { readVendor, TUYA_REGIONS, vendorFailure, type VendorAnswer, type VendorPort, type VendorRead } from "./vendor-port.ts";

type RawDevice = {
  id?: string;
  devId?: string;
  device_id?: string;
  deviceId?: string;
  name?: string;
  online?: boolean;
  isOnline?: boolean;
  category?: string;
  product_name?: string;
  productName?: string;
  status?: Array<{ code: string; value: unknown }>;
  /** LAN 直結の鍵。機器一覧 API が返す。再ペアリングまで変わらない。 */
  local_key?: string;
  localKey?: string;
  /** hosted: the authentication module gives the key back only sealed. */
  sealedLocal?: string;
};

type LocalKey = Pick<TuyaLocalDevice, "localKey" | "sealed">;

function rawId(d: RawDevice) {
  return String(d.id || d.devId || d.device_id || d.deviceId || "");
}

/** 一覧の応答から機器 ID → Local Key を拾う。16 文字でないものは鍵として使えないので拾わない。 */
export function collectLocalKeys(raw: RawDevice[], into: Map<string, LocalKey>) {
  for (const d of raw) {
    const id = rawId(d);
    const key = d.local_key ?? d.localKey;
    if (id && d.sealedLocal) into.set(id, { sealed: d.sealedLocal });
    else if (id && typeof key === "string" && Buffer.byteLength(key, "utf8") === 16) into.set(id, { localKey: key });
  }
}

type SpecItem = { code?: string; dp_id?: number | string; dpId?: number | string };

/** `/v1.1/devices/{id}/specifications` の functions と status から dp 番号 → コードを作る。 */
export function dpMapFromSpecification(result: unknown): Record<string, string> {
  const dps: Record<string, string> = {};
  if (!result || typeof result !== "object") return dps;
  const obj = result as { functions?: SpecItem[]; status?: SpecItem[] };
  for (const item of [...(obj.status ?? []), ...(obj.functions ?? [])]) {
    const id = item.dp_id ?? item.dpId;
    if (item.code && id != null && dps[String(id)] == null) dps[String(id)] = item.code;
  }
  return dps;
}

function asDeviceList(result: unknown): RawDevice[] {
  if (Array.isArray(result)) return result as RawDevice[];
  if (!result || typeof result !== "object") return [];
  const obj = result as Record<string, unknown>;
  for (const key of ["devices", "list", "device_list", "data"]) {
    if (Array.isArray(obj[key])) return obj[key] as RawDevice[];
  }
  return [];
}

function asHomes(result: unknown): Array<{ home_id?: number; homeId?: number; name?: string }> {
  if (Array.isArray(result)) return result;
  if (result && typeof result === "object") {
    const obj = result as { homes?: unknown; list?: unknown };
    if (Array.isArray(obj.homes)) return obj.homes;
    if (Array.isArray(obj.list)) return obj.list;
  }
  return [];
}

function asRooms(result: unknown): Array<{ room_id?: number; roomId?: number; name?: string }> {
  if (Array.isArray(result)) return result;
  if (result && typeof result === "object") {
    const obj = result as { rooms?: unknown; list?: unknown };
    if (Array.isArray(obj.rooms)) return obj.rooms;
    if (Array.isArray(obj.list)) return obj.list;
  }
  return [];
}

type TuyaStatus = { code: string; value: unknown };

/** 水温・温度計。Tuya の標準 category。swtz は水温計、szjcy は水質（水温を含む）、wsdcg は温湿度。 */
const TEMP_SENSOR_CATS = new Set(["swtz", "szjcy", "wsdcg", "sz"]);
const WATER_TEMP_CATS = new Set(["swtz", "szjcy"]);
const TEMP_CODES = [
  "water_temp",
  "temp_current",
  "va_temperature",
  "temp_current_external",
  "temp_value",
  "sensor_temperature",
];
const HUMIDITY_CODES = ["humidity_value", "humidity_current", "va_humidity", "humidity"];
const LUX_CODES = ["illuminance", "bright_value"];
const BRIGHT_CODES = ["bright_value_v2", "bright_value", "bright_value_1"];
const POSITION_CODES = ["percent_control", "percent_control_2", "percent_state"];
const TEMP_SET_CODES = ["temp_set", "temp_set_f"];
const MODE_CODES = ["mode", "work_mode"];
const FAN_CODES = ["fan_speed_enum", "fan_speed", "windspeed"];

function kindFromCategory(cat: string): Device["kind"] {
  const mapped = tuyaKindFromCategory(cat);
  if (mapped !== "other") return mapped;
  if (TEMP_SENSOR_CATS.has(cat.toLowerCase())) return "sensor";
  return "other";
}

const AC_MODE_VOCAB: Array<[AcMode, string[]]> = [
  ["cool", ["cold", "cool"]],
  ["heat", ["hot", "heat", "warm"]],
  ["dry", ["wet", "dry", "dehumidify"]],
  ["fan", ["wind", "fan", "blow"]],
  ["auto", ["auto"]],
];

function tuyaModeToAc(value: unknown): AcMode | undefined {
  if (typeof value !== "string") return undefined;
  const lower = value.toLowerCase();
  for (const [mode, tokens] of AC_MODE_VOCAB) {
    if (tokens.includes(lower)) return mode;
  }
  return undefined;
}

function acModeToTuya(mode: AcMode, current: unknown): string {
  const tokens = AC_MODE_VOCAB.find(([m]) => m === mode)?.[1] ?? ["auto"];
  if (typeof current === "string") {
    for (const row of [
      ["cold", "hot", "wet", "wind", "auto"],
      ["cool", "heat", "dry", "fan", "auto"],
      ["COOL", "HEAT", "DRY", "FAN", "AUTO"],
    ]) {
      if (row.some((x) => x.toLowerCase() === current.toLowerCase())) {
        const idx = { cool: 0, heat: 1, dry: 2, fan: 3, auto: 4, humidify: 2 }[mode];
        return row[idx] ?? tokens[0];
      }
    }
  }
  return tokens[0];
}

function tuyaFanToSpeed(value: unknown): FanSpeed | undefined {
  if (typeof value === "number") {
    if (value <= 1) return "1";
    if (value === 2) return "2";
    if (value >= 3) return "3";
  }
  if (typeof value !== "string") return undefined;
  const v = value.toLowerCase();
  if (v === "auto") return "auto";
  if (v === "low" || v === "min" || v === "quiet") return "1";
  if (v === "middle" || v === "mid" || v === "medium") return "3";
  if (v === "high" || v === "max") return "5";
  if (v === "1" || v === "2" || v === "3" || v === "4" || v === "5") return v;
  return undefined;
}

function fanSpeedToTuya(speed: FanSpeed, current: unknown): unknown {
  if (typeof current === "number") {
    if (speed === "auto" || speed === "quiet" || speed === "1") return 1;
    if (speed === "2") return 2;
    return 3;
  }
  const v = String(current ?? "auto").toLowerCase();
  const mapped =
    speed === "auto" ? "auto" : speed === "quiet" || speed === "1" || speed === "2" ? "low" : speed === "3" ? "middle" : "high";
  if (v === "mid" && mapped === "middle") return "mid";
  if (typeof current === "string" && current === current.toUpperCase()) return mapped.toUpperCase();
  return mapped;
}

function invertCurtainPercent(category: string, percent: number) {
  // HA の CL / CLKG は inverted percentage（機器 0 = 開）
  if (category === "cl" || category === "clkg") return 100 - percent;
  return percent;
}

function brightnessToDevice(percent: number, current: unknown) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  const n = asNumber(current);
  if (n != null && n > 100) return Math.max(10, Math.min(1000, p * 10));
  if (n != null) return p;
  return Math.max(10, p * 10);
}

function brightnessFromDevice(value: number) {
  if (value > 100) return Math.max(0, Math.min(100, Math.round(value / 10)));
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isWaterName(name: string) {
  return /水温|水槽|アクアリウム|aquarium|pool\s*temp|water\s*temp/i.test(name);
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Tuya の温度・湿度は整数の十分の一（scale 1）が多い。100 未満はそのまま。 */
function scaleTenths(value: number) {
  if (Number.isInteger(value) && Math.abs(value) >= 100) return value / 10;
  return value;
}

function statusByCode(status: TuyaStatus[] | undefined) {
  const map = new Map<string, unknown>();
  for (const s of status ?? []) map.set(s.code, s.value);
  return map;
}

function firstReading(map: Map<string, unknown>, codes: string[]) {
  for (const code of codes) {
    const n = asNumber(map.get(code));
    if (n != null) return { code, value: n };
  }
  return undefined;
}

export function readingsFromTuyaStatus(status: TuyaStatus[] | undefined) {
  const map = statusByCode(status);
  const temp = firstReading(map, TEMP_CODES);
  const humidity = firstReading(map, HUMIDITY_CODES);
  const lux = firstReading(map, LUX_CODES);
  return {
    temperature: temp ? scaleTenths(temp.value) : undefined,
    humidity: humidity ? scaleTenths(humidity.value) : undefined,
    lux: lux?.value,
    water: Boolean(map.has("water_temp") || temp?.code === "water_temp"),
  };
}

function guessRoom(name: string, hinted?: string) {
  if (hinted?.trim()) return hinted.trim();
  if (/寝室|ベッド/.test(name)) return "寝室";
  if (/玄関/.test(name)) return "玄関";
  if (/リビング|居間/.test(name)) return "リビング";
  return "その他";
}

export function mapTuyaDevices(raw: RawDevice[], roomHint?: string): Device[] {
  const devices: Device[] = [];
  for (const d of raw) {
    const nativeId = String(d.id || d.devId || d.device_id || d.deviceId || "");
    if (!nativeId) continue;
    const name = d.name || d.product_name || d.productName || nativeId;
    const cat = (d.category || "").toLowerCase();
    const reading = readingsFromTuyaStatus(d.status);
    const water = WATER_TEMP_CATS.has(cat) || isWaterName(name) || reading.water;
    let kind = kindFromCategory(cat);
    if (kind === "other" && (reading.temperature != null || water)) kind = "sensor";
    const status = d.status ?? [];
    const switchStatus =
      pickSwitchStatus(status, kind) ??
      status.find((s) => s.code === "switch_1" || s.code === "switch" || s.code === "switch_led");
    const bright = firstReading(statusByCode(status), BRIGHT_CODES);
    const pos = firstReading(statusByCode(status), POSITION_CODES);
    const tempSet = firstReading(statusByCode(status), TEMP_SET_CODES);
    const modeRaw = status.find((s) => MODE_CODES.includes(s.code));
    const fanRaw = status.find((s) => FAN_CODES.includes(s.code));
    devices.push({
      id: `smartlife:${nativeId}`,
      name,
      room: guessRoom(name, roomHint),
      extra: water ? "水温" : d.category || d.product_name || d.productName,
      brand: "smartlife",
      kind,
      online: Boolean(d.online ?? d.isOnline),
      source: "live",
      nativeId,
      connector: "smartlife",
      on: typeof switchStatus?.value === "boolean" ? switchStatus.value : false,
      brightness: kind === "light" && bright ? brightnessFromDevice(bright.value) : undefined,
      position: kind === "curtain" && pos ? invertCurtainPercent(cat, pos.value) : undefined,
      targetTemp: kind === "ac" && tempSet ? scaleTenths(tempSet.value) : undefined,
      mode: kind === "ac" ? tuyaModeToAc(modeRaw?.value) : undefined,
      fanSpeed: kind === "ac" ? tuyaFanToSpeed(fanRaw?.value) : undefined,
      temperature: reading.temperature,
      humidity: reading.humidity,
      lux: kind === "sensor" ? reading.lux : firstReading(statusByCode(status), ["illuminance"])?.value,
    });
  }
  return devices;
}

function mergeDevices(into: Map<string, Device>, list: Device[]) {
  for (const d of list) {
    const prev = into.get(d.nativeId);
    if (!prev) {
      into.set(d.nativeId, d);
      continue;
    }
    into.set(d.nativeId, {
      ...prev,
      ...d,
      room: prev.room !== "その他" ? prev.room : d.room,
      kind: prev.kind !== "other" ? prev.kind : d.kind,
      extra: d.extra === "水温" || prev.extra === "水温" ? "水温" : d.extra || prev.extra,
      temperature: d.temperature ?? prev.temperature,
      humidity: d.humidity ?? prev.humidity,
      lux: d.lux ?? prev.lux,
      brightness: d.brightness ?? prev.brightness,
      position: d.position ?? prev.position,
      targetTemp: d.targetTemp ?? prev.targetTemp,
      mode: d.mode ?? prev.mode,
      fanSpeed: d.fanSpeed ?? prev.fanSpeed,
    });
  }
}

function asStatusList(result: unknown): TuyaStatus[] {
  if (Array.isArray(result)) return result as TuyaStatus[];
  if (result && typeof result === "object") {
    const obj = result as { status?: unknown; result?: unknown };
    if (Array.isArray(obj.status)) return obj.status as TuyaStatus[];
    if (Array.isArray(obj.result)) return obj.result as TuyaStatus[];
  }
  return [];
}

export function tuyaSwitchCode(codes: string[], kind: Device["kind"]) {
  const preferred =
    kind === "light"
      ? ["switch_led", "switch_led_1", "light", "switch_1", "switch"]
      : kind === "ac"
        ? ["switch", "switch_1"]
        : ["switch_1", "switch", "switch_led"];
  for (const code of preferred) {
    if (codes.includes(code)) return code;
  }
  return codes.find((code) => code.startsWith("switch") || code === "light");
}

function pickSwitchStatus(status: TuyaStatus[], kind: Device["kind"]) {
  const bools = status.filter((s) => typeof s.value === "boolean");
  const code = tuyaSwitchCode(bools.map((s) => s.code), kind);
  return bools.find((s) => s.code === code);
}

function pickStatus(status: TuyaStatus[], codes: string[]) {
  for (const code of codes) {
    const hit = status.find((s) => s.code === code);
    if (hit) return hit;
  }
  return undefined;
}

/** 機器が持つ DP だけを見て、結の操作を Tuya commands へ写す。 */
export function tuyaCommandsFromPatch(
  status: TuyaStatus[],
  device: Device,
  cmd: DevicePatch,
): Array<{ code: string; value: unknown }> {
  const commands: Array<{ code: string; value: unknown }> = [];
  const category = (device.extra ?? "").toLowerCase();

  if (cmd.on !== undefined) {
    const sw = pickSwitchStatus(status, device.kind);
    if (sw) commands.push({ code: sw.code, value: cmd.on });
  }

  if (cmd.brightness != null) {
    const bright = pickStatus(status, BRIGHT_CODES);
    if (bright) commands.push({ code: bright.code, value: brightnessToDevice(cmd.brightness, bright.value) });
  }

  if (cmd.position != null) {
    const pos = pickStatus(status, ["percent_control", "percent_control_2"]) ?? pickStatus(status, POSITION_CODES);
    if (pos) {
      const sent = invertCurtainPercent(category, cmd.position);
      commands.push({ code: pos.code === "percent_state" ? "percent_control" : pos.code, value: sent });
    }
  }

  if (cmd.targetTemp != null) {
    const temp = pickStatus(status, TEMP_SET_CODES);
    if (temp) {
      const current = asNumber(temp.value);
      const value =
        current != null && Number.isInteger(current) && Math.abs(current) >= 100
          ? Math.round(cmd.targetTemp * 10)
          : cmd.targetTemp;
      commands.push({ code: temp.code, value });
    }
  }

  if (cmd.mode) {
    const mode = pickStatus(status, MODE_CODES);
    if (mode) commands.push({ code: mode.code, value: acModeToTuya(cmd.mode, mode.value) });
  }

  if (cmd.fanSpeed) {
    const fan = pickStatus(status, FAN_CODES);
    if (fan) commands.push({ code: fan.code, value: fanSpeedToTuya(cmd.fanSpeed, fan.value) });
  }

  return commands;
}

function applyReadings(device: Device, status: TuyaStatus[]) {
  const reading = readingsFromTuyaStatus(status);
  if (reading.temperature != null) device.temperature = reading.temperature;
  if (reading.humidity != null) device.humidity = reading.humidity;
  if (reading.lux != null) device.lux = reading.lux;
  if (reading.water || isWaterName(device.name)) device.extra = "水温";
  if (device.kind === "other" && reading.temperature != null) device.kind = "sensor";
}

/** 一覧の古い値があっても、status の読み取りで上書きする。 */
export function applyTuyaStatus(device: Device, status: TuyaStatus[]) {
  applyReadings(device, status);
  const sw = pickSwitchStatus(status, device.kind);
  if (sw) device.on = sw.value as boolean;
  const map = statusByCode(status);
  const bright = firstReading(map, BRIGHT_CODES);
  const position = firstReading(map, POSITION_CODES);
  const temp = firstReading(map, TEMP_SET_CODES);
  if (device.kind === "light" && bright) device.brightness = brightnessFromDevice(bright.value);
  if (device.kind === "curtain" && position) device.position = invertCurtainPercent((device.extra ?? "").toLowerCase(), position.value);
  if (device.kind === "ac") {
    if (temp) device.targetTemp = scaleTenths(temp.value);
    const mode = tuyaModeToAc(pickStatus(status, MODE_CODES)?.value);
    const fan = tuyaFanToSpeed(pickStatus(status, FAN_CODES)?.value);
    if (mode) device.mode = mode;
    if (fan) device.fanSpeed = fan;
  }
  return device;
}

function tuyaSensorsOf(devices: Device[]) {
  return devices.filter((d) => d.kind === "sensor");
}

function tuyaRead(region: string, kind: string, args: Record<string, unknown> = {}): VendorRead {
  return { action: "tuya.read", args: { kind, region, ...args } };
}

/**
 * 保存済みリージョンでセンサーの status だけ取り直す読取。一覧の全件同期はしない。
 * 20 台ずつまとめて読む。apply は、まとめて読めなかった機器を返す。呼ぶ側が tuyaReadEach で 1 台ずつ読み直す。
 */
export function tuyaSensorPoll(region: string, devices: Device[]) {
  const sensors = tuyaSensorsOf(devices).filter((d) => d.connector === "smartlife" && d.nativeId);
  const chunks: Device[][] = [];
  for (let i = 0; i < sensors.length; i += 20) chunks.push(sensors.slice(i, i + 20));
  return {
    reads: chunks.map((chunk) => tuyaRead(region, "status_batch", { ids: chunk.map((d) => d.nativeId) })),
    apply(answers: VendorAnswer[]): Device[] {
      return chunks.flatMap((chunk, i) => {
        const answer = answers[i];
        if (!answer.ok || !Array.isArray(answer.data)) return chunk;
        const byId = new Map((answer.data as Array<{ id?: string; status?: unknown }>).map((item) => [item.id, asStatusList(item.status)]));
        for (const d of chunk) {
          const status = byId.get(d.nativeId);
          if (status?.length) applyReadings(d, status);
        }
        return [];
      });
    },
  };
}

/** 1 台ずつ読む。読めなかった機器は古い値のまま残るので、その失敗（quota 切れ・権限・通信）は握りつぶさず返す。 */
export async function tuyaReadEach(port: VendorPort, purpose: "poll" | "sync", region: string, devices: Device[], signal?: AbortSignal): Promise<Error[]> {
  const reads = devices.map((d) => tuyaRead(region, "status", { id: d.nativeId }));
  const answers = reads.length ? await readVendor(port, purpose, reads, signal) : [];
  return answers.flatMap((answer, i) => {
    if (!answer.ok) return [new Error(`${devices[i].name}: ${vendorFailure(reads[i], answer).message}`)];
    const status = asStatusList(answer.data);
    if (status.length) applyReadings(devices[i], status);
    return [];
  });
}

/** 読めた一覧から次に読むものを足していく。 */
type Step = { read: VendorRead; then: (data: unknown) => Step[] };

async function listDevices(port: VendorPort, region: string, localKeys: boolean) {
  const bag = new Map<string, Device>();
  const keys = new Map<string, LocalKey>();
  const list = (kind: string, args: Record<string, unknown> = {}, roomHint?: string, more: (data: unknown, raw: RawDevice[]) => Step[] = () => []): Step => ({
    read: tuyaRead(region, kind, { ...args, ...(localKeys ? { localKeys } : {}) }),
    then(data) {
      const raw = asDeviceList(data);
      if (localKeys) collectLocalKeys(raw, keys);
      mergeDevices(bag, mapTuyaDevices(raw, roomHint));
      return more(data, raw);
    },
  });
  const v13 = (page: number, cursor?: string): Step =>
    list("v13_devices", cursor ? { cursor } : {}, undefined, (data) => {
      const rec = (data ?? {}) as { last_row_key?: string; has_more?: boolean };
      return page < 8 && rec.has_more && rec.last_row_key && rec.last_row_key !== cursor ? [v13(page + 1, rec.last_row_key)] : [];
    });
  // v2.0 の一覧は最大 20 台ずつ。返す鍵と状態のフィールド名も旧 API と異なる。
  const pagedIds = new Set<string>();
  const v2 = (cursor?: string): Step =>
    list("v2_devices", cursor ? { cursor } : {}, undefined, (_data, raw) => {
      const next = raw.length < 20 ? "" : rawId(raw[raw.length - 1]);
      if (!next || pagedIds.has(next)) return [];
      pagedIds.add(next);
      return [v2(next)];
    });
  const rooms = (home: string): Step => ({
    read: tuyaRead(region, "rooms", { id: home }),
    then: (data) =>
      asRooms(data).flatMap((room) => {
        const roomId = room.room_id ?? room.roomId;
        return roomId == null ? [] : [list("room_devices", { id: home, room: String(roomId) }, room.name)];
      }),
  });
  const homes: Step = {
    read: tuyaRead(region, "homes"),
    then: (data) =>
      asHomes(data).flatMap((home) => {
        const homeId = home.home_id ?? home.homeId;
        return homeId == null ? [] : [list("home_devices", { id: String(homeId) }), rooms(String(homeId))];
      }),
  };

  let steps = [list("user_devices"), list("associated_devices"), list("iot03_devices"), v13(1), v2(), homes];
  let read = false;
  let failed: Error | undefined;
  while (steps.length) {
    const now = steps;
    const answers = await readVendor(port, "sync", now.map((step) => step.read));
    steps = answers.flatMap((answer, i) => {
      if (answer.ok) {
        read = true;
        return now[i].then(answer.data);
      }
      failed ??= vendorFailure(now[i].read, answer);
      return [];
    });
  }
  // 一覧の口はアカウントの種類によって使えないものがある。全部だめだった時だけ、理由を出して終える。
  if (!read && failed) throw failed;

  const devices = [...bag.values()];
  const poll = tuyaSensorPoll(region, devices);
  if (poll.reads.length) await tuyaReadEach(port, "sync", region, poll.apply(await readVendor(port, "sync", poll.reads)));

  // LAN 直結に要る dp 番号 → コードは specifications だけが返す。鍵のある機器だけ引く。
  const local: Record<string, TuyaLocalDevice> = {};
  const keyed = devices.filter((d) => keys.has(d.nativeId));
  const specs = keyed.length ? await readVendor(port, "sync", keyed.map((d) => tuyaRead(region, "specifications", { id: d.nativeId }))) : [];
  keyed.forEach((d, i) => {
    const answer = specs[i];
    const dps = dpMapFromSpecification(answer.ok ? answer.data : null);
    if (Object.keys(dps).length) local[d.nativeId] = { ...keys.get(d.nativeId), dps };
  });
  return { devices, local };
}

/** `localKeys`: LAN の持ち主の家だけ。ほかの家は LAN 直結を使えないので、機器の鍵を受け取らない。 */
export async function tuyaSync(
  port: VendorPort,
  region: string = "auto",
  localKeys = false,
): Promise<{
  devices: Device[];
  /** LAN 直結の鍵と dp 対応。credentials.tuyaLocal へ保存する。 */
  local: Record<string, TuyaLocalDevice>;
  region: string;
  regionLabel: string;
  rooms: string[];
}> {
  const preferred = TUYA_REGIONS.filter((r) => region === "auto" || r.id === region);
  const rest = TUYA_REGIONS.filter((r) => !preferred.includes(r));
  const order = region === "auto" ? TUYA_REGIONS : [...preferred, ...rest];

  let lastError: Error = new Error("Tuya の同期に失敗しました");
  for (const dc of order) {
    try {
      const { devices, local } = await listDevices(port, dc.id, localKeys);
      if (!devices.length) {
        throw new Error(
          `接続はできましたが機器が0台です（${dc.label}）。プロジェクトの Devices → Link Tuya App Account で Smart Life を連携し、UID がそのユーザーか確認してください。`,
        );
      }
      return {
        devices,
        local,
        region: dc.id,
        regionLabel: dc.label,
        rooms: [...new Set(devices.map((d) => d.room))],
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError;
}

/** クラウドはオフラインの機器への命令も受け付ける。届かない操作を成功と返さない。 */
export function assertTuyaOnline(info: unknown, name: string) {
  if ((info as { online?: unknown } | null)?.online === false) {
    throw new Error(`${name} は Tuya のクラウドでオフラインです。電源と Wi-Fi を確かめてください`);
  }
}

/** Smart Life（Tuya）の操作。機器が実際に持つ DP だけを送る。 */
export async function tuyaControl(
  port: VendorPort,
  region: string,
  device: Device,
  cmd: DevicePatch,
) {
  if (!TUYA_REGIONS.some((r) => r.id === region)) {
    throw new Error("Smart Life のデータセンターが未確定です。接続タブで一度同期してください。");
  }
  const reads = [tuyaRead(region, "device", { id: device.nativeId }), tuyaRead(region, "status", { id: device.nativeId })];
  const [info, status] = await readVendor(port, "poll", reads);
  assertTuyaOnline(info.ok ? info.data : null, device.name);
  if (!status.ok) throw vendorFailure(reads[1], status);
  const commands = tuyaCommandsFromPatch(asStatusList(status.data), device, cmd);
  if (!commands.length) {
    throw new Error(`${device.name} に送れる操作がありません`);
  }
  await port.command("tuya.command", { id: device.nativeId, region, commands });
}
