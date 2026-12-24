import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { GuidePage, Steps } from "@/components/guide-page";
import { useAppLocale } from "@/lib/i18n/app-locale";

export const Route = createFileRoute("/help/switchbot")({
  head: () => ({ meta: [{ title: "SwitchBot | Yui" }] }),
  component: SwitchbotHelp,
});

function SwitchbotHelp() {
  const { t } = useAppLocale();
  useEffect(() => {
    document.title = t("help.switchbotTitle");
  }, [t]);

  return (
    <GuidePage kicker="SWITCHBOT" title={t("help.remoHeading")}>
      <p>{t("help.switchbotLead")}</p>
      <Steps
        items={[
          t("help.switchbotStep1"),
          t("help.switchbotStep2"),
          t("help.switchbotStep3"),
          t("help.switchbotStep4"),
          t("help.switchbotStep5"),
          t("help.switchbotStep6"),
        ]}
      />
    </GuidePage>
  );
}
