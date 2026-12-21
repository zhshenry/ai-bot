import { WeclawFailure } from "./weclaw-gateway.ts";

const FRAME_BYTES = 64 * 1024;
const CACHE_LIMIT = 100;
const IDLE_MS = 60_000;
const CALIBRATE_MS = 30_000;
const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

export interface SseEvent { event: string; data: string }

export function createSseState() {
  return { pending: "", line: "", lineHasData: false, cr: false, bytes: 0, dropping: false, decoder: new TextDecoder("utf-8", { fatal: false }) };
}

export function pushSse(state: ReturnType<typeof createSseState>, chunk: Uint8Array, emit: (event: SseEvent) => void, discard: (reason: "oversize" | "invalid") => void): void {
  for (const character of state.decoder.decode(chunk, { stream: true })) {
    if (state.cr && character === "\n") { state.cr = false; continue; }
    state.cr = character === "\r";
    if (character === "\r" || character === "\n") {
      if (state.lineHasData) { if (!state.dropping) state.pending += state.line + "\n"; state.bytes++; }
      else { if (!state.dropping) parseBlock(state.pending, emit); state.pending = ""; state.bytes = 0; state.dropping = false; }
      state.line = ""; state.lineHasData = false;
    } else {
      state.lineHasData = true;
      if (!state.dropping) { state.line += character; state.bytes += Buffer.byteLength(character); }
    }
    if (state.bytes > FRAME_BYTES && !state.dropping) { state.dropping = true; state.pending = ""; state.line = ""; discard("oversize"); }
  }
}

function parseBlock(block: string, emit: (event: SseEvent) => void): void {
  let event = "message"; const data: string[] = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const split = line.indexOf(":"), field = split < 0 ? line : line.slice(0, split), value = split < 0 ? "" : line.slice(split + 1).replace(/^ /, "");
    if (field === "event") event = value || "message";
    if (field === "data") data.push(value);
  }
  if (data.length) emit({ event, data: data.join("\n") });
}

type SessionHint = { sessionStatus: "busy" | "idle" | "retry" | "unknown"; observedAt: string; source: "sse" | "snapshot"; reason: string };
type Activity = { messageIds: Map<string, number> };

export class WeclawEvents {
  private consumers = 0;
  private readonly hints = new Map<string, SessionHint>();
  private readonly activity = new Map<string, Activity>();
  private readonly interruptions = new Map<string, object>();
  private readonly order: string[] = [];
  private closed = false;
  private running?: Promise<void>;
  private abort?: AbortController;
  private connection?: AbortController;
  private epoch = 0;
  private proof: { identity: string; origin: string };
  private calibrating?: Promise<void>;
  private idle?: { cancel(): void };
  private calibrate?: { cancel(): void };
  private readonly deps: {
    identity: string;
    origin: string;
    prove: (signal: AbortSignal) => Promise<{ origin: string; identity: string } | undefined>;
    connect: (origin: string, signal: AbortSignal) => Promise<AsyncIterable<Uint8Array>>;
    snapshot: (origin: string, signal: AbortSignal) => Promise<Record<string, { type?: string }>>;
    now?: () => number;
    schedule?: (fn: () => void, ms: number) => { cancel(): void };
  };
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => { cancel(): void };
  constructor(deps: WeclawEvents["deps"]) {
    this.deps = deps;
    this.proof = { identity: deps.identity, origin: deps.origin };
    this.now = deps.now ?? (() => Date.now());
    this.schedule = deps.schedule ?? ((fn, ms) => { const handle = setTimeout(fn, ms); handle.unref?.(); return { cancel: () => clearTimeout(handle) }; });
  }

  lease(sessionId: string): () => void {
    if (this.closed) throw new WeclawFailure("Employee Assistant event subscription is closed.");
    this.consumers += 1;
    this.idle?.cancel();
    this.idle = undefined;
    this.touch(sessionId);
    this.ensure();
    if (this.connection && !this.connection.signal.aborted) this.armCalibration(this.proof, this.connection.signal, this.epoch);
    let released = false;
    return () => {
      if (released || this.closed) return;
      released = true;
      this.consumers = Math.max(0, this.consumers - 1);
      if (this.consumers === 0) { this.calibrate?.cancel(); this.idle = this.schedule(() => { this.abort?.abort(); this.hints.clear(); this.activity.clear(); }, IDLE_MS); }
    };
  }

  active(sessionId: string, messageId: string): boolean {
    const observed = this.activity.get(sessionId)?.messageIds.get(messageId);
    return !this.closed && observed !== undefined && this.now() - observed < CALIBRATE_MS;
  }

