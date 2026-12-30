import { request as httpRequest } from "node:http";
import { switchbotKindFromType } from "./ha-catalog.ts";
import type { DevicePatch } from "./device-patch.ts";
import { readVendor, VendorError, vendorFailure, vendorMessage, type VendorAnswer, type VendorPort, type VendorRead } from "./vendor-port.ts";
import { isMomentaryBot, type AcMode, type Device, type FanSpeed } from "./types.ts";

const BLE_NOT_CONFIGURED = "SwitchBot 直結（YUI_SWITCHBOT_BLE_URL）が未設定です。";

export function switchbotBleUrl(): string {
  return (process.env.YUI_SWITCHBOT_BLE_URL ?? "").trim().replace(/\/$/, "");
}

export function switchbotBleConfigured(): boolean {
  return switchbotBleUrl().length > 0;
}

/** 押すボットを、サーバーの Bluetooth 直結で扱うか。クラウドへは送らない。 */
export function switchbotUsesBle(device: Device): boolean {
  return isMomentaryBot(device) && switchbotBleConfigured();
}

export function switchbotNativeMac(nativeId: string): string {
  const hex = nativeId.replace(/[^0-9a-f]/gi, "");
  if (hex.length !== 12) throw new Error(`SwitchBot の MAC が読めません（${nativeId}）`);
  return (hex.match(/.{2}/g) ?? []).join(":").toUpperCase();
}

interface SbDevice {
  deviceId: string;
  deviceName: string;
  deviceType: string;
  hubDeviceId?: string;
  enableCloudService?: boolean;
}

function roomFromName(name: string) {
  if (/寝室|ベッド|bed/i.test(name)) return "寝室";
  if (/玄関|廊下|entry|hall/i.test(name)) return "玄関";
  if (/リビング|居間|living|ldk/i.test(name)) return "リビング";
  return "その他";
}

function mapType(t: string): Device["kind"] {
  return switchbotKindFromType(t, false);
}

export function switchbotIrKind(deviceType: string, name: string): Device["kind"] {
  const fromType = switchbotKindFromType(deviceType, true);
  if (fromType !== "ir") return fromType;
  if (/エアコン|air\s*conditioner|\bac\b/i.test(name)) return "ac";
  if (/照明|ライト|\blight\b/i.test(name)) return "light";
  return "ir";
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** SwitchBot の status を結の欄へ。取れない項目は触らない。 */
export function applySwitchbotStatus(device: Device, status: Record<string, unknown>): Device {
  const next = { ...device };
  const mode = status.deviceMode;
  if (mode === "switchMode") next.botMode = "switch";
  if (mode === "pressMode" || mode === "customizeMode") next.botMode = "press";
  const power = status.power;
  if (isMomentaryBot(next)) {
    // 押すモードの power は無視する（公式も無効と書いている）。
    next.on = false;
  } else {
    if (power === "on") next.on = true;
    if (power === "off") next.on = false;
  }
  const temperature = asNumber(status.temperature);
  if (temperature != null) next.temperature = temperature;
  const humidity = asNumber(status.humidity);
  if (humidity != null) next.humidity = humidity;
  const brightness = asNumber(status.brightness);
  if (brightness != null && next.kind === "light") next.brightness = brightness;
  const slide = asNumber(status.slidePosition ?? status.position);
  if (slide != null && next.kind === "curtain") next.position = slide;
  const lock = status.lockState;
  if (typeof lock === "string") next.on = lock === "locked" || lock === "locking";
  return next;
}

const SB_AC_MODE: Record<AcMode, number> = {
  auto: 1,
  cool: 2,
  dry: 3,
  fan: 4,
  heat: 5,
  humidify: 3,
};

const SB_AC_FAN: Record<FanSpeed, number> = {
  auto: 1,
  quiet: 2,
  "1": 2,
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 4,
};

/** HA と同じ SET_ALL: `温度,モード,風量,on/off`。 */
export function switchbotAcSetAll(device: Device, cmd: DevicePatch) {
  const temp = Math.round(cmd.targetTemp ?? device.targetTemp ?? 26);
  const mode = SB_AC_MODE[cmd.mode ?? device.mode ?? "cool"] ?? 2;
  const fan = SB_AC_FAN[cmd.fanSpeed ?? device.fanSpeed ?? "auto"] ?? 1;
  const power = cmd.on === false ? "off" : "on";
  return {
    command: "setAll",
    parameter: `${temp},${mode},${fan},${power}`,
    commandType: "command" as const,
  };
}

function botNeedsHub(d: SbDevice) {
  if (switchbotBleConfigured() && mapType(d.deviceType) === "bot") return false;
  return (
    mapType(d.deviceType) === "bot" &&
    (d.enableCloudService === false || !d.hubDeviceId || d.hubDeviceId === "000000000000")
  );
}

export function switchbotToDevices(list: SbDevice[]): Device[] {
  return list.map((d) => {
    const kind = mapType(d.deviceType);
    return {
      id: `switchbot:${d.deviceId}`,
      name: d.deviceName,
      room: roomFromName(d.deviceName),
      brand: "switchbot" as const,
      kind,
      online: !botNeedsHub(d),
      source: "live" as const,
      nativeId: d.deviceId,
      connector: "switchbot" as const,
      on: kind === "lock" ? true : false,
      extra: botNeedsHub(d)
        ? `${d.deviceType} · ハブなし`
        : switchbotBleConfigured() && kind === "bot"
          ? `${d.deviceType} · 直結`
          : d.deviceType,
    };
  });
}

/** 状態を持つ機器。赤外線の登録は status を持たない。 */
function readable(devices: Device[]) {
  return devices.filter((d) => d.connector === "switchbot" && !d.id.startsWith("switchbot-ir:"));
}

function statusReads(devices: Device[]): VendorRead[] {
  return devices.map((d) => ({ action: "switchbot.status", args: { id: d.nativeId } }));
}

function applyAnswers(devices: Device[], answers: VendorAnswer[]) {
  devices.forEach((d, i) => {
    const answer = answers[i];
    // 状態が取れない機種もある。一覧の kind はそのまま。
    if (answer.ok) Object.assign(d, applySwitchbotStatus(d, (answer.data ?? {}) as Record<string, unknown>));
  });
}

/** 保存済みの Meter など、センサーの status だけ取り直す読取。一覧の全件同期はしない。 */
export function switchbotSensorPoll(devices: Device[]) {
  const sensors = readable(devices).filter((d) => d.kind === "sensor");
  return { reads: statusReads(sensors), apply: (answers: VendorAnswer[]) => applyAnswers(sensors, answers) };
}

export async function switchbotSync(port: VendorPort) {
  const list = { action: "switchbot.devices", args: {} };
  const [answer] = await readVendor(port, "sync", [list]);
  if (!answer.ok) throw vendorFailure(list, answer);
  const body = (answer.data ?? {}) as {
    deviceList?: SbDevice[];
    devices?: SbDevice[];
    infraredRemoteList?: SbDevice[];
  };
  const physical = body.deviceList ?? body.devices ?? [];
  const ir = (body.infraredRemoteList ?? []).map((d) => ({
    ...d,
    deviceType: d.deviceType || "IR",
  }));
  const irDevices: Device[] = ir.map((d) => {
    const kind = switchbotIrKind(d.deviceType || "IR", d.deviceName);
    return {
      id: `switchbot-ir:${d.deviceId}`,
      name: d.deviceName,
      room: roomFromName(d.deviceName),
      brand: "switchbot" as const,
      kind,
      online: true,
      source: "live" as const,
      nativeId: d.deviceId,
      connector: "switchbot" as const,
      on: false,
      targetTemp: kind === "ac" ? 26 : undefined,
      mode: kind === "ac" ? ("cool" as const) : undefined,
      fanSpeed: kind === "ac" ? ("auto" as const) : undefined,
      extra: `IR · ${d.deviceType || "リモコン"}`,
    };
  });
  const devices = [...switchbotToDevices(physical), ...irDevices];
  const withStatus = readable(devices);
  applyAnswers(withStatus, await readVendor(port, "sync", statusReads(withStatus)));
  return devices;
}

function blePost(socketPath: string, body: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ socketPath, path: "/press", method: "POST", headers: { "content-type": "application/json" } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
    });
    // Longer than the bridge's own limits (40 s to reach the Bot, 5 s twice for its answers).
    req.setTimeout(55000, () => req.destroy(new Error("SwitchBot 直結が応答しません（timeout）")));
    req.on("error", reject);
    req.end(body);
  });
}

