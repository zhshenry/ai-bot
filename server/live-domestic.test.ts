import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { WebSocket, WebSocketServer } from "ws";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DOUBAO_LIVE, QWEN_LIVE } from "../shared/domestic-live.ts";
import { doubaoFrame, parseDoubaoFrame } from "./doubao-live-protocol.ts";
import { DomesticLiveConnection, DomesticLiveMedia, qwenLiveSetup, type DomesticLiveInput } from "./live-domestic.ts";
import { createUpgrades } from "./routes/upgrades.ts";
import { PASS } from "./routes/table.ts";
import { json, readBody } from "./harness/http.ts";

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
const frame = (event: number, body: Record<string, unknown> | Buffer, session = "") => {
  const bytes = doubaoFrame(event, body, session); bytes[1] = Buffer.isBuffer(body) ? 0xb4 : 0x94; return bytes;
};
const input = (provider: "qwen" | "doubao"): DomesticLiveInput => ({ key: `${provider}-private-key`, instructions: "Assistant role; only delegate real work.", voice: provider === "qwen" ? QWEN_LIVE.voice : DOUBAO_LIVE.voice,
  endpoint: { provider, apiBase: provider === "qwen" ? QWEN_LIVE.url : DOUBAO_LIVE.url, model: provider === "qwen" ? QWEN_LIVE.model : DOUBAO_LIVE.model, ...(provider === "doubao" ? { appId: "test-app" } : {}) } });

async function vendor() {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  cleanups.push(() => new Promise<void>((resolve) => { for (const ws of server.clients) ws.terminate(); server.close(() => resolve()); }));
  const received: Buffer[] = [], headers: Record<string, unknown>[] = [];
  let peer: WebSocket | undefined;
  server.on("connection", (ws, req) => { peer = ws; headers.push(req.headers); ws.on("message", (data) => received.push(Buffer.from(data as Buffer))); });
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const connect = vi.fn((_url: string, auth: Record<string, string>) => new WebSocket(url, { headers: auth, followRedirects: false }));
  const emit = vi.fn(), ended = vi.fn();
  const start = async (provider: "qwen" | "doubao") => {
    const connection = new DomesticLiveConnection(input(provider), emit, ended, connect);
    cleanups.push(() => connection.close());
    await vi.waitFor(() => expect(received.length).toBeGreaterThan(0));
    return connection;
  };
  return { start, emit, ended, received, headers, connect, send: (data: Buffer | Record<string, unknown>) => peer!.send(Buffer.isBuffer(data) ? data : JSON.stringify(data)), peer: () => peer! };
}

describe("Doubao binary protocol", () => {
  it("matches the official StartConnection example", () => expect([...doubaoFrame(1, {})]).toEqual([17, 20, 16, 0, 0, 0, 0, 1, 0, 0, 0, 2, 123, 125]));
  it("preserves session IDs and raw PCM", () => {
    const bytes = Buffer.from([0, 0, 1, 0]);
    expect(parseDoubaoFrame(frame(352, bytes, "session"))).toEqual({ event: 352, sessionId: "session", payload: bytes, json: false });
  });
  it("reads gzip frames with a bounded decoded payload", () => {
    const raw = frame(150, {}, "session"), prefix = raw.subarray(0, raw.length - 6), compressed = gzipSync(Buffer.from("{}")), size = Buffer.alloc(4); size.writeUInt32BE(compressed.length);
    const packed = Buffer.concat([prefix, size, compressed]); packed[2] = 0x11;
    expect(parseDoubaoFrame(packed).payload.toString()).toBe("{}");
  });
  it.each([Buffer.alloc(3), Buffer.from([17, 0xf0, 0x10, 0, 0, 0, 0, 1, 0, 0, 0, 0]), Buffer.from([17, 0x94, 0x10, 0, 0, 0, 0, 150, 255, 255, 255, 255])])("rejects truncated or error frames without exposing vendor data", (bytes) => expect(() => parseDoubaoFrame(bytes)).toThrow());
});