  watchAbort(sessionId: string): () => boolean {
    const epoch = this.epoch, previous = this.interruptions.get(sessionId);
    return () => !this.closed && epoch === this.epoch && this.interruptions.has(sessionId) && this.interruptions.get(sessionId) !== previous;
  }

  get isClosed(): boolean { return this.closed; }
  hint(sessionId: string): SessionHint | undefined { return this.closed ? undefined : this.hints.get(sessionId); }

  async close(): Promise<void> {
    this.closed = true;
    this.consumers = 0;
    this.idle?.cancel();
    this.calibrate?.cancel();
    this.abort?.abort();
    await this.running?.catch(() => {});
    await this.calibrating?.catch(() => {});
    this.hints.clear();
    this.activity.clear();
    this.interruptions.clear();
    this.order.length = 0;
  }

  private touch(sessionId: string): void {
    const at = this.order.indexOf(sessionId);
    if (at >= 0) this.order.splice(at, 1);
    this.order.push(sessionId);
    while (this.order.length > CACHE_LIMIT) {
      const oldest = this.order.shift();
      if (!oldest) break;
      this.interruptions.delete(oldest);
      this.hints.delete(oldest);
      this.activity.delete(oldest);
    }
  }

  private ensure(): void {
    if (this.running || this.closed) return;
    this.abort = new AbortController();
    this.running = this.loop(this.abort.signal).finally(() => { this.running = undefined; if (!this.closed && this.consumers > 0) this.ensure(); });
  }

  private async loop(signal: AbortSignal): Promise<void> {
    let attempt = 0;
    while (!signal.aborted && !this.closed && this.consumers > 0) {
      try {
        const proof = await this.deps.prove(signal);
        if (!proof) throw new WeclawFailure("Employee Assistant source is unavailable.", { availability: true });
        if (proof.identity !== this.proof.identity || proof.origin !== this.proof.origin) { this.hints.clear(); this.activity.clear(); this.epoch++; this.proof = proof; }
        await this.consume(proof, signal);
        if (signal.aborted || this.closed || this.consumers === 0) break;
        throw new WeclawFailure("Employee Assistant event stream ended.", { availability: true });
      } catch (error) {
        if (signal.aborted || this.closed || this.consumers === 0) break;
        this.hints.clear(); this.activity.clear(); this.epoch++;
        if (error instanceof WeclawFailure && ["source-changed", "account-mismatch", "gateway-unverified"].includes(error.reason ?? "")) { this.closed = true; break; }
        const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
        attempt += 1;
        await new Promise<void>(resolve => {
          const finish = () => { timer.cancel(); signal.removeEventListener("abort", finish); resolve(); };
          const timer = this.schedule(finish, wait);
          signal.addEventListener("abort", finish, { once: true });
          if (signal.aborted) finish();
        });
      }
    }
    this.calibrate?.cancel();
  }

  private async consume(proof: { origin: string; identity: string }, signal: AbortSignal): Promise<void> {
    const child = new AbortController();
    this.connection = child;
    const epoch = this.epoch, valid = () => !child.signal.aborted && !this.closed && epoch === this.epoch;
    const stop = () => child.abort();
    let reader: Promise<void> | undefined;
    signal.addEventListener("abort", stop);
    try {
      const stream = await this.deps.connect(proof.origin, child.signal);
      const buffered = new Set<string>();
      let snapshotDone = false;
      const discard = () => { if (!valid()) return; for (const id of this.order) this.remember(id, "unknown", "sse", "frame-discarded"); this.activity.clear(); };
      const take = (event: SseEvent) => {
        if (!valid()) return;
        if (snapshotDone) return this.apply(event);
        const body = decodeEvent(event);
        if (!body?.sessionId || !this.order.includes(body.sessionId)) return;
        buffered.add(body.sessionId);
        if (body.type === "session.error" && body.aborted) this.interruptions.set(body.sessionId, {});
      };
      reader = readEvents(stream, take, discard, child.signal);
      void reader.catch(() => child.abort());
      const snapshot = await this.deps.snapshot(proof.origin, child.signal);
      if (!valid()) return;
      this.applySnapshot(snapshot);
      const stale = new Set(buffered); buffered.clear();
      if (stale.size) {
        const again = await this.deps.snapshot(proof.origin, child.signal);
        if (!valid()) return;
        for (const id of stale) this.remember(id, statusOf(again[id]?.type), "snapshot", "reconciled");
      }
      snapshotDone = true;
      for (const id of buffered) this.remember(id, "unknown", "snapshot", "snapshot-raced");
      this.armCalibration(proof, child.signal, epoch);
      await reader;
    } finally {
      child.abort();
      await reader?.catch(() => {});
      signal.removeEventListener("abort", stop);
      this.calibrate?.cancel();
      if (this.connection === child) this.connection = undefined;
    }
  }

