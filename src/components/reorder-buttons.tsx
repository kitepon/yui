import { ChevronDown, ChevronUp } from "lucide-react";
import { useAppLocale } from "@/lib/i18n/app-locale";

export function ReorderButtons({
  onUp,
  onDown,
  disableUp,
  disableDown,
}: {
  onUp: () => void;
  onDown: () => void;
  disableUp?: boolean;
  disableDown?: boolean;
}) {
  const { t } = useAppLocale();
  return (
    <div className="flex shrink-0">
      <button
        type="button"
        aria-label={t("common.moveUp")}
        disabled={disableUp}
        onClick={onUp}
        className="flex size-11 items-center justify-center rounded-l-md bg-surface-2 text-fg disabled:text-faint"
      >
        <ChevronUp className="size-5" />
      </button>
      <button
        type="button"
        aria-label={t("common.moveDown")}
        disabled={disableDown}
        onClick={onDown}
        className="flex size-11 items-center justify-center rounded-r-md bg-surface-2 text-fg disabled:text-faint"
      >
        <ChevronDown className="size-5" />
      </button>
    </div>
  );
}
