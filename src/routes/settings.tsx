import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { RequireAuth } from "@/lib/auth/gates";
import { ConnectorCard, Field, type ConnectorSyncPhase } from "@/components/connector-card";
import { Button } from "@/components/ui/button";
import { UserButton } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { createAlexaLinkCode, exportAccountData, saveCredentials, serverSync } from "@/lib/home/control-client";
import { useHome } from "@/lib/home/store";
import { runWithoutPush } from "@/lib/home/home-sync";
import type { HomeSnapshot } from "@/lib/home/snapshot";
import { recentDeviceLan, type Brand, type Device } from "@/lib/home/types";
import { useHomeHydrated } from "@/lib/home/use-hydrated";
import { authClient } from "@/lib/auth/client";
import { phoneStorage } from "@/lib/home/phone-storage";
import { HOSTED_WEB_ENABLED } from "@/lib/hosted/browser-child";
import { LOCALES, localizedPath, type LocaleId } from "@/lib/i18n/locales";
import { useAppLocale } from "@/lib/i18n/app-locale";
import { getMessages } from "@/lib/i18n/messages";
import alexaSkill from "@/lib/alexa-skill.json";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "設定 | 結 Yui" }] }),
  component: () => (
    <RequireAuth>
      <SettingsPage />
    </RequireAuth>
  ),
});

