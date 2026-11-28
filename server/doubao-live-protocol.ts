import { gunzipSync } from "node:zlib";

const MAX_PAYLOAD = 512 * 1024;
const uint = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };

/** Doubao Realtime binary protocol v1: event-bearing JSON or raw audio, without compression. */
export function doubaoFrame(event: number, payload: Record<string, unknown> | Buffer, sessionId = ""): Buffer {
  const audio = Buffer.isBuffer(payload), body = audio ? payload : Buffer.from(JSON.stringify(payload));
  const session = Buffer.from(sessionId);
  return Buffer.concat([Buffer.from([0x11, audio ? 0x24 : 0x14, audio ? 0 : 0x10, 0]), uint(event),
    ...(event >= 100 ? [uint(session.length), session] : []), uint(body.length), body]);
}

export function parseDoubaoFrame(bytes: Buffer): { event: number; sessionId: string; payload: Buffer; json: boolean } {
  if (bytes.length < 12 || bytes.length > MAX_PAYLOAD || bytes[0]! >> 4 !== 1) throw new Error("invalid realtime frame");
  let offset = (bytes[0]! & 15) * 4;
  const kind = bytes[1]! >> 4, flags = bytes[1]! & 15;
  const read = () => { if (offset + 4 > bytes.length) throw new Error("truncated realtime frame"); const value = bytes.readUInt32BE(offset); offset += 4; return value; };
  const field = () => { const size = read(); if (offset + size > bytes.length) throw new Error("truncated realtime field"); const value = bytes.subarray(offset, offset + size); offset += size; return value; };
  if (offset < 4 || kind === 15) throw new Error("realtime service error");
  if (flags & 3) read();
  if (!(flags & 4)) throw new Error("missing realtime event");
  const event = read();
  let sessionId = "";
  if (event >= 100) sessionId = field().toString("utf8");
  else {
    if (offset + 4 > bytes.length) throw new Error("truncated realtime frame");
    if (bytes.readUInt32BE(offset) + offset + 4 !== bytes.length) field();
  }
  let payload = field();
  if (offset !== bytes.length || ![0, 1].includes(bytes[2]! & 15) || ![0, 1].includes(bytes[2]! >> 4)) throw new Error("unsupported realtime encoding");
  if ((bytes[2]! & 15) === 1) payload = gunzipSync(payload, { maxOutputLength: MAX_PAYLOAD });
  return { event, sessionId, payload, json: bytes[2]! >> 4 === 1 };
}
