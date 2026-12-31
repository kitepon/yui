import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authClient, authEnabled, signInWithGoogle } from "@/lib/auth/client";
import { fillPrice, HOSTED_PRICE_COPY } from "@/lib/billing-plan";
import {
  HOSTED_WEB_ENABLED,
  hostedBrowserErrorKey,
  hostedBrowserFinishRequest,
  hostedBrowserMe,
  hostedBrowserStartRequest,
  isSignInReturn,
  keepLoginLocale,
  keptLoginLocale,
  withoutSignInReturn,
  type HostedBrowserRequest,
  type SignInErrorKey,
} from "@/lib/hosted/browser-child";
import { useAppLocale } from "@/lib/i18n/app-locale";
import { DEFAULT_LOCALE, localizedPath, type LocaleId } from "@/lib/i18n/locales";
import { getMessages } from "@/lib/i18n/messages";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: getMessages(DEFAULT_LOCALE).loginTitle }] }),
  component: () => <LoginPage locale={DEFAULT_LOCALE} basePath="/login" />,
});

function safeNext() {
  if (typeof window === "undefined") return "/";
  const next = new URL(window.location.href).searchParams.get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const parsed = new URL(next, window.location.origin);
    if (parsed.origin !== window.location.origin) return "/";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function HostedBrowserLogin({
  next,
  locale: routeLocale = DEFAULT_LOCALE,
  basePath = "/login",
}: {
  next: string;
  locale?: LocaleId;
  basePath?: string;
}) {
  // The provider returns to /login in Japanese; the kept language takes over there.
  const [locale, setLocale] = useState(routeLocale);
  const { setLocale: setAppLocale } = useAppLocale();
  const t = getMessages(locale);
  const [req, setReq] = useState<HostedBrowserRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SignInErrorKey | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const returned = isSignInReturn(window.location);
    const kept = returned ? keptLoginLocale() : null;
    if (kept) {
      setLocale(kept);
      setAppLocale(kept);
      document.title = getMessages(kept).loginTitle;
    }
    if (returned) setBusy(true);
    void (async () => {
      try {
        const finished = await hostedBrowserFinishRequest();
        if (!active) return;
        if (finished) setReq(finished);
        else if (returned) {
          // The library took the return and left for the provider again (another account): this page is going away.
          if (!isSignInReturn(window.location)) return;
          setError("signInExpired");
        }
      } catch (err) {
        if (!active) return;
        setError(hostedBrowserErrorKey(err));
      }
      if (returned) {
        window.history.replaceState(window.history.state, "", withoutSignInReturn(window.location));
        setBusy(false);
      }
    })();
    // Back from the provider can restore this page as it was left, with the buttons off.
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", restored);
    return () => {
      active = false;
      window.removeEventListener("pageshow", restored);
    };
  }, [setAppLocale]);

  useEffect(() => {
    let active = true;
    const check = async () => {
      const me = await hostedBrowserMe();
      if (active && me) window.location.assign(next);
    };
    void check();
    const timer = req ? window.setInterval(() => void check(), 2000) : undefined;
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
    };
  }, [next, req]);

  async function start(provider: "google" | "apple") {
    setBusy(true);
    setError(null);
    keepLoginLocale(locale);
    try {
      await hostedBrowserStartRequest(provider);
    } catch (err) {
      setError(hostedBrowserErrorKey(err));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-lg place-items-center bg-bg px-6 py-8">
      <div className="w-full max-w-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/yui-icon-96.png" alt="結 Yui" width={48} height={48} className="h-12 w-12 rounded-xl" />
            <p className="text-xs tracking-[0.2em] text-muted">YUI</p>
          </div>
          <LanguageSwitcher locale={locale} basePath={basePath} />
        </div>
        <h1 className="mt-3 font-display text-3xl leading-tight text-fg sm:text-4xl">{t.loginHeading}</h1>
        <p className="mt-2 text-sm leading-6 text-muted">{t.loginSubtitle}</p>
        <p className="mt-4 mb-6 text-sm leading-6 text-fg">
          {locale === DEFAULT_LOCALE ? HOSTED_PRICE_COPY : fillPrice(t.priceCopy)}
        </p>
        {req ? (
          <div className="space-y-4">
            <div
              className="mx-auto w-56 rounded-lg bg-white p-3"
              // SVG generated locally by @kitepon/login-billing/web qrSvg
              dangerouslySetInnerHTML={{ __html: req.svg }}
            />
            <p className="text-center text-sm text-muted">{t.qrHint}</p>
            <a
              href={req.qr}
              className="block min-h-11 rounded-md border border-border px-3 py-2.5 text-center text-sm text-fg"
            >
              {t.openInApp}
            </a>
            <div className="space-y-2">
              <p className="text-sm text-muted">{t.copyCodeHint}</p>
              <p className="select-all break-all rounded-md border border-border p-2 font-mono text-xs text-fg">{req.qr}</p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full whitespace-normal py-2"
                onClick={() => void navigator.clipboard.writeText(req.qr).then(() => setCopied(true))}
              >
                {copied ? t.copied : t.copyCode}
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full whitespace-normal py-2"
              onClick={() => { setReq(null); setCopied(false); }}
            >
              {t.retry}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-12 w-full whitespace-normal px-4 py-3 text-center leading-snug"
              disabled={busy}
              onClick={() => void start("apple")}
            >
              {t.appleSignIn}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-12 w-full whitespace-normal px-4 py-3 text-center leading-snug"
              disabled={busy}
              onClick={() => void start("google")}
            >
              {t.googleSignIn}
            </Button>
            {error ? <p role="alert" className="text-sm text-red-400">{t[error]}</p> : null}
          </div>
        )}
        <div className="mt-8 space-y-2 border-t border-border pt-4 text-xs text-muted">
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <a
              href="https://apps.apple.com/jp/app/id6816410748"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-fg"
            >
              {t.getOnAppStore}
            </a>
            <a
              href="https://play.google.com/store/apps/details?id=dev.kitepon.yuihome"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-fg"
            >
              {t.getOnGooglePlay}
            </a>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <a href={localizedPath(locale, "/terms")} className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-fg">
              {t.terms}
            </a>
            <a href={localizedPath(locale, "/privacy")} className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-fg">
              {t.privacy}
            </a>
            <a href="/legal" className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-fg">
              {t.legal}
            </a>
            <a href={localizedPath(locale, "/support")} className="inline-flex min-h-11 min-w-11 items-center underline underline-offset-4 hover:text-fg">
              {t.support}
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}

export function LoginPage({
  locale = DEFAULT_LOCALE,
  basePath = "/login",
}: {
  locale?: LocaleId;
  basePath?: string;
}) {
  const next = safeNext();
  if (HOSTED_WEB_ENABLED) return <HostedBrowserLogin next={next} locale={locale} basePath={basePath} />;
  return <SelfHostedLogin next={next} />;
}

function SelfHostedLogin({ next }: { next: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function startGoogle() {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google で入れない");
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "up") {
        const res = await authClient.signUp.email({ email, password, name: name || email });
        if (res.error) throw new Error(res.error.message || "登録できません");
      } else {
        const res = await authClient.signIn.email({ email, password });
        if (res.error) throw new Error(res.error.message || "ログインできません");
      }
      window.location.assign(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "失敗しました");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-lg place-items-center bg-bg px-6">
      <form className="w-full max-w-sm" onSubmit={(e) => void submit(e)}>
        <div className="flex items-center gap-3">
          <img src="/yui-icon-96.png" alt="結 Yui" width={48} height={48} className="h-12 w-12 rounded-xl" />
          <p className="text-xs tracking-[0.2em] text-faint">YUI</p>
        </div>
        <h1 className="mt-3 font-display text-4xl text-fg">結に入る</h1>
        <p className="mt-2 text-sm text-muted">自分の家だけが見えます。アカウントが必要です。</p>
        <p className="mt-4 mb-8 text-sm text-fg">{HOSTED_PRICE_COPY}</p>
        {authEnabled ? (
          <div className="space-y-3">
            <Button
              type="button"
              variant="outline"
              className="h-12 w-full"
              disabled={busy}
              onClick={() => void startGoogle()}
            >
              Googleで入る
            </Button>
            <p className="py-1 text-center text-xs text-faint">または</p>
            {mode === "up" ? (
              <label className="block">
                <span className="mb-1.5 block text-xs text-muted">名前</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
                />
              </label>
            ) : null}
            <label className="block">
              <span className="mb-1.5 block text-xs text-muted">メール</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs text-muted">パスワード</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete={mode === "up" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 w-full rounded-md border border-border bg-bg px-3 text-base text-fg"
              />
            </label>
            {error ? <p className="text-sm text-red-400">{error}</p> : null}
            <Button type="submit" className="h-12 w-full" disabled={busy}>
              {mode === "up" ? "アカウントを作る" : "入る"}
            </Button>
            <button
              type="button"
              className="min-h-11 w-full text-sm text-muted hover:text-fg"
              onClick={() => setMode(mode === "up" ? "in" : "up")}
            >
              {mode === "up" ? "すでにアカウントがある" : "初めてなら作成する"}
            </button>
          </div>
        ) : (
          <p className="text-sm text-muted">サインインはオフです。</p>
        )}
      </form>
    </main>
  );
}