  private armCalibration(proof: { origin: string; identity: string }, signal: AbortSignal, epoch: number): void {
    this.calibrate?.cancel();
    if (this.consumers === 0) return;
    this.calibrate = this.schedule(() => {
      if (this.consumers === 0 || signal.aborted) return;
      this.calibrating ??= (async () => {
        const next = await this.deps.prove(signal);
        if (!next || next.identity !== proof.identity || next.origin !== proof.origin) { this.hints.clear(); this.activity.clear(); this.epoch++; this.connection?.abort(); return; }
        const snapshot = await this.deps.snapshot(proof.origin, signal);
        if (!signal.aborted && !this.closed && epoch === this.epoch) this.applySnapshot(snapshot);
      })().catch(error => {
        this.hints.clear(); this.activity.clear(); this.connection?.abort();
        if (error instanceof WeclawFailure && ["account-mismatch", "source-changed", "gateway-unverified"].includes(error.reason ?? "")) this.closed = true;
      }).finally(() => { this.calibrating = undefined; if (!signal.aborted && !this.closed && this.consumers > 0) this.armCalibration(proof, signal, epoch); });
    }, CALIBRATE_MS);
  }

  private applySnapshot(snapshot: Record<string, { type?: string }>): void {
    for (const [id, value] of Object.entries(snapshot)) {
      if (!this.order.includes(id)) continue;
      const status = statusOf(value?.type);
      this.remember(id, status, "snapshot", "snapshot");
      if (status === "idle") this.activity.get(id)?.messageIds.clear();
    }
  }

  private apply(event: SseEvent): void {
    if (event.event === "ping" || event.data === "") return;
    const body = decodeEvent(event);
    if (!body) { this.activity.clear(); for (const id of this.order) this.remember(id, "unknown", "sse", "invalid-event"); return; }
    const { sessionId, type, status, info } = body;
    if (!sessionId || !this.order.includes(sessionId)) return;
    if (type === "session.idle" || type === "session.status" && status === "idle") {
      this.remember(sessionId, "idle", "sse", type);
      this.activity.delete(sessionId);
    } else if (type === "session.error") {
      if (body.aborted) this.interruptions.set(sessionId, {});
      this.remember(sessionId, "unknown", "sse", body.aborted ? "MessageAbortedError" : type);
      this.activity.delete(sessionId);
    } else if (type === "session.status" && (status === "busy" || status === "retry")) {
      this.remember(sessionId, status, "sse", type);
      if (status === "busy" && typeof body.messageId === "string") this.mark(sessionId, body.messageId);
    } else if (type === "message.updated") {
      this.activity.delete(sessionId);
      if (info?.role === "assistant" && typeof info.id === "string" && typeof info.parentID === "string" && !info.finish && !info.error &&
          typeof info.time?.created === "number" && info.time.completed === undefined && this.hint(sessionId)?.sessionStatus === "busy") this.mark(sessionId, info.id);
    }
  }

  private remember(sessionId: string, sessionStatus: SessionHint["sessionStatus"], source: SessionHint["source"], reason: string): void {
    this.touch(sessionId);
    this.hints.set(sessionId, { sessionStatus, observedAt: new Date(this.now()).toISOString(), source, reason });
  }

  private mark(sessionId: string, messageId: string): void {
    this.touch(sessionId);
    const row = this.activity.get(sessionId) ?? { messageIds: new Map<string, number>() };
    row.messageIds.set(messageId, this.now());
    if (row.messageIds.size > 128) row.messageIds.delete(row.messageIds.keys().next().value!);
    this.activity.set(sessionId, row);
  }
}

function statusOf(value: unknown): "busy" | "idle" | "retry" | "unknown" {
  return value === "busy" || value === "idle" || value === "retry" ? value : "unknown";
}

function decodeEvent(event: SseEvent) {
  try {
    const body = JSON.parse(event.data);
    const props = body?.properties;
    const info = props?.info;
    const ids = [body?.sessionId, props?.sessionID, info?.sessionID].filter(id => id !== undefined);
    const sessionId: string | undefined = typeof ids[0] === "string" && ids.every(id => id === ids[0]) ? ids[0] : undefined;
    return { sessionId, type: body?.type, info, status: props?.status?.type ?? body?.status,
      messageId: body?.messageId, aborted: props?.error?.name === "MessageAbortedError" };
  } catch { return undefined; }
}

async function readEvents(stream: AsyncIterable<Uint8Array>, emit: (event: SseEvent) => void, discard: () => void, signal: AbortSignal): Promise<void> {
  const state = createSseState();
  for await (const chunk of stream) {
    if (signal.aborted) break;
    pushSse(state, chunk, emit, () => discard());
  }
}
