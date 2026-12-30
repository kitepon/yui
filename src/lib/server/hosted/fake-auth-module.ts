import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The authentication module's caller socket for tests: wraps with base64 and keeps the backup objects in memory. */
export async function fakeAuthModule() {
  const sock = join(mkdtempSync(join(tmpdir(), "yui-auth-")), "s.sock");
  const store = new Map<string, string>();
  /** silent: closes the connection without an answer, as a module that is restarting does. */
  const state = { silent: false };
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const text = (s: string) => Buffer.from(s, "base64").toString();
  const answer = (r: Record<string, string>) => {
    if (state.silent) return undefined;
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
