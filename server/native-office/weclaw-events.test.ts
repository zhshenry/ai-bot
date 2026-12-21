import { afterEach, expect, test, vi } from "vitest";
import { createSseState, pushSse, WeclawEvents, type SseEvent } from "./weclaw-events.ts";

const hubs: WeclawEvents[] = [];
afterEach(async () => { for (const hub of hubs.splice(0)) await hub.close(); });

function controlledEvents() {
  const state = { proof: { identity: "engine:1:10", origin: "http://127.0.0.1:4010" }, status: "busy", now: 1_700_000_000_000 };
  const timers: Array<{ fn: () => void; ms: number; cancelled: boolean }> = [];
  const channels: Array<{ signal: AbortSignal; delivered: number; push(value: string): void; end(): void }> = [];
  const snapshot = vi.fn(async () => ({ ses_fixture: { type: state.status } }));
  const hub = new WeclawEvents({ ...state.proof, now: () => state.now, prove: async () => ({ ...state.proof }), snapshot,
    schedule: (fn, ms) => { const timer = { fn, ms, cancelled: false }; timers.push(timer); return { cancel: () => { timer.cancelled = true; } }; },
    connect: async (_origin, signal) => {
      let wake = () => {}, ended = false; const queue: Uint8Array[] = [];
      const channel = { signal, delivered: 0, push(value: string) { queue.push(new TextEncoder().encode(value)); wake(); }, end() { ended = true; wake(); } };
      channels.push(channel);
      signal.addEventListener("abort", () => wake(), { once: true });
      return { async *[Symbol.asyncIterator]() { while (!signal.aborted && !ended) { if (!queue.length) await new Promise<void>(resolve => { wake = resolve; }); const next = queue.shift(); if (next) { yield next; channel.delivered++; } } } };
    },
  }); hubs.push(hub);
  return { hub, state, channels, snapshot, fire(ms: number) { const timer = timers.find(row => row.ms === ms && !row.cancelled); if (!timer) throw new Error(`Missing timer ${ms}`); timer.cancelled = true; state.now += ms; timer.fn(); } };
}

test("native properties link activity, retry, abort and idle only to the selected session", async () => {
  const f = controlledEvents(); f.hub.lease("ses_fixture");
  await vi.waitFor(() => expect(f.hub.hint("ses_fixture")?.source).toBe("snapshot"));
  const send = async (type: string, data: object) => {
    const channel = f.channels[0]!, next = channel.delivered + 1;
    channel.push("data: " + JSON.stringify({ type, properties: { sessionID: "ses_fixture", ...data } }) + "\n\n");
    await vi.waitFor(() => expect(channel.delivered).toBe(next));
  };
  await send("session.status", { status: { type: "retry", attempt: 1 } });
  expect(f.hub.hint("ses_fixture")?.sessionStatus).toBe("retry");
  await send("session.status", { status: { type: "busy" } });
  await send("message.updated", { info: { sessionID: "ses_fixture", id: "msg_r", role: "assistant", parentID: "msg_u", time: { created: 1 } } });
  expect(f.hub.active("ses_fixture", "msg_r")).toBe(true);
  const interrupted = f.hub.watchAbort("ses_fixture");
  await send("session.error", { sessionID: "ses_other", error: { name: "MessageAbortedError" } });
  expect(interrupted()).toBe(false);
  expect(f.hub.hint("ses_fixture")?.sessionStatus).toBe("busy");
  await send("session.error", { error: { name: "MessageAbortedError" } });
  expect(f.hub.hint("ses_fixture")?.reason).toBe("MessageAbortedError");
  expect(f.hub.active("ses_fixture", "msg_r")).toBe(false);
  await send("session.idle", {});
  expect(f.hub.hint("ses_fixture")?.sessionStatus).toBe("idle");
  expect(interrupted()).toBe(true);
  expect(f.hub.watchAbort("ses_fixture")()).toBe(false);
  await f.hub.close();
  expect(interrupted()).toBe(false);
});

test("CRLF split between chunks remains one line ending, with SSE id and retry fields ignored safely", () => {
  const state = createSseState(), events: SseEvent[] = [], dropped: string[] = [];
  for (const byte of new TextEncoder().encode("id: 1\r\nretry: 1000\r\ndata: first\r\ndata: second\r\n\r\n")) pushSse(state, Uint8Array.of(byte), event => events.push(event), reason => dropped.push(reason));
  expect(events).toEqual([{ event: "message", data: "first\nsecond" }]); expect(dropped).toEqual([]);
});

test("a reconnected stream re-proves the new PID and origin, clears old activity and calibrates its snapshot", async () => {
  const f = controlledEvents(); f.hub.lease("ses_fixture");
  await vi.waitFor(() => expect(f.channels).toHaveLength(1));
  f.channels[0]!.push('data: {"type":"session.status","sessionId":"ses_fixture","status":"busy","messageId":"msg_active"}\n\n');
  await vi.waitFor(() => expect(f.hub.active("ses_fixture", "msg_active")).toBe(true));
  f.state.proof = { identity: "engine:2:20", origin: "http://127.0.0.1:4011" }; f.state.status = "idle";
  f.channels[0]!.end();
  await vi.waitFor(() => { f.fire(1000); });
  await vi.waitFor(() => expect(f.channels).toHaveLength(2));
  await vi.waitFor(() => expect(f.hub.hint("ses_fixture")).toMatchObject({ sessionStatus: "idle", source: "snapshot" }));
  f.channels[0]!.push('data: {"type":"session.status","sessionId":"ses_fixture","status":"busy","messageId":"msg_stale"}\n\n');
  await Promise.resolve();
  expect(f.hub.hint("ses_fixture")).toMatchObject({ sessionStatus: "idle", source: "snapshot" });
  expect(f.hub.active("ses_fixture", "msg_stale")).toBe(false);
  expect(f.hub.active("ses_fixture", "msg_active")).toBe(false);
});

