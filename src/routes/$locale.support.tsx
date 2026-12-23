import { createFileRoute } from "@tanstack/react-router";
import { type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { SupportPage } from "@/routes/support";

export const Route = createFileRoute("/$locale/support")({
  head: ({ params }) => {
    const t = getMessages(params.locale as LocaleId);
    return { meta: [{ title: `${t.support} | ${t.appName}` }] };
  },
  component: function LocaleSupport() {
    const { locale } = Route.useParams();
    return <SupportPage locale={locale as LocaleId} />;
  },
});
