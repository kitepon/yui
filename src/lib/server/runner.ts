import type { HomeSnapshot } from "@/lib/home/snapshot";
import type { Automation, DeviceGroupPending } from "@/lib/home/types";
import type { AnalysisSource } from "@/lib/home/analysis-series";
import { REMO_READS, remoFromAnswers } from "@/lib/home/remo";
import { patchFromAction, skipHeldRepeat } from "@/lib/home/device-patch";
import { collectMatchingAutomations, partitionContinuousActions, prioritizeAutomationActions, sensorCondition, stoppedAutomations } from "@/lib/home/automation-priority";
import { clearGroupPendings, deferGroupActions, dueGroupPendings, partitionGroupLocked } from "@/lib/home/device-group";
import { switchbotSensorPoll } from "@/lib/home/switchbot";
import { tuyaReadEach, tuyaSensorPoll } from "@/lib/home/tuya";
import { readVendor } from "@/lib/home/vendor-port";
import { startTuyaLanDiscovery, tuyaLanRefreshSensors } from "@/lib/home/tuya-lan";
import { daikinConfigured, daikinSync, isRetiredDaikinOutdoorId } from "@/lib/home/daikin";
import { heldSkipReason } from "@/lib/home/analysis-series";
import { homeBelongsToLanOwner } from "./lan-owner";
import { listAutomationHomeIds, loadHomeRecord, saveDeviceGroupStates, saveDeviceReadings, saveHomeRecord } from "./home-db";
import { hasKey } from "./home-secrets";
import { lanVaults, vendorPort } from "./vendor-keys";
import { executeAction } from "./execute";
import { startBackupRunner } from "./home-backup";
import { gateEntitlement } from "./hosted/entitlement";
import { endClaimWindow, hasUnclaimedLegacyData } from "./hosted/claim";
import { claimUntilMs, hostedEnabled } from "./hosted/config";
import { purgeTombstones } from "./hosted/entry-events";
import { purgeUnusedHomes } from "./hosted/paid";
import { getSqlite } from "./sqlite";
import { clockInTokyo } from "@/lib/home/clock";
import { SENSOR_TICK_SECONDS } from "@/lib/home/control-tick";
import { newWaveId, recordAndPruneAnalysis, recordEvent, recordStoppedEvent } from "./analysis";

let started = false;
let ticking = false;

async function runAutomation(
  homeId: string,
  snap: HomeSnapshot,
  auto: Automation,
  opts: { onlyIfDifferent?: boolean; source: AnalysisSource; waveId: string },
) {
  if (!auto.enabled || !auto.actions.length) return snap;
  let cur = snap;
  const onlyIfDifferent = opts.onlyIfDifferent === true;
  let sent = false;
  const log = {
    source: opts.source,
    waveId: opts.waveId,
    automationId: auto.id,
    automationName: auto.name,
  };
  for (const action of auto.actions) {
    if (onlyIfDifferent) {
      const device = action.deviceId ? cur.devices.find((d) => d.id === action.deviceId) : undefined;
      if (!device) continue;
      if (skipHeldRepeat(device, patchFromAction(action))) {
        recordEvent({
          homeId,
          waveId: opts.waveId,
          source: opts.source,
          automationId: auto.id,
          automationName: auto.name,
          deviceId: device.id,
          deviceName: device.name,
          outcome: "skipped",
          reason: heldSkipReason(device),
        });
        continue;
      }
    }
    cur = await executeAction(homeId, cur, action, log);
    sent = true;
  }
  if (sent) cur = await saveHomeRecord(homeId, { lastRanAutomationId: auto.id });
  return cur;
}

