import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import type { LivePcmSession } from "../shared/wire.ts";
import { doubaoFrame, parseDoubaoFrame } from "./doubao-live-protocol.ts";
import { LIVE_DELEGATE_TOOL } from "./live-relay.ts";
import type { LiveEndpoint } from "./live-call.ts";
import { isSameOrigin } from "./request-auth.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";
import type { Upgrades } from "./routes/upgrades.ts";

const PATH = /^\/api\/live\/audio\/([\w-]{1,100})$/;
const BUFFER_LIMIT = 512 * 1024;
const messageSchema = z.object({ type: z.string(), token: z.string().max(100).optional(), text: z.string().max(4000).optional(), audio: z.boolean().optional(), id: z.string().max(120).optional() }).strict();
const qwenEvent = z.object({ type: z.string(), delta: z.string().optional(), transcript: z.string().optional(), item_id: z.string().optional(), call_id: z.string().optional(), name: z.string().optional() });
const doubaoEvent = z.object({ text: z.string().optional(), content: z.string().optional(), question_id: z.string().optional(), tts_type: z.string().optional(), results: z.array(z.object({ text: z.string(), is_interim: z.boolean().optional() })).optional() });
type Emit = (value: Record<string, unknown> | Buffer) => void;
type Connect = (url: string, headers: Record<string, string>) => WebSocket;
export interface DomesticLiveInput { endpoint: LiveEndpoint; key: string; instructions: string; voice: string }

export function qwenLiveSetup(input: DomesticLiveInput): Record<string, unknown> {
  return { type: "session.update", session: { modalities: ["text", "audio"], voice: input.voice,
    audio: { input: { format: { type: "pcm", sample_rate: 16000 } }, output: { format: { type: "pcm", sample_rate: 24000 }, voice: input.voice } },
    input_audio_transcription: { model: "qwen3-asr-flash-realtime" }, instructions: input.instructions,
    turn_detection: { type: "server_vad", threshold: 0.5, silence_duration_ms: 800 },
    tools: [{ type: "function", function: { name: LIVE_DELEGATE_TOOL, description: "Ask the Bot to carry out the user's request.", parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } } }],
  } };
}

export class DomesticLiveConnection {
  private readonly socket: WebSocket;
  private readonly input: DomesticLiveInput;
  private readonly emit: Emit;
  private readonly ended: () => void;
  private readonly sessionId = randomUUID();
  private ready = false;
  private closed = false;
  private heard = "";
  private segment = 0;
  private said = "";
  private doubaoReadout = false;
  private responding = false;
  private responsePending = false;
  private readonly pendingTools = new Set<string>();
  private readonly timer: ReturnType<typeof setTimeout>;

