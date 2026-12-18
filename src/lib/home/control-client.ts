import { HOSTED_WEB_ENABLED, clearHostedBrowserMeCache, hostedSignedHeaders } from "../hosted/browser-child";
import { phoneStorage } from "./phone-storage";
import type { HomeSnapshot } from "./snapshot";
import type { Brand, Credentials, Device } from "./types";

const KEY_URL = "yui-control-url";
const KEY_PIN = "yui-control-pin";

export function getControlUrl() {
  if (typeof window === "undefined") return "";
  return (localStorage.getItem(KEY_URL) ?? "").replace(/\/$/, "");
}

export function getControlPin() {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(KEY_PIN) ?? "";
}

export function setControlUrl(url: string) {
  localStorage.setItem(KEY_URL, url.trim().replace(/\/$/, ""));
}

export function setControlPin(pin: string) {
  localStorage.setItem(KEY_PIN, pin.trim());
}

function endpoint() {
  const base = getControlUrl();
  return `${base}/api/home`;
}

let lastHomeEtag: string | null = null;
let lastHomeBody: string | null = null;

export function resetPullHomeCache() {
  lastHomeEtag = null;
  lastHomeBody = null;
}

/** Flush cached principal & browser home on 401 (external key removal / signOutOthers: SEC-241, DF-P3-1). */
function handleUnauthorized(): never {
  resetPullHomeCache();
  clearHostedBrowserMeCache();
  void phoneStorage.removeItem("yui-home");
  throw new Error("ログインが必要です");
}

async function call(op: string, extra?: Record<string, unknown>) {
  resetPullHomeCache();
  const url = endpoint();
  const body = JSON.stringify({ op, ...extra });
  const signed = HOSTED_WEB_ENABLED ? await hostedSignedHeaders("POST", url, body) : {};
  const res = await fetch(url, {
    method: "POST",
    credentials: HOSTED_WEB_ENABLED ? "omit" : "include",
    headers: {
      "content-type": "application/json",
      ...signed,
    },
    body,
  });
  const json = (await res.json()) as HomeSnapshot & { error?: string; runner?: boolean; host?: string };
  if (res.status === 401) handleUnauthorized();
  if (res.status === 402) throw new Error(json.error || "契約が必要です");
  if (!res.ok) throw new Error(json.error || `サーバーエラー ${res.status}`);
  return json;
}

export async function pullHome(): Promise<(HomeSnapshot & { error?: string; runner?: boolean; host?: string }) | null> {
  const url = endpoint();
  const signed = HOSTED_WEB_ENABLED ? await hostedSignedHeaders("GET", url) : {};
  const headers: Record<string, string> = { ...signed };
  if (lastHomeEtag) headers["if-none-match"] = lastHomeEtag;
  const res = await fetch(url, {
    credentials: HOSTED_WEB_ENABLED ? "omit" : "include",
    headers,
  });
  if (res.status === 304) return null;
  if (res.status === 401) handleUnauthorized();
  const text = await res.text();
  if (res.ok && text === lastHomeBody) return null;
  const json = JSON.parse(text) as HomeSnapshot & { error?: string; runner?: boolean; host?: string };
  if (res.status === 402) throw new Error(json.error || "契約が必要です");
  if (!res.ok) throw new Error(json.error || `サーバーエラー ${res.status}`);
  lastHomeEtag = res.headers.get("etag");
  lastHomeBody = text;
  return json;
}

export async function pushHome(state: HomeSnapshot) {
  return call("push", { state });
}

export async function serverSync(brand: Brand) {
  return call("sync", { brand });
}

export async function serverControl(deviceId: string, patch: Partial<Device>) {
  return call("control", { deviceId, patch });
}

export async function serverScene(sceneId: string) {
  return call("scene", { sceneId });
}

export async function pullAnalysis(from: string, to: string) {
  const url = `${getControlUrl()}/api/analysis?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const signed = HOSTED_WEB_ENABLED ? await hostedSignedHeaders("GET", url) : {};
  const res = await fetch(url, {
    credentials: HOSTED_WEB_ENABLED ? "omit" : "include",
    headers: signed,
  });
  const json = (await res.json()) as {
    error?: string;
    from: string;
    to: string;
    series: Array<{
      id: string;
      deviceId: string;
      metric: string;
      label: string;
      unit: "celsius" | "percent" | "lux" | "on";
      points: Array<{ ts: string; value: number }>;
    }>;
    automations: Array<{ id: string; name: string }>;
    devices: Array<{ id: string; name: string }>;
    events: Array<{
      id: string;
      ts: string;
      waveId: string;
      source: string;
      automationId: string | null;
      automationName: string | null;
      deviceId: string | null;
      deviceName: string | null;
      outcome: string;
      reason: string | null;
      detail: string | null;
    }>;
  };
  if (res.status === 401) handleUnauthorized();
  if (!res.ok) throw new Error(json.error || `サーバーエラー ${res.status}`);
  return json;
}

export async function saveCredentials(fields: Partial<Credentials>) {
  return call("credentials", { credentials: fields });
}

export async function createAlexaLinkCode() {
  const url = `${getControlUrl()}/api/alexa/link-code`;
  const signed = HOSTED_WEB_ENABLED ? await hostedSignedHeaders("POST", url, "") : {};
  const res = await fetch(url, {
    method: "POST",
    credentials: HOSTED_WEB_ENABLED ? "omit" : "include",
    headers: signed,
  });
  const json = (await res.json()) as { code?: string; expiresInSeconds?: number; error?: string };
  if (res.status === 401) handleUnauthorized();
  if (res.status === 429) throw new Error("コードの発行が多すぎます。しばらくしてからもう一度お試しください");
  if (!res.ok || !json.code) throw new Error(json.error || `サーバーエラー ${res.status}`);
  return { code: json.code, expiresInSeconds: json.expiresInSeconds ?? 600 };
}

export async function exportAccountData() {
  const url = `${getControlUrl()}/api/account-data`;
  const signed = HOSTED_WEB_ENABLED ? await hostedSignedHeaders("GET", url) : {};
  const res = await fetch(url, {
    credentials: HOSTED_WEB_ENABLED ? "omit" : "include",
    headers: signed,
  });
  if (res.status === 401) handleUnauthorized();
  if (!res.ok) throw new Error(`書き出しに失敗しました (${res.status})`);
  return await res.text();
}
