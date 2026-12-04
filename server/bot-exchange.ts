import { botExecutionLine, type BotExchangeLine, type BotExchangePage } from "../shared/bot-exchange.ts";
import { withoutDeliveredNote } from "./peer-provenance.ts";
import type { BotRecord, Store } from "./store.ts";

export function readBotExchange(store: Pick<Store, "tasks" | "messagesFor">, bots: readonly [BotRecord, BotRecord],
  readable: (threadId: string) => boolean,
  query: { around?: string; before?: string; after?: string; limit?: number } = {}): BotExchangePage | null {
  const lines = new Map<string, BotExchangeLine>();
  for (const owner of bots) {
    const peer = bots.find((bot) => bot.id !== owner.id)!;
    for (const task of store.tasks(owner.id)) {
      if (!readable(task.threadId)) continue;
      let legacyAsk: string | undefined;
      for (const message of store.messagesFor(task.threadId)) {
        if (message.relay) { legacyAsk = undefined; continue; }
        if (botExecutionLine(message)) continue;
        const ref = message.botExchange;
        if (ref) {
          legacyAsk = undefined;
          if (ref.source?.threadId !== task.threadId || ref.source.messageId !== message.id) continue;
          if (!bots.every((bot) => ref.from.botId === bot.id || ref.to.botId === bot.id) || ref.from.botId === ref.to.botId) continue;
          lines.set(ref.id, { id: ref.id, threadId: task.threadId, messageId: message.id, from: ref.from, to: ref.to,
            at: message.at, text: withoutDeliveredNote(message.text ?? message.tool?.output ?? ""), attachments: message.attachments });
          continue;
        }
        const incoming = message.peerAsk?.botId === peer.id || (message.from?.botId === peer.id && message.roomRequest);
        if (message.role === "user" || message.peerAsk || message.roomRequest?.phase === "request") legacyAsk = incoming && message.role === "user" ? message.id : undefined;
        const answer = message.role === "bot" && message.kind === "text" && legacyAsk
          && (!message.from || message.from.botId === owner.id) && (!message.requestMessageId || message.requestMessageId === legacyAsk);
        if (!incoming && !answer) continue;
        const text = withoutDeliveredNote(message.text ?? (message.tool?.ok ? message.tool.output : "") ?? "").trim();
        if (!text && !message.attachments?.length) continue;
        const from = incoming ? peer : owner, to = incoming ? owner : peer;
        const id = message.roomRequest ? `${message.roomRequest.id}-${message.roomRequest.phase}` : message.id;
        lines.set(id, { id, threadId: task.threadId, messageId: message.id,
          from: { botId: from.id, name: from.name, color: from.color }, to: { botId: to.id, name: to.name, color: to.color },
          at: message.at, text, attachments: message.attachments });
      }
    }
  }
  const ordered = [...lines.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const limit = query.limit ?? 50;
  const cursor = query.around ?? query.before ?? query.after;
  const index = cursor === undefined ? -1 : ordered.findIndex((line) => line.id === cursor || line.messageId === cursor);
  if (cursor !== undefined && index < 0) return null;
  const start = query.before ? Math.max(0, index - limit) : query.after ? index + 1
    : query.around ? Math.max(0, Math.min(index - Math.floor(limit / 2), ordered.length - limit)) : Math.max(0, ordered.length - limit);
  const end = query.before ? index : Math.min(ordered.length, start + limit);
  return { messages: ordered.slice(start, end), hasEarlier: start > 0, hasLater: end < ordered.length };
}