test("message persistence alone is not proof that a task is running", async () => {
  const f = controlledEvents(); f.hub.lease("ses_fixture");
  await vi.waitFor(() => expect(f.channels).toHaveLength(1));
  f.channels[0]!.push('data: {"type":"message.updated","sessionId":"ses_fixture","messageId":"msg_received"}\n\n');
  await vi.waitFor(() => expect(f.channels[0]!.delivered).toBe(1));
  expect(f.hub.active("ses_fixture", "msg_received")).toBe(false);
});

test("idle cleanup releases a stream and a later lease opens a fresh subscription", async () => {
  const f = controlledEvents(), release = f.hub.lease("ses_fixture");
  await vi.waitFor(() => expect(f.channels).toHaveLength(1)); release(); f.fire(60_000);
  await vi.waitFor(() => expect(f.channels[0]!.signal.aborted).toBe(true));
  f.hub.lease("ses_fixture");
  await vi.waitFor(() => expect(f.channels).toHaveLength(2));
});

test("SSE parsing accepts split UTF-8 and multiline data, ignores comments and unknown fields, and drops oversize frames", () => {
  const state = createSseState();
  const events: SseEvent[] = [];
  const discarded: string[] = [];
  const emit = (event: SseEvent) => events.push(event);
  const discard = (reason: "oversize" | "invalid") => discarded.push(reason);
  const bytes = new TextEncoder().encode("event: message\ndata: {\"type\":\"message.updated\",\"text\":\"你好\"}\n\n: heartbeat\n\n");
  pushSse(state, bytes.slice(0, 4), emit, discard);
  pushSse(state, bytes.slice(4), emit, discard);
  pushSse(state, new TextEncoder().encode("data: {\"ok\":true}\ndata: second\n\n"), emit, discard);
  pushSse(state, new TextEncoder().encode("not a field\n\n"), emit, discard);
  pushSse(state, new TextEncoder().encode(`data: ${"x".repeat(70_000)}\n\n`), emit, discard);
  expect(events.map(event => event.data)).toEqual(["{\"type\":\"message.updated\",\"text\":\"你好\"}", "{\"ok\":true}\nsecond"]);
  expect(discarded).toEqual(["oversize"]);
});

test("an event buffered before the snapshot forces a fresh snapshot instead of keeping the stale one", async () => {
  const encoder = new TextEncoder();
  let notify: () => void = () => {};
  const queued: Uint8Array[] = [];
  let releaseSnapshot = () => {};
  const snapshotReady = new Promise<void>(resolve => { releaseSnapshot = resolve; });
  let snapshots = 0;
  const hub = new WeclawEvents({
    identity: "engine:1:10", origin: "http://127.0.0.1:4010", now: () => 1_700_000_000_000,
    schedule: (fn, ms) => { const handle = setTimeout(fn, ms); return { cancel: () => clearTimeout(handle) }; },
    prove: async () => ({ origin: "http://127.0.0.1:4010", identity: "engine:1:10" }),
    connect: async (_origin, signal) => ({ async *[Symbol.asyncIterator]() {
      while (!signal.aborted) {
        if (!queued.length) await new Promise<void>(resolve => { notify = resolve; signal.addEventListener("abort", () => resolve(), { once: true }); });
        const next = queued.shift();
        if (next) yield next;
      }
    } }),
    snapshot: async () => {
      snapshots += 1;
      if (snapshots === 1) await snapshotReady;
      return { ses_fixture: { type: snapshots === 1 ? "idle" : "busy" } };
    },
  });
  const release = hub.lease("ses_fixture");
  await new Promise(resolve => setTimeout(resolve, 20));
  queued.push(encoder.encode("data: {\"type\":\"session.status\",\"sessionId\":\"ses_fixture\",\"status\":\"idle\"}\n\n"));
  notify();
  await new Promise(resolve => setTimeout(resolve, 20));
  releaseSnapshot();
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(snapshots).toBeGreaterThanOrEqual(2);
  expect(hub.hint("ses_fixture")).toMatchObject({ sessionStatus: "busy", source: "snapshot", reason: "reconciled" });
  release();
  await hub.close();
});

test("leases on one source share a single subscription and close clears it", async () => {
  let connects = 0;
  const hub = new WeclawEvents({
    identity: "engine:1:10", origin: "http://127.0.0.1:4010", now: () => 1_700_000_000_000,
    schedule: (fn, ms) => { const handle = setTimeout(fn, ms); return { cancel: () => clearTimeout(handle) }; },
    prove: async () => ({ origin: "http://127.0.0.1:4010", identity: "engine:1:10" }),
    connect: async (_origin, signal) => { connects += 1; return { async *[Symbol.asyncIterator]() { await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true })); yield new Uint8Array(); } }; },
    snapshot: async () => ({ ses_a: { type: "busy" } }),
  });
  const first = hub.lease("ses_a");
  const second = hub.lease("ses_a");
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(connects).toBe(1);
  first();
  second();
  await hub.close();
  expect(hub.hint("ses_a")).toBeUndefined();
});