describe("Qwen realtime native connection", () => {
  it("locks audio rates, instructions and delegation tool without unsupported tool_choice", () => {
    expect(qwenLiveSetup(input("qwen"))).toMatchObject({ type: "session.update", session: { input_audio_transcription: { model: "qwen3-asr-flash-realtime" }, audio: { input: { format: { type: "pcm", sample_rate: 16000 } }, output: { format: { type: "pcm", sample_rate: 24000 } } } } });
    expect(JSON.stringify(qwenLiveSetup(input("qwen")))).not.toContain("tool_choice");
  });
  it("keeps its key in server headers and translates audio, captions and interruption", async () => {
    const fake = await vendor(), connection = await fake.start("qwen");
    expect(fake.connect.mock.calls[0]![0]).toContain(`?model=${QWEN_LIVE.model}`);
    expect(fake.headers[0]!.authorization).toBe("Bearer qwen-private-key");
    fake.send({ type: "session.updated" }); await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "ready" }));
    connection.audio(Buffer.from([0, 0, 1, 0]));
    await vi.waitFor(() => expect(fake.received.length).toBe(2));
    expect(JSON.parse(fake.received[1]!.toString())).toEqual({ type: "input_audio_buffer.append", audio: "AAABAA==" });
    fake.send({ type: "conversation.item.input_audio_transcription.completed", transcript: "查一下天气", item_id: "turn-1" });
    fake.send({ type: "response.audio.delta", delta: "AAABAA==" }); fake.send({ type: "response.audio_transcript.delta", delta: "你好" }); fake.send({ type: "input_audio_buffer.speech_started" });
    await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "interrupt" }));
    expect(fake.emit).toHaveBeenCalledWith(Buffer.from([0, 0, 1, 0]));
    expect(fake.emit).toHaveBeenCalledWith({ type: "heard", text: "查一下天气", final: true, id: "turn-1" });
    expect(JSON.stringify(fake.emit.mock.calls)).not.toContain("private-key");
  });
  it("deduplicates tool calls and waits for response.done before requesting continuation", async () => {
    const fake = await vendor(), connection = await fake.start("qwen"); fake.send({ type: "session.updated" });
    await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "ready" }));
    fake.send({ type: "response.created" });
    const call = { type: "response.function_call_arguments.done", name: "delegate", call_id: "tool-1", arguments: '{"request":"untrusted"}' };
    fake.send(call); fake.send(call);
    await vi.waitFor(() => expect(fake.emit.mock.calls.filter(([event]) => event.type === "delegate")).toHaveLength(1));
    connection.message({ type: "reply", id: "tool-1", text: "The task is complete." });
    await vi.waitFor(() => expect(fake.received).toHaveLength(2));
    expect(JSON.parse(fake.received[1]!.toString())).toMatchObject({ type: "conversation.item.create", item: { type: "function_call_output", call_id: "tool-1", output: "The task is complete." } });
    fake.send({ type: "response.done" }); await vi.waitFor(() => expect(fake.received).toHaveLength(3));
    expect(JSON.parse(fake.received[2]!.toString())).toEqual({ type: "response.create" });
  });
  it("refuses unknown tool replies, sanitizes vendor errors and closes the connection", async () => {
    const fake = await vendor(), connection = await fake.start("qwen"); fake.send({ type: "session.updated" });
    await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "ready" }));
    connection.message({ type: "reply", id: "other", text: "fake" }); expect(fake.received).toHaveLength(1);
    fake.send({ type: "error", error: { message: "qwen-private-key" } });
    await vi.waitFor(() => expect(fake.ended).toHaveBeenCalledOnce());
    expect(fake.emit).toHaveBeenCalledWith({ type: "error", code: "domestic_live_failed" });
    expect(JSON.stringify(fake.emit.mock.calls)).not.toContain("private-key");
  });
});