function timeWouldRun(auto: Automation, now: ReturnType<typeof clockInTokyo>, nowMs: number): { run: boolean; key?: string } {
  if (!auto.enabled || auto.trigger.type !== "time") return { run: false };
  const t = auto.trigger;
  const repeat = t.repeat ?? "daily";
  if (repeat === "interval") {
    const ms = Math.max(1, t.everyHours ?? 1) * 60 * 60 * 1000;
    const last = Number(auto.lastFiredKey ?? 0);
    if (last && nowMs - last < ms) return { run: false };
    return { run: true, key: String(nowMs) };
  }
  if ((t.hour ?? 0) !== now.hour || (t.minute ?? 0) !== now.minute) return { run: false };
  if (repeat === "weekly" && !(t.days ?? []).includes(now.weekday)) return { run: false };
  const key = `${now.dayKey}-${now.hour}-${now.minute}`;
  if (auto.lastFiredKey === key) return { run: false };
  return { run: true, key };
}

function sensorWouldRun(
  auto: Automation,
  snap: HomeSnapshot,
): { run: boolean; holds: boolean; key?: string } {
  const d = sensorCondition(auto, snap);
  return { run: d.match, holds: d.holds, key: d.key };
}

/**
 * 打ち切りで判定されなかった行のうち、条件を満たしていたものを分析に残す。
 * 残すのは記録だけ。判定の記録（lastFiredKey）と機器は変えない。
 */
function recordStopped(
  homeId: string,
  automations: Automation[],
  firing: Automation[],
  wouldMatch: (auto: Automation) => boolean,
  source: AnalysisSource,
) {
  const cut = stoppedAutomations(automations, firing, wouldMatch);
  if (!cut?.stopped.length) return;
  const waveId = newWaveId();
  for (const auto of cut.stopped) {
    recordStoppedEvent({
      homeId,
      waveId,
      source,
      automationId: auto.id,
      automationName: auto.name,
      by: { id: cut.by.id, name: cut.by.name },
    });
  }
}

async function runPrioritized(
  homeId: string,
  snap: HomeSnapshot,
  firing: Automation[],
  holds: Set<string>,
  source: AnalysisSource,
) {
  const waveId = newWaveId();
  let cur = snap;
  const lastRan = cur.lastRanAutomationId;
  const planned = prioritizeAutomationActions(firing);
  // グループが止めた操作。同じ波では一覧の上を残す。
  const deferred = new Map<string, DeviceGroupPending>();
  for (const auto of firing) {
    const current = cur.automations.find((a) => a.id === auto.id) ?? auto;
    const actions = planned.get(auto.id) ?? [];
    const kept = new Set(actions.map((a) => a.deviceId).filter(Boolean));
    for (const action of current.actions) {
      if (!action.deviceId || kept.has(action.deviceId)) continue;
      const device = cur.devices.find((d) => d.id === action.deviceId);
      const owner = firing.find((a) => (planned.get(a.id) ?? []).some((x) => x.deviceId === action.deviceId));
      recordEvent({
        homeId,
        waveId,
        source,
        automationId: current.id,
        automationName: current.name,
        deviceId: action.deviceId,
        deviceName: device?.name,
        outcome: "skipped",
        reason: "claimed_by",
        detail: owner ? JSON.stringify({ by: owner.id, name: owner.name }) : undefined,
      });
    }
    if (!actions.length) continue;
    const split = partitionContinuousActions(current.id, actions, lastRan);
    for (const action of split.skipped) {
      const device = cur.devices.find((d) => d.id === action.deviceId);
      recordEvent({
        homeId,
        waveId,
        source,
        automationId: current.id,
        automationName: current.name,
        deviceId: action.deviceId,
        deviceName: device?.name,
        outcome: "skipped",
        reason: "skip_continuous",
      });
    }
    if (!split.run.length) continue;
    const holding = holds.has(auto.id);
    // 止めるかは送る前に一度だけ決める。同じオートメーションがグループの機器を続けて動かすのは通す。
    // センサーの読取中に人が動かした分を見落とさないよう、グループの記録は保存済みの最新を読む。
    const latest = cur.deviceGroups?.length ? ((await loadHomeRecord(homeId))?.snap ?? cur) : cur;
    const gate = partitionGroupLocked(split.run, latest.deviceGroups, latest.deviceGroupStates, Date.now());
    const blocked = new Set<string>();
    for (const { action, group, until } of gate.locked) {
      const device = cur.devices.find((d) => d.id === action.deviceId);
      // 条件成立が続いている回に、もともと送らない操作は従来の省略として扱う。
      if (holding && (!device || skipHeldRepeat(device, patchFromAction(action)))) continue;
      blocked.add(action.id);
      // 条件成立が続くあいだは毎回判定し直すので、覚えるのは成立した最初の回だけ。
      if (!holding) {
        const pending = deferred.get(group.id) ?? { automationId: current.id, actionIds: [], at: new Date().toISOString() };
        if (pending.automationId === current.id) pending.actionIds.push(action.id);
        deferred.set(group.id, pending);
      }
      recordEvent({
        homeId,
        waveId,
        source,
        automationId: current.id,
        automationName: current.name,
        deviceId: action.deviceId,
        deviceName: device?.name,
        outcome: "skipped",
        reason: "group_locked",
        detail: JSON.stringify({ group: group.id, name: group.name, until: new Date(until).toISOString() }),
      });
    }
    const run = split.run.filter((action) => !blocked.has(action.id));
    if (!run.length) continue;
    cur = await runAutomation(homeId, cur, { ...current, actions: run }, {
      onlyIfDifferent: holding,
      source,
      waveId,
    });
  }
  if (deferred.size) {
    cur = await saveDeviceGroupStates(homeId, (snap) => deferGroupActions(snap.deviceGroupStates, deferred));
  }
  return cur;
}

