export const HOSTED_APP_ID = "dev.kitepon.yuihome";

/** The hosted build (yuihome.kitepon.dev). Off: self-hosted, no library is loaded. */
export function hostedEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.YUI_HOSTED?.trim() === "1";
}

/** scheme://host[:port] of the server, as the library wants it. */
export function hostedOrigin(env: NodeJS.ProcessEnv = process.env) {
  const url = env.BETTER_AUTH_URL?.trim();
  if (!url) throw new Error("BETTER_AUTH_URL が無い");
  return new URL(url).origin;
}

/** Single source of truth for the legacy claim window end timestamp (YUI_CLAIM_UNTIL ISO string). */
export function claimUntilMs(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = env.YUI_CLAIM_UNTIL?.trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function claimUntilIso(env: NodeJS.ProcessEnv = process.env): string | null {
  const ms = claimUntilMs(env);
  return ms === null ? null : new Date(ms).toISOString();
}

export function claimWindowOpen(now = Date.now(), env: NodeJS.ProcessEnv = process.env): boolean {
  const until = claimUntilMs(env);
  return until !== null && now < until;
}
