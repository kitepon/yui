import { toast } from "sonner";
import { serverControl, serverScene } from "./control-client";
import { runWithoutPush } from "./home-sync";
import { useHome } from "./store";
import type { Device } from "./types";

// Phase-3 F1: coalesce rapid per-device control inputs (e.g. brightness/curtain range sliders)
// to the latest value so only <=2 POSTs fire and the final release value always arrives cleanly.
interface DeviceQueue {
  inFlight: boolean;
  pending: Partial<Device> | null;
  rev: number;
  baseline: Device | undefined;
}
const deviceQueues = new Map<string, DeviceQueue>();

export async function runCommand(device: Device, patch: Partial<Device>) {
  const { applyLocal, revertDevice, applySnapshot } = useHome.getState();
  const next = { ...device, ...patch };
  const prev = runWithoutPush(() =>
    applyLocal({
      id: device.id,
      on: next.on,
      brightness: next.brightness,
      targetTemp: next.targetTemp,
      targetHumidity: next.targetHumidity,
      fanSpeed: next.fanSpeed,
      fanSwing: next.fanSwing,
      mode: next.mode,
      position: next.position,
    }),
  );

  let q = deviceQueues.get(device.id);
  if (!q) {
    q = { inFlight: false, pending: null, rev: 0, baseline: prev };
    deviceQueues.set(device.id, q);
  }
  q.rev++;
  if (q.inFlight) {
    q.pending = { ...(q.pending ?? {}), ...patch };
    return;
  }

  q.inFlight = true;
  q.baseline = prev;
  let currentPatch: Partial<Device> | null = patch;
  try {
    while (currentPatch) {
      const sentRev = q.rev;
      const toSend = currentPatch;
      currentPatch = null;
      try {
        const snap = await serverControl(device.id, toSend);
        if (q.rev === sentRev && !q.pending) {
          runWithoutPush(() => applySnapshot(snap));
        }
      } catch (err) {
        if (q.rev === sentRev && !q.pending) {
          if (q.baseline) runWithoutPush(() => revertDevice(q.baseline!));
          toast.error(err instanceof Error ? err.message : "操作に失敗しました");
        }
      }
      if (q.pending) {
        currentPatch = q.pending;
        q.pending = null;
      }
    }
  } finally {
    q.inFlight = false;
    if (!q.pending) deviceQueues.delete(device.id);
  }
}

export async function runScene(sceneId: string, name: string) {
  toast.success(`${name} をサーバーへ送りました`);
  try {
    const snap = await serverScene(sceneId);
    runWithoutPush(() => useHome.getState().applySnapshot(snap));
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "場面の実行に失敗しました");
  }
}
