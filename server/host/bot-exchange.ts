import type { BotExchangeRef } from "../../shared/bot-exchange.ts";
import type { Message, Store } from "../store.ts";
import { sentRow } from "./handoff-sent.ts";

type ExchangeStore = Pick<Store, "appendMessage" | "patchMessage" | "messagesFor" | "taskByThread">;

export function botExchangeRef(id: string, requestId: string, from: { id: string; name: string; color: BotExchangeRef["from"]["color"] }, to: { id: string; name: string; color: BotExchangeRef["to"]["color"] }): BotExchangeRef {
  return { id, requestId, from: { botId: from.id, name: from.name, color: from.color }, to: { botId: to.id, name: to.name, color: to.color } };
}

export function recordBotExchange(store: ExchangeStore, input: {
  ref: BotExchangeRef;
  threadId: string;
  message: Message;
  mirrorThreadId: string;
  mirrorMessageId?: string;
  language?: string;
}): void {
  const { ref, threadId, message, mirrorThreadId, language } = input;
  if (ref.from.botId === ref.to.botId) return;
  const delivered: BotExchangeRef = { ...ref, source: { threadId, messageId: message.id } };
  store.patchMessage(threadId, message.id, { botExchange: delivered });
  const prior = store.messagesFor(mirrorThreadId).find((row) => row.botExchange?.id === ref.id || row.id === input.mirrorMessageId);
  if (prior) {
    store.patchMessage(mirrorThreadId, prior.id, { botExchange: delivered });
    return;
  }
  store.appendMessage(mirrorThreadId, {
    ...sentRow({ sender: { id: ref.from.botId, name: ref.from.name, color: ref.from.color }, recipient: { id: ref.to.botId, name: ref.to.name, color: ref.to.color },
      threadId, via: "direct", language, title: store.taskByThread(ref.to.botId, threadId)?.title }),
    botExchange: delivered,
  });
}

export function deliverBotExchange(store: ExchangeStore, input: { ref: BotExchangeRef; text: string; threadId: string; mirrorThreadId: string }): void {
  const message = store.messagesFor(input.threadId).find((row) => row.botExchange?.id === input.ref.id)
    ?? store.appendMessage(input.threadId, { role: "bot", kind: "activity", text: input.text, from: input.ref.from });
  recordBotExchange(store, { ...input, message });
}