/**
 * グループが覚えている操作を片付ける。条件が外れた分は捨て、
 * 操作を止める時間が明けた分は一度だけ送る。
 */
async function runPendingGroupActions(homeId: string) {
  let run: ReturnType<typeof dueGroupPendings>["run"] = [];
  let cur = await saveDeviceGroupStates(homeId, (snap) => {
    const due = dueGroupPendings(snap, Date.now());
    run = due.run;
    return due.clear.length ? clearGroupPendings(snap.deviceGroupStates, due.clear) : null;
  });
  for (const item of run) {
    cur = await runAutomation(homeId, cur, { ...item.automation, actions: item.actions }, {
      source: "tick",
      waveId: newWaveId(),
    });
  }
  return cur;
}

async function tickMatching(
  homeId: string,
  snap: HomeSnapshot,
  now: ReturnType<typeof clockInTokyo> = clockInTokyo(),
  nowMs: number = Date.now(),
) {
  const holds = new Set<string>();
  const keys = new Map<string, string>();
  const firing = collectMatchingAutomations(snap.automations, (auto) => {
    if (auto.trigger.type === "time") {
      const d = timeWouldRun(auto, now, nowMs);
      if (d.key) keys.set(auto.id, d.key);
      return d.run;
    }
    if (auto.trigger.type === "sensor") {
      const d = sensorWouldRun(auto, snap);
      if (d.key) keys.set(auto.id, d.key);
      if (d.run && d.holds) holds.add(auto.id);
      if (d.key?.endsWith(":fail") && auto.lastFiredKey?.endsWith(":pass")) {
        recordEvent({
          homeId,
          waveId: newWaveId(),
          source: "tick",
          automationId: auto.id,
          automationName: auto.name,
          outcome: "left",
        });
      }
      return d.run;
    }
    return false;
  });
  recordStopped(
    homeId,
    snap.automations,
    firing,
    (auto) => {
      if (auto.trigger.type === "time") return timeWouldRun(auto, now, nowMs).run;
      if (auto.trigger.type === "sensor") return sensorWouldRun(auto, snap).run;
      return false;
    },
    "tick",
  );
  let cur = snap;
  if (keys.size) {
    cur = await saveHomeRecord(homeId, {
      automations: cur.automations.map((a) => {
        if (!keys.has(a.id)) return a;
        const key = keys.get(a.id);
        const fail = (key ?? "").endsWith(":fail");
        return {
          ...a,
          lastFiredKey: key,
          lastExecutedKey: fail ? undefined : a.lastExecutedKey,
        };
      }),
    });
  }
  return runPrioritized(homeId, cur, firing, holds, "tick");
}

