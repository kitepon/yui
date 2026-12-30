export type Brand =
  | "nature"
  | "switchbot"
  | "smartlife"
  | "alexa"
  | "odelec"
  | "daikin";

export type DeviceKind =
  | "light"
  | "ac"
  | "plug"
  | "curtain"
  | "bot"
  | "sensor"
  | "ir"
  | "lock"
  | "other";

export type AcMode = "cool" | "heat" | "dry" | "fan" | "auto" | "humidify";
export type FanSpeed = "auto" | "quiet" | "1" | "2" | "3" | "4" | "5";
export type FanSwing = "auto" | "off" | "vertical" | "horizontal" | "both";

export type DeviceSource = "live" | "demo";

export interface Device {
  id: string;
  name: string;
  room: string;
  brand: Brand;
  kind: DeviceKind;
  online: boolean;
  source: DeviceSource;
  nativeId: string;
  connector: Brand | "demo";
  on?: boolean;
  brightness?: number;
  temperature?: number;
  targetTemp?: number;
  /** 除湿の目標湿度（%）。0 は「連続」。対応機（ダイキン直結）だけが持つ。 */
  targetHumidity?: number;
  /** 風量。ダイキン直結・Nature Remo・SwitchBot の IR エアコンで、値が載ったとき。 */
  fanSpeed?: FanSpeed;
  /** 風向スイング。ダイキン直結と Nature Remo で、値が載ったとき。 */
  fanSwing?: FanSwing;
  mode?: AcMode;
  /** エアコンの実機能力表（同期時に Nature から取得）。モード → 選べる温度値の昇順リスト。空はそのモードで温度指定不可。無い機器は従来の固定範囲で扱う。 */
  acModes?: Partial<Record<AcMode, string[]>>;
  humidity?: number;
  /** ダイキン直結の室外温度。設定ではなく読み取り。 */
  outdoorTemp?: number;
  lux?: number;
  position?: number;
  extra?: string;
  /** SwitchBot Bot のモード。無いときは押すモードとして扱う。 */
  botMode?: "press" | "switch";
  /** Smart Life の LAN 直結。結と同じ LAN で機器が名乗ったときに載る。 */
  lan?: DeviceLan;
}

/** LAN 上の Smart Life 機器の居場所と直近の結果。IP は秘密ではないので画面に出す。 */
export interface DeviceLan {
  host: string;
  /** Tuya ローカルプロトコルの版。結が読み書きできるのは 3.1 と 3.3。 */
  version: string;
  /** 直近に LAN で読めた時刻。 */
  readAt?: string;
  /** 直近の LAN の失敗。成功すると消える。 */
  error?: string;
}

/** LAN の名乗りと最後の読取結果を有効とする時間。 */
export const TUYA_LAN_SEEN_TTL_MS = 30 * 60 * 1000;

export function recentDeviceLan(device: Pick<Device, "lan">, now = Date.now()): (DeviceLan & { readAt: string }) | undefined {
  const lan = device.lan;
  if (!lan?.readAt) return undefined;
  const readAt = Date.parse(lan.readAt);
  return Number.isFinite(readAt) && now - readAt <= TUYA_LAN_SEEN_TTL_MS
    ? { ...lan, readAt: lan.readAt }
    : undefined;
}

/** 同期で受け取った Smart Life 機器の LAN 用の鍵と dp 対応。credentials と一緒に暗号化して保存する。 */
export interface TuyaLocalDevice {
  localKey?: string;
  /** hosted: 鍵は認証モジュールが封をしたまま持つ。開くのもモジュールだけ。 */
  sealed?: string;
  /** dp 番号 → コード（例: "1" → "va_temperature"）。 */
  dps: Record<string, string>;
}

/** 押すだけのボット。入れる／切るではなく、押す。 */
export function isMomentaryBot(device: Pick<Device, "kind" | "botMode">) {
  return device.kind === "bot" && device.botMode !== "switch";
}

export interface Climate {
  temperature: number | null;
  humidity: number | null;
  lux: number | null;
  /** 値の出どころ。まだ読んでいない家には無く、アプリは自分の文を出す。 */
  label?: string;
}

export interface Scene {
  id: string;
  name: string;
  hint: string;
  steps: SceneStep[];
}

export interface SceneStep {
  match: {
    kind?: DeviceKind;
    room?: string;
    brand?: Brand;
    id?: string;
  };
  patch: Omit<DeviceCommand, "id">;
}

export interface ConnectorStatus {
  id: Brand;
  connected: boolean;
  lastSync?: string;
  error?: string;
  deviceCount: number;
}

