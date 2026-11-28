/** A Live call as the wire carries it: its state, the record a finished call
 * leaves, and the non-secret Live settings. Types only; `wire.ts` re-exports them. */

/** Which app holds the microphone of a Live call: the desktop app (its own
 * page or a server's page in it), a web browser, or a phone. Self-declared;
 * for display and logs only. The phone apps show a value they do not know as
 * "another device". */
export type LiveClient = "desktop" | "web" | "ios" | "android";
export type LiveCallStatus = "connecting" | "live" | "ending" | "ended";
/** Why a call ended. "signed-out": the sign-in or paired phone that started
 * it was signed out, revoked or unpaired. A client that does not know a
 * reason shows the call's `error` text, or plain "Call ended.". */
export type LiveEndReason =
  | "hung-up" | "idle" | "expired" | "content" | "remote-hangup" | "connection-lost"
  | "sideband-lost" | "deleted" | "shutdown" | "signed-out" | "error";

/** The one Live call a harness runs. Never carries the key or any speech. */
export interface LiveCallState {
  callId: string;
  botId: string;
  threadId: string;
  client: LiveClient;
  voice: string;
  /** epoch ms when the session was created */
  startedAt: number;
  status: LiveCallStatus;
  endReason?: LiveEndReason;
  /** short, user-facing; present when the call ended on a problem */
  error?: string;
}

/** A line the bot said aloud on a Live call: when it began (epoch ms) and its words. */
export interface LiveSpokenLine {
  at: number;
  text: string;
}

/** One finished Live call, written once when a call that went live ends. Of what was said it carries only the bot's own
 * spoken lines; the person's words stay in the chat as the requests the bot received. */
export interface LiveCallRecord {
  callId: string;
  botId: string;
  client: LiveClient;
  /** epoch ms, = LiveCallState.startedAt */
  startedAt: number;
  /** epoch ms when the call ended */
  endedAt: number;
  /** whole seconds: OpenAI usage seconds when given, else wall clock */
  seconds: number;
  endReason: LiveEndReason;
  /** only when LLM thread titles are on and the engine can generateText */
  title?: string;
  /** what the bot said aloud, in order; absent when the voice session sent no words (Fish, Gemini, ElevenLabs) */
  spoken?: LiveSpokenLine[];
}

/** The realtime provider. Qwen and Doubao use a server-held native WebSocket; the client receives a local media capability. */
export type LiveProvider = "off" | "openai" | "azure" | "gemini" | "custom" | "qwen" | "doubao";

/** `live` is endpoint-bound; `openai` is the shared OpenAI key; `gemini` is the shared Gemini key.
 * Qwen and Doubao each use their dedicated realtime credential. */
export type LiveKeySource = "live" | "openai" | "gemini" | "qwen" | "doubao";

/** Non-secret Live settings, as GET /api/config and PATCH /api/live/settings report them. */
export interface LiveSettings {
  /** A Live call has everything it needs: a key (`keySource` says which; never the key itself), and for Azure a valid endpoint and deployment. */
  configured: boolean;
  keySource?: LiveKeySource;
  /** Absent means OpenAI. Other providers never use the OpenAI key. */
  provider?: LiveProvider;
  /** The selected realtime model, independent of the chat model. */
  model?: string;
  /** The Azure resource endpoint as saved, e.g. `https://my-resource.openai.azure.com`. Not a secret. */
  azureEndpoint?: string;
  /** The Azure deployment of gpt-live-1; empty means "gpt-live-1". */
  azureDeployment?: string;
  /** The custom endpoint as saved, e.g. `https://gateway.example.com/v1`. Not a secret. */
  customEndpoint?: string;
  /** The model a custom endpoint's calls use; empty means "gpt-live-1". */
  customModel?: string;
  voice: string;
  /** The Gemini Live voice for "gemini" calls; absent means Gemini's default. */
  geminiVoice?: string;
  /** Domestic call configuration; supplier API credentials are never returned. */
  qwenUrl?: string;
  doubaoAppId?: string;
  domesticVoice?: string;
  readTypedReplies: boolean;
  idleMinutes: number;
}

/** A Gemini Live session the client opens itself: `token` is a single-use Gemini ephemeral token (`auth_tokens/…`) whose
 * setup (model, instructions, tools) the harness locked when it created it, so the client's own setup is ignored. Holds no API key. */
export interface LiveGeminiSession {
  /** The harness's own id for the call's relay; Gemini has none before the client connects. */
  session_id: string;
  token: string;
  /** The BidiGenerateContentConstrained WebSocket, without the token. */
  ws_url: string;
  /** e.g. `models/gemini-3.8-live` */
  model: string;
  /** ISO time by which the client must connect */
  expires_at: string;
}

/** A "gemini" call's transport, answered only to the client that started the call; it relays as a "fish" call does. */
export interface LiveGeminiTransport {
  type: "gemini";
  session: LiveGeminiSession;
  relayToken: string;
}

/** A one-use local media connection. `token` authorizes only this call and expires on hangup. */
export interface LivePcmSession {
  session_id: string;
  path: string;
  token: string;
}

export interface LivePcmTransport {
  type: "pcm";
  session: LivePcmSession;
  relayToken: string;
}

/** What the client of a "fish", "gemini" or "elevenlabs" call reports on POST /api/live/relay. Times are ms since the client joined the session. */
export type LiveRelayEvent =
  | { type: "connected" }
  | { type: "heard"; text: string; startMs: number; endMs: number }
  | { type: "spoke"; startMs: number; endMs: number }
  | { type: "delegate"; id: string; atMs: number }
  | { type: "ended"; reason: string }
  | { type: "error"; code: string };

/** What the harness hands the client of a relayed ("fish", "gemini" or "elevenlabs") call: words for the agent to speak or know (`kind` as on GPT-Live), or the end of the call. */
export type LiveRelayCommand =
  | { type: "append"; kind: "instructions" | "thinking" | "commentary"; content: string; delegationId: string | null }
  | { type: "close" };
