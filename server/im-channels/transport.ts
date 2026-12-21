import { z } from "zod";
import type { ChannelConnectionState, FeishuIssue, ImChannelId } from "../../shared/im-channels.ts";

export interface AppCredentials { appId: string; appSecret: string }
export interface WeixinCredentials { botId: string; botToken: string; userId?: string; baseUrl: string }
export type ChannelCredentials = AppCredentials | WeixinCredentials;
export interface ReplyTarget { group?: boolean; openId: string; contextToken?: string; sequence?: number }
export interface ChannelConnector {
  instance: string;
  textField: "text" | "content";
  replyLimit: number;
  tools: readonly string[];
}

// Alternate message fields must not grant approvals, pair accounts or switch Bots.
export function mappedCommand(text: string) {
  return /^(?:\/|(?:allow|deny|answer|允许|拒绝|答复)\s)/i.test(text.trim());
}
export interface PrivateTextMessage { group?: boolean; media?: import("./qq-content.ts").QqMedia[]; quote?: string; messageId: string; chatId: string; openId: string; text: string; contextToken?: string }
export interface ChannelTransport {
  sendPrivate?(openId: string, text: string, uuid: string): Promise<void>;
  qq?: import("./qq.ts").QqActions;
  feishuIssue?(): FeishuIssue | undefined;
  start(): Promise<void>;
  close(): void;
  state(): ChannelConnectionState;
  reply(messageId: string, text: string, uuid: string, target?: ReplyTarget): Promise<void>;
}
export type ChannelTransportFactory = (credentials: ChannelCredentials, receive: (event: unknown) => void) => ChannelTransport | Promise<ChannelTransport>;

export function loopbackOrigin(value?: string): string | undefined {
  if (value && !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(value)) throw new Error("IM fixture requires a loopback origin");
  if (value && new URL(value).port !== value.split(":").at(-1)) throw new Error("Invalid fixture port");
  return value;
}
export function weixinOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || !/^(?:[a-z0-9-]+\.)*weixin\.qq\.com$/.test(url.hostname) || url.port || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error("Invalid Weixin API origin");
  return url.origin;
}
export function channelCredentials(channel: ImChannelId, value: unknown): ChannelCredentials {
  if (channel === "weixin") return z.object({ botId: z.string().min(1).max(200), botToken: z.string().min(1).max(4096), userId: z.string().min(1).max(200).optional(), baseUrl: z.string().transform(weixinOrigin) }).strict().parse(value);
  return z.object({ appId: z.string().regex(channel === "feishu" ? /^cli_[0-9a-fA-F]{16}$/ : /^\d{5,30}$/), appSecret: z.string().min(1).max(2000) }).strict().parse(value);
}
export const channelIdentity = (credentials: ChannelCredentials): string | undefined => "appId" in credentials ? credentials.appId : credentials.userId && JSON.stringify([credentials.botId, credentials.userId]);
