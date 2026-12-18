import { loopbackOrigin, type AppCredentials, type ChannelTransport } from "./transport.ts";
export { qqTextMessage } from "./qq-content.ts";

export interface QqActions {
  typing(user: string, message: string, sequence: number): Promise<void>;
  frame(user: string, message: string, sequence: number, index: number, streamId: string | undefined, content: string, done: boolean): Promise<string>;
  recall(user: string): Promise<void>;
  image(user: string, message: string, sequence: number, bytes: Buffer, signal: AbortSignal): Promise<void>;
  file(user: string, message: string, text: string): Promise<void>;
  push(user: string, text: string): Promise<void>;
}

export async function createQqTransport(credentials: AppCredentials, receive: (event: unknown) => void, fixtureOrigin?: string): Promise<ChannelTransport> {
  const origin = loopbackOrigin(fixtureOrigin), { QQBot } = await import("@tencent-connect/qqbot-nodejs");
  const bot = new QQBot({ ...credentials, intents: 1 << 25, ...(origin ? { baseUrl: origin, tokenBaseUrl: origin } : {}), logger: { debug() {}, info() {}, warn() {}, error() {} }, userAgent: "AI-Bot" });
  const creds = { appId: credentials.appId, clientSecret: credentials.appSecret };
  const recent = new Map<string, { id: string; at: number }>();
  const remember = (user: string, id?: string) => {
    if (!closed && id && /^[\w.+=-]{1,512}$/.test(id) && id !== "." && id !== "..") recent.set(user, { id, at: Date.now() });
  };
  let failed = false, closed = false;
  bot.on("message", (_context, message) => { receive(message); });
  bot.on("error", () => {});
  return {
    async start() { void bot.start().catch(() => { if (!closed) failed = true; }); },
    close() { closed = true; recent.clear(); bot.stop(); },
    state: () => failed ? "failed" : bot.connectionState === "idle" ? "disconnected" : bot.connectionState === "resuming" ? "reconnecting" : bot.connectionState === "disconnected" ? "failed" : bot.connectionState,
    async reply(messageId, text, _uuid, target) {
      if (!target) throw new Error("QQ reply recipient unavailable");
      const sent = await bot.messageApi.sendRaw(target.group ? "group" : "c2c", target.openId, creds, { content: text, msg_type: 0, msg_id: messageId, msg_seq: target.sequence ?? 1 });
      if (!target.group && (target.sequence ?? 0) > 1) remember(target.openId, sent.id);
    },
    qq: {
      async typing(user, message, sequence) {
        await bot.messageApi.sendRaw("c2c", user, creds, { msg_type: 6, input_notify: { input_type: 1, input_second: 30 }, msg_id: message, msg_seq: sequence });
      },
      async frame(user, message, sequence, index, streamId, content, done) {
        const sent = await bot.messageApi.sendC2CStreamMessage(creds, user, {
          input_mode: "replace", input_state: done ? 10 : 1, content_type: "markdown", content_raw: content,
          msg_id: message, event_id: message, msg_seq: sequence, index, stream_msg_id: streamId,
        });
        const id = streamId ?? sent.id;
        if (!id) throw Error("Missing QQ stream ID");
        if (done) remember(user, id);
        return id;
      },
      async recall(user) {
        const entry = recent.get(user);
        if (!entry || Date.now() - entry.at > 120_000) throw Error("No recent QQ reply");
        recent.delete(user);
        await bot.recallMessage({ scope: "c2c", targetId: user }, entry.id);
      },
      async image(user, message, sequence, bytes, signal) {
        const upload = await bot.uploadMedia({ target: { scope: "c2c", targetId: user }, fileType: 1, buffer: bytes, srvSendMsg: false });
        signal.throwIfAborted();
        const sent = await bot.messageApi.sendRaw("c2c", user, creds, { msg_type: 7, media: { file_info: upload.file_info }, msg_id: message, msg_seq: sequence });
        remember(user, sent.id);
      },
      async file(user, message, text) {
        await bot.sendFile({ scope: "c2c", targetId: user, msgId: message }, { buffer: Buffer.from(text) }, { fileName: "AI-Bot.txt" });
      },
      async push(user, text) {
        await bot.sendText({ scope: "c2c", targetId: user }, text);
      },
    },
  };
}
