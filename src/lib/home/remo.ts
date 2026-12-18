import { createHash } from "node:crypto";
import { AC_MODE_LABEL, type AcMode, type Climate, type Device, type FanSpeed, type FanSwing } from "./types.ts";
import type { DevicePatch } from "./device-patch.ts";

const BASE = "https://api.nature.global/1";
const SIGNAL_CACHE_TTL_MS = 10 * 60_000;
// Phase-3 F11: cache Remo appliance IR signal lists per token+appliance to avoid
// refetching /appliances on every IR send (1 HTTP call instead of 2).
const signalCache = new Map<string, { signals: Array<{ id: string; name: string }>; expiresAt: number }>();

function signalCacheKey(token: string, applianceId: string): string {
  return `${createHash("sha256").update(token).digest("hex").slice(0, 16)}:${applianceId}`;
}

function cacheApplianceSignals(token: string, appliances: RemoAppliance[]) {
  const expiresAt = Date.now() + SIGNAL_CACHE_TTL_MS;
  for (const a of appliances) {
    if (a.signals?.length) {
      signalCache.set(signalCacheKey(token, a.id), { signals: a.signals, expiresAt });
    }
  }
}

async function remo<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Nature Remo ${res.status}: ${text.slice(0, 180)}`);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json")) return undefined as T;
  return (await res.json()) as T;
}

interface RemoDevice {
  id: string;
  name: string;
  newest_events?: {
    te?: { val: number };
    hu?: { val: number };
    il?: { val: number };
  };
}

interface RemoAppliance {
  id: string;
  nickname: string;
  type: string;
  device?: { name?: string };
  aircon?: { range?: { modes?: Record<string, { temp?: string[]; vol?: string[]; dir?: string[] }> } };
  settings?: {
    temp?: string;
    mode?: string;
    button?: string;
    vol?: string;
    dir?: string;
  };
  light?: { state?: { power?: string; brightness?: string } };
  signals?: Array<{ id: string; name: string }>;
}

function roomFromName(name: string) {
  if (/寝室|ベッド|bed/i.test(name)) return "寝室";
  if (/玄関|廊下|entry|hall/i.test(name)) return "玄関";
  if (/リビング|居間|living|ldk/i.test(name)) return "リビング";
  return "その他";
}

/** Nature Remo の vol。hass-nature-remo と同じ語彙を結の風量へ写す。 */
export function remoVolToFanSpeed(vol?: string): FanSpeed | undefined {
  if (vol == null) return undefined;
  const v = vol.trim().toLowerCase();
  if (v === "" || v === "auto") return "auto";
  if (v === "silent" || v === "quiet") return "quiet";
  if (v === "1" || v === "2" || v === "3" || v === "4" || v === "5") return v;
  return undefined;
}

export function fanSpeedToRemoVol(speed: FanSpeed): string {
  if (speed === "quiet") return "silent";
  if (speed === "auto") return "auto";
  return speed;
}

/** Remo の dir は上下が主。左右・両方はスイングへ寄せる。 */
export function remoDirToFanSwing(dir?: string): FanSwing | undefined {
  if (dir == null) return undefined;
  const d = dir.trim().toLowerCase();
  if (d === "auto") return "auto";
  if (d === "swing" || d === "sway") return "vertical";
  return "off";
}

export function fanSwingToRemoDir(swing: FanSwing): string {
  if (swing === "off") return "";
  if (swing === "auto") return "auto";
  return "swing";
}

function mapMode(raw?: string): AcMode {
  switch (raw) {
    case "warm":
      return "heat";
    case "cool":
      return "cool";
    case "dry":
      return "dry";
    case "blow":
      return "fan";
    default:
      return "auto";
  }
}

function unmapMode(mode?: AcMode) {
  switch (mode) {
    case "heat":
      return "warm";
    case "fan":
      return "blow";
    case "cool":
    case "dry":
    case "auto":
      return mode;
    default:
      // 加湿など Nature Remo に無いモードは黙って別モードへ写さない
      return null;
  }
}

/** Nature の range.modes を機器の能力表へ写す。温度は数値の昇順、空文字は除く。 */
export function acModesFromRange(
  modes?: Record<string, { temp?: string[] }>,
): Device["acModes"] {
  if (!modes) return undefined;
  const out: Partial<Record<AcMode, string[]>> = {};
  for (const [raw, range] of Object.entries(modes)) {
    const mode = mapMode(raw);
    if (unmapMode(mode) !== raw) continue;
    out[mode] = (range.temp ?? [])
      .filter((t) => t !== "")
      .sort((a, b) => Number(a) - Number(b));
  }
  return Object.keys(out).length ? out : undefined;
}

/** 目標温度をそのモードの選べる値へ写す。相対値モード（負値を含む）は一致する値だけ、絶対値モードは最も近い値を選ぶ。null は温度を送らない。 */
export function pickAcTemp(list: string[] | undefined, target: number): string | null {
  if (!list?.length) return null;
  let best = list[0];
  for (const v of list) {
    if (Math.abs(Number(v) - target) < Math.abs(Number(best) - target)) best = v;
  }
  const relative = list.some((v) => Number(v) < 0);
  if (relative && Number(best) !== target) return null;
  return best;
}

export function climateFromRemo(devices: RemoDevice[]): Climate {
  const withTemp = devices.find((d) => d.newest_events?.te);
  const ev = withTemp?.newest_events;
  return {
    temperature: ev?.te?.val ?? null,
    humidity: ev?.hu?.val ?? null,
    lux: ev?.il?.val ?? null,
    label: withTemp ? `${withTemp.name} · Remo` : "Nature Remo",
  };
}

export function appliancesToDevices(list: RemoAppliance[]): Device[] {
  return list.map((a) => {
    const room = roomFromName(`${a.nickname} ${a.device?.name ?? ""}`);
    const base = {
      id: `nature:${a.id}`,
      name: a.nickname || a.type,
      room,
      online: true,
      source: "live" as const,
      nativeId: a.id,
      connector: "nature" as const,
      brand: "nature" as const,
      extra: a.device?.name ? `${a.device.name} · ${a.type}` : a.type,
    };
    if (a.type === "AC") {
      const off = a.settings?.button === "power-off";
      // 自動モードの相対値は "0" や負値がありうるので、|| で既定値へ丸めない。
      const temp = a.settings?.temp === "" || a.settings?.temp == null ? NaN : Number(a.settings.temp);
      const modes = a.aircon?.range?.modes;
      const hasVol = Object.values(modes ?? {}).some((m) => (m.vol ?? []).length > 0);
      const hasDir = Object.values(modes ?? {}).some((m) => (m.dir ?? []).length > 0);
      return {
        ...base,
        kind: "ac" as const,
        on: !off,
        targetTemp: Number.isFinite(temp) ? temp : 26,
        mode: mapMode(a.settings?.mode),
        fanSpeed: remoVolToFanSpeed(a.settings?.vol) ?? (hasVol ? "auto" : undefined),
        fanSwing: remoDirToFanSwing(a.settings?.dir) ?? (hasDir ? "off" : undefined),
        acModes: acModesFromRange(modes),
      };
    }
    if (a.type === "LIGHT") {
      const on = a.light?.state?.power === "on";
      const rawBright = Number(a.light?.state?.brightness);
      return {
        ...base,
        kind: "light" as const,
        on,
        brightness: Number.isFinite(rawBright) ? rawBright : on ? 80 : 0,
      };
    }
    return {
      ...base,
      kind: a.type === "IR" || a.type === "TV" ? ("ir" as const) : ("other" as const),
      on: false,
    };
  });
}

export function sensorsToDevices(devices: RemoDevice[]): Device[] {
  return devices.map((d) => ({
    id: `nature-sensor:${d.id}`,
    name: d.name || "Remo",
    room: roomFromName(d.name),
    brand: "nature" as const,
    kind: "sensor" as const,
    online: true,
    source: "live" as const,
    nativeId: d.id,
    connector: "nature" as const,
    temperature: d.newest_events?.te?.val,
    humidity: d.newest_events?.hu?.val,
    lux: d.newest_events?.il?.val,
  }));
}

export async function remoSync(token: string, signal?: AbortSignal) {
  const init = signal ? { signal } : undefined;
  const [devices, appliances] = await Promise.all([
    remo<RemoDevice[]>(token, "/devices", init),
    remo<RemoAppliance[]>(token, "/appliances", init),
  ]);
  cacheApplianceSignals(token, appliances);
  return {
    devices: [...sensorsToDevices(devices), ...appliancesToDevices(appliances)],
    climate: climateFromRemo(devices),
  };
}

export async function remoControl(token: string, device: Device, cmd: DevicePatch) {
  if (device.kind === "ac") {
    const body = new URLSearchParams();
    if (cmd.on === false) body.set("button", "power-off");
    else {
      body.set("button", "");
      if (cmd.mode) {
        const raw = unmapMode(cmd.mode);
        if (!raw || (device.acModes && !device.acModes[cmd.mode])) {
          throw new Error(`${device.name} は「${AC_MODE_LABEL[cmd.mode]}」に対応していません`);
        }
        body.set("operation_mode", raw);
      }
      if (cmd.targetTemp != null) {
        const mode = cmd.mode ?? device.mode;
        if (device.acModes && mode) {
          const temp = pickAcTemp(device.acModes[mode], cmd.targetTemp);
          if (temp != null) body.set("temperature", temp);
        } else {
          body.set("temperature", String(cmd.targetTemp));
        }
      }
      if (cmd.fanSpeed) body.set("air_volume", fanSpeedToRemoVol(cmd.fanSpeed));
      if (cmd.fanSwing) body.set("air_direction", fanSwingToRemoDir(cmd.fanSwing));
    }
    await remo(token, `/appliances/${device.nativeId}/aircon_settings`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    return;
  }
  if (device.kind === "light") {
    const body = new URLSearchParams();
    body.set("button", cmd.on === false ? "off" : "on");
    await remo(token, `/appliances/${device.nativeId}/light`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    return;
  }
  if (device.kind === "ir") {
    await remoSendSignal(token, device, cmd.on);
    return;
  }
  throw new Error(`${device.name} は Nature Remo 経由では操作できません`);
}

/** オン・オフの信号名が無ければ、単独の信号をトグルとして送る。複数あって決められないなら選ばない。 */
export function pickRemoSignal(
  signals: Array<{ id: string; name: string }>,
  on?: boolean,
): { id: string; name: string } | null {
  if (!signals.length) return null;
  const wanted = on === false ? /オフ|off|消|切/i : /オン|on|つけ|点|入/i;
  return signals.find((s) => wanted.test(s.name)) ?? (signals.length === 1 ? signals[0] : null);
}

/** 赤外線機器は登録済みの信号を送る。 */
async function remoSendSignal(token: string, device: Device, on?: boolean) {
  const sendFrom = async (signals: Array<{ id: string; name: string }>) => {
    if (!signals.length) {
      throw new Error(`${device.name} に登録された赤外線信号がありません`);
    }
    const hit = pickRemoSignal(signals, on);
    if (!hit) {
      throw new Error(
        `${device.name} のどの信号を送るか決められません（${signals.map((s) => s.name).join("・")}）`,
      );
    }
    await remo(token, `/signals/${hit.id}/send`, { method: "POST" });
  };

  const key = signalCacheKey(token, device.nativeId ?? "");
  const cached = device.nativeId ? signalCache.get(key) : undefined;
  if (cached && Date.now() < cached.expiresAt) {
    try {
      await sendFrom(cached.signals);
      return;
    } catch {
      signalCache.delete(key);
    }
  }
  const appliances = await remo<RemoAppliance[]>(token, "/appliances");
  cacheApplianceSignals(token, appliances);
  const appliance = appliances.find((a) => a.id === device.nativeId);
  await sendFrom(appliance?.signals ?? []);
}
