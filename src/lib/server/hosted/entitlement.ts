import { getSqlite } from "../sqlite.ts";
import { hostedEnabled } from "./config.ts";
import { homePaid } from "./paid.ts";

export type Entitlement = {
  writable: boolean;
  provider: null;
  status: "active" | "none" | "read_only";
  plan: null;
  message: string;
  trialEndsAt: null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: false;
};

/**
 * The one gate for a write, an Alexa call and a runner tick.
 * Hosted: the home's paid date (never a store). Self-hosted: always free (returns null).
 */
export async function gateEntitlement(owner: string): Promise<Entitlement | null> {
  if (!hostedEnabled()) return null;
  const { paid, paidUntil } = homePaid(getSqlite(), owner);
  return {
    writable: paid,
    provider: null,
    status: paid ? "active" : paidUntil === null ? "none" : "read_only",
    plan: null,
    message: paid ? "" : "現在は閲覧のみです。アプリで購読を始めてください。",
    trialEndsAt: null,
    currentPeriodEnd: paidUntil === null ? null : new Date(paidUntil).toISOString(),
    cancelAtPeriodEnd: false,
  };
}
