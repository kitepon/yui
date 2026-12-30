import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The authentication module's caller socket for tests: wraps with base64 and keeps the backup objects in memory. */
export async function fakeAuthModule() {
  const sock = join(mkdtempSync(join(tmpdir(), "yui-auth-")), "s.sock");
  const store = new Map<string, string>();
  /** silent: closes the connection without an answer, as a module that is restarting does. */
  const state = { silent: false, vendor: fakeVendor() };
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const text = (s: string) => Buffer.from(s, "base64").toString();
  const answer = (r: Record<string, string>): unknown => {
    if (state.silent) return undefined;
    if (r.op === "vendor") return state.vendor.answer(r as unknown as VendorRequest);
    if (r.op === "wrap") return { outcome: "granted", data: b64([r.name, r.aad, r.data].join("|")) };
    if (r.op === "unwrap") {
      const [name, aad, data] = text(r.data).split("|");
      return name === r.name && aad === r.aad ? { outcome: "granted", data } : { outcome: "denied" };
    }
    if (r.method === "PUT") store.set(r.path, text(r.body));
    const body = store.get(r.path);
    return { outcome: "granted", status: body === undefined ? 404 : 200, body: b64(r.method === "GET" ? body ?? "" : "") };
  };
  const server = createServer((c) => {
    let buf = "";
    c.on("data", (d) => {
      buf += d;
      if (!buf.includes("\n")) return;
      const res = answer(JSON.parse(buf));
      c.end(res ? JSON.stringify(res) + "\n" : "");
    });
  });
  await new Promise<void>((r) => server.listen(sock, r));
  return { sock, store, state, close: () => server.close() };
}

type VendorRequest = { action: string; home: string; sealed?: string; args: Record<string, unknown> };
type Reply = { outcome: string; [k: string]: unknown };

/** Op "vendor" with the module's shapes (yui-vendor-keys.md, "Exact shapes"). A "seal" is readable here only so that a test can look inside. */
function fakeVendor() {
  const blob = (value: unknown) => "v1.k1." + Buffer.from(JSON.stringify(value)).toString("base64");
  const open = (sealed: unknown) => {
    try {
      return JSON.parse(Buffer.from(String(sealed).split(".")[2]!, "base64").toString()) as Record<string, string>;
    } catch {
      return undefined;
    }
  };
  const vendor = {
    calls: [] as VendorRequest[],
    open,
    /** A test's own answer to one request; undefined = the default, null = the connection closes after the request was read. */
    override: undefined as undefined | ((r: VendorRequest) => Reply | null | undefined),
    answer(r: VendorRequest): Reply | undefined {
      vendor.calls.push(r);
      const own = vendor.override?.(r);
      if (own !== undefined) return own ?? undefined;
      if (r.action === "seal") {
        const { kind, base, deviceId, ...fields } = r.args;
        const kept = base === undefined ? {} : open(base);
        if (!kept) return { outcome: "error", code: "bad_blob" };
        return { outcome: "granted", result: { sealed: blob({ ...kept, home: r.home, kind, ...(deviceId ? { deviceId } : {}), ...fields }) } };
      }
      if (r.action === "batch") return { outcome: "granted", result: (r.args.reads as unknown[]).map(() => ({ ok: true, data: {} })) };
      return { outcome: "granted" };
    },
  };
  return vendor;
}
