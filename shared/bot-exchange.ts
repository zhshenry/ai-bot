import type { MausColor, WireMessage } from "./wire.ts";

/** One delivered Bot message, linked from the sender's and recipient's timelines. */
export interface BotExchangeRef {
  id: string;
  from: { botId: string; name: string; color: MausColor };
  to: { botId: string; name: string; color: MausColor };
  requestId: string;
  /** Present once delivery has stored the original message. */
  source?: { threadId: string; messageId: string };
}

/** A readable original, with attachment access scoped to its source message. */
export interface BotExchangeLine {
  id: string;
  threadId: string;
  messageId: string;
  from: BotExchangeRef["from"];
  to: BotExchangeRef["to"];
  at: number;
  text: string;
  attachments?: WireMessage["attachments"];
}

/** A page around an original message, or before/after a previously returned message. */
export interface BotExchangePage {
  messages: BotExchangeLine[];
  hasEarlier: boolean;
  hasLater: boolean;
}

export function botExecutionLine(message: Pick<WireMessage, "text" | "peerAsk" | "runRecovery" | "automated">): boolean {
  if (message.runRecovery || message.peerAsk?.recovery || message.peerAsk?.incident) return true;
  return Boolean(message.peerAsk && message.text?.startsWith("[From AI Bot · retry · information only"))
    || Boolean(message.automated && message.text?.startsWith("[AI Bot started this again by itself, once:"));
}
