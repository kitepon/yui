export const CLAIM_PASSWORD_WINDOW_MS = 15 * 60 * 1000;
export const CLAIM_PASSWORD_MAX_FAILURES = 5;
const MAX_BUCKETS = 4096;

export type ClaimRateCheck =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/**
 * Sliding-window failure counter for legacy email+password claims (SEC-237).
 * Counts per target email AND per caller entry before password verification,
 * and self-exits automatically once timestamps age past `windowMs` (never a permanent lockout).
 */
export class ClaimPasswordRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxFailures: number;
  private readonly windowMs: number;

  constructor(maxFailures = CLAIM_PASSWORD_MAX_FAILURES, windowMs = CLAIM_PASSWORD_WINDOW_MS) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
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

  check(email: string, entryId: string, now = Date.now()): ClaimRateCheck {
    let retryAfterMs = 0;
    for (const key of this.keys(email, entryId)) {
      const kept = this.prune(key, now);
      if (kept.length >= this.maxFailures) {
        const waitMs = kept[0] + this.windowMs - now;
        if (waitMs > retryAfterMs) retryAfterMs = waitMs;
      }
    }
    if (retryAfterMs > 0) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    return { allowed: true };
  }

  recordFailure(email: string, entryId: string, now = Date.now()): void {
    for (const key of this.keys(email, entryId)) {
      const kept = this.prune(key, now);
      kept.push(now);
      if (!this.buckets.has(key) && this.buckets.size >= MAX_BUCKETS) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) this.buckets.delete(oldestKey);
      }
      this.buckets.set(key, kept);
    }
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
