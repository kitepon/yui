/**
 * Hosted Web browser-child client (`VITE_YUI_HOSTED=1` only).
 * Loads `@kitepon/login-billing/web` dynamically so self-hosted builds stay library-free.
 */

import { isLocale, type LocaleId } from "../i18n/locales.ts";

export const HOSTED_WEB_ENABLED = import.meta.env?.VITE_YUI_HOSTED === "1";

const HOSTED_APP_ID = "dev.kitepon.yuihome";
const APPLE_WEB_SERVICES_ID = "dev.kitepon.yuihome.web";

export type HostedBrowserRequest = {
  id: string;
  qr: string;
  svg: string;
};

type RedirectOptionsLike = {
  provider: "google" | "apple";
  clientId: string;
  redirectUri: string;
};

type BrowserDeviceLike = {
  me(): Promise<{ entry: string; role: "parent" | "child" } | undefined>;
  leave(): Promise<void>;
  deleteKey(): Promise<void>;
  header(method: string, url: string, body?: Uint8Array | string): Promise<string>;
  startRequest(o: RedirectOptionsLike): Promise<void>;
  finishRequest(): Promise<HostedBrowserRequest | undefined>;
};

type WebLib = {
  KEY_HEADER: string;
  BrowserDevice: new (appId: string, store: unknown, options: { keysUrl: string }) => BrowserDeviceLike;
  IndexedDbKeyStore: new (dbName?: string) => unknown;
};

let libPromise: Promise<WebLib> | undefined;
let devicePromise: Promise<BrowserDeviceLike> | undefined;

function loadWebLib(): Promise<WebLib> {
  libPromise ??= (async () => {
    if (!HOSTED_WEB_ENABLED) throw Object.assign(new Error("hosted_web_disabled"), { code: "hosted_web_disabled" });
    return (await import("@kitepon/login-billing/web")) as unknown as WebLib;
  })();
  return libPromise;
}

async function getDevice(): Promise<BrowserDeviceLike> {
  devicePromise ??= (async () => {
    const lib = await loadWebLib();
    const origin = window.location.origin;
    return new lib.BrowserDevice(HOSTED_APP_ID, new lib.IndexedDbKeyStore("yui-hosted-key"), {
      keysUrl: `${origin}/api/keys/`,
    });
  })();
  return devicePromise;
}

export type SignInErrorKey = "signInCancelled" | "signInExpired" | "signInUnconfirmed" | "signInAddress" | "signInFailed";

/** The catalog key for a failed sign-in. The codes are the ones login-billing 0.31.8 throws on this path. */
export function hostedBrowserErrorKey(err: unknown): SignInErrorKey {
  switch ((err as { code?: unknown } | null | undefined)?.code) {
    case "sign_in_cancelled":
      return "signInCancelled";
    case "sign_in_timeout":
    case "state_mismatch":
    case "no_key":
    case "account_changed":
      return "signInExpired";
    case "token_invalid":
      return "signInUnconfirmed";
    case "url_invalid":
    case "origin_invalid":
    case "redirect_uri_invalid":
      return "signInAddress";
    default:
      return "signInFailed";
  }
}

/** True when the provider sent the person back to this address. Same test as the library's takeRedirect. */
export function isSignInReturn({ hash, search }: Pick<Location, "hash" | "search">): boolean {
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search);
  return h.has("state") || h.has("id_token") || h.has("error") || (h.size === 0 && q.has("error") && q.has("state"));
}

/** The address without what the provider added; `next` stays. */
export function withoutSignInReturn({ pathname, search }: Pick<Location, "pathname" | "search">): string {
  const q = new URLSearchParams(search);
  if (q.has("error") && q.has("state")) for (const k of ["error", "error_description", "state"]) q.delete(k);
  return pathname + (q.size ? `?${q}` : "");
}

// The provider returns to /login only, so the language is kept in this tab across the trip. Read only on a return; every start writes it.
const LOGIN_LOCALE_KEY = "yui-login-locale";

export function keepLoginLocale(locale: LocaleId): void {
  try {
    window.sessionStorage.setItem(LOGIN_LOCALE_KEY, locale);
  } catch {
    // The library needs the same storage and reports the failure.
  }
}

export function keptLoginLocale(): LocaleId | null {
  try {
    const kept = window.sessionStorage.getItem(LOGIN_LOCALE_KEY);
    return kept && isLocale(kept) ? kept : null;
  } catch {
    return null;
  }
}

// Phase-3 F13: cache hosted browser me() in module memory so tab switches render
// immediately without firing POST /api/keys/me on every RequireAuth mount.
let cachedMe: { entry: string; role: "parent" | "child" } | null = null;
let cachedMeAt = 0;
let inflightMe: Promise<{ entry: string; role: "parent" | "child" } | null> | null = null;
const ME_CACHE_TTL_MS = 30_000;

export function getCachedHostedBrowserMe(): { entry: string; role: "parent" | "child" } | null {
  return cachedMe;
}

export function clearHostedBrowserMeCache(): void {
  cachedMe = null;
  cachedMeAt = 0;
  inflightMe = null;
}

export async function hostedBrowserMe(force = false): Promise<{ entry: string; role: "parent" | "child" } | null> {
  if (!HOSTED_WEB_ENABLED || typeof window === "undefined") return null;
  if (!force && cachedMe && Date.now() - cachedMeAt < ME_CACHE_TTL_MS) {
    return cachedMe;
  }
  if (!inflightMe) {
    inflightMe = (async () => {
      try {
        const dev = await getDevice();
        const me = (await dev.me()) ?? null;
        cachedMe = me;
        cachedMeAt = me ? Date.now() : 0;
        return me;
      } catch {
        cachedMe = null;
        cachedMeAt = 0;
        return null;
      } finally {
        inflightMe = null;
      }
    })();
  }
  return inflightMe;
}

export async function hostedBrowserStartRequest(provider: "google" | "apple"): Promise<void> {
  const dev = await getDevice();
  const redirectUri = `${window.location.origin}/login`;
  if (provider === "google") {
    const clientId = String(import.meta.env?.VITE_HOSTED_GOOGLE_WEB_CLIENT_ID ?? "").trim();
    if (!clientId) {
      throw Object.assign(new Error("google_client_missing"), { code: "google_client_missing" });
    }
    await dev.startRequest({ provider: "google", clientId, redirectUri });
    return;
  }
  await dev.startRequest({ provider: "apple", clientId: APPLE_WEB_SERVICES_ID, redirectUri });
}

export async function hostedBrowserFinishRequest(): Promise<HostedBrowserRequest | null> {
  if (!HOSTED_WEB_ENABLED || typeof window === "undefined") return null;
  const dev = await getDevice();
  return (await dev.finishRequest()) ?? null;
}

export async function hostedSignedHeaders(
  method: string,
  url: string,
  body?: string,
): Promise<Record<string, string>> {
  if (!HOSTED_WEB_ENABLED || typeof window === "undefined") return {};
  const lib = await loadWebLib();
  const dev = await getDevice();
  const absoluteUrl = new URL(url, window.location.origin).toString();
  const headerValue = await dev.header(method, absoluteUrl, body);
  return { [lib.KEY_HEADER]: headerValue };
}

export async function hostedBrowserSignOut(): Promise<void> {
  clearHostedBrowserMeCache();
  if (!HOSTED_WEB_ENABLED || typeof window === "undefined") return;
  try {
    const dev = await getDevice();
    await dev.leave().catch(() => undefined);
    await dev.deleteKey();
  } catch {
    // Best-effort cleanup
  }
}
