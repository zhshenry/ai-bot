import { botExecutionLine, type BotExchangeRef } from "../../shared/bot-exchange.ts";
import type { Bot, Message } from "@/state/store";

export interface BotExchangeGroup {
  messages: BotExchangeRef[];
}

export function botExchangeEvent(message: Message, botId: string): BotExchangeRef | undefined {
  const ref = message.botExchange;
  if (!ref?.source || botExecutionLine(message) || ref.from.botId === ref.to.botId) return;
  return ref.from.botId === botId || ref.to.botId === botId ? ref : undefined;
}

export function groupBotExchanges(messages: readonly Message[], bot: Pick<Bot, "id" | "name" | "color" | "threadId">, bots: readonly Bot[]): Map<string, BotExchangeGroup | null> {
  const groups = new Map<string, BotExchangeGroup | null>();
  const seen = new Set<string>();
  let last: BotExchangeGroup | undefined;
  let requestId: string | undefined;
  for (const message of messages) {
    if (botExecutionLine(message) || message.kind === "digest") continue;
    if (message.role === "user" && !message.peerAsk) requestId = message.id;
    const ref = message.botExchange ? botExchangeEvent(message, bot.id) : legacyExchange(message, bot, bots, requestId);
    if (ref) {
      if (seen.has(ref.id)) { groups.set(message.id, null); continue; }
      seen.add(ref.id);
      if (last?.messages[0].requestId === ref.requestId) {
        last.messages.push(ref);
        groups.set(message.id, null);
      } else {
        last = { messages: [ref] };
        groups.set(message.id, last);
      }
    } else if (message.kind !== "activity" || message.threadRef || message.comm || message.relay || message.checkBack || message.dataResult) {
      last = undefined;
    }
  }
  return groups;
}

function legacyExchange(message: Message, bot: Pick<Bot, "id" | "name" | "color" | "threadId">, bots: readonly Bot[], requestId: string | undefined): BotExchangeRef | undefined {
  if (message.relay) return;
  const incoming = message.peerAsk ?? (message.roomRequest && message.from);
  const outgoing = message.handoff && message.handoff.state !== "claimed" && message.handoff.state !== "failed" && message.from?.botId === bot.id ? message.threadRef : undefined;
  const peer = bots.find((candidate) => candidate.id === (incoming?.botId ?? outgoing?.botId));
  if (!peer || peer.id === bot.id || (!message.peerAsk && !message.roomRequest && !outgoing)) return;
  if (message.kind === "activity" && message.tool?.ok === false) return;
  const own = { botId: bot.id, name: bot.name, color: bot.color };
  const other = { botId: peer.id, name: peer.name, color: peer.color };
  const id = outgoing && message.handoff ? `${message.handoff.id}-request`
    : message.roomRequest ? `${message.roomRequest.id}-${message.roomRequest.phase}` : message.id;
  return { id, from: outgoing ? own : other, to: outgoing ? other : own, requestId: requestId ?? id,
    source: { threadId: bot.threadId, messageId: message.id } };
}
