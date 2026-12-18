import assert from "node:assert/strict";
import { test } from "node:test";
import { CLAIM_PASSWORD_MAX_FAILURES, CLAIM_PASSWORD_WINDOW_MS, ClaimPasswordRateLimiter } from "./claim-rate-limit.ts";

test("SEC-237 normal: first valid password attempt is allowed and clears buckets", () => {
  const limiter = new ClaimPasswordRateLimiter();
  const t0 = 1_700_000_000_000;
  assert.deepEqual(limiter.consume("User@Example.com", "entry-1", t0), { allowed: true });
  limiter.clear("User@Example.com", "entry-1");
  assert.deepEqual(limiter.consume("user@example.com", "entry-1", t0 + 1000), { allowed: true });
});

test("SEC-237 boundary: limit wrong tries block both target account (even fresh entries) and entry inside window, then self-exit after window", () => {
  const limiter = new ClaimPasswordRateLimiter(CLAIM_PASSWORD_MAX_FAILURES, CLAIM_PASSWORD_WINDOW_MS);
  const t0 = 1_700_000_000_000;

  // 5 wrong attempts from 5 distinct free device keys against the same legacy email
  for (let i = 0; i < CLAIM_PASSWORD_MAX_FAILURES; i++) {
    const t = t0 + i * 1000;
    assert.deepEqual(limiter.consume("victim@example.com", `attacker-entry-${i}`, t), { allowed: true });
  }

  // Attempt 6 (limit + 1) inside window is refused BEFORE password verification, even from a brand-new entry
  const blocked = limiter.consume("VICTIM@example.com", "attacker-entry-fresh", t0 + 10_000);
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) {
    assert.ok(blocked.retryAfterSeconds > 0);
  }

  // Per-entry limit: a single entry failing 5 different emails is also blocked on attempt 6
  for (let i = 0; i < CLAIM_PASSWORD_MAX_FAILURES; i++) {
    assert.deepEqual(limiter.consume(`other-${i}@example.com`, "entry-sprayer", t0 + i * 1000), { allowed: true });
  }
  assert.equal(limiter.consume("another@example.com", "entry-sprayer", t0 + 10_000).allowed, false);

  // Automatic self-exit once the sliding window elapses (no permanent lockout)
  const afterWindow = t0 + CLAIM_PASSWORD_WINDOW_MS + CLAIM_PASSWORD_MAX_FAILURES * 1000 + 1;
  assert.deepEqual(limiter.consume("victim@example.com", "attacker-entry-fresh", afterWindow), { allowed: true });
  assert.deepEqual(limiter.consume("another@example.com", "entry-sprayer", afterWindow), { allowed: true });
});

test("SEC-237 concurrency boundary: 20 concurrent wrong proofs for 1 account from 20 entries let at most 5 reach signInEmail", async () => {
  const limiter = new ClaimPasswordRateLimiter(CLAIM_PASSWORD_MAX_FAILURES, CLAIM_PASSWORD_WINDOW_MS);
  const t0 = 1_700_000_000_000;
  let reachedSignIn = 0;

  const attempt = async (entryId: string) => {
    const gate = limiter.consume("target@example.com", entryId, t0);
    if (!gate.allowed) return 429;
    reachedSignIn += 1;
    // Simulate async password verification delay (would allow TOCTOU if counted after await)
    await new Promise((resolve) => setTimeout(resolve, 10));
    return 403;
  };

  const statuses = await Promise.all(Array.from({ length: 20 }, (_, i) => attempt(`entry-${i}`)));
  assert.equal(reachedSignIn, 5);
  assert.equal(statuses.filter((s) => s === 403).length, 5);
  assert.equal(statuses.filter((s) => s === 429).length, 15);
});

test("SEC-237 eviction boundary: active count of 5 for account A + 5,000 failures for other addresses keeps account A at 429, then self-exits after window", () => {
  const limiter = new ClaimPasswordRateLimiter(CLAIM_PASSWORD_MAX_FAILURES, CLAIM_PASSWORD_WINDOW_MS);
  const t0 = 1_700_000_000_000;

  // Reach active block (5 failures) for account A
  for (let i = 0; i < CLAIM_PASSWORD_MAX_FAILURES; i++) {
    assert.deepEqual(limiter.consume("account-a@example.com", `entry-a-${i}`, t0 + i), { allowed: true });
  }
  assert.equal(limiter.consume("account-a@example.com", "entry-a-check", t0 + 100).allowed, false);

  // Flood 5,000 distinct other addresses within the same active window
  for (let i = 0; i < 5_000; i++) {
    limiter.consume(`flood-${i}@example.com`, `entry-flood-${i}`, t0 + 200 + i);
  }

  // Account A MUST still be blocked (429) — its active bucket was never evicted
  const stillBlocked = limiter.consume("account-a@example.com", "entry-a-after-flood", t0 + 10_000);
  assert.equal(stillBlocked.allowed, false);

  // After the 15-minute window passes, expired buckets sweep and account A self-exits to allowed
  const afterWindow = t0 + CLAIM_PASSWORD_WINDOW_MS + 20_000;
  assert.deepEqual(limiter.consume("account-a@example.com", "entry-a-after-window", afterWindow), { allowed: true });
});
