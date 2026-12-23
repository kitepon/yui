import { createFileRoute } from "@tanstack/react-router";
import { type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { LoginPage } from "@/routes/login";

export const Route = createFileRoute("/$locale/")({
  head: ({ params }) => {
    const t = getMessages(params.locale as LocaleId);
    return { meta: [{ title: t.loginTitle }] };
  },
  component: function LocaleIndex() {
    const { locale } = Route.useParams();
    return <LoginPage locale={locale as LocaleId} basePath="/" />;
  },
});
