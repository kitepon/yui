import { createHash, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { HOSTED_APP_ID } from "./config.ts";

const APPLE_ISSUER = "https://appleid.apple.com";
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

let appleJwks: JWTVerifyGetKey | undefined;
let googleJwks: JWTVerifyGetKey | undefined;

function getAppleJwks(): JWTVerifyGetKey {
  appleJwks ??= createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
  return appleJwks;
}

function getGoogleJwks(): JWTVerifyGetKey {
  googleJwks ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
  return googleJwks;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function nonceMatches(tokenNonce: unknown, suppliedNonce: string | undefined): boolean {
  const claim = typeof tokenNonce === "string" && tokenNonce.length > 0 ? tokenNonce : undefined;
  const given = suppliedNonce?.trim() || undefined;
  if (!claim && !given) return true;
  if (!claim || !given) return false;
  return safeEqual(claim, given) || safeEqual(claim.toLowerCase(), sha256Hex(given));
}

export function googleClaimAudiences(env: NodeJS.ProcessEnv = process.env): string[] {
  const fromList = (env.YUI_HOSTED_GOOGLE_CLAIM_AUDIENCES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const legacy = env.GOOGLE_CLIENT_ID?.trim();
  const set = new Set(fromList);
  if (legacy) set.add(legacy);
  return [...set];
}

export function appleClaimAudiences(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = env.APPLE_APP_ID?.trim();
  return configured ? [configured] : [HOSTED_APP_ID];
}

export type SocialClaimVerifyOptions = {
  env?: NodeJS.ProcessEnv;
  jwks?: { apple?: JWTVerifyGetKey; google?: JWTVerifyGetKey };
};

/**
 * Verify an Apple or Google ID token for legacy home claim and return the legacy Better Auth user id.
 * Matches `account.providerId` + `account.accountId` (`sub`) so tokens issued to yui-hosted clients map cleanly.
 */
export async function verifySocialClaimUserId(
  db: DatabaseSync,
  provider: "apple" | "google",
  idToken: string,
  nonce?: string,
  opts?: SocialClaimVerifyOptions,
): Promise<string | undefined> {
  const token = idToken.trim();
  if (!token) return undefined;
  const env = opts?.env ?? process.env;
  const audience = provider === "apple" ? appleClaimAudiences(env) : googleClaimAudiences(env);
  if (audience.length === 0) return undefined;
  const issuer = provider === "apple" ? APPLE_ISSUER : GOOGLE_ISSUERS;
  const keySet =
    provider === "apple"
      ? (opts?.jwks?.apple ?? getAppleJwks())
      : (opts?.jwks?.google ?? getGoogleJwks());

  const { payload } = await jwtVerify(token, keySet, { issuer, audience });
  if (typeof payload.sub !== "string" || !payload.sub) return undefined;
  if (!nonceMatches(payload.nonce, nonce)) return undefined;

  const row = db
    .prepare('SELECT userId FROM "account" WHERE providerId = ? AND accountId = ? LIMIT 1')
    .get(provider, payload.sub) as { userId: string } | undefined;
  return row?.userId;
}
