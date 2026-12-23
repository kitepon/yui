import { createFileRoute } from "@tanstack/react-router";
import { type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { DeleteAccountPage } from "@/routes/delete-account";

export const Route = createFileRoute("/$locale/delete-account")({
  head: ({ params }) => {
    const t = getMessages(params.locale as LocaleId);
    return { meta: [{ title: `${t.deleteAccount} | ${t.appName}` }] };
  },
  component: function LocaleDeleteAccount() {
    const { locale } = Route.useParams();
    return <DeleteAccountPage locale={locale as LocaleId} />;
  },
});