async function refreshSensorReadings(
  homeId: string,
  snap: HomeSnapshot,
  ownerUserId?: string,
  signal?: AbortSignal,
) {
  let cur = snap;
  // LAN 直結は持ち主の家にだけ入れる。他人の家へ機器を配らない。
  const resolvedOwner = ownerUserId ?? (await loadHomeRecord(homeId))?.ownerUserId ?? "";
  if (daikinConfigured() && homeBelongsToLanOwner(resolvedOwner)) {
    try {
      const res = await daikinSync();
      // 認証不要の env 直結なので、手動同期を待たず新規機器もここで取り込む。
      const incoming = new Map(res.devices.map((n) => [n.id, n]));
      const merged = cur.devices
        .filter((d) => !isRetiredDaikinOutdoorId(d.id))
        .map((d) => {
          const live = incoming.get(d.id);
          if (!live) return d;
          incoming.delete(d.id);
          return { ...d, ...live, name: d.name, room: d.room };
        });
      cur = await saveDeviceReadings(homeId, cur.devices, [...merged, ...incoming.values()]);
    } catch {
      /* keep last */
    }
  }
  // Smart Life の LAN 宛先を持つ機器は、読み取り失敗時もクラウドへ切り替えない。
  // 届かない理由を LAN のエラーとして残し、LAN 宛先の無い機器だけクラウドで読む。
  let viaLan = new Set<string>();
  if (cur.devices.some((d) => d.connector === "smartlife")) {
    const devices = cur.devices.map((d) => ({ ...d }));
    const lan = await tuyaLanRefreshSensors(devices, cur.credentials.tuyaLocal, homeBelongsToLanOwner(resolvedOwner), lanVaults(homeId));
    for (const err of lan.errors) console.error("[yui] smartlife lan", homeId, err.message);
    cur = await saveDeviceReadings(homeId, cur.devices, devices);
    viaLan = lan.attempted;
  }

  // クラウドの読取は、会社をまたいで 1 回の batch にまとめる（docs/vendor-key-contract.md）。読めなかった分は前の値が残る。
  const credentials = cur.credentials;
  const region = credentials.tuyaRegion.trim();
  const before = cur.devices;
  let devices = before.map((d) => ({ ...d }));
  const remo = hasKey(credentials, "natureToken") ? REMO_READS : [];
  const switchbot = hasKey(credentials, "switchbotToken") && hasKey(credentials, "switchbotSecret") ? switchbotSensorPoll(devices) : undefined;
  const tuya = hasKey(credentials, "tuyaAccessId") && hasKey(credentials, "tuyaSecret") && region && region !== "auto"
    ? tuyaSensorPoll(region, devices.filter((d) => !viaLan.has(d.id)))
    : undefined;
  const reads = [...remo, ...(switchbot?.reads ?? []), ...(tuya?.reads ?? [])];
  if (!reads.length) return cur;
  const port = vendorPort(homeId, credentials);
  const answers = await readVendor(port, "poll", reads, signal);
  const remoAnswers = answers.splice(0, remo.length);
  switchbot?.apply(answers.splice(0, switchbot.reads.length));
  const unread = tuya?.apply(answers) ?? [];
  let climate: { climate?: HomeSnapshot["climate"] } = {};
  if (remo.length) {
    try {
      const res = remoFromAnswers(homeId, remoAnswers);
      climate = { climate: res.climate };
      devices = devices.map((d) => {
        const live = res.devices.find((n) => n.id === d.id);
        return live ? { ...d, ...live, name: d.name, room: d.room } : d;
      });
    } catch {
      /* keep last */
    }
  }
  cur = await saveDeviceReadings(homeId, before, devices, climate);
  if (unread.length) {
    const base = cur.devices;
    const errors = await tuyaReadEach(port, "poll", region, unread, signal);
    for (const err of errors) console.error("[yui] smartlife cloud", homeId, err.message);
    const byId = new Map(unread.map((d) => [d.id, d]));
    cur = await saveDeviceReadings(homeId, base, base.map((d) => byId.get(d.id) ?? d));
  }
  return cur;
}

