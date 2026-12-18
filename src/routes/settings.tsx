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
import { BILLING, firstCharge } from "@/lib/billing-plan";
import { useHome } from "@/lib/home/store";
import type { HomeSnapshot } from "@/lib/home/snapshot";
import { recentDeviceLan, type Brand, type Device } from "@/lib/home/types";
import { useHomeHydrated } from "@/lib/home/use-hydrated";
import { authClient } from "@/lib/auth/client";
import { HOSTED_WEB_ENABLED } from "@/lib/hosted/browser-child";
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
  const [billing, setBilling] = useState<{
    configured: boolean;
    purchasePendingProvider: "stripe" | "apple" | null;
    entitlement: { writable: boolean; provider: "stripe" | "apple" | null; message: string; status: string };
    stripeEntitlement: { writable: boolean; provider: "stripe" | "apple" | null };
    trialEligible: boolean | null;
  } | null>(null);
  const [confirmPlan, setConfirmPlan] = useState<"monthly" | "annual" | null>(null);
  const [alexaCode, setAlexaCode] = useState<string | null>(null);

  async function issueAlexaCode() {
    setBusy("alexa-code");
    try {
      const { code } = await createAlexaLinkCode();
      setAlexaCode(code);
      toast.success("Alexa のリンクコードを発行しました（10分間有効）");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "リンクコードを発行できませんでした");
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
      toast.success("家のデータを書き出しました");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "家のデータを書き出せませんでした");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (HOSTED_WEB_ENABLED) return;
    const checkout = new URLSearchParams(window.location.search).get("checkout");
    void (checkout === "canceled"
      ? fetch("/api/stripe/checkout", { method: "DELETE", credentials: "include" }).then(async (res) => {
          if (!res.ok) throw new Error((await res.json() as { error?: string }).error ?? "購入をキャンセルできません");
        })
      : Promise.resolve())
      .then(() => fetch(`/api/stripe/status${checkout ? "?refresh=1" : ""}`, { credentials: "include" }))
      .then(async (res) => {
        if (!res.ok) return;
        setBilling((await res.json()) as typeof billing);
      })
      .catch((error) => toast.error(error instanceof Error ? error.message : "契約状態を確認できません"));
  }, []);

  async function startPlan(plan: "monthly" | "annual") {
    setBusy(plan);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) throw new Error(json.error || "Checkout を開けない");
      window.location.assign(json.url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Checkout を開けない");
      setBusy(null);
    }
  }

  async function cancelCheckout() {
    setBusy("cancel-checkout");
    try {
      const res = await fetch("/api/stripe/checkout", { method: "DELETE", credentials: "include" });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "購入をキャンセルできません");
      const status = await fetch("/api/stripe/status?refresh=1", { credentials: "include" });
      if (!status.ok) throw new Error("契約状態を確認できません");
      setBilling((await status.json()) as typeof billing);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "購入をキャンセルできません");
    } finally {
      setBusy(null);
    }
  }

  async function openPortal() {
    setBusy("portal");
    try {
      const res = await fetch("/api/stripe/portal", {
        method: "POST",
        credentials: "include",
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) throw new Error(json.error || "契約管理を開けない");
      window.location.assign(json.url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "契約管理を開けない");
      setBusy(null);
    }
  }

  async function deleteAccount() {
    setBusy("delete-account");
    try {
      const { error } = await authClient.deleteUser();
      if (error?.code === "SESSION_EXPIRED") {
        throw new Error("安全のため再ログインが必要です。ログアウトして再ログイン後に削除してください");
      }
      if (error) throw new Error(error.message ?? "アカウントを削除できませんでした");
      window.location.assign("/login");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "アカウントを削除できませんでした");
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
      const message = err instanceof Error ? err.message : "同期に失敗しました";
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
        <h1 className="mt-2 font-display text-4xl font-medium text-fg">接続</h1>
        <p className="mt-2 text-sm text-muted">トークンは結のサーバーに保存します。家電はここから操作します。</p>
      </header>

      <div className="mt-6 space-y-4 px-5">
        <section className="rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] tracking-wide text-faint">アカウント</p>
              <h2 className="mt-0.5 text-lg font-medium text-fg">{user?.primaryEmail ?? "ログイン中"}</h2>
            </div>
            {isPending ? (
              <div aria-hidden="true" className="size-8 animate-pulse rounded-full bg-surface-2" />
            ) : (
              <UserButton />
            )}
          </div>
          <p className="mt-2 text-sm text-muted">このサイトが家のサーバーです。接続コード {pairPin || "—"}</p>
        </section>

        {HOSTED_WEB_ENABLED ? (
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-[11px] tracking-wide text-faint">契約</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">アプリ内定期購読で管理</h2>
            <p className="mt-2 text-sm text-muted">
              公式hosted版の契約は App Store または Google Play の定期購入で管理されます（Web上での新規購入や解約は行っていません）。
            </p>
            <div className="mt-2 flex flex-wrap gap-x-2 text-xs text-faint">
              <a className="inline-flex min-h-11 items-center px-1 underline" href="/terms">
                利用規約
              </a>
              <a className="inline-flex min-h-11 items-center px-1 underline" href="/privacy">
                プライバシーポリシー
              </a>
              <a className="inline-flex min-h-11 items-center px-1 underline" href="/legal">
                特定商取引法に基づく表記
              </a>
              <a className="inline-flex min-h-11 items-center px-1 underline" href="/support">
                サポート
              </a>
            </div>
            <p className="mt-1 text-xs text-faint">バージョン 1.0.6</p>
          </section>
        ) : billing?.configured ? (
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-[11px] tracking-wide text-faint">契約</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">
              Web契約: 月額{BILLING.monthlyYen}円 / 年額{BILLING.annualYen.toLocaleString("ja-JP")}円
            </h2>
            <p className="mt-2 text-sm text-muted">
              {billing.entitlement.message ??
                `初回${BILLING.trialDays}日間は無料です。カード・Apple Pay・Google Pay。`}
            </p>
            {billing.entitlement.provider === "apple" ? (
              <>
                <p className="mt-3 text-sm text-muted">Appleで契約中です。iPhoneの「設定」からサブスクリプションを管理できます。</p>
                {billing.stripeEntitlement.provider === "stripe" && billing.stripeEntitlement.writable && (
                  <Button className="mt-3 w-full" disabled={busy === "portal"} onClick={() => void openPortal()}>
                    Web契約の支払い方法・解約も管理する
                  </Button>
                )}
              </>
            ) : billing.entitlement.provider === "stripe" ? (
              <Button className="mt-3 w-full" disabled={busy === "portal"} onClick={() => void openPortal()}>
                支払い方法の変更・解約
              </Button>
            ) : billing.entitlement.writable ? null : billing.purchasePendingProvider ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-muted">
                  {billing.purchasePendingProvider === "apple"
                    ? "App Storeの購入手続き中です。完了後に契約状態を更新してください。"
                    : "Webの購入手続き中です。開いている決済画面で完了してください。"}
                </p>
                {billing.purchasePendingProvider === "apple" && (
                  <a className="text-sm text-accent underline" href="mailto:contact@kitepon.dev">
                    承認待ちが解決しない場合は問い合わせ
                  </a>
                )}
                {billing.purchasePendingProvider === "stripe" && (
                  <Button variant="outline" disabled={Boolean(busy)} onClick={() => void cancelCheckout()}>
                    Webの購入手続きをキャンセルする
                  </Button>
                )}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button disabled={Boolean(busy)} onClick={() => setConfirmPlan("monthly")}>月額ではじめる</Button>
                <Button variant="outline" disabled={Boolean(busy)} onClick={() => setConfirmPlan("annual")}>年額ではじめる</Button>
              </div>
            )}
            {confirmPlan && !billing.entitlement.writable && !billing.purchasePendingProvider ? (
              <CheckoutConfirm
                plan={confirmPlan}
                trialEligible={billing.trialEligible}
                busy={Boolean(busy)}
                onApply={() => void startPlan(confirmPlan)}
                onBack={() => setConfirmPlan(null)}
              />
            ) : null}
            <p className="mt-3 text-xs text-faint">
              <a className="underline" href="/terms">
                利用規約
              </a>
              {" · "}
              <a className="underline" href="/privacy">
                プライバシー
              </a>
              {" · "}
              <a className="underline" href="https://kitepon.dev/specified-commercial-transactions/#yui">
                特商法
              </a>
            </p>
          </section>
        ) : (
          <section className="rounded-lg border border-border bg-surface p-4">
            <p className="text-[11px] tracking-wide text-faint">この結について</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">無料で使えます</h2>
            <p className="mt-2 text-sm text-muted">
              結はオープンソースで、課金も広告もありません。機能はすべて使えます。
              気に入ったら開発を支えてもらえると嬉しいです。
            </p>
            <a
              className="mt-3 block w-full rounded-md border border-border py-2.5 text-center text-sm text-fg"
              href="https://github.com/kitepon/yui"
              target="_blank"
              rel="noreferrer"
            >
              GitHub で見る・支える
            </a>
            <p className="mt-3 text-xs text-faint">
              <a className="underline" href="/terms">
                利用規約
              </a>
              {" · "}
              <a className="underline" href="/privacy">
                プライバシー
              </a>
            </p>
          </section>
        )}

        <section className="rounded-lg border border-border bg-surface p-4">
          <p className="text-[11px] tracking-wide text-faint">声で操作</p>
          <h2 className="mt-0.5 text-lg font-medium text-fg">Alexa</h2>
          <p className="mt-2 text-sm text-muted">
            公式スキル「{alexaSkill.name}」で、結の機器と場面を声で操作できます。
          </p>
          <a
            className="mt-4 flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-fg"
            href={alexaSkill.storeURL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {alexaSkill.name}を有効にする ↗
          </a>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>Amazonのページでスキルを有効にします。</li>
            <li>下の「リンクコードを作る」（または結アプリの「接続」→「Alexa」）で 8 桁のリンクコードを発行し、Amazon の画面に入力します。</li>
            <li>Alexaでデバイスを検出します。</li>
          </ol>
          {HOSTED_WEB_ENABLED && (
            <div className="mt-3 space-y-2">
              <Button
                variant="outline"
                className="min-h-11 w-full"
                disabled={busy === "alexa-code"}
                onClick={() => void issueAlexaCode()}
              >
                {busy === "alexa-code" ? "発行中…" : "リンクコードを作る"}
              </Button>
              {alexaCode && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-bg px-3 py-2">
                  <div>
                    <p className="font-mono text-lg tracking-[0.2em] text-fg">{alexaCode}</p>
                    <p className="text-xs text-faint">10分間有効です</p>
                  </div>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={() => {
                      void navigator.clipboard?.writeText(alexaCode);
                      toast.success("リンクコードをコピーしました");
                    }}
                  >
                    コピー
                  </Button>
                </div>
              )}
            </div>
          )}
          <p className="mt-3 text-xs text-faint">
            このスキルは
            <a className="underline" href={alexaSkill.hostedOrigin}>
              公式版の結
            </a>
            用です。 自分のサーバーで使う場合は、専用スキルの設定が必要です。
          </p>
        </section>

        <ConnectorCard
          title="Nature Remo"
          badge="直結"
          desc="home.nature.global でトークンを発行します。"
          helpTo="/help/remo"
          connected={connectors.nature.connected}
          deviceCount={connectors.nature.deviceCount}
          error={connectors.nature.error}
          phase={syncPhases.nature}
          onSync={() =>
            run("nature", async () => {
              await saveCredentials(useHome.getState().credentials);
              const snap = await serverSync("nature");
              applySnapshot(snap);
              toast.success(`Remo ${snap.connectors.nature.deviceCount}台を取り込みました`);
            })
          }
        >
          <Field
            label="アクセストークン"
            secret
            value={credentials.natureToken}
            onChange={(natureToken) => setCredentials({ natureToken })}
            placeholder={credentialFlags?.natureToken ? "保存済み" : "トークン"}
          />
        </ConnectorCard>

        <ConnectorCard
          title="SwitchBot"
          badge="直結"
          desc="アプリの設定から、開発者向けオプションでトークンとシークレットを出します。"
          helpTo="/help/switchbot"
          connected={connectors.switchbot.connected}
          deviceCount={connectors.switchbot.deviceCount}
          error={connectors.switchbot.error}
          phase={syncPhases.switchbot}
          onSync={() =>
            run("switchbot", async () => {
              await saveCredentials(useHome.getState().credentials);
              const snap = await serverSync("switchbot");
              applySnapshot(snap);
              toast.success(`SwitchBot ${snap.connectors.switchbot.deviceCount}台を取り込みました`);
            })
          }
        >
          <Field
            label="トークン"
            secret
            value={credentials.switchbotToken}
            onChange={(switchbotToken) => setCredentials({ switchbotToken })}
            placeholder={credentialFlags?.switchbotToken ? "保存済み" : ""}
          />
          <Field
            label="シークレット"
            secret
            value={credentials.switchbotSecret}
            onChange={(switchbotSecret) => setCredentials({ switchbotSecret })}
            placeholder={credentialFlags?.switchbotSecret ? "保存済み" : ""}
          />
        </ConnectorCard>

        {daikinDirect && (
          <ConnectorCard
            title="ダイキン"
            badge="自宅のLAN直結"
            desc="無線LAN内蔵のダイキンエアコンと家の中で直接会話します。風向は自動・固定・スイング。自動運転の相対温度と外気温も扱います。外気温はエアコンの項目としてオートメーションの条件に使えます。クラウドも Alexa スキルも通りません。"
            connected={connectors.daikin.connected}
            deviceCount={connectors.daikin.deviceCount}
            error={connectors.daikin.error}
            phase={syncPhases.daikin}
            onSync={() =>
              run("daikin", async () => {
                const snap = await serverSync("daikin");
                applySnapshot(snap);
                toast.success(`ダイキン ${snap.connectors.daikin.deviceCount}台を取り込みました`);
              })
            }
          />
        )}

        {odelicBridge && (
          <ConnectorCard
            title="オーデリック"
            badge="自宅のブリッジ経由"
            desc="専用タブレットを使わず、自宅のブリッジ越しに照明を直接動かします。同期には照明がブリッジへ繋がっている必要があります。"
            connected={connectors.odelec.connected}
            deviceCount={connectors.odelec.deviceCount}
            error={connectors.odelec.error}
            phase={syncPhases.odelec}
            busyLabel="照明を探索中…"
            onSync={() =>
              run("odelec", async () => {
                const snap = await serverSync("odelec");
                applySnapshot(snap);
                toast.success(`オーデリック ${snap.connectors.odelec.deviceCount}台を取り込みました`);
              })
            }
          />
        )}

        <ConnectorCard
          title="Smart Life / Tuya"
          badge="直結"
          desc="iot.tuya.com から Access ID / Secret と UID を取得し、同期で機器ごとの鍵を保存します。同じ LAN にいるローカル版 3.1 / 3.3 の機器は直接読み書きします。LAN の失敗理由とクラウドに残る機器は下に表示します。"
          helpTo="/help/tuya"
          connected={connectors.smartlife.connected}
          deviceCount={connectors.smartlife.deviceCount}
          error={connectors.smartlife.error}
          phase={syncPhases.smartlife}
          onSync={() =>
            run("smartlife", async () => {
              await saveCredentials(useHome.getState().credentials);
              const snap = await serverSync("smartlife");
              applySnapshot(snap);
              toast.success(`Smart Life ${snap.connectors.smartlife.deviceCount}台を取り込みました`);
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
            <span className="mb-1.5 block text-xs text-muted">データセンター</span>
            <select
              value={credentials.tuyaRegion || "auto"}
              onChange={(e) => setCredentials({ tuyaRegion: e.target.value })}
              className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
            >
              <option value="auto">自動</option>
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
            <p className="text-[11px] tracking-wide text-faint">アカウント</p>
            <h2 className="mt-0.5 text-lg font-medium text-fg">家のデータと削除</h2>
            <p className="mt-2 text-sm text-muted">
              家の機器・場面・オートメーションの設定を JSON 形式で書き出せます（各社の認証トークンは含みません）。
            </p>
            <Button
              variant="outline"
              className="mt-3 min-h-11 w-full"
              disabled={busy === "export-data"}
              onClick={() => void downloadAccountData()}
            >
              {busy === "export-data" ? "書き出し中…" : "データを書き出す"}
            </Button>
            <p className="mt-3 text-sm text-muted">
              家とデータの削除は、iPhone・iPad・Mac または Android の結アプリ「接続」→「アカウントを削除」からいつでも実行できます。
            </p>
            <a className="mt-1 inline-flex min-h-11 items-center text-sm text-faint underline" href="/delete-account">
              削除手順の詳細
            </a>
          </section>
        ) : (
          <>
            <section className="rounded-lg border border-border bg-surface p-4">
              <p className="text-[11px] tracking-wide text-faint">アカウント</p>
              <h2 className="mt-0.5 text-lg font-medium text-fg">アカウントを削除</h2>
              <p className="mt-2 text-sm text-muted">
                家の設定と記録を完全に削除します。App Store・Google Play の定期購読は各ストアのサブスクリプション管理で別途解約してください。
              </p>
              {confirmDelete ? (
                <div className="mt-3 flex gap-2">
                  <Button variant="outline" disabled={Boolean(busy)} onClick={() => setConfirmDelete(false)}>やめる</Button>
                  <Button className="bg-danger text-white" disabled={Boolean(busy)} onClick={() => void deleteAccount()}>
                    完全に削除する
                  </Button>
                </div>
              ) : (
                <Button variant="outline" className="mt-3 text-danger" onClick={() => setConfirmDelete(true)}>
                  削除を進める
                </Button>
              )}
            </section>

            <Button
              variant="ghost"
              className="w-full text-muted"
              onClick={() => {
                resetDemo();
                toast.message("デモ宅に戻しました。トークンはこの端末に残しています。");
              }}
            >
              デモ宅に戻す
            </Button>
          </>
        )}
      </div>
    </AppShell>
  );
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Smart Life 機器ごとの LAN 直結の状態。同期済みの機器を全部並べ、
 * LAN で読めているか、クラウドに残っているか、失敗しているかを 1 行ずつ出す。
 */
function SmartLifeLanStatus({
  devices,
  hasKeys,
  discovery,
}: {
  devices: Device[];
  hasKeys: boolean;
  discovery: HomeSnapshot["tuyaLan"] | null;
}) {
  if (!devices.length) return null;
  const viaLan = devices.filter((d) => recentDeviceLan(d) && !d.lan?.error).length;
  return (
    <div className="mt-4 rounded-md border border-border bg-bg p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">LAN 直結</p>
        <p className="text-xs text-muted">
          {viaLan}/{devices.length}台
        </p>
      </div>
      {discovery?.error ? <p className="mt-2 text-sm text-danger">{discovery.error}</p> : null}
      {!hasKeys ? (
        <p className="mt-2 text-sm text-muted">機器の鍵をまだ受け取っていません。「同期する」を押すと受け取ります。</p>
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
                {d.lan.readAt ? ` · ${timeLabel(d.lan.readAt)}` : ""}
              </span>
            ) : (
              <span className="shrink-0 text-muted">クラウド（LAN に見つかりません）</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 特商法12条の6の申込み確認。Stripeの支払い画面へ進む直前に、条件をこの利用者向けに出す。 */
function CheckoutConfirm(props: {
  plan: "monthly" | "annual";
  trialEligible: boolean | null;
  busy: boolean;
  onApply: () => void;
  onBack: () => void;
}) {
  const { plan, trialEligible } = props;
  const price = (plan === "monthly" ? BILLING.monthlyYen : BILLING.annualYen).toLocaleString("ja-JP");
  const charge = trialEligible === null ? null : firstCharge(plan, trialEligible, Date.now());
  const chargeDate = charge
    ? new Date(charge.at).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" })
    : null;
  return (
    <div className="mt-3 space-y-2 rounded-md border border-border p-3 text-sm text-muted">
      <p className="font-medium text-fg">申込みの確認</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          プラン: {plan === "monthly" ? "月額" : "年額"}プラン、{price}円（税込）。解約するまで{plan === "monthly" ? "毎月" : "毎年"}自動で更新します。
        </li>
        <li>支払方法: クレジットカード、Apple Pay、Google Pay（Stripe）。</li>
        <li>
          {charge && chargeDate
            ? trialEligible
              ? `初回の請求: ${chargeDate}に${price}円（税込）。それまでの${BILLING.trialDays}日間は無料で、期間が終わる前に解約すれば料金はかかりません。`
              : `初回の請求: 無料体験の対象ではないため、申込みの完了時（${chargeDate}）に${price}円（税込）を請求します。`
            : "初回の請求日を確認できませんでした。しばらくしてからもう一度開いてください。"}
        </li>
        <li>利用開始: 支払い手続きの完了を確認した後、すぐ使えます。</li>
        <li>解約: この画面の「支払い方法の変更・解約」から、いつでも。支払い済みの期間の終わりに終了します。</li>
        <li>
          返金: 利用者の都合による返金はしません。二重請求などは
          <a className="underline" href="https://kitepon.dev/terms/">利用規約</a>のとおり返金します。
        </li>
      </ul>
      <p className="text-xs text-faint">
        <a className="underline" href="https://kitepon.dev/specified-commercial-transactions/#yui">特定商取引法に基づく表記</a>
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button disabled={props.busy || !charge} onClick={props.onApply}>申し込む（Stripeの支払い画面へ進む）</Button>
        <Button variant="outline" disabled={props.busy} onClick={props.onBack}>戻る</Button>
      </div>
    </div>
  );
}
