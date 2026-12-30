import { remoControl } from "@/lib/home/remo";
import { switchbotControl, switchbotUsesBle } from "@/lib/home/switchbot";
import { tuyaControl } from "@/lib/home/tuya";
import { tuyaLanControl, tuyaLanTargetOf } from "@/lib/home/tuya-lan";
import { odelicControl } from "@/lib/home/odelic";
import { daikinControl } from "@/lib/home/daikin";
import { matchesStep } from "@/lib/home/demo";
import { patchFromAction } from "@/lib/home/device-patch";
import { isMomentaryBot, type AutoAction, type Device } from "@/lib/home/types";
import type { HomeSnapshot } from "@/lib/home/snapshot";
import type { AnalysisSource } from "@/lib/home/analysis-series";
import { deviceStateChanges, loadHomeRecord, saveDeviceState, saveHomeRecord } from "./home-db";
import { homeBelongsToLanOwner } from "./lan-owner";
import { lanVaults, vendorPort } from "./vendor-keys";
import { isUnknownResult } from "@/lib/home/vendor-port";
import { isForbiddenAlexaUnlock } from "./alexa-lock-guard";
import { newWaveId, patchDetail, recordEvent, recordOnSample, type DeviceLog } from "./analysis";

/** 宛先をサーバーの環境変数が持つコネクタ。利用者ごとの認証情報が無い。 */
const LAN_CONNECTORS = new Set<Device["connector"]>(["daikin", "odelec"]);

async function ownerOf(homeId: string): Promise<string> {
  return (await loadHomeRecord(homeId))?.ownerUserId ?? "";
}

function failReason(err: unknown) {
  const msg = err instanceof Error ? err.message : "操作に失敗しました";
  return msg.slice(0, 200);
}

const deviceOperations = new Map<string, Promise<void>>();

export async function executeDevice(
  homeId: string,
  _snap: HomeSnapshot,
  device: Device,
  patch: Partial<Device>,
  log?: DeviceLog,
) {
  const key = `${homeId}:${device.id}`;
  const previous = deviceOperations.get(key) ?? Promise.resolve();
  let release!: () => void;
  const tail = new Promise<void>((resolve) => { release = resolve; });
  deviceOperations.set(key, tail);
  try {
    await previous;
    const latest = await loadHomeRecord(homeId);
    if (!latest) throw new Error("家が無い");
    const current = latest.snap.devices.find((d) => d.id === device.id);
    if (!current) throw new Error("機器が無い");
    return await executeCurrentDevice(homeId, latest.snap, current, patch, log);
  } finally {
    release();
    if (deviceOperations.get(key) === tail) deviceOperations.delete(key);
  }
}

const IMMUTABLE_DEVICE_FIELDS = new Set(["id", "connector", "kind", "source", "nativeId", "lan"]);

function sanitizeControlPatch(patch: Partial<Device>): Partial<Device> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!IMMUTABLE_DEVICE_FIELDS.has(k)) out[k] = v;
  }
  return out as Partial<Device>;
}

