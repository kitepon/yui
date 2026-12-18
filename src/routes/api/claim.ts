import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { revokeAppleLogin } from "@/lib/server/apple-login";
import { MAX_API_BODY_BYTES, decodeJsonBytes } from "@/lib/server/body-limit";
import { ClaimError, claimLegacyHome } from "@/lib/server/hosted/claim";
import { verifySocialClaimUserId } from "@/lib/server/hosted/claim-proof";
import { claimPasswordRateLimiter } from "@/lib/server/hosted/claim-rate-limit";
import { claimUntilIso, claimWindowOpen, hostedEnabled } from "@/lib/server/hosted/config";
import { resolveHostedAuth } from "@/lib/server/hosted/library";
import { getSqlite } from "@/lib/server/sqlite";

function isJoseValidationError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  return typeof code === "string" && (
    code.startsWith("ERR_JWT_") ||
    code.startsWith("ERR_JWS_") ||
    code === "ERR_JWKS_NO_MATCHING_KEY"
  );
}

function hasLegacyCredentialEmail(email: string): boolean {
  const norm = email.trim().toLowerCase();
  if (!norm) return false;
  return Boolean(
    getSqlite()
      .prepare(
        'SELECT 1 FROM "user" u JOIN account a ON a.userId = u.id WHERE LOWER(TRIM(u.email)) = ? AND (a.providerId = \'credential\' OR a.password IS NOT NULL) LIMIT 1',
      )
      .get(norm),
  );
}

/** The old login, once: Apple or Google identity token (verified with JWKS + nonce), or e-mail + password via Better Auth. */
async function legacyUserId(proof: Record<string, unknown>) {
  const db = getSqlite();
  if (proof.method === "apple" || proof.method === "google") {
    const idToken = typeof proof.idToken === "string" ? proof.idToken : "";
    const nonce = typeof proof.nonce === "string" ? proof.nonce : undefined;
    try {
      return await verifySocialClaimUserId(db, proof.method, idToken, nonce);
    } catch (err) {
      if (isJoseValidationError(err)) return undefined;
      throw err; // upstream JWKS / network failure -> 503 claim_verifier_unavailable
    }
  }
  if (proof.method === "password") {
    const before = new Set((db.prepare('SELECT id FROM "user"').all() as { id: string }[]).map((r) => r.id));
    try {
      const res = await auth.api.signInEmail({ body: { email: String(proof.email ?? ""), password: String(proof.password ?? "") } });
      const id = res?.user?.id;
      if (id && !before.has(id)) {
        db.prepare('DELETE FROM "user" WHERE id = ?').run(id);
        return undefined;
      }
      return id;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export const Route = createFileRoute("/api/claim")({
  server: {
    handlers: {
      GET: async () => {
        if (!hostedEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
        return Response.json({ open: claimWindowOpen(), until: claimUntilIso() });
      },
      POST: async ({ request }) => {
        if (!hostedEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
        if (!claimWindowOpen()) return Response.json({ error: "claim_window_closed" }, { status: 404 });
        const authRes = await resolveHostedAuth(request, MAX_API_BODY_BYTES);
        if (!authRes.ok) return authRes.response;
        let proof: Record<string, unknown>;
        try {
          proof = decodeJsonBytes<Record<string, unknown>>(authRes.body);
        } catch {
          proof = {};
        }
        const isPassword = proof.method === "password";
        const email = isPassword ? String(proof.email ?? "") : "";
        let knownAccount = false;
        if (isPassword) {
          knownAccount = hasLegacyCredentialEmail(email);
          const gate = claimPasswordRateLimiter.consume(email, authRes.owner.id, { knownAccount });
          if (!gate.allowed) {
            return Response.json(
              {
                error: "too_many_attempts",
                retryAfterSeconds: gate.retryAfterSeconds,
                message: "試行回数が多すぎます。しばらく待ってからもう一度お試しください。",
              },
              { status: 429, headers: { "Retry-After": String(gate.retryAfterSeconds) } },
            );
          }
          if (!knownAccount) {
            return Response.json({ error: "claim_proof_invalid" }, { status: 403 });
          }
        }
        let legacy: string | undefined;
        try {
          legacy = await legacyUserId(proof);
        } catch {
          return Response.json({ error: "claim_verifier_unavailable" }, { status: 503 });
        }
        if (!legacy) {
          return Response.json({ error: "claim_proof_invalid" }, { status: 403 });
        }
        if (isPassword) claimPasswordRateLimiter.clear(email, authRes.owner.id);
        try {
          await revokeAppleLogin(legacy);
          claimLegacyHome(getSqlite(), authRes.owner.id, legacy);
          return Response.json({ ok: true });
        } catch (err) {
          if (err instanceof ClaimError) return Response.json({ error: err.message }, { status: err.status });
          throw err;
        }
      },
    },
  },
});
