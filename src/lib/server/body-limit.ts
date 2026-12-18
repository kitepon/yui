export const MAX_HOME_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_API_BODY_BYTES = 64 * 1024;

export class BodyTooLargeError extends Error {
  readonly status = 413;
  constructor(maxBytes: number) {
    super(`Request body exceeds ${maxBytes} bytes`);
    this.name = "BodyTooLargeError";
  }
}

export function payloadTooLargeResponse() {
  return Response.json({ error: "payload_too_large" }, { status: 413 });
}

/**
 * Read a Request body up to `maxBytes`, aborting the stream immediately if exceeded
 * so oversized payloads are never buffered into memory or passed to signature verification (SEC-236).
 */
export async function readBoundedBytes(request: Request, maxBytes: number): Promise<Uint8Array> {
  const lenHeader = request.headers.get("content-length");
  if (lenHeader !== null) {
    const parsed = Number(lenHeader);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      await request.body?.cancel().catch(() => {});
      throw new BodyTooLargeError(maxBytes);
    }
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new BodyTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

const decoder = new TextDecoder();

export async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  return decoder.decode(await readBoundedBytes(request, maxBytes));
}

export function decodeJsonBytes<T = Record<string, unknown>>(bytes: Uint8Array): T {
  if (bytes.byteLength === 0) return {} as T;
  return JSON.parse(decoder.decode(bytes)) as T;
}

export async function readBoundedJson<T = Record<string, unknown>>(request: Request, maxBytes: number): Promise<T> {
  return decodeJsonBytes<T>(await readBoundedBytes(request, maxBytes));
}
