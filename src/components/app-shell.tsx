import { Link, useRouterState } from "@tanstack/react-router";
import { Home, Layers3, LineChart, MapPin, PlugZap } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { KiteponMark } from "@/components/kitepon-mark";
import { useAppLocale } from "@/lib/i18n/app-locale";

const NAV = [
  { to: "/", labelKey: "tabs.home", icon: Home },
  { to: "/scenes", labelKey: "tabs.scenes", icon: Layers3 },
  { to: "/rooms", labelKey: "tabs.rooms", icon: MapPin },
  { to: "/analysis", labelKey: "tabs.analysis", icon: LineChart },
  { to: "/settings", labelKey: "tabs.settings", icon: PlugZap },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { t } = useAppLocale();

  return (
    <div className="flex min-h-dvh justify-center bg-bg">
      <div className="flex w-full max-w-lg flex-col">
        <div
          className="flex-1"
          style={{
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "calc(7.25rem + env(safe-area-inset-bottom))",
          }}
        >
          {children}
        </div>
        <nav
          className="fixed bottom-0 left-1/2 z-30 w-full max-w-lg -translate-x-1/2 border-t border-border bg-bg/92 backdrop-blur-md"
          style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
        >
          <KiteponMark />
          <ul className="grid grid-cols-5 px-1">
            {NAV.map((item) => {
              const active = pathname === item.to;
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className={cn(
                      "flex h-14 flex-col items-center justify-center gap-0.5 rounded-md px-0.5 text-center text-[11px] leading-tight tracking-wide",
                      active ? "text-primary" : "text-muted",
                    )}
                  >
                    <Icon className="size-6 shrink-0" strokeWidth={active ? 2.2 : 1.7} />
                    <span className="max-w-full truncate">{t(item.labelKey)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
