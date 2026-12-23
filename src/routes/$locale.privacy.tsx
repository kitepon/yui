import { createFileRoute } from "@tanstack/react-router";
import { type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { PrivacyPage } from "@/routes/privacy";

export const Route = createFileRoute("/$locale/privacy")({
  head: ({ params }) => {
    const t = getMessages(params.locale as LocaleId);
    return { meta: [{ title: `${t.privacy} | ${t.appName}` }] };
  },
  component: function LocalePrivacy() {
    const { locale } = Route.useParams();
    return <PrivacyPage locale={locale as LocaleId} />;
  },
});
