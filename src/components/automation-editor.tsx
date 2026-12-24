import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DeviceControls } from "@/components/device-controls";
import { useHome } from "@/lib/home/store";
import {
  applyDevicePatch,
  fillVisibleDefaults,
  patchFromAction,
  reportsActuatorState,
} from "@/lib/home/device-patch";
import { parseDecimalInput, roundToStep } from "@/lib/home/round-to-step";
import {
  type AutoAction,
  type AutoTrigger,
  type AutoTriggerType,
  type Automation,
  type Device,
  type TimeRepeat,
  HYSTERESIS_MAX,
  METRIC_LABEL,
  WEEKDAYS,
  completeTrigger,
  isSensorSource,
  newActionId,
  sensorMetricsOf,
} from "@/lib/home/types";

import { useAppLocale } from "@/lib/i18n/app-locale";

const METRIC_KEY: Record<string, string> = {
  temperature: "metric.temperature",
  humidity: "metric.humidity",
  lux: "metric.illuminance",
  outdoorTemperature: "metric.outdoorTemp",
};

const WEEKDAY_KEYS = [
  "auto.weekdaySun",
  "auto.weekdayMon",
  "auto.weekdayTue",
  "auto.weekdayWed",
  "auto.weekdayThu",
  "auto.weekdayFri",
  "auto.weekdaySat",
] as const;

