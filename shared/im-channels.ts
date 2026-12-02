export type ImChannelId = "feishu" | "weixin" | "qq";
export type ChannelConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting" | "failed";

export interface ChannelAccount {
  id: string;
  openId: string;
  botId: string | null;
  pairedAt: number;
}

/** Owner-only settings response; saved platform credentials are never returned. */
export interface ChannelStatus {
  supported: boolean;
  enabled: boolean;
  appId: string;
  hasSecret: boolean;
  state: ChannelConnectionState;
  error: boolean;
  receptionBotId: string | null;
  accounts: ChannelAccount[];
  pendingPairings: number;
  pendingReplies: number;
  bots: Array<{ id: string; name: string }>;
}

/** Owner-only, short-lived login view. Platform credentials and QR polling tokens stay on the server. */
export interface ChannelLoginStatus {
  id?: string;
  state: "idle" | "waiting" | "scanned" | "need-pin" | "confirmed" | "expired" | "failed";
  image?: string;
}
