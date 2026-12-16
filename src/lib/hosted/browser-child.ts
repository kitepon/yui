/**
 * Hosted Web browser-child client (`VITE_YUI_HOSTED=1` only).
 * Loads `@kitepon/login-billing/web` dynamically so self-hosted builds stay library-free.
 */

export const HOSTED_WEB_ENABLED = import.meta.env.VITE_YUI_HOSTED === "1";

const HOSTED_APP_ID = "dev.kitepon.yuihome";
const APPLE_WEB_SERVICES_ID = "dev.kitepon.yuihome.web";

export type HostedBrowserRequest = {
  id: string;
  qr: string;
  svg: string;
};

type BrowserDeviceLike = {
  me(): Promise<{ entry: string; role: "parent" | "child" } | undefined>;
  leave(): Promise<void>;
  deleteKey(): Promise<void>;
  header(method: string, url: string, body?: Uint8Array | string): Promise<string>;
  makeRequest(o: { provider: "google" | "apple"; signIn: (nonce: string) => Promise<string> }): Promise<HostedBrowserRequest>;
};

type WebLib = {
  KEY_HEADER: string;
  BrowserDevice: new (appId: string, store: unknown, options: { keysUrl: string }) => BrowserDeviceLike;
  IndexedDbKeyStore: new (dbName?: string) => unknown;
  signInGoogle: (o: { clientId: string; redirectUri: string }, nonce: string) => Promise<string>;
  signInApple: (o: { clientId: string; redirectUri: string }, nonce: string) => Promise<string>;
};

let libPromise: Promise<WebLib> | undefined;
let devicePromise: Promise<BrowserDeviceLike> | undefined;

function loadWebLib(): Promise<WebLib> {
  libPromise ??= (async () => {
    if (!HOSTED_WEB_ENABLED) throw new Error("hosted web disabled");
    return (await import("@kitepon/login-billing/web")) as WebLib;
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

export async function hostedBrowserMe(): Promise<{ entry: string; role: "parent" | "child" } | null> {
  if (!HOSTED_WEB_ENABLED || typeof window === "undefined") return null;
  try {
    const dev = await getDevice();
    return (await dev.me()) ?? null;
  } catch {
    return null;
  }
}

export async function hostedBrowserRequest(provider: "google" | "apple"): Promise<HostedBrowserRequest> {
  const lib = await loadWebLib();
  const dev = await getDevice();
  const redirectUri = `${window.location.origin}/login`;
  if (provider === "google") {
    const clientId = String(import.meta.env.VITE_HOSTED_GOOGLE_WEB_CLIENT_ID ?? "").trim();
    if (!clientId) throw new Error("Google Web クライアントが未設定です");
    return dev.makeRequest({
      provider: "google",
      signIn: (nonce) => lib.signInGoogle({ clientId, redirectUri }, nonce),
    });
  }
  return dev.makeRequest({
    provider: "apple",
    signIn: (nonce) => lib.signInApple({ clientId: APPLE_WEB_SERVICES_ID, redirectUri }, nonce),
  });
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
  if (!HOSTED_WEB_ENABLED || typeof window === "undefined") return;
  try {
    const dev = await getDevice();
    await dev.leave().catch(() => undefined);
    await dev.deleteKey();
  } catch {
    // Best-effort cleanup
  }
}
