import type { LivePcmSession } from "../../shared/wire";
import { browserGeminiAudio, type GeminiAudio } from "./live-call-gemini-audio";
import type { RelayedAgentSession, RelayedSessionOptions, RelayedSessionStarter } from "./live-call-relay";

type Socket = Pick<WebSocket, "readyState" | "binaryType" | "bufferedAmount" | "send" | "close" | "onopen" | "onmessage" | "onclose" | "onerror">;
interface Dependencies { socket(url: string): Socket; audio(): GeminiAudio; origin(): string }
const defaults: Dependencies = { socket: (url) => new WebSocket(url), audio: browserGeminiAudio, origin: () => location.href };

export function domesticSessionStarter(deps: Dependencies = defaults): RelayedSessionStarter<LivePcmSession> {
  return (options) => new DomesticSession(options, deps).start();
}

export const startDomesticLiveSession = domesticSessionStarter();

class DomesticSession implements RelayedAgentSession {
  private readonly options: RelayedSessionOptions<LivePcmSession>;
  private readonly deps: Dependencies;
  private socket: Socket | null = null;
  private audio: GeminiAudio | null = null;
  private closed = false;
  private muted = false;
  private ready = false;
  private turnDone = false;
  private readonly calls = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly seenCalls = new Set<string>();
  private heardAt = 0;
  private readonly abort = () => { void this.end(); };
  private rejectStart: ((reason: Error) => void) | null = null;

  constructor(options: RelayedSessionOptions<LivePcmSession>, deps: Dependencies) { this.options = options; this.deps = deps; }

  start(): Promise<RelayedAgentSession> {
    return new Promise((resolve, reject) => {
      this.rejectStart = reject;
      try {
        if (this.options.signal?.aborted) throw new Error("call cancelled");
        this.options.signal?.addEventListener("abort", this.abort, { once: true });
        const token = this.options.sessionToken;
        if (!/^\/api\/live\/audio\/[\w-]+$/.test(token.path)) throw new Error("invalid call media path");
        const url = new URL(token.path, this.deps.origin()); url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        const socket = this.deps.socket(url.href); this.socket = socket; socket.binaryType = "arraybuffer";
        const timer = setTimeout(() => this.failed(), 25_000);
        const settle = () => clearTimeout(timer);
        socket.onopen = () => this.post({ type: "join", token: token.token });
        socket.onmessage = (event) => {
          if (this.closed) return;
          if (event.data instanceof ArrayBuffer) {
            if (event.data.byteLength % 2 || event.data.byteLength > 512 * 1024) return this.failed();
            this.turnDone = false; this.options.callbacks.onModeChange("speaking"); this.audio?.play(event.data); return;
          }
          let message: Record<string, unknown>;
          try { message = JSON.parse(String(event.data)) as Record<string, unknown>; } catch { return this.failed(); }
          if (message.type === "ready" && !this.ready) {
            this.ready = true; settle();
            void this.openMic().then(() => {
              if (this.closed) return;
              this.rejectStart = null; this.options.callbacks.onConnect({ sessionId: token.session_id }); resolve(this);
            }).catch((error: unknown) => { reject(error); void this.end(); });
          } else this.receive(message);
        };
        socket.onclose = () => { settle(); if (!this.closed) { this.options.callbacks.onDisconnect({ reason: "connection_lost" }); void this.end(); } };
        socket.onerror = () => { settle(); this.failed(); };
        this.options.signal?.addEventListener("abort", settle, { once: true });
      } catch (error) { reject(error); void this.end(); }
    });
  }

  private async openMic(): Promise<void> {
    this.audio = this.deps.audio();
    this.audio.onIdle = () => { if (this.turnDone) this.options.callbacks.onModeChange("listening"); };
    await this.audio.startMic((pcm) => {
      if (!this.closed && !this.muted && this.socket?.readyState === 1) {
        if (this.socket.bufferedAmount > 512 * 1024) return this.failed();
        this.socket.send(pcm);
      }
    });
    if (this.closed) this.audio.close();
  }

  sendUserMessage(text: string, options?: { audio?: boolean }): void { this.post({ type: "text", text: text.slice(0, 4000), audio: options?.audio !== false }); }
  async setMicMuted(muted: boolean): Promise<void> { this.muted = muted; this.audio?.dropMic(); }
  async end(): Promise<void> {
    if (this.closed) return;
    this.closed = true; this.options.signal?.removeEventListener("abort", this.abort);
    for (const timer of this.calls.values()) clearTimeout(timer);
    this.calls.clear(); this.audio?.close();
    this.socket?.close(1000); this.socket = null;
    this.rejectStart?.(new Error("call ended before it connected")); this.rejectStart = null;
  }
  private failed(): void { if (this.closed) return; this.options.callbacks.onError({ code: "domestic_live_failed" }); this.options.callbacks.onDisconnect({ reason: "connection_lost" }); void this.end(); }
  private post(message: Record<string, unknown>): void { if (!this.closed && this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }

  private receive(message: Record<string, unknown>): void {
    const text = typeof message.text === "string" ? message.text : "";
    if (message.type === "interrupt") {
      this.audio?.flush(); this.turnDone = true; this.heardAt = 0;
      for (const timer of this.calls.values()) clearTimeout(timer);
      this.calls.clear(); this.options.callbacks.onModeChange("listening");
    } else if (message.type === "heard" && typeof message.id === "string" && text) {
      this.options.callbacks.onUserTranscript({ segmentId: message.id, text, final: message.final === true });
      if (message.final === true) { this.heardAt = Date.now(); for (const id of this.calls.keys()) this.delegate(id); }
    } else if (message.type === "said" && text) this.options.callbacks.onAgentResponseDelta({ segmentId: "response", text });
    else if (message.type === "delegate" && typeof message.id === "string") {
      const id = message.id;
      if (this.seenCalls.has(id) || this.calls.has(id) || this.calls.size >= 20) return;
      this.calls.set(id, setTimeout(() => this.delegate(id), this.heardAt ? 0 : 2000));
    } else if (message.type === "done") { this.turnDone = true; if (this.audio?.idle()) this.options.callbacks.onModeChange("listening"); }
    else if (message.type === "error") this.failed();
  }

  private delegate(id: string): void {
    const timer = this.calls.get(id);
    if (timer) clearTimeout(timer);
    this.calls.delete(id);
    if (this.closed || !this.heardAt || this.seenCalls.has(id)) return;
    this.seenCalls.add(id);
    if (this.seenCalls.size > 100) this.seenCalls.delete(this.seenCalls.values().next().value!);
    const turn = this.heardAt;
    void this.options.clientTools.delegate?.({}, { callId: id }).then((result: unknown) => {
      if (!this.closed && turn === this.heardAt) this.post({ type: "reply", id, text: String(result).slice(0, 4000) });
    }).catch(() => this.failed());
  }
}