describe("Doubao realtime native connection", () => {
  it("performs both handshakes with the app credential and requests PCM16 output", async () => {
    const fake = await vendor(); await fake.start("doubao");
    expect(fake.headers[0]).toMatchObject({ "x-api-app-id": "test-app", "x-api-access-key": "doubao-private-key", "x-api-resource-id": "volc.speech.dialog" });
    expect(parseDoubaoFrame(fake.received[0]!).event).toBe(1);
    fake.send(frame(50, {})); await vi.waitFor(() => expect(fake.received).toHaveLength(2));
    const session = parseDoubaoFrame(fake.received[1]!);
    expect(JSON.parse(session.payload.toString())).toMatchObject({ tts: { audio_config: { format: "pcm_s16le", sample_rate: 24000 } }, dialog: { extra: { model: "1.2.1.1", input_mod: "keep_alive" } } });
    fake.send(frame(150, { dialog_id: "dialog" }, session.sessionId)); await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "ready" }));
  });
  it("delegates recognized speech once, suppresses unsourced replies and reads Bot results", async () => {
    const fake = await vendor(), connection = await fake.start("doubao"); fake.send(frame(50, {})); await vi.waitFor(() => expect(fake.received).toHaveLength(2));
    const id = parseDoubaoFrame(fake.received[1]!).sessionId;
    fake.send(frame(150, {}, id)); await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "ready" }));
    connection.audio(Buffer.alloc(3200)); await vi.waitFor(() => expect(fake.received).toHaveLength(7));
    for (const chunk of fake.received.slice(2)) expect(parseDoubaoFrame(chunk).payload.length).toBe(640);
    fake.send(frame(450, {}, id)); fake.send(frame(451, { results: [{ text: "打开文件", is_interim: false }] }, id)); fake.send(frame(459, {}, id)); fake.send(frame(459, {}, id));
    fake.send(frame(350, { tts_type: "default", text: "I did it without tools" }, id)); fake.send(frame(352, Buffer.from([1, 0]), id));
    await vi.waitFor(() => expect(fake.emit.mock.calls.filter(([event]) => event.type === "delegate")).toHaveLength(1));
    expect(fake.emit.mock.calls.filter(([event]) => Buffer.isBuffer(event))).toHaveLength(0);
    connection.message({ type: "reply", id: "d1", text: "文件已打开" });
    await vi.waitFor(() => expect(fake.received).toHaveLength(8));
    expect(JSON.parse(parseDoubaoFrame(fake.received[7]!).payload.toString())).toEqual({ start: true, content: "文件已打开", end: true });
    fake.send(frame(352, Buffer.from([2, 0]), id));
    fake.send(frame(350, { tts_type: "chat_tts_text", text: "文件已打开" }, id)); fake.send(frame(352, Buffer.from([1, 0]), id)); fake.send(frame(359, {}, id));
    await vi.waitFor(() => expect(fake.emit).toHaveBeenCalledWith({ type: "done" }));
    expect(fake.emit).toHaveBeenCalledWith(Buffer.from([1, 0]));
    expect(fake.emit.mock.calls.filter(([event]) => Buffer.isBuffer(event))).toHaveLength(1);
  });
});

describe("local media capability", () => {
  async function local() {
    const upstream = await vendor(), upgrades = createUpgrades();
    const media = new DomesticLiveMedia(upgrades, () => true, upstream.connect);
    const server: Server = createServer();
    const handle = async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const result = await media.route({ req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin", "client"] }, json, readBody });
      if (result === PASS) json(res, 404, {});
    };
    server.on("request", handle); upgrades.attach(server, handle);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    cleanups.push(() => new Promise<void>((resolve) => { upgrades.close(); server.close(() => resolve()); }));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, session = media.open("test-call", input("qwen"));
    cleanups.push(() => media.close("test-call"));
    const join = async () => {
      const ws = new WebSocket(origin.replace("http:", "ws:") + session.path, { headers: { origin } });
      ws.on("error", () => {}); cleanups.push(() => ws.terminate());
      await new Promise<void>((ready) => ws.once("open", ready)); return ws;
    };
    return { media, session, origin, join, upstream };
  }
  it("requires the one-use join token before opening a billable provider connection", async () => {
    const fixture = await local(), client = await fixture.join();
    const closed = new Promise<void>((done) => client.once("close", () => done()));
    client.send(JSON.stringify({ type: "join", token: "wrong" })); await closed;
    expect(fixture.upstream.connect).not.toHaveBeenCalled();
    const valid = await fixture.join(); valid.send(JSON.stringify({ type: "join", token: fixture.session.token }));
    await vi.waitFor(() => expect(fixture.upstream.connect).toHaveBeenCalledOnce());
    fixture.media.close("test-call");
    expect((await fetch(fixture.origin + fixture.session.path)).status).toBe(404);
    expect((await fetch(fixture.origin + fixture.session.path, { headers: { origin: "https://foreign.test" } })).status).toBe(403);
  });
});
