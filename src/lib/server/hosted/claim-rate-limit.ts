export const CLAIM_PASSWORD_WINDOW_MS = 15 * 60 * 1000;
export const CLAIM_PASSWORD_MAX_FAILURES = 5;
const MAX_BUCKETS = 4096;

export type ClaimRateCheck =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/**
 * Sliding-window attempt limiter for legacy email+password claims (SEC-237).
 * - Counts per normalized target email AND per caller entry synchronously BEFORE password verification
 *   (no TOCTOU race under concurrent requests).
 * - Never evicts an active-window bucket; sweeps expired buckets only and refuses unseen buckets when full
 *   with automatic time-window self-exit (never a permanent lockout).
 */
export class ClaimPasswordRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;

  constructor(
    maxFailures = CLAIM_PASSWORD_MAX_FAILURES,
    windowMs = CLAIM_PASSWORD_WINDOW_MS,
    maxBuckets = MAX_BUCKETS,
  ) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.maxBuckets = maxBuckets;
  }

  private keys(email: string, entryId: string): string[] {
    const out: string[] = [];
    const normEmail = email.trim().toLowerCase();
    if (normEmail) out.push(`acct:${normEmail}`);
    if (entryId) out.push(`entry:${entryId}`);
    return out;
  }

  private prune(key: string, now: number): number[] {
    const list = this.buckets.get(key);
    if (!list) return [];
    const cutoff = now - this.windowMs;
    const kept = list.filter((ts) => ts > cutoff);
    if (kept.length === 0) this.buckets.delete(key);
    else if (kept.length !== list.length) this.buckets.set(key, kept);
    return kept;
  }

  private sweepExpired(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [key, list] of this.buckets) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) this.buckets.delete(key);
      else if (kept.length !== list.length) this.buckets.set(key, kept);
    }
  }

  private earliestExpiryMs(now: number): number {
    let earliest = this.windowMs;
    for (const list of this.buckets.values()) {
      if (list.length > 0) {
        const waitMs = list[0] + this.windowMs - now;
        if (waitMs > 0 && waitMs < earliest) earliest = waitMs;
      }
    }
    return earliest;
  }

  /**
   * Atomically check AND reserve one attempt before awaiting password verification.
   * Call `clear(email, entryId)` only if password verification succeeds.
   */
  consume(email: string, entryId: string, now = Date.now()): ClaimRateCheck {
    const targetKeys = this.keys(email, entryId);
    let retryAfterMs = 0;
    const current = new Map<string, number[]>();
    for (const key of targetKeys) {
      const kept = this.prune(key, now);
      current.set(key, kept);
      if (kept.length >= this.maxFailures) {
        const waitMs = kept[0] + this.windowMs - now;
        if (waitMs > retryAfterMs) retryAfterMs = waitMs;
      }
    }
    if (retryAfterMs > 0) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }

    const newKeys = targetKeys.filter((k) => !this.buckets.has(k));
    if (newKeys.length > 0 && this.buckets.size + newKeys.length > this.maxBuckets) {
      this.sweepExpired(now);
      if (this.buckets.size + newKeys.length > this.maxBuckets) {
        // Never evict active-window buckets; refuse unseen buckets until an active bucket ages out.
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(this.earliestExpiryMs(now) / 1000)),
        };
      }
    }

    for (const key of targetKeys) {
      const kept = current.get(key) ?? [];
      kept.push(now);
      this.buckets.set(key, kept);
    }
    return { allowed: true };
  }

  clear(email: string, entryId: string): void {
    for (const key of this.keys(email, entryId)) {
      this.buckets.delete(key);
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const claimPasswordRateLimiter = new ClaimPasswordRateLimiter();
