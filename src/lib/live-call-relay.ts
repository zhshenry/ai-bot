import type { LiveRelayCommand, LiveRelayEvent, LiveGeminiSession } from "../../shared/wire";

export const LIVE_DELEGATE_TOOL = "delegate";

export const LIVE_UPDATE_PREFIX = "[AI Bot]";

export const DELEGATE_ANSWER_MS = 8_000;

const CLIENT_TOOL_TIMEOUT_MS = 12_000;

const MAX_EVENTS_PER_POST = 20;

const MAX_TEXT = 2_000;

const RETRY_MS = 1_000;

const MAX_POLL_FAILURES = 5;

export interface RelayedAgentSession {
  sendUserMessage(text: string, options?: { audio?: boolean }): void;
  setMicMuted(muted: boolean): Promise<void>;
  end(): Promise<void>;
}

export type RelaySession = { session_id: string };

export interface RelayedSessionOptions<S extends RelaySession = LiveGeminiSession> {
  sessionToken: S;
  clientTools: Record<string, (params: Record<string, unknown>, context: { callId: string }) => Promise<unknown>>;
  clientToolTimeoutMs: number;
  signal?: AbortSignal;
  callbacks: {
    onConnect(event: { sessionId: string }): void;
    onDisconnect(event: { reason: string }): void;
    onModeChange(mode: string): void;
    onUserTranscript(event: { segmentId: string; text: string; final: boolean }): void;
    onAgentResponseDelta(event: { segmentId: string; text: string }): void;
    onError(error: { code?: string }): void;
  };
}

export type RelayedSessionStarter<S extends RelaySession = LiveGeminiSession> = (options: RelayedSessionOptions<S>) => Promise<RelayedAgentSession>;

export interface RelayedCallHooks {
  request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T>;
  connected(): void;
  /** What the person is saying, for the caption. */
  heard(text: string): void;
  /** What the agent is saying, for the caption. */
  said(text: string): void;
  /** The provider ended the session. */
  ended(reason: string): void;
  now(): number;
}

type RelayAnswer = { commands: LiveRelayCommand[]; closed: boolean };

export class RelayedCall<S extends RelaySession = LiveGeminiSession> {
  private readonly transport: { session: S; relayToken: string };
  private readonly hooks: RelayedCallHooks;
  private readonly starter: RelayedSessionStarter<S>;
  private readonly startedAt: number;
  private session: RelayedAgentSession | null = null;
  private closed = false;
  private outbox: LiveRelayEvent[] = [];
  /** How many events the relay has taken; a retried batch carries its first one's number, so none is applied twice. */
  private delivered = 0;
  private flushing: Promise<void> | null = null;
  private readonly segmentStarts = new Map<string, number>();
  private speakingSince: number | null = null;
  private readonly waiting = new Map<string, (content: string | null) => void>();
  private readonly cancel = new AbortController();

  constructor(transport: { session: S; relayToken: string }, hooks: RelayedCallHooks, starter: RelayedSessionStarter<S>) {
    this.transport = transport;
    this.hooks = hooks;
    this.starter = starter;
    this.startedAt = hooks.now();
  }

  /** Joins the session; rejects as the starter does, e.g. with code `mic_permission_denied` or a NotAllowedError. */
  async start(): Promise<void> {
    const session = await this.starter({
      sessionToken: this.transport.session,
      clientTools: { [LIVE_DELEGATE_TOOL]: (_params, context) => this.delegate(context.callId) },
      clientToolTimeoutMs: CLIENT_TOOL_TIMEOUT_MS,
      signal: this.cancel.signal,
      callbacks: {
        onConnect: () => {
          this.relay({ type: "connected" });
          this.hooks.connected();
        },
        onDisconnect: ({ reason }) => {
          if (this.closed) return;
          this.relay({ type: "ended", reason: /^[a-z_]{0,40}$/.test(reason) ? reason : "" });
          this.hooks.ended(reason);
        },
        onModeChange: (mode) => this.onMode(mode),
        onUserTranscript: (event) => this.onTranscript(event),
        onAgentResponseDelta: (event) => this.hooks.said(event.text),
        onError: (error) => this.relay({ type: "error", code: /^[\w.-]{1,40}$/.test(error.code ?? "") ? error.code! : "error" }),
      },
    });
    if (this.closed) {
      void session.end().catch(() => undefined);
      return;
    }
    this.session = session;
    void this.pollLoop();
  }