async function executeCurrentDevice(
  homeId: string,
  snap: HomeSnapshot,
  device: Device,
  rawPatch: Partial<Device>,
  log?: DeviceLog,
) {
  const patch = sanitizeControlPatch(rawPatch);
  // Only Alexa.LockController.Unlock may unlock a physical door lock via Alexa (SEC-133 / SEC-238).
  if (isForbiddenAlexaUnlock(device, patch, log?.source, log?.allowAlexaUnlock)) {
    throw new Error("音声からの解錠は Smart Home の LockController のみ許可されています");
  }
  const next = { ...device, ...patch };
  if (isMomentaryBot(next)) next.on = false;
  try {
    if (next.source === "live") {
      // LAN 直結は宛先をサーバーが持つ。持ち主以外の家に機器が残っていても、
      // 場面やオートメーション経由で他人の家へ指示が出ないようにする（patch 適用後の実効状態で判定、SEC-128）。
      if (
        (LAN_CONNECTORS.has(next.connector) || switchbotUsesBle(next)) &&
        !homeBelongsToLanOwner(await ownerOf(homeId))
      ) {
        throw new Error(`${device.name} はこの家からは操作できません`);
      }
      if (device.connector === "nature") {
        await remoControl(vendorPort(homeId, snap.credentials), next, patch);
      } else if (device.connector === "switchbot") {
        await switchbotControl(vendorPort(homeId, snap.credentials), next, patch);
      } else if (device.connector === "smartlife") {
        // 同じ LAN に居て鍵を持つ機器は LAN で送る。居ない機器だけクラウドへ。
        const lan = tuyaLanTargetOf(device, snap.credentials.tuyaLocal, lanVaults(homeId));
        if (lan) {
          // Tuya LAN relay reaches operator LAN RFC1918:6668; enforce the same LAN-owner boundary (SEC-243).
          if (!homeBelongsToLanOwner(await ownerOf(homeId))) {
            throw new Error(`${device.name} はこの家からは操作できません`);
          }
          Object.assign(next, await tuyaLanControl(lan, device, patch));
        } else {
          await tuyaControl(vendorPort(homeId, snap.credentials), snap.credentials.tuyaRegion, next, patch);
        }
      } else if (device.connector === "daikin") {
        await daikinControl(next, patch);
      } else if (device.connector === "odelec") {
        await odelicControl(next, patch);
      } else {
        throw new Error("この機器は直接操作できません");
      }
    }
    const applied = Object.fromEntries(Object.keys(patch).map((key) => [key, next[key as keyof Device]]));
    const saved = await saveDeviceState(homeId, device.id, { ...applied, ...deviceStateChanges(device, next) });
    if (log) {
      recordEvent({
        homeId,
        waveId: log.waveId,
        source: log.source,
        automationId: log.automationId,
        automationName: log.automationName,
        deviceId: device.id,
        deviceName: device.name,
        outcome: "sent",
        detail: patchDetail(patch),
      });
      if (!isMomentaryBot(next) && next.on !== undefined && device.on !== next.on) {
        recordOnSample(homeId, device.id, next.on);
      }
    }
    return saved;
  } catch (err) {
    if (log) {
      recordEvent({
        homeId,
        waveId: log.waveId,
        source: log.source,
        automationId: log.automationId,
        automationName: log.automationName,
        deviceId: device.id,
        deviceName: device.name,
        outcome: isUnknownResult(err) ? "unknown" : "failed",
        reason: failReason(err),
        detail: patchDetail(patch),
      });
    }
    throw err;
  }
}

export async function executeScene(
  homeId: string,
  snap: HomeSnapshot,
  sceneId: string,
  source: AnalysisSource = "scene",
) {
  const scene = snap.scenes.find((s) => s.id === sceneId);
  if (!scene) throw new Error("場面がありません");
  const log: DeviceLog = { source, waveId: newWaveId() };
  const targets: Array<{ device: Device; patch: Partial<Device> }> = [];
  for (const device of snap.devices) {
    let patch: Partial<Device> = {};
    let hit = false;
    for (const step of scene.steps) {
      if (matchesStep(device, step)) {
        patch = { ...patch, ...step.patch };
        hit = true;
      }
    }
    if (!hit) continue;
    // Never unlock physical door locks via Alexa scenes; only Alexa.LockController.Unlock may unlock (SEC-133 / SEC-238).
    if (isForbiddenAlexaUnlock(device, patch, source, false)) continue;
    targets.push({ device, patch });
  }
  // Phase-3 F12: execute independent connectors concurrently while keeping shared hubs
  // (Nature Remo IR, Odelic bridge, SwitchBot BLE) serialized per hub.
  const groups = new Map<string, Array<{ device: Device; patch: Partial<Device> }>>();
  for (const t of targets) {
    const key =
      t.device.connector === "nature" || t.device.brand === "nature"
        ? "hub:nature"
        : t.device.brand === "odelec"
          ? "hub:odelec"
          : t.device.connector === "switchbot" && t.device.kind === "bot"
            ? "hub:switchbot-ble"
            : `dev:${t.device.id}`;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  await Promise.all(
    [...groups.values()].map(async (list) => {
      let cur = snap;
      for (const { device, patch } of list) {
        try {
          cur = await executeDevice(homeId, cur, device, patch, log);
        } catch {
          /* continue */
        }
      }
    }),
  );
  return saveHomeRecord(homeId, { lastScene: sceneId });
}

export async function executeAction(homeId: string, snap: HomeSnapshot, action: AutoAction, log?: DeviceLog) {
  if (!action.deviceId) return snap;
  const device = snap.devices.find((d) => d.id === action.deviceId);
  if (!device) return snap;
  try {
    return await executeDevice(homeId, snap, device, patchFromAction(action), log);
  } catch {
    return (await loadHomeRecord(homeId))?.snap ?? snap;
  }
}
