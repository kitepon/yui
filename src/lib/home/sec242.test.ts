import assert from "node:assert/strict";
import { test } from "node:test";
import { announcementMatchesSender } from "./lan-udp.ts";
import { buildFrame, lookupTuyaLan, rememberSeen } from "./tuya-lan.ts";
import { switchbotControl } from "./switchbot.ts";
import { directPort } from "./vendor-port.ts";
import { EMPTY_CREDENTIALS, type Device } from "./types.ts";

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

test("SEC-242: switchbotBlePress reaches the bridge only over its Unix socket and sends no token", async () => {
  const { createServer } = await import("node:http");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const sock = join(mkdtempSync(join(tmpdir(), "yui-ble-")), "ble.sock");
  const seen: { auth?: string; path?: string; body: string }[] = [];
  let answer: "cut" | { ok: boolean; code?: string; error?: string } = { ok: true };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ auth: req.headers.authorization, path: req.url, body });
      res.setHeader("content-type", "application/json");
      if (answer === "cut") return void req.socket.destroy();
      res.statusCode = answer.ok ? 200 : 502;
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((r) => server.listen(sock, r));
  const prevUrl = process.env.YUI_SWITCHBOT_BLE_URL;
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
  try {
    process.env.YUI_SWITCHBOT_BLE_URL = `unix:${sock}`;
    const port = directPort("h", EMPTY_CREDENTIALS);
    await switchbotControl(port, bot, { on: true });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].path, "/press");
    assert.equal(seen[0].auth, undefined);
    assert.deepEqual(JSON.parse(seen[0].body), { mac: "AA:BB:CC:DD:EE:FF" });
    // Handed over but not confirmed: unknown, never "failed". Refused before the press: failed.
    const unknown = { code: "unknown" };
    answer = { ok: false, code: "unknown", error: "x" };
    await assert.rejects(switchbotControl(port, bot, { on: true }), unknown);
    answer = "cut";
    await assert.rejects(switchbotControl(port, bot, { on: true }), unknown);
    answer = { ok: false, error: "見つかりません" };
    await assert.rejects(switchbotControl(port, bot, { on: true }), /押せませんでした（見つかりません）/);
    process.env.YUI_SWITCHBOT_BLE_URL = `unix:${sock}.none`;
    await assert.rejects(switchbotControl(port, bot, { on: true }), { code: "ENOENT" });
    process.env.YUI_SWITCHBOT_BLE_URL = "http://switchbot-ble:18862";
    await assert.rejects(switchbotControl(port, bot, { on: true }), /unix:/);
  } finally {
    server.close();
    if (prevUrl === undefined) delete process.env.YUI_SWITCHBOT_BLE_URL;
    else process.env.YUI_SWITCHBOT_BLE_URL = prevUrl;
  }
});
