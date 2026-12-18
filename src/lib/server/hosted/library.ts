import { getSqlite } from "../sqlite.ts";
import { handleEntryEvent, type EntryEvent } from "./entry-events.ts";
import { HOSTED_APP_ID, hostedOrigin } from "./config.ts";
import { SqliteKeyholeStore } from "./keyhole-store.ts";
import { touchHome } from "./paid.ts";

// The shared login/billing library is private and Yui's repository is public, so it is never imported statically:
// only a hosted build (YUI_HOSTED=1) loads it, through this one loader. The package is put in node_modules at the hosted image build.
type KeyholeRequest = { method: string; path: string; headers: Headers; body: Uint8Array };
interface Keyholes {
  verify(request: KeyholeRequest): Promise<{ entry: string; key: string; role: "parent" | "child" }>;
  handle(request: KeyholeRequest): Promise<Response>;
}

let keyholes: Promise<Keyholes> | undefined;

export function getKeyholes() {
  keyholes ??= (async () => {
    const specifier = process.env.YUI_LOGIN_BILLING_MODULE?.trim() || "@kitepon/login-billing/server";
    const lib = (await import(/* @vite-ignore */ specifier)) as {
      createKeyholes(config: Record<string, unknown>): Keyholes;
    };
    const db = getSqlite();
    return lib.createKeyholes({
      appId: HOSTED_APP_ID,
      origin: hostedOrigin(),
      store: new SqliteKeyholeStore(db),
      onEvent: (event: EntryEvent) => handleEntryEvent(db, event),
    });
  })();
  return keyholes;
}

/** The path and body exactly as the device signed them. */
export async function toKeyholeRequest(request: Request): Promise<KeyholeRequest> {
  const url = new URL(request.url);
  return {
    method: request.method,
    path: url.pathname + url.search,
    headers: request.headers,
    body: new Uint8Array(await request.clone().arrayBuffer()),
  };
}

export type HostedOwner = { id: string; role: "parent" | "child" };
export type HostedAuthResult =
  | { ok: true; owner: HostedOwner }
  | { ok: false; response: Response };

/**
 * Convert a KeyholeError into its exact HTTP response, preserving `time_off` + `now`
 * so native clients can re-sign once on clock skew instead of being signed out (F3).
 */
export function keyholeErrorResponse(err: unknown): Response | null {
  const e = err as { name?: string; code?: string; status?: number; now?: number };
  if (e?.name !== "KeyholeError") return null;
  const status = typeof e.status === "number" && e.status >= 400 && e.status < 600 ? e.status : 401;
  if (e.code === "time_off") {
    return Response.json({ error: "time_off", now: typeof e.now === "number" ? e.now : Date.now() }, { status: 401 });
  }
  return Response.json({ error: "unauthorized" }, { status });
}

/** Hosted: verify signed device-key request, preserving KeyholeError responses (incl. time_off + now). */
export async function resolveHostedAuth(request: Request): Promise<HostedAuthResult> {
  try {
    const who = await (await getKeyholes()).verify(await toKeyholeRequest(request));
    touchHome(getSqlite(), who.entry);
    return { ok: true, owner: { id: who.entry, role: who.role } };
  } catch (err) {
    const res = keyholeErrorResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

/** Hosted: the entry of a signed request, or null. Any key of an entry counts as that entry's owner. */
export async function resolveHostedOwner(request: Request): Promise<HostedOwner | null> {
  const auth = await resolveHostedAuth(request);
  return auth.ok ? auth.owner : null;
}
