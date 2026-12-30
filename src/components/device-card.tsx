import {
  AirVent,
  Blinds,
  Box,
  Lamp,
  Lock,
  Plug,
  Radio,
  Thermometer,
  ToggleLeft,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useAppLocale } from "@/lib/i18n/app-locale";
import {
  connectorBadge,
  stripConnectorFromExtra,
  acStatusLine,
  isMomentaryBot,
  recentDeviceLan,
  type Device,
  type DeviceKind,
} from "@/lib/home/types";

const ICONS: Record<DeviceKind, typeof Lamp> = {
  light: Lamp,
  ac: AirVent,
  plug: Plug,
  curtain: Blinds,
  bot: ToggleLeft,
  sensor: Thermometer,
  ir: Radio,
  lock: Lock,
  other: Box,
};

function statusLine(device: Device, t: (key: string, params?: Record<string, string | number>) => string) {
  if (device.kind === "sensor") {
    const bits = [
      device.temperature != null ? `${device.temperature.toFixed(1)}°` : null,
      device.humidity != null ? `${device.humidity}%` : null,
    ].filter(Boolean);
    return bits.join(" · ") || t("device.measuring");
  }
  if (device.kind === "ac") return acStatusLine(device, t);
  if (device.kind === "curtain") {
    return device.position === 0 ? t("device.closed") : t("device.curtainOpenPct", { percent: device.position ?? 0 });
  }
  if (device.kind === "lock") return device.on ? t("device.locked") : t("device.unlocked");
  if (isMomentaryBot(device)) return t("device.actionPress");
  if (device.kind === "light" && device.on) return `${device.brightness ?? 100}%`;
  return device.on ? t("common.on") : t("common.off");
}

function detailLine(device: Device, t: (key: string, params?: Record<string, string | number>) => string) {
  if (device.connector === "odelec" && device.extra === "状態未取得") return t("device.stateUnknown");
  return [stripConnectorFromExtra(device.extra, device.connector) || null, statusLine(device, t)]
    .filter(Boolean)
    .join(" · ");
}

export function DeviceCard({
  device,
  onToggle,
  onOpen,
}: {
  device: Device;
  onToggle: (device: Device) => void;
  onOpen: (device: Device) => void;
}) {
  const { t } = useAppLocale();
  const Icon = ICONS[device.kind];
  const active = device.kind === "sensor" ? true : Boolean(device.on);
  const canToggle = device.kind !== "sensor" && device.kind !== "other";
  const tapToggles = canToggle && (device.kind === "light" || device.kind === "plug" || device.kind === "bot" || device.kind === "lock" || device.kind === "ir");
  const lan = device.lan?.error ? device.lan : recentDeviceLan(device);

  return (
    <div
      className={cn(
        "relative flex min-h-40 flex-col justify-between rounded-lg border p-3 text-left transition-colors duration-200",
        active ? "border-primary/30 bg-surface" : "border-border bg-bg-2",
      )}
    >
      <button
        type="button"
        onClick={() => (tapToggles ? onToggle(device) : onOpen(device))}
        className="flex flex-1 flex-col items-start text-left"
        aria-label={t("home.operateDevice", { name: device.name })}
      >
        <span
          className={cn(
            "flex size-11 items-center justify-center rounded-md bg-surface-2",
            active ? "text-primary" : "text-muted",
          )}
        >
          <Icon className="size-5" />
        </span>
        <span className="mt-3 flex items-center gap-1.5">
          <span
            className={cn(
              "rounded-sm px-1.5 py-0.5 text-[10px] tracking-wide",
              device.source === "live" ? "bg-ok/15 text-ok" : "bg-surface-2 text-faint",
            )}
          >
            {connectorBadge(device)}
          </span>
          {lan ? (
            <span
              className={cn(
                "rounded-sm px-1.5 py-0.5 text-[10px] tracking-wide",
                lan.error ? "bg-danger/15 text-danger" : "bg-ok/15 text-ok",
              )}
              title={lan.error ?? `${t("home.lanDirect")} ${lan.host}`}
            >
              {lan.error ? t("home.lanUnavailable") : "LAN"}
            </span>
          ) : null}
        </span>
        <span className={cn("mt-1.5 text-[15px] font-medium leading-tight", active ? "text-fg" : "text-muted")}>
          {device.name}
        </span>
        <span className="mt-1 text-xs text-faint">{detailLine(device, t)}</span>
      </button>
      <div className="mt-3 flex gap-2">
        {canToggle ? (
          <button
            type="button"
            onClick={() => onToggle(device)}
            className={cn(
              "h-11 flex-1 rounded-md text-sm font-medium",
              active ? "bg-primary text-primary-fg" : "bg-surface-2 text-muted",
            )}
          >
            {device.kind === "lock"
              ? device.on
                ? t("device.locked")
                : t("device.unlocked")
              : isMomentaryBot(device)
                ? t("device.actionPress")
                : active
                  ? t("device.actionTurnOff")
                  : t("device.actionTurnOn")}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onOpen(device)}
          className="h-11 min-w-11 rounded-md bg-surface-2 px-3 text-sm text-muted"
        >
          {t("common.edit")}
        </button>
      </div>
    </div>
  );
}