async function switchbotBlePress(device: Device) {
  const base = switchbotBleUrl();
  if (!base) throw new Error(BLE_NOT_CONFIGURED);
  // The bridge listens only on a Unix socket that this app's group may open; no token (SEC-242).
  if (!base.startsWith("unix:")) throw new Error(`SwitchBot 直結（YUI_SWITCHBOT_BLE_URL）は unix:<ソケット> で指定します。`);
  const mac = switchbotNativeMac(device.nativeId);
  const unknown = () => new VendorError("unknown", vendorMessage("", "unknown"));
  const res = await blePost(base.slice("unix:".length), JSON.stringify({ mac })).catch((err: NodeJS.ErrnoException) => {
    throw err.syscall === "connect" ? err : unknown();
  });
  const text = res.text;
  let json: { ok?: boolean; error?: string; code?: string } = {};
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    json = { error: text.slice(0, 200) };
  }
  if (json.code === "unknown") throw unknown();
  if (res.status < 200 || res.status > 299 || json.ok === false) {
    throw new Error(`${device.name} を押せませんでした${json.error ? `（${json.error}）` : ""}`);
  }
}

export async function switchbotControl(
  port: VendorPort,
  device: Device,
  cmd: DevicePatch,
) {
  if (switchbotUsesBle(device)) {
    await switchbotBlePress(device);
    return;
  }
  const { command, parameter } =
    device.kind === "ac"
      ? switchbotAcSetAll(device, cmd)
      : switchbotBasicCommand(device, cmd);
  await port.command("switchbot.command", { id: device.nativeId, command, parameter });
}

export function switchbotBasicCommand(device: Device, cmd: DevicePatch) {
  let command = "turnOn";
  let parameter: string | number = "default";
  if (isMomentaryBot(device)) {
    return { command: "press", parameter: "default", commandType: "command" as const };
  }
  if (device.kind === "curtain") {
    if (cmd.position !== undefined) {
      command = "setPosition";
      parameter = `0,ff,${Math.round(cmd.position)}`;
    } else {
      command = cmd.on === false ? "close" : "open";
    }
  } else if (device.kind === "lock") {
    command = cmd.on === false ? "unlock" : "lock";
  } else if (cmd.on === false) {
    command = "turnOff";
  } else if (device.kind === "light" && cmd.brightness !== undefined) {
    command = "setBrightness";
    parameter = Math.round(cmd.brightness);
  }
  return { command, parameter, commandType: "command" as const };
}
