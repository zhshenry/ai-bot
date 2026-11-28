import { liveInstructions, type LiveBot, type LiveHistoryMessage } from "./live-call.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { LiveRelayEvent, LiveRelayCommand } from "../shared/wire.ts";
import type { LiveSocket } from "./live-call-controller.ts";

const MAX_QUEUED_COMMANDS = 50;

export const RELAY_POLL_MS = 15_000;

const SOCKET = { connecting: 0, open: 1, closed: 3 } as const;

const CLIENT_END_REASONS: Record<string, string> = {
  agent_hangup: "remote_hangup",
  conversation_timeout: "expired",
  connection_lost: "connection_lost",
};

export class LiveRelay implements LiveSocket {
  readyState: number = SOCKET.connecting;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readonly sessionId: string;
  private readonly token: Buffer;
  private readonly endSession: () => Promise<unknown>;
  private readonly forget: () => void;
  private queue: LiveRelayCommand[] = [];
  private waiter: (() => void) | null = null;
  private ended: Promise<unknown> | null = null;
  private received = 0;

  constructor(input: { sessionId: string; token: string; endSession: () => Promise<unknown>; forget: () => void }) {
    this.sessionId = input.sessionId;
    this.token = Buffer.from(input.token);
    this.endSession = input.endSession;
    this.forget = input.forget;
  }

  holds(token: string): boolean {
    const offered = Buffer.from(token);
    return offered.length === this.token.length && timingSafeEqual(offered, this.token);
  }

  send(data: string): void {
    if (this.readyState === SOCKET.closed) throw new Error("relay closed");
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    const kind = /^session\.(instructions|thinking|commentary)\.append$/.exec(String(event.type))?.[1] as "instructions" | "thinking" | "commentary" | undefined;
    if (kind) {
      if (typeof event.content !== "string" || !event.content) return;
      this.push({ type: "append", kind, content: event.content, delegationId: typeof event.delegation_id === "string" ? event.delegation_id : null });
      return;
    }
    if (event.type === "session.close") {
      this.push({ type: "close" });
      void this.end().then(() => this.deliver({ type: "session.closed" }));
    }
  }

  close(): void {
    if (this.readyState === SOCKET.closed) return;
    this.readyState = SOCKET.closed;
    this.queue.push({ type: "close" });
    this.wake();
    this.forget();
    void this.end();
  }

  /** The client's reports, in order. Before the client has joined only `connected`, `ended` and `error` count. */
  receive(events: LiveRelayEvent[], from = this.received): void {
    // A batch the client retries after a lost answer starts at events already taken; those are skipped.
    const fresh = events.slice(Math.max(0, this.received - from));
    this.received = Math.max(this.received, from + events.length);
    for (const event of fresh) {
      if (this.readyState === SOCKET.closed) return;
      if (event.type === "connected") {
        if (this.readyState !== SOCKET.connecting) continue;
        this.readyState = SOCKET.open;
        this.onopen?.({});
        continue;
      }
      if (event.type === "ended") {
        this.deliver({ type: "session.closed", ...(CLIENT_END_REASONS[event.reason] ? { reason: CLIENT_END_REASONS[event.reason] } : {}) });
        continue;
      }
      if (event.type === "error") {
        this.deliver({ type: "error", error: { code: event.code } });
        continue;
      }
      if (this.readyState !== SOCKET.open) continue;
      if (event.type === "heard") {
        // GPT-Live's deltas are fragments glued as sent; a whole Fish utterance needs its own space.
        this.deliver({ type: "session.input_transcript.delta", delta: `${event.text} `, start_ms: event.startMs, end_ms: event.endMs });
      } else if (event.type === "spoke") {
        this.deliver({ type: "session.output_transcript.delta", start_ms: event.startMs, end_ms: event.endMs });
      } else if (event.type === "delegate") {
        this.deliver({ type: "session.delegation.created", delegation: { id: event.id, target: "client" }, offset_ms: event.atMs });
      }
    }
  }