export async function tickHome(
  homeId: string,
  opts?: {
    rec?: { ownerUserId: string; snap: HomeSnapshot };
    now?: ReturnType<typeof clockInTokyo>;
    nowMs?: number;
    signal?: AbortSignal;
  },
) {
  const rec = opts?.rec ?? (await loadHomeRecord(homeId));
  if (!rec) return;
  const now = opts?.now ?? clockInTokyo();
  const nowMs = opts?.nowMs ?? Date.now();
  let snap = rec.snap;
  snap = await refreshSensorReadings(homeId, snap, rec.ownerUserId, opts?.signal);
  recordAndPruneAnalysis(homeId, snap, nowMs);
  await tickMatching(homeId, snap, now, nowMs);
  await runPendingGroupActions(homeId);
}

const TICK_HOME_TIMEOUT_MS = 25_000;

function withTickTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, homeId: string): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    fn(controller.signal),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort(new Error(`tickHome timeout (${TICK_HOME_TIMEOUT_MS}ms) for ${homeId}`));
        reject(new Error(`tickHome timeout (${TICK_HOME_TIMEOUT_MS}ms) for ${homeId}`));
      }, TICK_HOME_TIMEOUT_MS);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Cloudflare Cron も同じ関数を呼ぶ。 */
export async function tickAllHomes() {
  if (ticking) return;
  ticking = true;
  try {
    // Phase-3 F2(a): capture clock & timestamp ONCE at the start of the tick so
    // external API latency cannot cause time-based automations to skip a minute.
    const tickClock = clockInTokyo();
    const tickNowMs = Date.now();
    if (hostedEnabled()) {
      const db = getSqlite();
      const until = claimUntilMs();
      if (until !== null && tickNowMs >= until && hasUnclaimedLegacyData(db)) {
        endClaimWindow(db);
      }
      purgeUnusedHomes(db);
      purgeTombstones(db);
    }
    for (const id of listAutomationHomeIds()) {
      try {
        const rec = await loadHomeRecord(id);
        if (!rec) continue;
        const entitlement = await gateEntitlement(rec.ownerUserId);
        if (entitlement && !entitlement.writable) continue;
        await withTickTimeout(
          (signal) => tickHome(id, { rec, now: tickClock, nowMs: tickNowMs, signal }),
          id,
        );
      } catch (err) {
        console.error("[yui] tick home failed", id, err);
      }
    }
  } finally {
    ticking = false;
  }
}

export function startControlRunner() {
  if (started) return;
  started = true;
  startTuyaLanDiscovery();
  void tickAllHomes();
  setInterval(() => void tickAllHomes(), SENSOR_TICK_SECONDS * 1000);
  startBackupRunner();
}

export async function fireDeviceOnServer(
  homeId: string,
  deviceId: string,
  on?: boolean,
  source: AnalysisSource = "control",
) {
  if (on === undefined) return;
  const rec = await loadHomeRecord(homeId);
  if (!rec) return;
  const matches = (auto: Automation) => {
    if (auto.trigger.type !== "device") return false;
    if (auto.trigger.deviceId !== deviceId) return false;
    if (auto.trigger.deviceOn !== undefined && auto.trigger.deviceOn !== on) return false;
    return true;
  };
  const firing = collectMatchingAutomations(rec.snap.automations, matches);
  recordStopped(homeId, rec.snap.automations, firing, matches, source);
  await runPrioritized(homeId, rec.snap, firing, new Set(), source);
}

export async function fireSceneOnServer(
  homeId: string,
  sceneId: string,
  source: AnalysisSource = "scene",
) {
  const rec = await loadHomeRecord(homeId);
  if (!rec) return;
  const matches = (auto: Automation) => auto.trigger.type === "scene" && auto.trigger.sceneId === sceneId;
  const firing = collectMatchingAutomations(rec.snap.automations, matches);
  recordStopped(homeId, rec.snap.automations, firing, matches, source);
  await runPrioritized(homeId, rec.snap, firing, new Set(), source);
}