  setMuted(muted: boolean): void {
    void this.session?.setMicMuted(muted).catch(() => undefined);
  }

  /** Ends the provider's session and stops relaying. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.cancel.abort();
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    const session = this.session;
    this.session = null;
    void session?.end().catch(() => undefined);
  }

  private now(): number {
    return Math.max(0, this.hooks.now() - this.startedAt);
  }

  private onTranscript(event: { segmentId: string; text: string; final: boolean }): void {
    if (!this.segmentStarts.has(event.segmentId)) this.segmentStarts.set(event.segmentId, this.now());
    this.hooks.heard(event.text);
    if (!event.final) return;
    const startMs = this.segmentStarts.get(event.segmentId)!;
    this.segmentStarts.delete(event.segmentId);
    const text = event.text.trim().slice(0, MAX_TEXT);
    if (text) this.relay({ type: "heard", text, startMs, endMs: Math.max(startMs, this.now()) });
  }

  private onMode(mode: string): void {
    if (mode === "speaking") {
      this.speakingSince ??= this.now();
      return;
    }
    if (this.speakingSince === null) return;
    this.relay({ type: "spoke", startMs: this.speakingSince, endMs: this.now() });
    this.speakingSince = null;
  }

  /** The harness reads the request from what it heard, never from the agent's arguments. */
  private delegate(callId: string): Promise<unknown> {
    const id = callId.replace(/[^\w.:-]/g, "").slice(0, 120) || `d${this.hooks.now()}`;
    const answer = new Promise<string | null>((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiting.get(id) === done) this.waiting.delete(id);
        resolve(null);
      }, DELEGATE_ANSWER_MS);
      const done = (content: string | null) => {
        clearTimeout(timer);
        resolve(content);
      };
      this.waiting.set(id, done);
    });
    this.relay({ type: "delegate", id, atMs: this.now() });
    return answer.then((content) => content ?? "I am working on it; the result will follow as an update.");
  }

  private relay(event: LiveRelayEvent): void {
    if (this.closed) return;
    this.outbox.push(event);
    this.flushing ??= this.flush().finally(() => {
      this.flushing = null;
    });
  }

  private async flush(): Promise<void> {
    await Promise.resolve();
    while (this.outbox.length && !this.closed) {
      const events = this.outbox.slice(0, MAX_EVENTS_PER_POST);
      try {
        const answer = await this.post({ events, from: this.delivered });
        this.delivered += events.length;
        this.outbox.splice(0, events.length);
        this.apply(answer);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }

  private async pollLoop(): Promise<void> {
    let failures = 0;
    while (!this.closed) {
      try {
        const answer = await this.post({ wait: true });
        failures = 0;
        this.apply(answer);
        if (answer.closed) return;
      } catch {
        // Unreachable, the harness can neither answer nor end the call, so it is not left running on Fish.
        if (++failures >= MAX_POLL_FAILURES) {
          this.close();
          this.hooks.ended("relay_unavailable");
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS * failures));
      }
    }
  }

  private post(body: { events?: LiveRelayEvent[]; from?: number; wait?: boolean }): Promise<RelayAnswer> {
    return this.hooks.request<RelayAnswer>("/api/live/relay", {
      method: "POST",
      body: JSON.stringify({ sessionId: this.transport.session.session_id, token: this.transport.relayToken, ...body }),
      timeoutMs: 25_000,
    });
  }

  private apply(answer: RelayAnswer): void {
    for (const command of answer.commands ?? []) {
      if (this.closed) return;
      if (command.type === "close") {
        this.close();
        return;
      }
      const waiter = command.delegationId ? this.waiting.get(command.delegationId) : undefined;
      if (waiter) {
        this.waiting.delete(command.delegationId!);
        waiter(command.content);
        continue;
      }
      // A status note is for the agent to know, not to read out.
      this.session?.sendUserMessage(`${LIVE_UPDATE_PREFIX} ${command.content}`, { audio: command.kind !== "thinking" });
    }
  }
}

export function isRelayMicDenied(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "mic_permission_denied";
}
