/**
 * Hosted Web browser-child client (`VITE_YUI_HOSTED=1` only).
 * Loads `@kitepon/login-billing/web` dynamically so self-hosted builds stay library-free.
 */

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

export function hostedBrowserErrorMessage(err: unknown): string {
  const code =
    err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";
  switch (code) {
    case "google_client_missing":
      return "Google サインインの設定がまだ完了していません。時間をおいてもう一度お試しください。";
    case "hosted_web_disabled":
      return "この環境ではブラウザからの参加に対応していません。";
    case "provider_error":
    case "cancelled":
    case "access_denied":
      return "サインインがキャンセルされました。もう一度お試しください。";
    case "expired":
    case "state_mismatch":
    case "nonce_mismatch":
      return "サインインの有効期限が切れました。もう一度ボタンからやり直してください。";
    case "token_invalid":
    case "provider_invalid":
      return "サインイン結果を確認できませんでした。もう一度お試しください。";
    case "origin_invalid":
    case "url_invalid":
      return "接続先を確認できませんでした。公式の URL から開き直してください。";
    case "not_signed_in":
      return "このブラウザはまだ承認されていません。もう一度サインインして QR コードを表示してください。";
    case "network":
      return "結のサーバーに接続できません。通信を確かめてもう一度お試しください。";
    default:
      return "サインインできませんでした。時間をおいてもう一度お試しください。";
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
