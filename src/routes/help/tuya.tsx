import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { GuidePage, Note, Steps } from "@/components/guide-page";
import { useAppLocale } from "@/lib/i18n/app-locale";

export const Route = createFileRoute("/help/tuya")({
  head: () => ({ meta: [{ title: "Smart Life / Tuya | Yui" }] }),
  component: TuyaHelp,
});

function TuyaHelp() {
  const { t } = useAppLocale();
  useEffect(() => {
    document.title = t("help.tuyaTitle");
  }, [t]);

  return (
    <GuidePage kicker="SMART LIFE / TUYA" title={t("help.tuyaHeading")}>
      <p>{t("help.tuyaLead")}</p>

      <div>
        <h2 className="font-display text-xl text-fg">{t("help.tuyaSec1")}</h2>
        <Steps items={[t("help.tuyaStep1a"), t("help.tuyaStep1b")]} />
      </div>

      <div>
        <h2 className="font-display text-xl text-fg">{t("help.tuyaSec2")}</h2>
        <Steps
          items={[
            "Cloud / Development / Create Cloud Project",
            t("help.tuyaStep2a"),
            t("help.tuyaStep2b"),
            t("help.tuyaStep2c"),
          ]}
        />
      </div>

      <div>
        <h2 className="font-display text-xl text-fg">{t("help.tuyaSec3")}</h2>
        <Steps items={[t("help.tuyaStep3a"), t("help.tuyaStep3b")]} />
        <Note>{t("help.tuyaStep3c")}</Note>
      </div>

      <div>
        <h2 className="font-display text-xl text-fg">{t("help.tuyaSec4")}</h2>
        <Steps
          items={[
            t("help.tuyaStep4a"),
            "Link Tuya App Account / Add App Account",
            t("help.tuyaStep4b"),
            t("help.tuyaStep4c"),
          ]}
        />
      </div>

      <div>
        <h2 className="font-display text-xl text-fg">{t("help.tuyaSec5")}</h2>
        <Steps items={[t("help.tuyaStep5a"), t("help.tuyaStep5b"), t("help.tuyaStep5c")]} />
      </div>

      <div>
        <h2 className="font-display text-xl text-fg">{t("help.tuyaSec6")}</h2>
        <p>{t("settings.tuyaHint")}</p>
      </div>

      <p>
        <a className="text-primary underline" href="https://iot.tuya.com" target="_blank" rel="noreferrer">
          iot.tuya.com
        </a>
      </p>
    </GuidePage>
  );
}
