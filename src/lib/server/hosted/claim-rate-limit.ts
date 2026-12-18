import { createHmac, randomBytes } from "node:crypto";

export const CLAIM_PASSWORD_WINDOW_MS = 15 * 60 * 1000;
export const CLAIM_PASSWORD_MAX_FAILURES = 5;
const MAX_ENTRY_BUCKETS = 4096;
// shortcut: unknown addresses share fixed keyed slots; saturating all of them takes ~5 x 65536 attempts in 15 min. Upgrade if claim traffic ever nears that.
const UNKNOWN_SLOTS = 1 << 16;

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
  // Addresses with no legacy account are counted like real ones (same 429 sequence, no enumeration) in fixed
  // slots keyed by a per-process secret, so they never take room from real accounts and memory stays bounded (SEC-246).
  private readonly unknownSlots: number;
  private readonly unknownTimes: Float64Array;
  private readonly unknownKey = randomBytes(32);

  constructor(
    maxFailures = CLAIM_PASSWORD_MAX_FAILURES,
    windowMs = CLAIM_PASSWORD_WINDOW_MS,
    maxEntryBuckets = MAX_ENTRY_BUCKETS,
    unknownSlots = UNKNOWN_SLOTS,
  ) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.maxEntryBuckets = maxEntryBuckets;
    this.unknownSlots = unknownSlots;
    this.unknownTimes = new Float64Array(unknownSlots * maxFailures);
  }

  private unknownSlot(normEmail: string): number {
    return createHmac("sha256", this.unknownKey).update(normEmail).digest().readUInt32BE(0) % this.unknownSlots;
  }

  /** Live timestamps of one unknown-address slot, oldest first. */
  private unknownLive(slot: number, now: number): number[] {
    const cutoff = now - this.windowMs;
    const base = slot * this.maxFailures;
    const live: number[] = [];
    for (let i = 0; i < this.maxFailures; i++) {
      const ts = this.unknownTimes[base + i];
      if (ts > cutoff) live.push(ts);
    }
    return live.sort((a, b) => a - b);
  }

  /** Overwrite the oldest (expired or empty) cell; only called when the slot has room. */
  private unknownPush(slot: number, now: number): void {
    const base = slot * this.maxFailures;
    let idx = base;
    for (let i = base + 1; i < base + this.maxFailures; i++) {
      if (this.unknownTimes[i] < this.unknownTimes[idx]) idx = i;
    }
    this.unknownTimes[idx] = now;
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
    const slot = !knownAccount && normEmail ? this.unknownSlot(normEmail) : -1;
    const entryKey = entryId ? `entry:${entryId}` : "";

    let retryAfterMs = 0;
    const acctList = acctKey ? this.prune(this.accountBuckets, acctKey, now) : [];
    if (acctKey && acctList.length >= this.maxFailures) {
      retryAfterMs = Math.max(retryAfterMs, acctList[0] + this.windowMs - now);
    }
    const slotList = slot >= 0 ? this.unknownLive(slot, now) : [];
    if (slot >= 0 && slotList.length >= this.maxFailures) {
      retryAfterMs = Math.max(retryAfterMs, slotList[0] + this.windowMs - now);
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
    if (slot >= 0) this.unknownPush(slot, now);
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
    this.unknownTimes.fill(0);
  }
}

export const claimPasswordRateLimiter = new ClaimPasswordRateLimiter();