export interface Credentials {
  natureToken: string;
  switchbotToken: string;
  switchbotSecret: string;
  tuyaAccessId: string;
  tuyaSecret: string;
  tuyaUid: string;
  tuyaRegion: string;
  /** 機器 ID → LAN 用の鍵と dp 対応。同期だけが書き、クライアントへは出さない。 */
  tuyaLocal: Record<string, TuyaLocalDevice>;
  /** hosted: 上の鍵の代わりに、認証モジュールが封をした値。その時、鍵の項目は空。 */
  sealed?: SealedKeys;
}

export interface SealedKeys {
  switchbot?: string;
  remo?: string;
  tuya?: string;
  /** 封の中に入っている項目の名前。 */
  saved: string[];
}

export const EMPTY_CREDENTIALS: Credentials = {
  natureToken: "",
  switchbotToken: "",
  switchbotSecret: "",
  tuyaAccessId: "",
  tuyaSecret: "",
  tuyaUid: "",
  tuyaRegion: "",
  tuyaLocal: {},
};

export interface DeviceCommand {
  id: string;
  on?: boolean;
  brightness?: number;
  targetTemp?: number;
  targetHumidity?: number;
  fanSpeed?: FanSpeed;
  fanSwing?: FanSwing;
  mode?: AcMode;
  position?: number;
}

export const BRAND_LABEL: Record<Brand, string> = {
  nature: "Nature Remo",
  switchbot: "SwitchBot",
  smartlife: "Smart Life",
  alexa: "Alexa",
  odelec: "オーデリック",
  daikin: "ダイキン",
};

export const CONNECTOR_LABEL: Record<Brand | "demo", string> = {
  nature: "Nature Remo",
  switchbot: "SwitchBot",
  smartlife: "Smart Life",
  alexa: "Alexa",
  odelec: "オーデリック",
  daikin: "ダイキン",
  demo: "デモ",
};

export function sourceLabel(device: { connector: Brand | "demo"; brand: Brand; source: DeviceSource }) {
  if (device.source === "live") return CONNECTOR_LABEL[device.connector];
  return BRAND_LABEL[device.brand];
}

export function connectorBadge(device: { connector: Brand | "demo" }) {
  return CONNECTOR_LABEL[device.connector];
}

/** 下部から接続先を外す。バッジ側に出す。 */
export function stripConnectorFromExtra(
  extra: string | undefined,
  connector: Brand | "demo",
) {
  const dest = CONNECTOR_LABEL[connector];
  const value = extra?.trim() ?? "";
  if (!value || value === dest) return "";
  if (value.startsWith(`${dest} · `)) return value.slice(dest.length + 3);
  return value;
}

/** 除湿で選べる目標湿度。0 は「連続」（50% 未満の設定は存在しない・実機観測）。 */
export const DRY_HUMIDITY_CHOICES = [0, 50, 55, 60];

/** 加湿で選べる目標湿度。0 は「連続」（リモコンは 40・45・50・連続の4択・実機観測）。 */
export const HUMIDIFY_HUMIDITY_CHOICES = [0, 40, 45, 50];

export const AC_MODE_LABEL: Record<AcMode, string> = {
  cool: "冷房",
  heat: "暖房",
  dry: "除湿",
  fan: "送風",
  auto: "自動",
  humidify: "加湿",
};

export const FAN_SWINGS: FanSwing[] = ["auto", "off", "vertical", "horizontal", "both"];

export const FAN_SPEED_LABEL: Record<FanSpeed, string> = {
  auto: "自動",
  quiet: "しずか",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
};

export const FAN_SWING_LABEL: Record<FanSwing, string> = {
  auto: "自動",
  off: "固定",
  vertical: "上下",
  horizontal: "左右",
  both: "両方",
};

