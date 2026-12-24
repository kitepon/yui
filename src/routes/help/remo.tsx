import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { GuidePage, Steps } from "@/components/guide-page";
import { useAppLocale } from "@/lib/i18n/app-locale";

export const Route = createFileRoute("/help/remo")({
  head: () => ({ meta: [{ title: "Nature Remo | Yui" }] }),
  component: RemoHelp,
});

function RemoHelp() {
  const { t } = useAppLocale();
  useEffect(() => {
    document.title = t("help.remoTitle");
  }, [t]);

  return (
    <GuidePage kicker="NATURE REMO" title={t("help.remoHeading")}>
      <p>{t("help.remoLead")}</p>
      <Steps
        items={[
          t("help.remoStep1"),
          t("help.remoStep2"),
          t("help.remoStep3"),
          t("help.remoStep4"),
          t("help.remoStep5"),
        ]}
      />
      <p>
        <a className="text-primary underline" href="https://home.nature.global" target="_blank" rel="noreferrer">
          home.nature.global
        </a>
      </p>
    </GuidePage>
  );
}
