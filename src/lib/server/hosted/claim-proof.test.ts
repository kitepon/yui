import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { exportJWK, generateKeyPair, createLocalJWKSet, SignJWT } from "jose";
import { verifySocialClaimUserId } from "./claim-proof.ts";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE "account" (id TEXT PRIMARY KEY, userId TEXT NOT NULL, providerId TEXT NOT NULL, accountId TEXT NOT NULL);`);
  db.prepare('INSERT INTO "account" (id, userId, providerId, accountId) VALUES (?, ?, ?, ?)').run(
    "acc-g",
    "legacy-user-g",
    "google",
    "google-sub-123",
  );
  db.prepare('INSERT INTO "account" (id, userId, providerId, accountId) VALUES (?, ?, ?, ?)').run(
    "acc-a",
    "legacy-user-a",
    "apple",
    "apple-sub-456",
  );
  return db;
}

test("Google claim verifies yui-hosted audience, nonce, and maps sub to legacy user", async () => {
  const db = makeDb();
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "k1";
  const jwks = createLocalJWKSet({ keys: [jwk] });

  const token = await new SignJWT({ nonce: "raw-nonce-1" })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer("https://accounts.google.com")
    .setAudience("yui-hosted-web-client.apps.googleusercontent.com")
    .setSubject("google-sub-123")
    .setExpirationTime("5m")
    .sign(privateKey);

  const env = { YUI_HOSTED_GOOGLE_CLAIM_AUDIENCES: "yui-hosted-web-client.apps.googleusercontent.com,yui-hosted-ios-client.apps.googleusercontent.com" };
  assert.equal(await verifySocialClaimUserId(db, "google", token, "raw-nonce-1", { env, jwks: { google: jwks } }), "legacy-user-g");
  assert.equal(await verifySocialClaimUserId(db, "google", token, "wrong-nonce", { env, jwks: { google: jwks } }), undefined);
  assert.equal(await verifySocialClaimUserId(db, "google", token, undefined, { env, jwks: { google: jwks } }), undefined);
});

test("Apple claim accepts SHA-256 hashed nonce in token and rejects wrong audience", async () => {
  const db = makeDb();
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "a1";
  const jwks = createLocalJWKSet({ keys: [jwk] });

  const rawNonce = "apple-raw-nonce";
  const hashedNonce = createHash("sha256").update(rawNonce, "utf8").digest("hex");
  const token = await new SignJWT({ nonce: hashedNonce })
    .setProtectedHeader({ alg: "RS256", kid: "a1" })
    .setIssuer("https://appleid.apple.com")
    .setAudience("dev.kitepon.yuihome")
    .setSubject("apple-sub-456")
    .setExpirationTime("5m")
    .sign(privateKey);

  assert.equal(await verifySocialClaimUserId(db, "apple", token, rawNonce, { env: {}, jwks: { apple: jwks } }), "legacy-user-a");
  assert.equal(await verifySocialClaimUserId(db, "apple", token, "other-nonce", { env: {}, jwks: { apple: jwks } }), undefined);
  await assert.rejects(
    verifySocialClaimUserId(db, "apple", token, rawNonce, { env: { APPLE_APP_ID: "other.bundle" }, jwks: { apple: jwks } }),
  );
});
