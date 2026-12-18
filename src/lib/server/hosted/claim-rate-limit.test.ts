import assert from "node:assert/strict";
import { test } from "node:test";
import { CLAIM_PASSWORD_MAX_FAILURES, CLAIM_PASSWORD_WINDOW_MS, ClaimPasswordRateLimiter } from "./claim-rate-limit.ts";

test("SEC-237 normal: first valid password attempt is allowed and clears buckets", () => {
  const limiter = new ClaimPasswordRateLimiter();
  const t0 = 1_700_000_000_000;
  assert.deepEqual(limiter.check("User@Example.com", "entry-1", t0), { allowed: true });
  limiter.clear("User@Example.com", "entry-1");
  assert.deepEqual(limiter.check("user@example.com", "entry-1", t0 + 1000), { allowed: true });
});

test("SEC-237 boundary: limit wrong tries block both target account (even fresh entries) and entry inside window, then self-exit after window", () => {
  const limiter = new ClaimPasswordRateLimiter(CLAIM_PASSWORD_MAX_FAILURES, CLAIM_PASSWORD_WINDOW_MS);
  const t0 = 1_700_000_000_000;

  // 5 wrong attempts from 5 distinct free device keys against the same legacy email
  for (let i = 0; i < CLAIM_PASSWORD_MAX_FAILURES; i++) {
    const t = t0 + i * 1000;
    assert.deepEqual(limiter.check("victim@example.com", `attacker-entry-${i}`, t), { allowed: true });
    limiter.recordFailure("victim@example.com", `attacker-entry-${i}`, t);
  }

  // Attempt 6 (limit + 1) inside window is refused BEFORE password verification, even from a brand-new entry
  const blocked = limiter.check("VICTIM@example.com", "attacker-entry-fresh", t0 + 10_000);
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) {
    assert.ok(blocked.retryAfterSeconds > 0);
  }

  // Per-entry limit: a single entry failing 5 different emails is also blocked on attempt 6
  for (let i = 0; i < CLAIM_PASSWORD_MAX_FAILURES; i++) {
    limiter.recordFailure(`other-${i}@example.com`, "entry-sprayer", t0 + i * 1000);
  }
  assert.equal(limiter.check("another@example.com", "entry-sprayer", t0 + 10_000).allowed, false);

  // Automatic self-exit once the sliding window elapses (no permanent lockout)
  const afterWindow = t0 + CLAIM_PASSWORD_WINDOW_MS + CLAIM_PASSWORD_MAX_FAILURES * 1000 + 1;
  assert.deepEqual(limiter.check("victim@example.com", "attacker-entry-fresh", afterWindow), { allowed: true });
  assert.deepEqual(limiter.check("another@example.com", "entry-sprayer", afterWindow), { allowed: true });
});
