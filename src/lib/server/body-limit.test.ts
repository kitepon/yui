import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BodyTooLargeError,
  MAX_API_BODY_BYTES,
  MAX_HOME_BODY_BYTES,
  decodeJsonBytes,
  payloadTooLargeResponse,
  readBoundedBytes,
  readBoundedJson,
} from "./body-limit.ts";

function chunkedStream(chunkSize: number, totalChunks: number) {
  let produced = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (produced >= totalChunks) {
        controller.close();
        return;
      }
      produced += 1;
      controller.enqueue(new Uint8Array(chunkSize).fill(0x61));
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    stream,
    get produced() {
      return produced;
    },
    get cancelled() {
      return cancelled;
    },
  };
}

test("SEC-236 normal: signed POST /api/home push at exact limit reads and decodes cleanly", async () => {
  const prefix = '{"op":"push","pad":"';
  const suffix = '"}';
  const padLen = MAX_HOME_BODY_BYTES - prefix.length - suffix.length;
  const payload = prefix + "x".repeat(padLen) + suffix;
  assert.equal(Buffer.byteLength(payload, "utf8"), MAX_HOME_BODY_BYTES);

  const req = new Request("https://yuihome.example/api/home", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "login-billing-key": "v1 k=test t=1 n=1 s=1",
    },
    body: payload,
  });
  const bytes = await readBoundedBytes(req, MAX_HOME_BODY_BYTES);
  assert.equal(bytes.byteLength, MAX_HOME_BODY_BYTES);
  const parsed = decodeJsonBytes<{ op: string; pad: string }>(bytes);
  assert.equal(parsed.op, "push");
  assert.equal(parsed.pad.length, padLen);
});

test("SEC-236 boundary: 1 byte over MAX_HOME_BODY_BYTES aborts stream without buffering full body (keyless & keyed)", async () => {
  for (const keyed of [false, true]) {
    // 64 KiB chunks x 100 = 6.4 MiB stream, no Content-Length header; must abort right after 2 MiB + 1 chunk
    const src = chunkedStream(64 * 1024, 100);
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (keyed) headers["login-billing-key"] = "v1 k=test t=1 n=1 s=1";
    const req = new Request("https://yuihome.example/api/home", {
      method: "POST",
      headers,
      body: src.stream,
      // @ts-expect-error Node fetch RequestInit supports duplex
      duplex: "half",
    });

    await assert.rejects(readBoundedBytes(req, MAX_HOME_BODY_BYTES), (err: unknown) => {
      assert.ok(err instanceof BodyTooLargeError);
      assert.equal(err.status, 413);
      return true;
    });
    assert.equal(src.cancelled, true);
    assert.ok(src.produced <= 35, `expected early abort around 33 chunks, got ${src.produced}`);
  }
});

test("SEC-236 boundary: /api/alexa/smart-home 1 byte over MAX_API_BODY_BYTES rejects with 413 without full read", async () => {
  const src = chunkedStream(16 * 1024, 50); // 800 KiB stream > 64 KiB limit
  const req = new Request("https://yuihome.example/api/alexa/smart-home", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: src.stream,
    // @ts-expect-error Node fetch RequestInit supports duplex
    duplex: "half",
  });

  await assert.rejects(readBoundedJson(req, MAX_API_BODY_BYTES), (err: unknown) => {
    assert.ok(err instanceof BodyTooLargeError);
    assert.equal(err.status, 413);
    return true;
  });
  assert.equal(src.cancelled, true);
  assert.ok(src.produced <= 7, `expected early abort around 5 chunks, got ${src.produced}`);
  assert.equal(payloadTooLargeResponse().status, 413);
});

test("SEC-236 boundary: Content-Length exceeding limit rejects before reading any chunk", async () => {
  const src = chunkedStream(1024, 100);
  const req = new Request("https://yuihome.example/api/claim", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": String(MAX_API_BODY_BYTES + 1),
    },
    body: src.stream,
    // @ts-expect-error Node fetch RequestInit supports duplex
    duplex: "half",
  });

  await assert.rejects(readBoundedBytes(req, MAX_API_BODY_BYTES), BodyTooLargeError);
  assert.equal(src.produced, 0);
});
