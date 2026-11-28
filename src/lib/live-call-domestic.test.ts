import { afterEach, describe, expect, it, vi } from "vitest";
import { domesticSessionStarter } from "./live-call-domestic";
import type { GeminiAudio } from "./live-call-gemini-audio";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanups.splice(0)) await close(); vi.useRealTimers(); });

function fixture({ micWait = false, denied = false } = {}) {
  let onMic: ((pcm: ArrayBuffer) => void) | null = null;
  let micDone: (() => void) | null = null;
  const socket = {
    readyState: 0, binaryType: "blob", bufferedAmount: 0,
    onopen: null as (() => void) | null, onmessage: null as ((event: { data: unknown }) => void) | null,
    onclose: null as (() => void) | null, onerror: null as (() => void) | null,
    send: vi.fn(), close: vi.fn(),
  };
  const audio: GeminiAudio = { startMic: vi.fn(async (onChunk) => { onMic = onChunk; if (denied) throw Object.assign(new Error("denied"), { name: "NotAllowedError" }); if (micWait) await new Promise<void>((done) => { micDone = done; }); }),
    dropMic: vi.fn(), play: vi.fn(), flush: vi.fn(), idle: () => true, onIdle: null, close: vi.fn() };
  const callbacks = { onConnect: vi.fn(), onDisconnect: vi.fn(), onModeChange: vi.fn(), onUserTranscript: vi.fn(), onAgentResponseDelta: vi.fn(), onError: vi.fn() };
  const delegate = vi.fn(async () => "Task result");
  const cancel = new AbortController();
  const connect = vi.fn(() => socket);
  const start = domesticSessionStarter({ socket: connect as never, audio: () => audio, origin: () => "https://workspace.test/chat" });
  const starting = start({ sessionToken: { session_id: "call-1", path: "/api/live/audio/call-1", token: "local-capability" }, clientTools: { delegate }, clientToolTimeoutMs: 12_000, callbacks, signal: cancel.signal });
  cleanups.push(async () => { cancel.abort(); await starting.catch(() => {}); });
  const receive = (message: Record<string, unknown> | ArrayBuffer) => socket.onmessage?.({ data: message instanceof ArrayBuffer ? message : JSON.stringify(message) });
  const ready = async () => { socket.readyState = 1; socket.onopen?.(); receive({ type: "ready" }); return await starting; };
  return { socket, audio, callbacks, delegate, cancel, starting, ready, receive, connect, mic: (pcm: ArrayBuffer) => onMic?.(pcm), micDone: () => micDone?.() };
}

describe("domestic call browser media", () => {
  it("connects only to this workspace with a call token, then forwards PCM and plays replies", async () => {
    const f = fixture(), session = await f.ready();
    expect(f.connect).toHaveBeenCalledWith("wss://workspace.test/api/live/audio/call-1");
    expect(JSON.parse(f.socket.send.mock.calls[0]![0])).toEqual({ type: "join", token: "local-capability" });
    const pcm = new ArrayBuffer(3200); f.mic(pcm); expect(f.socket.send).toHaveBeenLastCalledWith(pcm);
    f.receive(pcm); expect(f.audio.play).toHaveBeenCalledWith(pcm);
    await session.setMicMuted(true); f.socket.send.mockClear(); f.mic(pcm); expect(f.socket.send).not.toHaveBeenCalled();
    await session.setMicMuted(false); expect(f.audio.dropMic).toHaveBeenCalledTimes(2);
    f.mic(pcm); expect(f.socket.send).toHaveBeenCalledOnce();
    await session.end(); expect(f.audio.close).toHaveBeenCalled(); expect(f.socket.close).toHaveBeenCalledWith(1000);
  });
  it("waits for the final heard transcript before delegating and ignores duplicate tool calls", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.ready();
    f.receive({ type: "delegate", id: "tool-1" }); f.receive({ type: "delegate", id: "tool-1" });
    expect(f.delegate).not.toHaveBeenCalled();
    f.receive({ type: "heard", id: "turn-1", text: "打开文件", final: true });
    await Promise.resolve();
    expect(f.callbacks.onUserTranscript).toHaveBeenCalledWith({ segmentId: "turn-1", text: "打开文件", final: true });
    expect(f.delegate).toHaveBeenCalledExactlyOnceWith({}, { callId: "tool-1" });
    expect(f.socket.send).toHaveBeenLastCalledWith(JSON.stringify({ type: "reply", id: "tool-1", text: "Task result" }));
  });
  it("does not delegate a fabricated tool call when no user speech was transcribed", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.ready(); f.receive({ type: "delegate", id: "tool-1" });
    await vi.advanceTimersByTimeAsync(2001); expect(f.delegate).not.toHaveBeenCalled();
  });
  it("flushes playback and discards pending or late task replies when interrupted", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.ready();
    let finish!: (text: string) => void;
    f.delegate.mockImplementation(() => new Promise((done) => { finish = done; }));
    f.receive({ type: "heard", id: "turn-1", text: "request", final: true }); f.receive({ type: "delegate", id: "tool-1" });
    await vi.advanceTimersByTimeAsync(1); expect(f.delegate).toHaveBeenCalledOnce();
    f.receive({ type: "interrupt" }); finish("late result"); await Promise.resolve();
    expect(f.audio.flush).toHaveBeenCalledOnce(); expect(f.socket.send.mock.calls.some(([value]) => typeof value === "string" && value.includes("late result"))).toBe(false);
  });
  it("stops a connection cancelled while waiting for microphone permission", async () => {
    const f = fixture({ micWait: true });
    const result = expect(f.starting).rejects.toThrow("ended before");
    f.socket.readyState = 1; f.socket.onopen?.(); f.receive({ type: "ready" }); await Promise.resolve(); f.cancel.abort();
    await result; expect(f.audio.close).toHaveBeenCalled(); f.micDone(); await Promise.resolve();
    expect(f.callbacks.onConnect).not.toHaveBeenCalled();
  });
  it("closes a denied microphone without reporting a connected call", async () => {
    const f = fixture({ denied: true }); await expect(f.ready()).rejects.toThrow("denied");
    expect(f.callbacks.onConnect).not.toHaveBeenCalled(); expect(f.socket.close).toHaveBeenCalled();
  });
  it("ends on media backpressure instead of buffering an unbounded recording", async () => {
    const f = fixture(); await f.ready(); f.socket.bufferedAmount = 1024 * 1024; f.mic(new ArrayBuffer(3200));
    expect(f.callbacks.onDisconnect).toHaveBeenCalledWith({ reason: "connection_lost" }); expect(f.audio.close).toHaveBeenCalled();
  });
});
