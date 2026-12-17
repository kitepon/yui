import assert from "node:assert/strict";
import test from "node:test";

import { hostedBrowserErrorMessage } from "./browser-child.ts";

test("hostedBrowserErrorMessage maps BrowserError codes and never leaks raw JS errors", () => {
  assert.equal(
    hostedBrowserErrorMessage({ code: "state_mismatch", message: "state_mismatch" }),
    "サインインの有効期限が切れました。もう一度ボタンからやり直してください。",
  );
  assert.equal(
    hostedBrowserErrorMessage({ code: "provider_error", message: "access_denied" }),
    "サインインがキャンセルされました。もう一度お試しください。",
  );
  const fallback = hostedBrowserErrorMessage(new TypeError("n.makeRequest is not a function"));
  assert.equal(fallback, "サインインできませんでした。時間をおいてもう一度お試しください。");
  assert.ok(!fallback.includes("makeRequest"));
});

test("real @kitepon/login-billing/web exposes BrowserDevice.startRequest and finishRequest", async (t) => {
  let web: { BrowserDevice?: { prototype?: Record<string, unknown> } } | undefined;
  try {
    web = (await import("@kitepon/login-billing/web")) as {
      BrowserDevice?: { prototype?: Record<string, unknown> };
    };
  } catch {
    t.skip("@kitepon/login-billing/web not installed in public CI");
    return;
  }
  assert.equal(typeof web.BrowserDevice?.prototype?.startRequest, "function");
  assert.equal(typeof web.BrowserDevice?.prototype?.finishRequest, "function");
});
