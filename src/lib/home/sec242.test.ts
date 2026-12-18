import assert from "node:assert/strict";
import { test } from "node:test";
import { announcementMatchesSender } from "./lan-udp.ts";
import { buildFrame, lookupTuyaLan, rememberSeen } from "./tuya-lan.ts";
import { switchbotControl } from "./switchbot.ts";
import type { Device } from "./types.ts";

test("SEC-242: Tuya UDP announcement rejects spoofed sender IP and refuses protocol downgrade", () => {
  const prevRelay = process.env.YUI_TUYA_LAN_RELAY;
  delete process.env.YUI_TUYA_LAN_RELAY;
  try {
    const payload = Buffer.concat([
      Buffer.alloc(4), // retcode 0
      Buffer.from(JSON.stringify({ gwId: "dev-sec242", ip: "192.168.1.50", version: "3.3" }), "utf8"),
    ]);
    const datagram = buildFrame(1, 0, payload);
    assert.equal(announcementMatchesSender(datagram, "192.168.1.50"), true);
    assert.equal(announcementMatchesSender(datagram, "192.168.1.99"), false);

    // Spoofed sender IP is rejected
    assert.equal(
      rememberSeen("dev-sec242", { host: "192.168.1.50", version: "3.3", seenAt: Date.now() }, "192.168.1.99"),
      false,
    );
    // Matching sender IP at version 3.3 is stored
    const now = Date.now();
    assert.equal(
      rememberSeen("dev-sec242", { host: "192.168.1.50", version: "3.3", seenAt: now }, "192.168.1.50"),
      true,
    );
    assert.equal(lookupTuyaLan("dev-sec242", now)?.version, "3.3");

    // Attempt to downgrade known 3.3 device to 3.1 is refused even from the same IP
    assert.equal(
      rememberSeen("dev-sec242", { host: "192.168.1.50", version: "3.1", seenAt: now + 1000 }, "192.168.1.50"),
      false,
    );
    assert.equal(lookupTuyaLan("dev-sec242", now + 1000)?.version, "3.3");
  } finally {
    if (prevRelay !== undefined) process.env.YUI_TUYA_LAN_RELAY = prevRelay;
  }
});

test("SEC-242: switchbotBlePress sends Authorization Bearer SWITCHBOT_BLE_TOKEN", async () => {
  const prevUrl = process.env.YUI_SWITCHBOT_BLE_URL;
  const prevToken = process.env.SWITCHBOT_BLE_TOKEN;
  const prevFetch = globalThis.fetch;
  let seenAuth = "";
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    seenAuth = h.get("authorization") ?? "";
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    process.env.YUI_SWITCHBOT_BLE_URL = "http://switchbot-ble:18862";
    process.env.SWITCHBOT_BLE_TOKEN = "test-ble-secret-token";
    const bot: Device = {
      id: "sb-bot-1",
      name: "玄関ボット",
      room: "entrance",
      kind: "bot",
      brand: "switchbot",
      connector: "switchbot",
      source: "live",
      nativeId: "AABBCCDDEEFF",
      on: false,
    };
    await switchbotControl("", "", bot, { on: true });
    assert.equal(seenAuth, "Bearer test-ble-secret-token");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUrl === undefined) delete process.env.YUI_SWITCHBOT_BLE_URL;
    else process.env.YUI_SWITCHBOT_BLE_URL = prevUrl;
    if (prevToken === undefined) delete process.env.SWITCHBOT_BLE_TOKEN;
    else process.env.SWITCHBOT_BLE_TOKEN = prevToken;
  }
});
