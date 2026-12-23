import { createFileRoute, notFound, Outlet } from "@tanstack/react-router";
import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n/locales";

export const Route = createFileRoute("/$locale")({
  beforeLoad: ({ params }) => {
    if (!isLocale(params.locale) || params.locale === DEFAULT_LOCALE) {
      throw notFound();
    }
  },
  component: () => <Outlet />,
});
