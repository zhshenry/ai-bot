export type ImChannelId = "feishu" | "weixin" | "qq";
export type ChannelConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting" | "failed";
export type FeishuIssue = "startup" | "auth" | "limit" | "rejected" | "retrying" | "connection" | "vault";

export interface ChannelAccount {
  id: string;
  openId: string;
  botId: string | null;
  pairedAt: number;
  group?: boolean;
  notifyBotId?: string;
  routedBotId?: string;
}

/** Owner-only settings response; saved platform credentials are never returned. */
export interface ChannelStatus {
  tables?: Array<{ id: string; name: string; tableId: string; botId: string; accountId?: string; writable: boolean }>;
  supported: boolean;
  enabled: boolean;
  appId: string;
  hasSecret: boolean;
  state: ChannelConnectionState;
  error: boolean;
  feishuIssue?: FeishuIssue;
  receptionBotId: string | null;
  accounts: ChannelAccount[];
  pendingPairings: number;
  pendingReplies: number;
  lastConversation?: { receivedAt: number; reply: "unconfirmed" | "accepted" | "failed"; replyAt?: number };
  bots: Array<{ id: string; name: string }>;
}

/** Owner-only, short-lived login view. Platform credentials and QR polling tokens stay on the server. */
export interface ChannelLoginStatus {
  id?: string;
  state: "idle" | "waiting" | "scanned" | "need-pin" | "confirmed" | "expired" | "failed";
  image?: string;
}
