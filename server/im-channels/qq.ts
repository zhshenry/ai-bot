import { z } from "zod";
import { loopbackOrigin, type AppCredentials, type ChannelTransport, type PrivateTextMessage } from "./transport.ts";

const messageSchema = z.object({ kind: z.literal("c2c"), rawEventType: z.literal("C2C_MESSAGE_CREATE"), author: z.object({ id: z.string().min(1).max(200), isBot: z.boolean().optional() }), content: z.string().min(1).max(12_000), messageId: z.string().min(1).max(200), attachments: z.array(z.unknown()).optional() });
export function qqTextMessage(value: unknown): PrivateTextMessage | null {
  const result = messageSchema.safeParse(value); if (!result.success) return null;
  const message = result.data;
  return !message.author.isBot && !message.attachments?.length && message.content.trim() ? { messageId: message.messageId, openId: message.author.id, chatId: message.author.id, text: message.content } : null;
}
export async function createQqTransport(credentials: AppCredentials, receive: (event: unknown) => void, fixtureOrigin?: string): Promise<ChannelTransport> {
  const origin = loopbackOrigin(fixtureOrigin), { QQBot } = await import("@tencent-connect/qqbot-nodejs");
  const bot = new QQBot({ ...credentials, intents: 1 << 25, ...(origin ? { baseUrl: origin, tokenBaseUrl: origin } : {}), logger: { debug() {}, info() {}, warn() {}, error() {} }, userAgent: "AI-Bot" });
  let failed = false, closed = false;
  bot.on("message", (_context, message) => { receive(message); });
  bot.on("error", () => {});
  return {
    async start() { void bot.start().catch(() => { if (!closed) failed = true; }); },
    close() { closed = true; bot.stop(); },
    state: () => failed ? "failed" : bot.connectionState === "idle" ? "disconnected" : bot.connectionState === "resuming" ? "reconnecting" : bot.connectionState === "disconnected" ? "failed" : bot.connectionState,
    async reply(messageId, text, _uuid, target) {
      if (!target) throw new Error("QQ reply recipient unavailable");
      await bot.messageApi.sendRaw("c2c", target.openId, { appId: credentials.appId, clientSecret: credentials.appSecret }, { content: text, msg_type: 0, msg_id: messageId, msg_seq: target.sequence ?? 1 });
    },
  };
}