  constructor(input: DomesticLiveInput, emit: Emit, ended: () => void, connect: Connect = (url, headers) => new WebSocket(url, { headers, followRedirects: false, handshakeTimeout: 15_000, maxPayload: BUFFER_LIMIT })) {
    this.input = input; this.emit = emit; this.ended = ended;
    const qwen = input.endpoint.provider === "qwen";
    const url = new URL(input.endpoint.apiBase);
    if (qwen) url.searchParams.set("model", input.endpoint.model);
    this.socket = connect(url.href, qwen ? { authorization: `Bearer ${input.key}` } : {
      "X-Api-App-ID": input.endpoint.appId!, "X-Api-Access-Key": input.key,
      "X-Api-Resource-Id": "volc.speech.dialog", "X-Api-App-Key": "PlgvMymc7f3tQnJ6", "X-Api-Connect-Id": randomUUID(),
    });
    this.timer = setTimeout(() => this.fail(), 20_000); this.timer.unref?.();
    this.socket.on("open", () => qwen ? this.post(qwenLiveSetup(input)) : this.postDoubao(1, {}));
    this.socket.on("message", (data) => {
      try {
        if (qwen) this.qwen(data.toString());
        else this.doubao(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
      }
      catch { this.fail(); }
    });
    this.socket.on("error", () => this.fail());
    this.socket.on("close", () => this.close());
  }

  audio(bytes: Buffer): void {
    if (!this.ready || this.closed) return;
    if (!bytes.length || bytes.length % 2 || bytes.length > 6400 || this.socket.bufferedAmount > BUFFER_LIMIT) return this.fail();
    if (this.input.endpoint.provider === "qwen") this.post({ type: "input_audio_buffer.append", audio: bytes.toString("base64") });
    else for (let offset = 0; offset < bytes.length; offset += 640) this.postDoubao(200, bytes.subarray(offset, offset + 640));
  }

  message(input: z.infer<typeof messageSchema>): void {
    if (!this.ready || this.closed || !input.text) return;
    if (this.input.endpoint.provider === "doubao") {
      if (input.audio !== false) this.postDoubao(500, { start: true, content: input.text, end: true });
      return;
    }
    if (input.type === "reply" && input.id && this.pendingTools.delete(input.id)) this.post({ type: "conversation.item.create", item: { type: "function_call_output", call_id: input.id, output: input.text } });
    else if (input.type === "text") this.post({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: input.text }] } });
    else return;
    if (input.audio !== false) { this.responsePending = true; this.respond(); }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timer);
    if (this.input.endpoint.provider === "doubao" && this.socket.readyState === WebSocket.OPEN) { this.postDoubao(102, {}); this.postDoubao(2, {}); }
    this.socket.terminate(); this.pendingTools.clear(); this.ended();
  }

  private post(value: Record<string, unknown>): void { if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(value)); }
  private postDoubao(event: number, value: Record<string, unknown> | Buffer): void { if (this.socket.readyState === WebSocket.OPEN) this.socket.send(doubaoFrame(event, value, this.sessionId)); }
  private fail(): void { if (!this.closed) this.emit({ type: "error", code: "domestic_live_failed" }); this.close(); }
  private connected(): void { if (this.ready) return; this.ready = true; clearTimeout(this.timer); this.emit({ type: "ready" }); }
  private respond(): void {
    if (!this.responsePending || this.responding) return;
    this.responsePending = false; this.responding = true; this.post({ type: "response.create" });
  }

  private qwen(raw: string): void {
    const event = qwenEvent.parse(JSON.parse(raw));
    if (event.type === "error") return this.fail();
    if (event.type === "session.updated") return this.connected();
    if (!this.ready) return;
    if (event.type === "response.created") this.responding = true;
    else if (event.type === "input_audio_buffer.speech_started") {
      this.said = ""; this.responsePending = false; this.pendingTools.clear(); this.emit({ type: "interrupt" });
    }
    else if (event.type === "conversation.item.input_audio_transcription.completed" && event.transcript) this.emit({ type: "heard", text: event.transcript.slice(0, 2000), final: true, id: event.item_id || `q${++this.segment}` });
    else if (event.type === "response.audio.delta" && event.delta) this.emit(Buffer.from(event.delta, "base64"));
    else if ((event.type === "response.audio_transcript.delta" || event.type === "response.text.delta") && event.delta) {
      this.said = (this.said + event.delta).slice(-4000); this.emit({ type: "said", text: this.said });
    } else if (event.type === "response.function_call_arguments.done" && event.name === LIVE_DELEGATE_TOOL && event.call_id && /^[\w.:-]{1,120}$/.test(event.call_id)) {
      if (this.pendingTools.size >= 20 || this.pendingTools.has(event.call_id)) return;
      this.pendingTools.add(event.call_id); this.emit({ type: "delegate", id: event.call_id });
    } else if (event.type === "response.done") { this.responding = false; this.said = ""; this.emit({ type: "done" }); this.respond(); }
  }

  private doubao(bytes: Buffer): void {
    const frame = parseDoubaoFrame(bytes);
    if (frame.sessionId && frame.sessionId !== this.sessionId) throw new Error("wrong realtime session");
    if (frame.event === 51 || frame.event === 153) return this.fail();
    if (frame.event === 50) {
      this.postDoubao(100, { asr: { extra: {} }, tts: { speaker: this.input.voice, extra: {}, audio_config: { channel: 1, format: "pcm_s16le", sample_rate: 24000 } },
        dialog: { system_role: this.input.instructions, ...(this.input.endpoint.model === "2.2.0.0" ? { character_manifest: this.input.instructions } : {}), extra: { model: this.input.endpoint.model, input_mod: "keep_alive" } } });
      return;
    }
    if (frame.event === 150) return this.connected();
    if (frame.event === 152 || frame.event === 52) return this.close();
    if (!this.ready) return;
    if (frame.event === 352) { if (this.doubaoReadout) this.emit(frame.payload); return; }
    const body = frame.json ? doubaoEvent.parse(JSON.parse(frame.payload.toString("utf8"))) : {};
    if (frame.event === 450) { this.heard = ""; this.doubaoReadout = false; ++this.segment; this.emit({ type: "interrupt" }); }
    else if (frame.event === 451) {
      this.heard = body.results?.map((entry) => entry.text).join("").slice(0, 2000) || this.heard;
      if (this.heard) this.emit({ type: "heard", text: this.heard, final: false, id: `d${this.segment}` });
    } else if (frame.event === 459 && this.heard) {
      this.emit({ type: "heard", text: this.heard, final: true, id: `d${this.segment}` });
      // Doubao has no Function Calling event: recognized speech is handled by the same Bot delegation path.
      this.emit({ type: "delegate", id: `d${this.segment}` }); this.heard = "";
    } else if (frame.event === 350) {
      this.doubaoReadout = body.tts_type === "chat_tts_text";
      if (this.doubaoReadout && body.text) this.emit({ type: "said", text: body.text });
    } else if (frame.event === 359) { this.doubaoReadout = false; this.emit({ type: "done" }); }
  }
}

