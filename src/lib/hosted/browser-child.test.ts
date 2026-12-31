import assert from "node:assert/strict";
import test from "node:test";

import { hostedBrowserErrorKey, isSignInReturn, withoutSignInReturn } from "./browser-child.ts";

test("every code the library throws on the sign-in path has its sentence; anything else gets the general one", () => {
  const keys = {
    sign_in_cancelled: "signInCancelled",
    sign_in_timeout: "signInExpired",
    state_mismatch: "signInExpired",
    no_key: "signInExpired",
    account_changed: "signInExpired",
    token_invalid: "signInUnconfirmed",
    url_invalid: "signInAddress",
    origin_invalid: "signInAddress",
    redirect_uri_invalid: "signInAddress",
    sign_in_failed: "signInFailed",
    provider_invalid: "signInFailed",
  };
  for (const [code, key] of Object.entries(keys)) assert.equal(hostedBrowserErrorKey({ code }), key, code);
  for (const other of [new TypeError("n.makeRequest is not a function"), null, undefined, "x"]) assert.equal(hostedBrowserErrorKey(other), "signInFailed");
});

test("only an address the provider sent back is a return, and cleaning it keeps next", () => {
  const at = (search: string, hash: string) => isSignInReturn({ search, hash });
  assert.deepEqual([at("", "#state=s&id_token=t"), at("", "#error=access_denied&state=s"), at("?error=x&state=s", "")], [true, true, true]);
  assert.deepEqual([at("", ""), at("?next=%2Fscenes", ""), at("?error=x", ""), at("?error=x&state=s", "#top")], [false, false, false, false]);
  assert.equal(withoutSignInReturn({ pathname: "/login", search: "?next=%2Fscenes&error=x&state=s" }), "/login?next=%2Fscenes");
  assert.equal(withoutSignInReturn({ pathname: "/login", search: "" }), "/login");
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
