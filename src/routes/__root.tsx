import { createRootRoute, HeadContent, Link, Outlet, Scripts, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { AuthProvider } from "@/lib/auth/provider";
import { PersistHydrator } from "@/components/persist-hydrator";
import { clockInTokyo, isLightPeriod } from "@/lib/home/clock";
import { PeriodProvider, useTokyoClock } from "@/lib/home/period";
import {
  buildLocaleHead,
  localizedPath,
  parseLocaleFromPathname,
  PUBLIC_LOCALIZED_PATHS,
} from "@/lib/i18n/locales";
import { AppLocaleProvider } from "@/lib/i18n/app-locale";
import { getMessages } from "@/lib/i18n/messages";
import { Toaster } from "sonner";
import appCss from "../styles.css?url";

const APP_NAME = "結 Yui";
const APP_DESCRIPTION =
  "家の機器を一枚にまとめる。Nature Remo、SwitchBot、Smart Life、ダイキンをつなぐホームアプリ。";
const host = import.meta.env.VITE_PUBLIC_HOSTNAME;
const publicUrl = host ? `https://${host}` : undefined;
const ogImage = publicUrl ? `${publicUrl}/images/living.jpg` : undefined;
const PUBLIC_PATH_SET = new Set<string>(PUBLIC_LOCALIZED_PATHS);

const SCRIPT_FONT_FAMILY: Partial<Record<string, string>> = {
  "zh-Hans": "Noto+Sans+SC:wght@400;500;600",
  "zh-Hant": "Noto+Sans+TC:wght@400;500;600",
  ko: "Noto+Sans+KR:wght@400;500;600",
  th: "Noto+Sans+Thai:wght@400;500;600",
  hi: "Noto+Sans+Devanagari:wght@400;500;600",
  mr: "Noto+Sans+Devanagari:wght@400;500;600",
  bn: "Noto+Sans+Bengali:wght@400;500;600",
  ta: "Noto+Sans+Tamil:wght@400;500;600",
  te: "Noto+Sans+Telugu:wght@400;500;600",
  gu: "Noto+Sans+Gujarati:wght@400;500;600",
  kn: "Noto+Sans+Kannada:wght@400;500;600",
  ml: "Noto+Sans+Malayalam:wght@400;500;600",
  pa: "Noto+Sans+Gurmukhi:wght@400;500;600",
};

function YuiToaster() {
  const { period } = useTokyoClock();
  return (
    <Toaster
      theme={isLightPeriod(period) ? "light" : "dark"}
      position="top-center"
      toastOptions={{ className: "yui-toast" }}
    />
  );
}

export const Route = createRootRoute({
  head: ({ matches }) => {
    const pathname = matches[matches.length - 1]?.pathname || "/";
    const { locale, basePath } = parseLocaleFromPathname(pathname);
    const t = getMessages(locale);
    const isPublic = PUBLIC_PATH_SET.has(basePath);
    const localeHead = isPublic
      ? buildLocaleHead(locale, basePath, t.appName, t.appDescription, publicUrl)
      : null;
    const scriptFont = SCRIPT_FONT_FAMILY[locale];

    return {
      meta: [
        { charSet: "utf-8" },
        {
          name: "viewport",
          content: "width=device-width, initial-scale=1, viewport-fit=cover",
        },
        { title: t.appName || APP_NAME },
        { name: "description", content: t.appDescription || APP_DESCRIPTION },
        { name: "application-name", content: APP_NAME },
        { name: "apple-mobile-web-app-title", content: APP_NAME },
        { name: "apple-mobile-web-app-capable", content: "yes" },
        { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
        { name: "mobile-web-app-capable", content: "yes" },
        { name: "theme-color", content: "#ead8c8" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: t.appName || APP_NAME },
        { name: "twitter:description", content: t.appDescription || APP_DESCRIPTION },
        { property: "og:type", content: "website" },
        { property: "og:title", content: t.appName || APP_NAME },
        { property: "og:description", content: t.appDescription || APP_DESCRIPTION },
        { property: "og:site_name", content: APP_NAME },
        ...(localeHead
          ? localeHead.meta.filter((m) => "property" in m && (m.property === "og:locale" || m.property === "og:url"))
          : [
              { property: "og:locale", content: "ja_JP" },
              ...(publicUrl ? [{ property: "og:url", content: publicUrl }] : []),
            ]),
        ...(ogImage
          ? [
              { property: "og:image", content: ogImage },
              { property: "og:image:width", content: "1792" },
              { property: "og:image:height", content: "1008" },
              { property: "og:image:alt", content: "結 Yui" },
              { name: "twitter:image", content: ogImage },
            ]
          : []),
      ],
      links: [
        { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
        { rel: "stylesheet", href: appCss },
        { rel: "apple-touch-icon", sizes: "180x180", href: "/yui-icon-180.png" },
        ...(localeHead ? localeHead.links : publicUrl ? [{ rel: "canonical", href: publicUrl }] : []),
        {
          rel: "preconnect",
          href: "https://fonts.googleapis.com",
        },
        {
          rel: "preconnect",
          href: "https://fonts.gstatic.com",
          crossOrigin: "anonymous",
        },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=IBM+Plex+Sans+JP:wght@400;500;600&display=swap",
        },
        ...(scriptFont
          ? [
              {
                rel: "stylesheet",
                href: `https://fonts.googleapis.com/css2?family=${scriptFont}&display=swap`,
              },
            ]
          : []),
      ],
    };
  },
  notFoundComponent: function NotFoundPage() {
    const pathname = useRouterState({ select: (s) => s.location.pathname });
    const { locale } = parseLocaleFromPathname(pathname);
    const t = getMessages(locale);
    useEffect(() => {
      document.title = `${t.notFoundTitle} | ${t.appName}`;
    }, [t]);
    return (
      <main className="mx-auto grid min-h-dvh max-w-lg place-items-center bg-bg px-6 text-center">
        <div className="space-y-4">
          <img src="/yui-icon-96.png" alt="結 Yui" width={56} height={56} className="mx-auto h-14 w-14 rounded-2xl" />
          <h1 className="font-display text-2xl text-fg">{t.notFoundTitle}</h1>
          <p className="text-sm text-muted">{t.notFoundBody}</p>
          <div className="pt-2">
            <Link
              to={localizedPath(locale, "/") as "/"}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-border px-5 text-sm text-fg hover:bg-surface"
            >
              {t.backToTop}
            </Link>
          </div>
        </div>
      </main>
    );
  },
  component: function RootDocument() {
    const pathname = useRouterState({ select: (s) => s.location.pathname });
    const { locale } = parseLocaleFromPathname(pathname);
    return (
      <html
        lang={locale}
        dir="ltr"
        className="antialiased"
        data-period={clockInTokyo().period}
        suppressHydrationWarning
      >
        <head>
          <HeadContent />
        </head>
        <body>
          <PersistHydrator />
          <AuthProvider>
            <AppLocaleProvider>
              <PeriodProvider>
                <Outlet />
                <YuiToaster />
              </PeriodProvider>
            </AppLocaleProvider>
          </AuthProvider>
          <Scripts />
        </body>
      </html>
    );
  },
});