export function SettingsPage() {
  const { locale, setLocale, t } = useAppLocale();
  const pubMsg = getMessages(locale);
  const ready = useHomeHydrated();
  const { user, isPending } = useCurrentUserState();
  const credentials = useHome((s) => s.credentials);
  const setCredentials = useHome((s) => s.setCredentials);
  const connectors = useHome((s) => s.connectors);
  const resetDemo = useHome((s) => s.resetDemo);
  const setConnector = useHome((s) => s.setConnector);
  const pairPin = useHome((s) => s.pairPin);
  const credentialFlags = useHome((s) => s.credentialFlags);
  const odelicBridge = useHome((s) => s.odelicBridge);
  const daikinDirect = useHome((s) => s.daikinDirect);
  const tuyaLan = useHome((s) => s.tuyaLan);
  const devices = useHome((s) => s.devices);
  const applySnapshot = useHome((s) => s.applySnapshot);
  const [busy, setBusy] = useState<string | null>(null);
  const [syncPhases, setSyncPhases] = useState<Partial<Record<Brand, ConnectorSyncPhase>>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [alexaCode, setAlexaCode] = useState<string | null>(null);

  useEffect(() => {
    document.title = t("settings.pageTitle");
  }, [t]);

  async function issueAlexaCode() {
    setBusy("alexa-code");
    try {
      const { code } = await createAlexaLinkCode();
      setAlexaCode(code);
      toast.success(t("settings.alexaCreated"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.alexaFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function downloadAccountData() {
    setBusy("export-data");
    try {
      const json = await exportAccountData();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "yui-home-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t("settings.exported"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.exportFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function deleteAccount() {
    setBusy("delete-account");
    try {
      const { error } = await authClient.deleteUser();
      if (error?.code === "SESSION_EXPIRED") {
        throw new Error(t("settings.deleteRelogin"));
      }
      if (error) throw new Error(error.message ?? t("settings.deleteFailed"));
      useHome.getState().clearOwnerCache();
      await phoneStorage.removeItem("yui-home").catch(() => undefined);
      window.location.assign(localizedPath(locale, "/login"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.deleteFailed"));
      setBusy(null);
    }
  }

  async function run(id: Brand, fn: () => Promise<void>) {
    setBusy(id);
    setSyncPhases((current) => ({ ...current, [id]: { type: "syncing" } }));
    try {
      await fn();
      setSyncPhases((current) => ({ ...current, [id]: { type: "completed" } }));
    } catch (err) {
      const message = err instanceof Error ? err.message : t("settings.syncFailed");
      setConnector(id, { error: message, connected: false });
      setSyncPhases((current) => ({ ...current, [id]: { type: "failed", message } }));
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  if (!ready) {
    return (
      <AppShell>
        <div className="space-y-3 px-5 pt-10">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} aria-hidden="true" className="h-40 animate-pulse rounded-lg bg-surface" />
          ))}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <header className="px-5 pt-8">
        <p className="text-xs tracking-[0.2em] text-faint">CONNECT</p>
        <h1 className="mt-2 font-display text-4xl font-medium text-fg">{t("tabs.settings")}</h1>
        <p className="mt-2 text-sm text-muted">{t("settings.encryptionNote")}</p>
      </header>

      <div className="mt-6 space-y-4 px-5">
        <section className="rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="yui-app-lang-select" className="text-sm font-medium text-fg">
              {pubMsg.languageLabel}
            </label>
            <select
              id="yui-app-lang-select"
              value={locale}
              onChange={(e) => setLocale(e.target.value as LocaleId)}
              className="min-h-11 max-w-full rounded-md border border-border bg-bg px-3 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-primary"
            >
              {LOCALES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.nativeName}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] tracking-wide text-faint">{t("settings.account")}</p>
              <h2 className="mt-0.5 text-lg font-medium text-fg">{user?.primaryEmail ?? t("settings.signedInGeneric")}</h2>
            </div>
            {isPending ? (
              <div aria-hidden="true" className="size-8 animate-pulse rounded-full bg-surface-2" />
            ) : (
              <UserButton />
            )}
          </div>
          <p className="mt-2 text-sm text-muted">{t("settings.pairPin", { pin: pairPin || "—" })}</p>
        </section>

        {HOSTED_WEB_ENABLED ? (
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-[11px] tracking-wide text-faint">{t("settings.subscription")}</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">{t("settings.subManagedInApp")}</h2>
            <p className="mt-2 text-sm text-muted">{t("settings.subAdminOnly")}</p>
            <div className="mt-2 flex flex-wrap gap-x-2 text-xs text-faint">
              <a className="inline-flex min-h-11 items-center px-1 underline" href={localizedPath(locale, "/terms")}>
                {t("start.terms")}
              </a>
              <a className="inline-flex min-h-11 items-center px-1 underline" href={localizedPath(locale, "/privacy")}>
                {t("start.privacy")}
              </a>
              <a className="inline-flex min-h-11 items-center px-1 underline" href="/legal">
                {t("start.commerce")}
              </a>
              <a className="inline-flex min-h-11 items-center px-1 underline" href={localizedPath(locale, "/support")}>
                {t("start.support")}
              </a>
            </div>
            <p className="mt-1 text-xs text-faint">{t("app.version", { version: "1.1.0" })}</p>
          </section>
        ) : (
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-[11px] tracking-wide text-faint">{t("settings.aboutYui")}</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">{t("settings.subFreeSelfHosted")}</h2>
            <p className="mt-2 text-sm text-muted">{t("settings.subFeatures")}</p>
            <a
              className="mt-3 block w-full rounded-md border border-border py-2.5 text-center text-sm text-fg"
              href="https://github.com/kitepon/yui"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>
            <p className="mt-3 text-xs text-faint">
              <a className="underline" href={localizedPath(locale, "/terms")}>
                {t("start.terms")}
              </a>
              {" · "}
              <a className="underline" href={localizedPath(locale, "/privacy")}>
                {t("start.privacyShort")}
              </a>
            </p>
          </section>
        )}

        <section className="rounded-lg border border-border bg-surface p-4">
          <p className="text-[11px] tracking-wide text-faint">{t("settings.alexaVoice")}</p>
          <h2 className="mt-0.5 text-lg font-medium text-fg">Alexa</h2>
          <p className="mt-2 text-sm text-muted">
            {t("settings.alexaDesc", { skill: alexaSkill.name })}
          </p>
          <a
            className="mt-4 flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-fg"
            href={alexaSkill.storeURL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("settings.alexaEnable", { skill: alexaSkill.name })}
          </a>
          <p className="mt-3 whitespace-pre-line text-sm text-muted">{t("settings.alexaSteps")}</p>
          {HOSTED_WEB_ENABLED && (
            <div className="mt-3 space-y-2">
              <Button
                variant="outline"
                className="min-h-11 w-full"
                disabled={busy === "alexa-code"}
                onClick={() => void issueAlexaCode()}
              >
                {busy === "alexa-code" ? t("settings.alexaCreating") : t("settings.alexaCreateCode")}
              </Button>
              {alexaCode && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-bg px-3 py-2">
                  <div>
                    <p className="font-mono text-lg tracking-[0.2em] text-fg">{alexaCode}</p>
                    <p className="text-xs text-faint">{t("settings.alexaValid10m")}</p>
                  </div>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={() => {
                      void navigator.clipboard?.writeText(alexaCode);
                      toast.success(t("settings.alexaCopied"));
                    }}
                  >
                    {t("join.copyCode")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>

        <ConnectorCard
          title="Nature Remo"
          badge="API"
          desc={t("settings.remoHint")}
          helpTo="/help/remo"
          connected={connectors.nature.connected}
          deviceCount={connectors.nature.deviceCount}
          error={connectors.nature.error}
          phase={syncPhases.nature}
          onSync={() =>
            run("nature", async () => {
              await saveCredentials(useHome.getState().credentials);
              const snap = await serverSync("nature");
              runWithoutPush(() => applySnapshot(snap));
              toast.success(t("settings.syncDone"));
            })
          }
        >
          <Field
            label={t("settings.accessToken")}
            secret
            value={credentials.natureToken}
            onChange={(natureToken) => setCredentials({ natureToken })}
            placeholder={credentialFlags?.natureToken ? t("common.savedBadge") : t("settings.token")}
          />
        </ConnectorCard>

        <ConnectorCard
          title="SwitchBot"
          badge="API"
          desc={t("settings.switchbotHint")}
          helpTo="/help/switchbot"
          connected={connectors.switchbot.connected}
          deviceCount={connectors.switchbot.deviceCount}
          error={connectors.switchbot.error}
          phase={syncPhases.switchbot}
          onSync={() =>
            run("switchbot", async () => {
              await saveCredentials(useHome.getState().credentials);
              const snap = await serverSync("switchbot");
              runWithoutPush(() => applySnapshot(snap));
              toast.success(t("settings.syncDone"));
            })
          }
        >
          <Field
            label={t("settings.token")}
            secret
            value={credentials.switchbotToken}
            onChange={(switchbotToken) => setCredentials({ switchbotToken })}
            placeholder={credentialFlags?.switchbotToken ? t("common.savedBadge") : ""}
          />
          <Field
            label={t("settings.secret")}
            secret
            value={credentials.switchbotSecret}
            onChange={(switchbotSecret) => setCredentials({ switchbotSecret })}
            placeholder={credentialFlags?.switchbotSecret ? t("common.savedBadge") : ""}
          />
        </ConnectorCard>

        {daikinDirect && (
          <ConnectorCard
            title={t("settings.daikin")}
            badge={t("home.lanDirect")}
            desc={t("settings.daikinDesc")}
            connected={connectors.daikin.connected}
            deviceCount={connectors.daikin.deviceCount}
            error={connectors.daikin.error}
            phase={syncPhases.daikin}
            onSync={() =>
              run("daikin", async () => {
                const snap = await serverSync("daikin");
                runWithoutPush(() => applySnapshot(snap));
                toast.success(t("settings.syncDone"));
              })
            }
          />
        )}

        {odelicBridge && (
          <ConnectorCard
            title={t("settings.odelic")}
            badge={t("settings.odelicBridge")}
            desc={t("settings.odelicDesc")}
            connected={connectors.odelec.connected}
            deviceCount={connectors.odelec.deviceCount}
            error={connectors.odelec.error}
            phase={syncPhases.odelec}
            busyLabel={t("settings.discoveringLights")}
            onSync={() =>
              run("odelec", async () => {
                const snap = await serverSync("odelec");
                runWithoutPush(() => applySnapshot(snap));
                toast.success(t("settings.syncDone"));
              })
            }
          />
        )}

        <ConnectorCard
          title="Smart Life / Tuya"
          badge="LAN / API"
          desc={t("settings.tuyaHint")}
          helpTo="/help/tuya"
          connected={connectors.smartlife.connected}
          deviceCount={connectors.smartlife.deviceCount}
          error={connectors.smartlife.error}
          phase={syncPhases.smartlife}
          onSync={() =>
            run("smartlife", async () => {
              await saveCredentials(useHome.getState().credentials);
              const snap = await serverSync("smartlife");
              runWithoutPush(() => applySnapshot(snap));
              toast.success(t("settings.syncDone"));
            })
          }
        >
          <Field
            label="Access ID"
            value={credentials.tuyaAccessId}
            onChange={(tuyaAccessId) => setCredentials({ tuyaAccessId })}
          />
          <Field
            label="Access Secret"
            secret
            value={credentials.tuyaSecret}
            onChange={(tuyaSecret) => setCredentials({ tuyaSecret })}
          />
          <Field
            label="UID"
            value={credentials.tuyaUid}
            onChange={(tuyaUid) => setCredentials({ tuyaUid })}
          />
          <label className="mt-3 block">
            <span className="mb-1.5 block text-xs text-muted">{t("settings.dataCenter")}</span>
            <select
              value={credentials.tuyaRegion || "auto"}
              onChange={(e) => setCredentials({ tuyaRegion: e.target.value })}
              className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
            >
              <option value="auto">{t("common.auto")}</option>
              <option value="us">America</option>
              <option value="eu">Europe</option>
              <option value="jp">Japan</option>
              <option value="we">Western Europe</option>
              <option value="in">India</option>
              <option value="cn">China</option>
            </select>
          </label>
          <SmartLifeLanStatus
            devices={devices.filter((d) => d.connector === "smartlife" && d.source === "live")}
            hasKeys={Boolean(credentialFlags?.tuyaLocal)}
            discovery={tuyaLan}
          />
        </ConnectorCard>

        {HOSTED_WEB_ENABLED ? (
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-[11px] tracking-wide text-faint">{t("settings.account")}</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">{t("settings.dataAndDelete")}</h2>
            <Button
              variant="outline"
              className="mt-3 min-h-11 w-full"
              disabled={busy === "export-data"}
              onClick={() => void downloadAccountData()}
            >
              {busy === "export-data" ? t("settings.exporting") : t("settings.exportData")}
            </Button>
            <a className="mt-2 inline-flex min-h-11 items-center text-sm text-faint underline" href={localizedPath(locale, "/delete-account")}>
              {t("settings.deleteAccount")}
            </a>
          </section>
        ) : (
          <>
            <section className="rounded-lg border border-border bg-surface p-4">
              <p className="text-[11px] tracking-wide text-faint">{t("settings.account")}</p>
              <h2 className="mt-0.5 text-lg font-medium text-fg">{t("settings.deleteAccount")}</h2>
              <p className="mt-2 text-sm text-muted">{t("settings.deleteParentPlayDesc")}</p>
              {confirmDelete ? (
                <div className="mt-3 flex gap-2">
                  <Button variant="outline" disabled={Boolean(busy)} onClick={() => setConfirmDelete(false)}>{t("common.stopAction")}</Button>
                  <Button className="bg-danger text-white" disabled={Boolean(busy)} onClick={() => void deleteAccount()}>
                    {t("common.deleteConfirm")}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" className="mt-3 text-danger" onClick={() => setConfirmDelete(true)}>
                  {t("settings.deleteAccount")}
                </Button>
              )}
            </section>

            <Button
              variant="ghost"
              className="w-full text-muted"
              onClick={() => {
                resetDemo();
                toast.message(t("settings.demoReset"));
              }}
            >
              {t("device.demo")}
            </Button>
          </>
        )}
      </div>
    </AppShell>
  );
}

function timeLabel(iso: string, locale: string) {
  return new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

function SmartLifeLanStatus({
  devices,
  hasKeys,
  discovery,
}: {
  devices: Device[];
  hasKeys: boolean;
  discovery: HomeSnapshot["tuyaLan"] | null;
}) {
  const { locale, t } = useAppLocale();
  if (!devices.length) return null;
  const viaLan = devices.filter((d) => recentDeviceLan(d) && !d.lan?.error).length;
  return (
    <div className="mt-4 rounded-md border border-border bg-bg p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">{t("home.lanDirect")}</p>
        <p className="text-xs text-muted">
          {t("settings.lanDirectCount", { viaLan, total: devices.length })}
        </p>
      </div>
      {discovery?.error ? <p className="mt-2 text-sm text-danger">{discovery.error}</p> : null}
      {!hasKeys ? (
        <p className="mt-2 text-sm text-muted">{t("settings.noDeviceKeys")}</p>
      ) : null}
      <ul className="mt-2 space-y-1.5">
        {devices.map((d) => (
          <li key={d.id} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-fg">{d.name}</span>
            {d.lan?.error ? (
              <span className="shrink-0 text-right text-danger">{d.lan.error}</span>
            ) : d.lan && recentDeviceLan(d) ? (
              <span className="shrink-0 text-ok">
                LAN {d.lan.host}
                {d.lan.readAt ? ` · ${timeLabel(d.lan.readAt, locale)}` : ""}
              </span>
            ) : (
              <span className="shrink-0 text-muted">{t("settings.cloudNoLan")}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
