import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  acStatusLine,
  completeTrigger,
  connectorBadge,
  migrateAutomation,
  migrateOutdoorSensorTrigger,
  recentDeviceLan,
  sensorMetricsOf,
  sensorTempLabel,
  stripConnectorFromExtra,
  type Device,
} from "./types.ts";

test("LAN の成功表示は直近30分の読取結果だけにする", () => {
  const now = Date.now();
  assert.ok(recentDeviceLan({ lan: { host: "192.168.1.12", version: "3.1", readAt: new Date(now).toISOString() } }, now));
  assert.equal(recentDeviceLan({ lan: { host: "192.168.1.12", version: "3.1", readAt: new Date(now - 31 * 60 * 1000).toISOString() } }, now), undefined);
});

test("気温の別名は extra をラベルにする", () => {
  assert.equal(sensorTempLabel({ extra: "水温" }), "水温");
  assert.equal(sensorTempLabel({ extra: "直結 · 192.168.1.16" }), "気温");
  assert.equal(sensorTempLabel(undefined), "気温");
});

function words(locale: string) {
  const messages = JSON.parse(readFileSync(new URL(`../../../i18n/app-messages/${locale}.json`, import.meta.url), "utf8")) as Record<string, string>;
  return (key: string, params: Record<string, string | number> = {}) => {
    assert.ok(messages[key], key);
    return messages[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
  };
}

test("エアコンカードは停止中でも室温・湿度・外気温を出す", () => {
  const ac: Device = {
    id: "daikin:m",
    name: "ダイキンエアコン",
    room: "リビング",
    brand: "daikin",
    kind: "ac",
    online: true,
    source: "live",
    nativeId: "h",
    connector: "daikin",
    on: false,
    mode: "cool",
    targetTemp: 26,
    temperature: 23,
    humidity: 70,
    outdoorTemp: 20.5,
  };
  assert.equal(acStatusLine(ac, words("ja")), "停止 · 室温23° · 70% · 外20.5°");
  assert.equal(acStatusLine({ ...ac, on: true, fanSpeed: "auto", fanSwing: "off" }, words("ja")), "冷房 26° · 自動 · 固定 · 室温23° · 70% · 外20.5°");
  assert.equal(acStatusLine({ ...ac, temperature: undefined, humidity: undefined, outdoorTemp: undefined }, words("ja")), "停止");
  assert.equal(acStatusLine({ ...ac, on: true, fanSpeed: "quiet", fanSwing: "vertical" }, words("en")), "Cool 26° · Quiet · Vertical · Room 23° · 70% · Out 20.5°");
});

test("ダイキンの外気温はエアコンが持つ値だけ出す", () => {
  const ac: Device = {
    id: "daikin:m",
    name: "ダイキンエアコン",
    room: "リビング",
    brand: "daikin",
    kind: "ac",
    online: true,
    source: "live",
    nativeId: "h",
    connector: "daikin",
    temperature: 23,
    humidity: 55,
    outdoorTemp: 19.5,
  };
  assert.deepEqual(sensorMetricsOf(ac), ["temperature", "humidity", "outdoorTemp"]);
  assert.deepEqual(sensorMetricsOf({ ...ac, outdoorTemp: undefined }), ["temperature", "humidity"]);
});

test("独立の外気温センサー条件はエアコンの外気温へ写す", () => {
  const t = migrateOutdoorSensorTrigger({
    type: "sensor",
    deviceId: "daikin-outdoor:AABB",
    metric: "temperature",
    op: "gte",
    value: 28,
  });
  assert.equal(t.deviceId, "daikin:AABB");
  assert.equal(t.metric, "outdoorTemp");
  const auto = migrateAutomation({
    id: "a1",
    name: "暑い",
    enabled: true,
    trigger: { type: "sensor", deviceId: "daikin-outdoor:AABB", metric: "temperature", op: "gte", value: 28 },
    actions: [],
  });
  assert.equal(auto?.trigger.deviceId, "daikin:AABB");
  assert.equal(auto?.trigger.metric, "outdoorTemp");
});

test("badge is the connector, not 実機", () => {
  assert.equal(connectorBadge({ connector: "nature" }), "Nature Remo");
  assert.equal(connectorBadge({ connector: "switchbot" }), "SwitchBot");
  assert.equal(connectorBadge({ connector: "smartlife" }), "Smart Life");
  assert.equal(connectorBadge({ connector: "demo" }), "デモ");
});

test("migrateAutomation は連続では動かさないを各機器へ移す", () => {
  const auto = migrateAutomation({
    id: "air",
    name: "外気取り込み優先",
    enabled: true,
    skipContinuous: true,
    trigger: { type: "sensor", deviceId: "ac", metric: "outdoorTemp", op: "between", value: 18, valueMax: 23 },
    actions: [{ id: "a", deviceId: "bot", on: true }],
  });
  assert.equal(auto?.actions[0]?.skipContinuous, true);
  const mixed = migrateAutomation({
    id: "tank",
    name: "水温深刻",
    enabled: true,
    trigger: { type: "sensor" },
    actions: [
      { id: "ac", deviceId: "ac", on: true },
      { id: "fan", deviceId: "bot", on: true, skipContinuous: true },
    ],
  });
  assert.equal(mixed?.actions[0]?.skipContinuous, undefined);
  assert.equal(mixed?.actions[1]?.skipContinuous, true);
  const off = migrateAutomation({
    id: "air2",
    name: "x",
    enabled: true,
    trigger: { type: "time" },
    actions: [{ id: "a", deviceId: "p", on: true }],
  });
  assert.equal(off?.actions[0]?.skipContinuous, undefined);
});

test("時刻トリガーは触っていない項目も 7:00 毎日として保存する", () => {
  assert.deepEqual(completeTrigger({ type: "time" }), {
    type: "time",
    repeat: "daily",
    hour: 7,
    minute: 0,
  });
});

test("打ち切り設定は保存・再読込で残り、未設定や切は従来通りにする", () => {
  const raw = {
    id: "stop",
    name: "打ち切り",
    enabled: true,
    trigger: { type: "sensor", deviceId: "s", metric: "temperature", op: "lte", value: 24 },
    actions: [{ id: "a", deviceId: "ac", on: false }],
    stopOnMatch: true,
  };
  const saved = migrateAutomation(raw);
  assert.equal(saved?.stopOnMatch, true);
  assert.equal(migrateAutomation(JSON.parse(JSON.stringify(saved)))?.stopOnMatch, true);
  for (const value of [undefined, false, "true", 1]) {
    assert.equal(migrateAutomation({ ...raw, stopOnMatch: value })?.stopOnMatch, undefined);
  }
});

test("センサーの条件と閾値は画面の初期値を残す", () => {
  const t = completeTrigger({ type: "sensor", deviceId: "s1" });
  assert.equal(t.metric, "temperature");
  assert.equal(t.op, "gte");
  assert.equal(t.value, 28);
});

test("migrateAutomation は欠けた時刻を 7:00 にする", () => {
  const auto = migrateAutomation({
    id: "a0",
    name: "朝",
    enabled: true,
    trigger: { type: "time" },
    actions: [{ id: "act1", deviceId: "ac-1", on: true }],
  });
  assert.equal(auto?.trigger.hour, 7);
  assert.equal(auto?.trigger.minute, 0);
  assert.equal(auto?.trigger.repeat, "daily");
});

test("detail extra drops the connector already shown on the badge", () => {
  assert.equal(
    stripConnectorFromExtra("Nature Remo · リビングのRemo · AC", "nature"),
    "リビングのRemo · AC",
  );
  assert.equal(stripConnectorFromExtra("Nature Remo", "nature"), "");
  assert.equal(stripConnectorFromExtra("Bot", "switchbot"), "Bot");
  assert.equal(stripConnectorFromExtra("cz", "smartlife"), "cz");
});

test("戻り幅は小数点第一位に揃えて残し、0 以下と数でない値は付けない", () => {
  const base = { type: "sensor" as const, deviceId: "s1", metric: "temperature" as const, op: "gte" as const, value: 25.5 };
  assert.equal(completeTrigger({ ...base, hysteresis: 0.2 }).hysteresis, 0.2);
  assert.equal(completeTrigger({ ...base, hysteresis: 0.24 }).hysteresis, 0.2);
  assert.equal(completeTrigger({ ...base, hysteresis: 1000 }).hysteresis, 100);
  for (const hysteresis of [0, -1, 0.04, Number.NaN]) {
    assert.equal("hysteresis" in completeTrigger({ ...base, hysteresis }), false);
  }
  assert.equal("hysteresis" in completeTrigger(base), false);
  // 時刻・機器・場面には付けない。
  assert.equal("hysteresis" in completeTrigger({ type: "time", hysteresis: 0.2 }), false);

  const saved = migrateAutomation({
    id: "hot",
    name: "高温域",
    enabled: true,
    trigger: { ...base, op: "between", valueMax: 26, hysteresis: 0.2 },
    actions: [{ id: "a", deviceId: "ac", on: true }],
  });
  assert.equal(saved?.trigger.hysteresis, 0.2);
});