  /** The queued commands, waiting up to `waitMs` for one. A newer poll answers an older one with nothing. */
  async poll(waitMs: number): Promise<{ commands: LiveRelayCommand[]; closed: boolean }> {
    if (!this.queue.length && this.readyState !== SOCKET.closed && waitMs > 0) {
      this.wake();
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          if (this.waiter === done) this.waiter = null;
          resolve();
        };
        const timer = setTimeout(done, waitMs);
        timer.unref?.();
        this.waiter = done;
      });
    }
    const commands = this.queue.splice(0);
    return { commands, closed: this.readyState === SOCKET.closed };
  }

  private push(command: LiveRelayCommand): void {
    this.queue.push(command);
    if (this.queue.length > MAX_QUEUED_COMMANDS) this.queue.splice(0, this.queue.length - MAX_QUEUED_COMMANDS);
    this.wake();
  }

  private wake(): void {
    const waiter = this.waiter;
    this.waiter = null;
    waiter?.();
  }

  private deliver(event: Record<string, unknown>): void {
    if (this.readyState === SOCKET.closed) return;
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  private end(): Promise<unknown> {
    this.ended ??= this.endSession().catch(() => undefined);
    return this.ended;
  }
}

export class LiveRelays {
  private readonly relays = new Map<string, LiveRelay>();

  /** A relay for a session just created; its token goes only to the client that started the call. */
  open(sessionId: string, endSession: () => Promise<unknown>): { relay: LiveRelay; token: string } {
    const token = randomBytes(32).toString("base64url");
    this.relays.get(sessionId)?.close();
    const relay = new LiveRelay({ sessionId, token, endSession, forget: () => {
      if (this.relays.get(sessionId) === relay) this.relays.delete(sessionId);
    } });
    this.relays.set(sessionId, relay);
    return { relay, token };
  }

  socket(sessionId: string): LiveRelay {
    const relay = this.relays.get(sessionId);
    if (!relay) throw new Error("no relay for that session");
    return relay;
  }

  /** null unless the token is this session's. */
  find(sessionId: string, token: string): LiveRelay | null {
    const relay = this.relays.get(sessionId);
    return relay?.holds(token) ? relay : null;
  }
}

const HISTORY_MESSAGES = 8;

const HISTORY_MESSAGE_CHARS = 600;

const HISTORY_TOTAL_CHARS = 6_000;

export const LIVE_DELEGATE_TOOL = "delegate";

export const LIVE_UPDATE_PREFIX = "[AI Bot]";

export function liveConversationInstructions(bot: LiveBot, history: LiveHistoryMessage[], { cloudHome = false }: { cloudHome?: boolean } = {}): string {
  const lines = [
    liveInstructions(bot, { cloudHome }),
    "",
    `To delegate, call the \`${LIVE_DELEGATE_TOOL}\` tool with the user's request in their own words. Its result is what you learned or did; speak it naturally and briefly.`,
    `A user message that starts with ${LIVE_UPDATE_PREFIX} is not the user speaking: it is a later result or a status note from your work. Speak it to the user naturally, in the first person, without reading the prefix.`,
    "Do not end the call yourself. When the user asks to hang up, delegate it.",
  ];
  const recent = recentHistory(history);
  if (recent.length) {
    lines.push("", "The conversation so far, most recent last:");
    for (const message of recent) lines.push(`${message.role === "user" ? "User" : "You"}: ${message.text}`);
  }
  return lines.join("\n");
}

function recentHistory(history: LiveHistoryMessage[]): LiveHistoryMessage[] {
  const picked: LiveHistoryMessage[] = [];
  let total = 0;
  for (const message of [...history].reverse()) {
    if (picked.length >= HISTORY_MESSAGES) break;
    const text = message.text.replace(/\s+/g, " ").trim().slice(0, HISTORY_MESSAGE_CHARS);
    if (!text) continue;
    if (total + text.length > HISTORY_TOTAL_CHARS) break;
    total += text.length;
    picked.unshift({ role: message.role, text });
  }
  return picked;
}