export function AutomationEditor({
  initial,
  onClose,
}: {
  initial?: Automation | null;
  onClose: () => void;
}) {
  const { t } = useAppLocale();
  const devices = useHome((s) => s.devices);
  const scenes = useHome((s) => s.scenes);
  const addAutomation = useHome((s) => s.addAutomation);
  const updateAutomation = useHome((s) => s.updateAutomation);
  const [name, setName] = useState(initial?.name ?? "");
  const [trigger, setTrigger] = useState<AutoTrigger>(
    initial?.trigger ?? { type: "time", repeat: "daily", hour: 7, minute: 0 },
  );
  const [actions, setActions] = useState<AutoAction[]>(initial?.actions ?? []);
  const [stopOnMatch, setStopOnMatch] = useState(initial?.stopOnMatch === true);

  const actuators = useMemo(() => devices.filter((d) => d.kind !== "sensor"), [devices]);
  const sensors = useMemo(() => devices.filter(isSensorSource), [devices]);
  const rangeHold = trigger.type === "sensor" && trigger.op === "between";
  const actionDevices = useMemo(
    () => (rangeHold ? actuators.filter(reportsActuatorState) : actuators),
    [actuators, rangeHold],
  );

  function setTriggerType(type: AutoTriggerType) {
    if (type === "time") setTrigger({ type, repeat: "daily", hour: 7, minute: 0 });
    if (type === "device") setTrigger({ type, deviceId: actuators[0]?.id, deviceOn: true });
    if (type === "scene") setTrigger({ type, sceneId: scenes[0]?.id });
    if (type === "sensor") {
      const first = sensors[0];
      setTrigger({
        type,
        deviceId: first?.id,
        metric: sensorMetricsOf(first)[0] ?? "temperature",
        op: "gte",
        value: 28,
      });
    }
  }

  function save() {
    if (!actions.length) {
      toast.error(t("auto.errNeedAction"));
      return;
    }
    const nextTrigger = completeTrigger(trigger);
    if (nextTrigger.type === "device" && !nextTrigger.deviceId) nextTrigger.deviceId = actuators[0]?.id;
    if (nextTrigger.type === "scene" && !nextTrigger.sceneId) nextTrigger.sceneId = scenes[0]?.id;
    if (nextTrigger.type === "sensor" && !nextTrigger.deviceId) nextTrigger.deviceId = sensors[0]?.id;
    if (nextTrigger.type === "sensor" && nextTrigger.op === "between") {
      if (nextTrigger.value == null || nextTrigger.valueMax == null) {
        toast.error(t("auto.errMinLeMax"));
        return;
      }
      const lo = Math.min(nextTrigger.value, nextTrigger.valueMax);
      const hi = Math.max(nextTrigger.value, nextTrigger.valueMax);
      nextTrigger.value = lo;
      nextTrigger.valueMax = hi;
      const blocked = actions.filter((a) => {
        const device = devices.find((d) => d.id === a.deviceId);
        return !device || !reportsActuatorState(device);
      });
      if (blocked.length) {
        toast.error(t("auto.rangeNote"));
        return;
      }
    }
    const payload = {
      name: name.trim() || t("auto.title"),
      enabled: initial?.enabled ?? true,
      stopOnMatch: stopOnMatch || undefined,
      trigger: nextTrigger,
      actions: actions.map((action) => {
        const deviceId = action.deviceId ?? actionDevices[0]?.id;
        const device = devices.find((d) => d.id === deviceId);
        const next = { ...action, deviceId };
        return device ? fillVisibleDefaults(device, next) : next;
      }),
    };
    if (initial) updateAutomation(initial.id, { ...payload, lastFiredKey: undefined });
    else addAutomation(payload);
    toast.success(t("common.saved"));
    onClose();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-bg/70 backdrop-blur-sm">
      <button type="button" className="absolute inset-0" aria-label={t("common.close")} onClick={onClose} />
      <div
        role="dialog"
        className="relative max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-xl border border-border bg-surface px-5 pt-3"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border" />
        <h2 className="font-display text-2xl text-fg">{initial ? t("auto.editTitle") : t("auto.createTitle")}</h2>

        <label className="mt-4 block">
          <span className="mb-1 block text-xs text-muted">{t("common.name")}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("auto.namePlaceholder")}
            className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
          />
        </label>

        <p className="mt-5 text-xs tracking-wide text-faint">{t("auto.triggerTitle")}</p>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {(
            [
              ["time", t("auto.triggerTime")],
              ["device", t("auto.triggerDevice")],
              ["sensor", t("auto.triggerSensor")],
              ["scene", t("auto.triggerScene")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTriggerType(id)}
              className={`h-11 rounded-md text-sm ${
                trigger.type === id ? "bg-primary text-primary-fg" : "bg-surface-2 text-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {trigger.type === "time" ? (
          <div className="mt-3 space-y-2">
            <Select
              label={t("auto.repeat")}
              value={trigger.repeat ?? "daily"}
              onChange={(repeat) =>
                setTrigger({
                  ...trigger,
                  repeat: repeat as TimeRepeat,
                  everyHours: trigger.everyHours ?? 2,
                  days: trigger.days ?? [0, 6],
                })
              }
              options={[
                { id: "daily", label: t("auto.repeatDaily") },
                { id: "interval", label: t("auto.repeatInterval") },
                { id: "weekly", label: t("auto.repeatWeekdays") },
              ]}
            />
            {(trigger.repeat ?? "daily") !== "interval" ? (
              <div className="grid grid-cols-2 gap-2">
                <Num label={t("auto.hour")} value={trigger.hour ?? 7} min={0} max={23} onChange={(hour) => setTrigger({ ...trigger, hour })} />
                <Num label={t("auto.minute")} value={trigger.minute ?? 0} min={0} max={59} onChange={(minute) => setTrigger({ ...trigger, minute })} />
              </div>
            ) : (
              <Num
                label={t("auto.intervalLabel")}
                value={trigger.everyHours ?? 2}
                min={1}
                max={24}
                onChange={(everyHours) => setTrigger({ ...trigger, everyHours })}
              />
            )}
            {trigger.repeat === "weekly" ? (
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((d) => {
                  const on = (trigger.days ?? []).includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        const days = new Set(trigger.days ?? []);
                        if (days.has(d.id)) days.delete(d.id);
                        else days.add(d.id);
                        setTrigger({ ...trigger, days: [...days].sort() });
                      }}
                      className={`size-11 rounded-md text-sm ${
                        on ? "bg-primary text-primary-fg" : "bg-surface-2 text-muted"
                      }`}
                    >
                      {WEEKDAY_KEYS[d.id] ? t(WEEKDAY_KEYS[d.id]) : d.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {trigger.type === "device" ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Select
              label={t("device.title")}
              value={trigger.deviceId ?? ""}
              onChange={(deviceId) => setTrigger({ ...trigger, deviceId })}
              options={actuators.map((d) => ({ id: d.id, label: `${d.room} ${d.name}` }))}
            />
            <Select
              label={t("auto.stateLabel")}
              value={trigger.deviceOn === false ? "off" : "on"}
              onChange={(v) => setTrigger({ ...trigger, deviceOn: v === "on" })}
              options={[
                { id: "on", label: t("auto.whenTurnedOn") },
                { id: "off", label: t("auto.whenTurnedOff") },
              ]}
            />
          </div>
        ) : null}

        {trigger.type === "scene" ? (
          <div className="mt-3">
            <Select
              label={t("auto.triggerScene")}
              value={trigger.sceneId ?? ""}
              onChange={(sceneId) => setTrigger({ ...trigger, sceneId })}
              options={scenes.map((s) => ({ id: s.id, label: s.name }))}
            />
          </div>
        ) : null}

        {trigger.type === "sensor" ? (
          <div className="mt-3 space-y-2">
            <Select
              label={t("auto.triggerSensor")}
              value={trigger.deviceId ?? ""}
              onChange={(deviceId) => {
                const device = sensors.find((d) => d.id === deviceId);
                const metrics = sensorMetricsOf(device);
                const metric = metrics.includes(trigger.metric ?? "temperature")
                  ? trigger.metric
                  : metrics[0];
                setTrigger({ ...trigger, deviceId, metric });
              }}
              options={sensors.map((d) => ({ id: d.id, label: `${d.room} ${d.name}` }))}
            />
            <Select
              label={t("metric.value")}
              value={trigger.metric ?? "temperature"}
              onChange={(metric) => setTrigger({ ...trigger, metric: metric as AutoTrigger["metric"] })}
              options={sensorMetricsOf(sensors.find((d) => d.id === trigger.deviceId)).map((id) => ({
                id,
                label: METRIC_KEY[id] ? t(METRIC_KEY[id]) : METRIC_LABEL[id],
              }))}
            />
            <Select
              label={t("auto.condition")}
              value={trigger.op ?? "gte"}
              onChange={(op) => {
                if (op === "between") {
                  setTrigger({
                    ...trigger,
                    op: "between",
                    valueMax: trigger.valueMax ?? Math.min(100, (trigger.value ?? 24) + 2),
                  });
                  return;
                }
                setTrigger({ ...trigger, op: op as AutoTrigger["op"] });
              }}
              options={[
                { id: "gte", label: t("auto.opGte") },
                { id: "lte", label: t("auto.opLte") },
                { id: "between", label: t("auto.opRange") },
              ]}
            />
            {trigger.op === "between" ? (
              <div className="grid grid-cols-2 gap-2">
                <Num
                  label={t("auto.min")}
                  value={trigger.value ?? 24}
                  min={0}
                  max={100}
                  step={0.1}
                  onChange={(value) => setTrigger({ ...trigger, value })}
                />
                <Num
                  label={t("auto.max")}
                  value={trigger.valueMax ?? 26}
                  min={0}
                  max={100}
                  step={0.1}
                  onChange={(valueMax) => setTrigger({ ...trigger, valueMax })}
                />
              </div>
            ) : (
              <Num
                label={t("auto.threshold")}
                value={trigger.value ?? 28}
                min={0}
                max={100}
                step={0.1}
                onChange={(value) => setTrigger({ ...trigger, value })}
              />
            )}
            <Num
              label={t("auto.hysteresis")}
              value={trigger.hysteresis ?? 0}
              min={0}
              max={HYSTERESIS_MAX}
              step={0.1}
              onChange={(hysteresis) => setTrigger({ ...trigger, hysteresis })}
            />
            <p className="text-xs leading-relaxed text-faint">
              {trigger.op === "between" ? t("auto.hysteresisRangeHelp") : t("auto.hysteresisEdgeHelp")}
            </p>
            {trigger.op === "between" ? (
              <p className="text-xs leading-relaxed text-faint">{t("auto.rangeNote")}</p>
            ) : (
              <p className="text-xs leading-relaxed text-faint">{t("auto.hysteresisHelp")}</p>
            )}
          </div>
        ) : null}

        <p className="mt-5 text-xs tracking-wide text-faint">{t("auto.actionsTitle")}</p>
        <div className="mt-2 space-y-3">
          {actions.map((action, index) => (
            <ActionFields
              key={action.id}
              index={index}
              action={action}
              devices={actionDevices}
              onChange={(next) => setActions(actions.map((a) => (a.id === action.id ? next : a)))}
              onRemove={() => setActions(actions.filter((a) => a.id !== action.id))}
            />
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          className="mt-3 h-12 w-full"
          onClick={() => {
            const deviceId = actionDevices[0]?.id;
            if (!deviceId) {
              toast.error(t("auto.noRangeDevices"));
              return;
            }
            const device = actionDevices.find((d) => d.id === deviceId);
            setActions([
              ...actions,
              device
                ? fillVisibleDefaults(device, { id: newActionId(), deviceId, on: true })
                : { id: newActionId(), deviceId, on: true },
            ]);
          }}
        >
          {t("auto.addDevice")}
        </Button>

        <button
          type="button"
          aria-pressed={stopOnMatch}
          className={`mt-5 flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-3 py-3 text-left text-sm ${
            stopOnMatch ? "bg-primary text-primary-fg" : "bg-surface-2 text-muted"
          }`}
          onClick={() => setStopOnMatch((v) => !v)}
        >
          <span>{t("auto.stopBelow")}</span>
          <span className="shrink-0 text-xs">{stopOnMatch ? t("common.on") : t("common.off")}</span>
        </button>

        <Button className="mt-5 h-12 w-full" onClick={save}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

function ActionFields({
  index,
  action,
  devices,
  onChange,
  onRemove,
}: {
  index: number;
  action: AutoAction;
  devices: Device[];
  onChange: (a: AutoAction) => void;
  onRemove: () => void;
}) {
  const { t } = useAppLocale();
  const device = devices.find((d) => d.id === action.deviceId);
  const preview = device ? { ...device, ...patchFromAction(action) } : null;
  return (
    <div className="rounded-md border border-border bg-bg p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">{index + 1}</p>
        <button type="button" className="h-10 px-2 text-sm text-muted" onClick={onRemove}>
          {t("common.delete")}
        </button>
      </div>
      <Select
        label={t("device.title")}
        value={action.deviceId ?? ""}
        onChange={(deviceId) => {
          const nextDevice = devices.find((d) => d.id === deviceId);
          onChange(
            nextDevice
              ? fillVisibleDefaults(nextDevice, {
                  id: action.id,
                  deviceId,
                  on: true,
                  skipContinuous: action.skipContinuous,
                })
              : { id: action.id, deviceId, on: true, skipContinuous: action.skipContinuous },
          );
        }}
        options={devices.map((d) => ({ id: d.id, label: `${d.room} ${d.name}` }))}
      />
      {preview ? (
        <div className="mt-3">
          <DeviceControls
            device={preview}
            onChange={(_, patch) =>
              onChange(fillVisibleDefaults(device ?? preview, applyDevicePatch(action, preview, patch)))
            }
          />
        </div>
      ) : null}
      <button
        type="button"
        aria-pressed={action.skipContinuous === true}
        className={`mt-3 flex h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm ${
          action.skipContinuous ? "bg-primary text-primary-fg" : "bg-surface-2 text-muted"
        }`}
        onClick={() => onChange({ ...action, skipContinuous: action.skipContinuous ? undefined : true })}
      >
        <span>{t("auto.skipConsecutive")}</span>
        <span className="text-xs">{action.skipContinuous ? t("common.on") : t("common.off")}</span>
      </button>
    </div>
  );
}

export function Num({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  // 打っている間は文字のまま持つ。1文字ごとに丸めると、消せなくなり、
  // 下限より小さい桁から始まる数（16〜32 の 2 など）が打てなくなる。
  const [draft, setDraft] = useState<string | null>(null);
  const decimal = step < 1;

  function commit(n: number, clamp: boolean) {
    const rounded = roundToStep(n, step);
    onChange(clamp ? Math.min(max, Math.max(min, rounded)) : rounded);
  }

  return (
    <label className="mt-2 block">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <input
        // iOS は type=number だと inputMode=decimal を無視し、小数点のないテンキーになる。
        type={decimal ? "text" : "number"}
        inputMode={decimal ? "decimal" : "numeric"}
        min={decimal ? undefined : min}
        max={decimal ? undefined : max}
        step={decimal ? undefined : step}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={draft ?? String(value)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const n = parseDecimalInput(raw);
          if (n != null && n >= min && n <= max) {
            commit(n, false);
          }
        }}
        onBlur={(e) => {
          const raw = e.target.value;
          const n = parseDecimalInput(raw) ?? parseDecimalInput(raw.replace(/[.,]+$/, ""));
          if (n != null) {
            commit(n, true);
          }
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
      />
    </label>
  );
}

export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; label: string }[];
}) {
  const firstId = options[0]?.id ?? "";
  const shown = options.some((o) => o.id === value) ? value : value || firstId;

  return (
    <label className="mt-2 block">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <select
        value={shown}
        onChange={(e) => onChange(e.target.value)}
        className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
