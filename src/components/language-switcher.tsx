import { LOCALES, localizedPath, type LocaleId } from "@/lib/i18n/locales";
import { persistAppLocale } from "@/lib/i18n/app-locale";
import { getMessages } from "@/lib/i18n/messages";

export function LanguageSwitcher({
  locale,
  basePath,
}: {
  locale: LocaleId;
  basePath: string;
}) {
  const t = getMessages(locale);

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="yui-lang-select" className="sr-only">
        {t.languageLabel}
      </label>
      <select
        id="yui-lang-select"
        aria-label={t.languageLabel}
        value={locale}
        onChange={(e) => {
          const next = e.target.value as LocaleId;
          persistAppLocale(next);
          window.location.assign(localizedPath(next, basePath));
        }}
        className="min-h-11 max-w-full rounded-md border border-border bg-bg px-3 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {LOCALES.map((item) => (
          <option key={item.id} value={item.id}>
            {item.nativeName}
          </option>
        ))}
      </select>
    </div>
  );
}