/** Message keys of the labels above, for translated screens. */
export const AC_MODE_KEY: Record<AcMode, string> = {
  cool: "device.modeCool",
  heat: "device.modeHeat",
  dry: "device.modeDry",
  humidify: "device.modeHumidify",
  fan: "device.modeFan",
  auto: "common.auto",
};
export const FAN_SWING_KEY: Record<FanSwing, string> = {
  auto: "common.auto",
  off: "device.dirFixed",
  vertical: "device.dirVertical",
  horizontal: "device.dirHorizontal",
  both: "device.dirBoth",
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

function fanSpeedText(speed: FanSpeed, t: Translate) {
  return speed === "auto" ? t("common.auto") : speed === "quiet" ? t("device.quiet") : speed;
}

/** エアコンカード1行。室温・湿度・外気温は運転中も停止中も、値が返った項目だけ出す。 */
export function acStatusLine(device: Device, t: Translate): string {
  const bits = device.on
    ? [
        `${device.mode ? t(AC_MODE_KEY[device.mode]) : "—"} ${device.targetTemp ?? "—"}°`,
        ...(device.fanSpeed ? [fanSpeedText(device.fanSpeed, t)] : []),
        ...(device.fanSwing ? [t(FAN_SWING_KEY[device.fanSwing])] : []),
      ]
    : [t("device.stopped")];
  if (device.temperature != null) bits.push(t("device.roomTemp", { temp: device.temperature }));
  if (device.humidity != null) bits.push(`${device.humidity}%`);
  if (device.outdoorTemp != null) bits.push(t("device.outdoorTempShort", { temp: device.outdoorTemp }));
  return bits.join(" · ");
}

export const KIND_LABEL: Record<DeviceKind, string> = {
  light: "照明",
  ac: "エアコン",
  plug: "コンセント",
  curtain: "カーテン",
  bot: "ボット",
  sensor: "センサー",
  ir: "リモコン",
  lock: "鍵",
  other: "その他",
};

export interface DeviceOverride {
  name?: string;
  room?: string;
}

export type AutoTriggerType = "time" | "device" | "scene" | "sensor";
export type TimeRepeat = "daily" | "interval" | "weekly";
export type SensorMetric = "temperature" | "humidity" | "lux" | "outdoorTemp";
export type CompareOp = "gte" | "lte" | "between";

export interface AutoTrigger {
  type: AutoTriggerType;
  repeat?: TimeRepeat;
  hour?: number;
  minute?: number;
  everyHours?: number;
  days?: number[];
  deviceId?: string;
  deviceOn?: boolean;
  sceneId?: string;
  metric?: SensorMetric;
  op?: CompareOp;
  value?: number;
  /** `op === "between"` の上限。下限は `value`。 */
  valueMax?: number;
  /**
   * センサー条件の戻り幅。成立したあとは、値が境目からこの幅を超えて戻るまで成立を続ける。
   * 無いか 0 なら、境目をまたぐたびに切り替わる。
   */
  hysteresis?: number;
}

export const HYSTERESIS_MAX = 100;

/** 戻り幅は小数点第一位まで。0 以下と数でない値は「無し」にする。 */
export function normalizeHysteresis(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  const rounded = Math.round(Math.min(value, HYSTERESIS_MAX) * 10) / 10;
  return rounded > 0 ? rounded : undefined;
}

export interface AutoAction extends Omit<DeviceCommand, "id"> {
  id: string;
  deviceId?: string;
  /** 直前に動いたオートメーションが自分自身なら、この機器は動かさない。 */
  skipContinuous?: boolean;
}

export interface Automation {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutoTrigger;
  actions: AutoAction[];
  lastFiredKey?: string;
  /** このオートメーションが、直前に実際に機器を動かしたときの条件キー。 */
  lastExecutedKey?: string;
  /** 条件が成立したら、一覧で下にあるオートメーションの判定を打ち切る。 */
  stopOnMatch?: boolean;
}

/**
 * 複数の機器を一つの機器とみなすグループ。
 * どれかを動かすと、決めた時間はグループの機器をオートメーションから動かさない。
 */
export interface DeviceGroup {
  id: string;
  name: string;
  deviceIds: string[];
  /** グループのどれかを動かしてから、オートメーションの操作を止める分数。 */
  lockMinutes: number;
}

/** 止めている間に来たオートメーションの操作。グループごとに最後の1件だけ持つ。 */
export interface DeviceGroupPending {
  automationId: string;
  actionIds: string[];
  at: string;
}

/** グループの実行時の記録。サーバーだけが書く。 */
export interface DeviceGroupState {
  /** グループのどれかを最後に動かした時刻。 */
  operatedAt: string;
  /** そのとき動かした機器。 */
  deviceId: string;
  pending?: DeviceGroupPending;
}

export const DEFAULT_ROOMS = ["リビング", "寝室", "玄関", "その他"];

export function newActionId() {
  return `act-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const WEEKDAYS = [
  { id: 0, label: "日" },
  { id: 1, label: "月" },
  { id: 2, label: "火" },
  { id: 3, label: "水" },
  { id: 4, label: "木" },
  { id: 5, label: "金" },
  { id: 6, label: "土" },
] as const;

export const METRIC_LABEL: Record<SensorMetric, string> = {
  temperature: "気温",
  humidity: "湿度",
  lux: "照度",
  outdoorTemp: "外気温",
};

/** 水温のように、気温の別名で出すセンサー。 */
export function sensorTempLabel(device: { extra?: string } | undefined) {
  if (device?.extra === "水温") return device.extra;
  return METRIC_LABEL.temperature;
}

export function isSensorSource(device: Device) {
  return (
    device.kind === "sensor" ||
    (device.kind === "ac" && (device.temperature != null || device.outdoorTemp != null))
  );
}

/** その機器が実際に持っている値だけ。無い項目は出さない。 */
export function sensorMetricsOf(device: Device | undefined): SensorMetric[] {
  if (!device) return ["temperature"];
  const out: SensorMetric[] = [];
  if (device.temperature != null) out.push("temperature");
  if (device.humidity != null) out.push("humidity");
  if (device.lux != null) out.push("lux");
  if (device.outdoorTemp != null) out.push("outdoorTemp");
  return out.length ? out : ["temperature"];
}

/** 画面に出している初期値。触らなくても保存する。 */
export function completeTrigger(trigger: AutoTrigger): AutoTrigger {
  if (trigger.type === "time") {
    const repeat = trigger.repeat ?? "daily";
    if (repeat === "interval") {
      return { type: "time", repeat, everyHours: trigger.everyHours ?? 2 };
    }
    const next: AutoTrigger = {
      type: "time",
      repeat,
      hour: trigger.hour ?? 7,
      minute: trigger.minute ?? 0,
    };
    if (repeat === "weekly") next.days = trigger.days?.length ? trigger.days : [0, 6];
    return next;
  }
  if (trigger.type === "device") {
    return { type: "device", deviceId: trigger.deviceId, deviceOn: trigger.deviceOn ?? true };
  }
  if (trigger.type === "scene") {
    return { type: "scene", sceneId: trigger.sceneId };
  }
  const op = trigger.op ?? "gte";
  const next: AutoTrigger = {
    type: "sensor",
    deviceId: trigger.deviceId,
    metric: trigger.metric ?? "temperature",
    op,
    value: trigger.value ?? (op === "between" ? 24 : 28),
  };
  if (op === "between") {
    next.valueMax = trigger.valueMax ?? Math.min(100, (next.value ?? 24) + 2);
  }
  const hysteresis = normalizeHysteresis(trigger.hysteresis);
  if (hysteresis != null) next.hysteresis = hysteresis;
  return next;
}

/** 独立の外気温センサーを、エアコンの外気温項目へ写す。 */
export function migrateOutdoorSensorTrigger(trigger: AutoTrigger): AutoTrigger {
  const id = trigger.deviceId ?? "";
  if (trigger.type !== "sensor" || !id.startsWith("daikin-outdoor:")) return trigger;
  return {
    ...trigger,
    deviceId: `daikin:${id.slice("daikin-outdoor:".length)}`,
    metric: "outdoorTemp",
  };
}

export function migrateAutomation(raw: unknown): Automation | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  if (!a.id) return null;
  const trigger = migrateOutdoorSensorTrigger(
    completeTrigger(
      (a.trigger as AutoTrigger | undefined) ?? {
        type: "time" as const,
        repeat: "daily" as const,
        hour: typeof a.hour === "number" ? a.hour : 7,
        minute: typeof a.minute === "number" ? a.minute : 0,
      },
    ),
  );
  const rawActions = (Array.isArray(a.actions) ? a.actions : []) as Array<AutoAction & { type?: string; sceneId?: string }>;
  const actions = rawActions
    .filter((x) => x && x.type !== "scene")
    .map((x) => ({
      id: x.id || newActionId(),
      deviceId: x.deviceId,
      on: x.on,
      brightness: x.brightness,
      targetTemp: x.targetTemp,
      targetHumidity: x.targetHumidity,
      fanSpeed: x.fanSpeed,
      fanSwing: x.fanSwing,
      mode: x.mode,
      position: x.position,
      skipContinuous: x.skipContinuous === true || a.skipContinuous === true ? true : undefined,
    }));
  return {
    id: String(a.id),
    name: String(a.name ?? "オートメーション"),
    enabled: Boolean(a.enabled),
    trigger,
    actions,
    lastFiredKey: typeof a.lastFiredKey === "string" ? a.lastFiredKey : undefined,
    lastExecutedKey: typeof a.lastExecutedKey === "string" ? a.lastExecutedKey : undefined,
    stopOnMatch: a.stopOnMatch === true ? true : undefined,
  };
}