export class DomesticLiveMedia {
  private readonly sessions = new Map<string, { token: Buffer; input: DomesticLiveInput; close: () => void; joined: boolean; timer: ReturnType<typeof setTimeout> }>();
  private readonly sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16 * 1024 });
  readonly route: RouteHandler;
  private readonly allowed: (auth: Parameters<RouteHandler>[0]["auth"]) => boolean;
  private readonly connect?: Connect;

  constructor(upgrades: Upgrades, allowed: (auth: Parameters<RouteHandler>[0]["auth"]) => boolean, connect?: Connect) {
    this.allowed = allowed; this.connect = connect;
    upgrades.route((path) => PATH.test(path));
    this.route = async ({ req, res, path, method, auth, json }) => {
      const id = PATH.exec(path)?.[1];
      if (!id) return PASS;
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      if (!allowed(auth) || !isSameOrigin(req)) return json(res, 403, { error: "Call access refused" });
      const session = this.sessions.get(id), pending = upgrades.pending(req);
      if (!session || session.joined) return json(res, 404, { error: "That call is not running" });
      if (!pending) return json(res, 426, { error: "WebSocket upgrade required" });
      pending.release();
      this.sockets.handleUpgrade(req, pending.socket, pending.head, (client) => {
        let connection: DomesticLiveConnection | null = null;
        const authTimer = setTimeout(() => client.terminate(), 5000); authTimer.unref();
        client.on("error", () => client.terminate());
        client.on("close", () => { clearTimeout(authTimer); if (connection) this.close(id); });
        client.on("message", (data, binary) => {
          try {
            if (!this.allowed(auth)) return client.terminate();
            if (connection) {
              if (binary) connection.audio(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
              else connection.message(messageSchema.parse(JSON.parse(data.toString())));
              return;
            }
            if (binary) return client.terminate();
            const message = messageSchema.parse(JSON.parse(data.toString())), token = Buffer.from(message.token ?? "");
            if (message.type !== "join" || session.joined || this.sessions.get(id) !== session || token.length !== session.token.length || !timingSafeEqual(token, session.token)) return client.terminate();
            session.joined = true; clearTimeout(session.timer); clearTimeout(authTimer);
            session.close = () => { connection?.close(); client.terminate(); };
            connection = new DomesticLiveConnection(session.input, (value) => {
              if (client.readyState !== WebSocket.OPEN) return;
              if (client.bufferedAmount > BUFFER_LIMIT) return this.close(id);
              client.send(Buffer.isBuffer(value) ? value : JSON.stringify(value));
            }, () => { client.close(1000); this.close(id); }, this.connect);
          } catch { if (session.joined) this.close(id); client.terminate(); }
        });
      });
    };
  }

  open(id: string, input: DomesticLiveInput): LivePcmSession {
    const token = randomBytes(32).toString("base64url");
    const timer = setTimeout(() => this.close(id), 30_000); timer.unref();
    this.sessions.set(id, { token: Buffer.from(token), input, close: () => {}, joined: false, timer });
    return { session_id: id, path: `/api/live/audio/${id}`, token };
  }

  close(id: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    this.sessions.delete(id); clearTimeout(session.timer); session.close();
  }
}
