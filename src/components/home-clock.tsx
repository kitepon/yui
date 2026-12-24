import { useTokyoClock } from "@/lib/home/period";
import { useAppLocale } from "@/lib/i18n/app-locale";

const PERIOD_KEY: Record<string, string> = {
  midnight: "clock.lateNight",
  dawn: "clock.earlyMorning",
  morning: "clock.morning",
  day: "clock.day",
  dusk: "clock.evening",
  night: "clock.night",
};

export function HomeClock() {
  const clock = useTokyoClock();
  const { t } = useAppLocale();
  const periodText = PERIOD_KEY[clock.period] ? t(PERIOD_KEY[clock.period]) : clock.periodLabel;
  return (
    <button
      type="button"
      onClick={clock.cyclePreview}
      className="absolute right-3 top-3 min-h-11 rounded-md bg-bg/55 px-2 py-1 text-right backdrop-blur-sm"
      aria-label={t("clock.tryTime")}
    >
      <p className="font-display text-sm tabular-nums leading-none text-fg">{clock.label}</p>
      <p className="mt-0.5 text-[10px] tracking-wide text-faint">
        {periodText}
        {clock.previewing ? t("clock.previewSuffix") : " · JST"}
      </p>
    </button>
  );
}
