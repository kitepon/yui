import { createFileRoute } from "@tanstack/react-router";
import { type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { TermsPage } from "@/routes/terms";

export const Route = createFileRoute("/$locale/terms")({
  head: ({ params }) => {
    const t = getMessages(params.locale as LocaleId);
    return { meta: [{ title: `${t.terms} | ${t.appName}` }] };
  },
  component: function LocaleTerms() {
    const { locale } = Route.useParams();
    return <TermsPage locale={locale as LocaleId} />;
  },
});
