import type { AnalysisSource } from "../home/analysis-series.ts";
import type { Device } from "../home/types.ts";

/**
 * Single shared lock-command boundary (SEC-133 / SEC-238):
 * Only Smart Home Alexa.LockController.Unlock (`allowAlexaUnlock === true`) may unlock a physical door lock via Alexa.
 */
export function isForbiddenAlexaUnlock(
  device: Pick<Device, "kind">,
  patch: Pick<Partial<Device>, "on">,
  source?: AnalysisSource,
  allowAlexaUnlock?: boolean,
): boolean {
  return source === "alexa" && device.kind === "lock" && patch.on === false && !allowAlexaUnlock;
}
