export const CLAIM_PASSWORD_WINDOW_MS = 15 * 60 * 1000;
export const CLAIM_PASSWORD_MAX_FAILURES = 5;
const MAX_ENTRY_BUCKETS = 4096;

export type ClaimRateCheck =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export type ClaimConsumeOptions = {
  /** True only when the normalized email matches an existing legacy credential account (SEC-246). */
  knownAccount?: boolean;
  now?: number;
};

/**
 * Sliding-window attempt limiter for legacy email+password claims (SEC-237 / SEC-246).
 * - Counts per normalized target email AND per caller entry synchronously BEFORE password verification
 *   (no TOCTOU race under concurrent requests).
 * - `accountBuckets` tracks ONLY real legacy credential accounts (finite set) and NEVER evicts active blocks.
 * - `entryBuckets` is separated so made-up addresses from fresh entries can never exhaust or block
 *   real legacy accounts (SEC-246).
 * - Automatic time-window self-exit once timestamps age past `windowMs` (never a permanent lockout).
 */
export class ClaimPasswordRateLimiter {
  private readonly accountBuckets = new Map<string, number[]>();
  private readonly entryBuckets = new Map<string, number[]>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly maxEntryBuckets: number;

  constructor(
    maxFailures = CLAIM_PASSWORD_MAX_FAILURES,
    windowMs = CLAIM_PASSWORD_WINDOW_MS,
    maxEntryBuckets = MAX_ENTRY_BUCKETS,
  ) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.maxEntryBuckets = maxEntryBuckets;
  }

  private prune(map: Map<string, number[]>, key: string, now: number): number[] {
    const list = map.get(key);
    if (!list) return [];
    const cutoff = now - this.windowMs;
    const kept = list.filter((ts) => ts > cutoff);
    if (kept.length === 0) map.delete(key);
    else if (kept.length !== list.length) map.set(key, kept);
    return kept;
  }

  private sweepExpired(map: Map<string, number[]>, now: number): void {
    const cutoff = now - this.windowMs;
    for (const [key, list] of map) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) map.delete(key);
      else if (kept.length !== list.length) map.set(key, kept);
    }
  }

  /**
   * Atomically check AND reserve one attempt before awaiting password verification.
   * Call `clear(email, entryId)` only if password verification succeeds.
   */
  consume(email: string, entryId: string, opts: ClaimConsumeOptions | number = {}): ClaimRateCheck {
    const now = typeof opts === "number" ? opts : (opts.now ?? Date.now());
    const knownAccount = typeof opts === "number" ? true : (opts.knownAccount ?? true);
    const normEmail = email.trim().toLowerCase();
    const acctKey = knownAccount && normEmail ? `acct:${normEmail}` : "";
    const entryKey = entryId ? `entry:${entryId}` : "";

    let retryAfterMs = 0;
    const acctList = acctKey ? this.prune(this.accountBuckets, acctKey, now) : [];
    if (acctKey && acctList.length >= this.maxFailures) {
      retryAfterMs = Math.max(retryAfterMs, acctList[0] + this.windowMs - now);
    }
    const entryList = entryKey ? this.prune(this.entryBuckets, entryKey, now) : [];
    if (entryKey && entryList.length >= this.maxFailures) {
      retryAfterMs = Math.max(retryAfterMs, entryList[0] + this.windowMs - now);
    }
    if (retryAfterMs > 0) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }

    if (acctKey) {
      acctList.push(now);
      this.accountBuckets.set(acctKey, acctList);
    }
    if (entryKey) {
      if (!this.entryBuckets.has(entryKey) && this.entryBuckets.size >= this.maxEntryBuckets) {
        this.sweepExpired(this.entryBuckets, now);
        if (this.entryBuckets.size >= this.maxEntryBuckets) {
          const oldest = this.entryBuckets.keys().next().value;
          if (oldest !== undefined) this.entryBuckets.delete(oldest);
        }
      }
      entryList.push(now);
      this.entryBuckets.set(entryKey, entryList);
    }
    return { allowed: true };
  }

  clear(email: string, entryId: string): void {
    const normEmail = email.trim().toLowerCase();
    if (normEmail) this.accountBuckets.delete(`acct:${normEmail}`);
    if (entryId) this.entryBuckets.delete(`entry:${entryId}`);
  }

  reset(): void {
    this.accountBuckets.clear();
    this.entryBuckets.clear();
  }
}

export const claimPasswordRateLimiter = new ClaimPasswordRateLimiter();
