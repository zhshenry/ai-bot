import type { ChannelConnectionState, FeishuIssue } from "../../shared/im-channels.ts";
import { mappedCommand, type ChannelConnector } from "./transport.ts";
import { receiveText } from "./adapter.ts";

export interface FeishuCredentials { appId: string; appSecret: string }
export interface FeishuTransport {
  start(): Promise<void>;
  close(): void;
  state(): ChannelConnectionState;
  feishuIssue(): FeishuIssue | undefined;
  sendPrivate?(openId: string, text: string, uuid: string): Promise<void>;
  reply(messageId: string, text: string, uuid: string): Promise<void>;
}
export type FeishuTransportFactory = (credentials: FeishuCredentials, receive: (event: unknown) => void) => FeishuTransport | Promise<FeishuTransport>;

export async function createFeishuTransport(credentials: FeishuCredentials, receive: (event: unknown) => void, fixtureOrigin?: string): Promise<FeishuTransport> {
  if (fixtureOrigin && !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(fixtureOrigin)) throw new Error("Feishu fixture requires a loopback origin");
  const { Client, Domain, EventDispatcher, LoggerLevel, WSClient } = await import("@larksuiteoapi/node-sdk");
  const logger = { debug() {}, error() {}, warn() {}, info() {}, trace() {} };
  const config = { ...credentials, domain: fixtureOrigin ?? Domain.Feishu, loggerLevel: LoggerLevel.error, logger };
  let failure: FeishuIssue = "connection";
  const client = new Client(config), socket = new WSClient({
    ...config, handshakeTimeoutMs: 15_000,
    onError: error => {
      // SDK 1.77.0 embeds the endpoint code in the error text. Never forward its message or URL.
      const code = /^pullConnectConfig failed: code=(\d+),/.exec(error.message)?.[1];
      failure = code === "514" ? "auth" : code === "1000040350" ? "limit" : code ? "rejected" : "connection";
    },
  });
  const dispatcher = new EventDispatcher({ logger }).register({ "im.message.receive_v1": event => { receive(event); } });
  return {
    start: () => socket.start({ eventDispatcher: dispatcher }),
    close: () => socket.close({ force: true }),
    feishuIssue() {
      const { state, reconnectAttempts } = socket.getConnectionStatus();
      if (state === "failed") return failure;
      if (state === "reconnecting" || (state === "connecting" && reconnectAttempts > 0)) return "retrying";
    },
    state: () => {
      const state = socket.getConnectionStatus().state;
      return state === "idle" ? "disconnected" : state;
    },
    async sendPrivate(openId, text, uuid) {
      const result = await client.im.v1.message.create({ params: { receive_id_type: "open_id" },
        data: { receive_id: openId, msg_type: "text", content: JSON.stringify({ text }), uuid } });
      if (result.code !== 0 || !result.data?.message_id) throw new Error("Feishu did not confirm the message");
    },
    async reply(messageId, text, uuid) {
      const result = await client.im.v1.message.reply({ path: { message_id: messageId }, data: { msg_type: "text", content: JSON.stringify({ text }), uuid } });
      if (result.code !== 0) throw new Error("Feishu refused the reply");
    },
  };
}

export interface FeishuTextMessage { messageId: string; chatId: string; openId: string; text: string }
const record = (value: unknown): Record<string, unknown> | null => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

export function feishuTextMessage(event: unknown, field: ChannelConnector["textField"] = "text"): FeishuTextMessage | null {
  const data = record(event), message = record(data?.message), sender = record(data?.sender), identity = record(sender?.sender_id);
  if (!message || sender?.sender_type !== "user" || message.chat_type !== "p2p" || message.message_type !== "text") return null;
  const { message_id: messageId, chat_id: chatId, content } = message, openId = identity?.open_id;
  if (![messageId, chatId, openId].every(value => typeof value === "string" && value.length > 0 && value.length <= 200) || typeof content !== "string" || content.length > 48_000) return null;
  try {
    const body = record(JSON.parse(content));
    const text = body?.text === undefined ? body?.[field] : body.text;
    if (body?.text === undefined && typeof text === "string" && mappedCommand(text)) return null;
    if (typeof text !== "string" || !text.trim() || text.length > 12_000) return null;
    const parsed = receiveText("feishu", text);
    return parsed ? { messageId: messageId as string, chatId: chatId as string, openId: openId as string, text: parsed.text } : null;
  } catch { return null; }
}
