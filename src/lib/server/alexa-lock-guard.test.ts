import assert from "node:assert/strict";
import { test } from "node:test";
import type { Device } from "../home/types.ts";
import { parseAlexaIntent, patchFromIntent } from "./alexa-core.ts";
import { interpretVoice } from "./alexa-interpret.ts";
import { isForbiddenAlexaUnlock } from "./alexa-lock-guard.ts";

const light: Device = {
  id: "sb-light-1",
  name: "リビング照明",
  room: "living",
  kind: "light",
  brand: "switchbot",
  connector: "switchbot",
  source: "live",
  nativeId: "LIGHT001",
  on: true,
};

const lock: Device = {
  id: "sb-lock-1",
  name: "玄関ロック",
  room: "entrance",
  kind: "lock",
  brand: "switchbot",
  connector: "switchbot",
  source: "live",
  nativeId: "LOCK001",
  on: true,
};

test("SEC-238 normal: custom query '全部消して' turns off light and blocks unlock command to lock", () => {
  const cmd = interpretVoice("全部消して", [light, lock], []);
  assert.equal(cmd.type, "devices");
  if (cmd.type !== "devices") return;

  const byId = new Map([light, lock].map((d) => [d.id, d]));
  const dispatched = cmd.patches.filter((p) => {
    const dev = byId.get(p.id)!;
    return !isForbiddenAlexaUnlock(dev, { on: p.on }, "alexa", false);
  });

  assert.deepEqual(dispatched, [{ id: "sb-light-1", on: false }]);
});

test("SEC-238 boundary: custom query naming the lock + '消して' sends no command to lock", () => {
  const cmd = interpretVoice("玄関ロック消して", [light, lock], []);
  assert.equal(cmd.type, "devices");
  if (cmd.type !== "devices") return;

  const dispatched = cmd.patches.filter((p) => !isForbiddenAlexaUnlock(lock, { on: p.on }, "alexa", false));
  assert.deepEqual(dispatched, []);
});

test("SEC-238 normal: Smart Home Alexa.LockController.Unlock is allowed, PowerController.TurnOff on lock is blocked, voice locking is unaffected", () => {
  const unlockIntent = parseAlexaIntent({
    header: { namespace: "Alexa.LockController", name: "Unlock", messageId: "m-unlock" },
  });
  assert.ok(!("error" in unlockIntent) && unlockIntent.type === "lock" && !unlockIntent.locked);
  if ("error" in unlockIntent) return;
  const unlockPatch = patchFromIntent(lock, unlockIntent);
  assert.ok(!("error" in unlockPatch));
  if ("error" in unlockPatch) return;
  assert.equal(
    isForbiddenAlexaUnlock(lock, unlockPatch, "alexa", unlockIntent.type === "lock" && !unlockIntent.locked),
    false,
  );

  const powerOffIntent = parseAlexaIntent({
    header: { namespace: "Alexa.PowerController", name: "TurnOff", messageId: "m-off" },
  });
  assert.ok(!("error" in powerOffIntent) && powerOffIntent.type === "power");
  if ("error" in powerOffIntent) return;
  const powerOffPatch = patchFromIntent(lock, powerOffIntent);
  assert.ok(!("error" in powerOffPatch));
  if ("error" in powerOffPatch) return;
  assert.equal(
    isForbiddenAlexaUnlock(lock, powerOffPatch, "alexa", powerOffIntent.type === "lock" && !powerOffIntent.locked),
    true,
  );

  const lockCmd = interpretVoice("玄関ロックつけて", [light, lock], []);
  assert.equal(lockCmd.type, "devices");
  if (lockCmd.type !== "devices") return;
  const lockDispatched = lockCmd.patches.filter((p) => !isForbiddenAlexaUnlock(lock, { on: p.on }, "alexa", false));
  assert.deepEqual(lockDispatched, [{ id: "sb-lock-1", on: true }]);
});
