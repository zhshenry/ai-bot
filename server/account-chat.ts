import { canReadBotProfile } from "./bot-profile-access.ts";
import type { BotRecord, Message, Store } from "./store.ts";

interface ChatSource {
  botId: string;
  botName: string;
  threadId: string;
  task: string;
}

/** Account-wide reads expose conversation bodies, never execution records, memory files or tool traces. */
export function accountChatSources(store: Pick<Store, "bots" | "tasks">, from: BotRecord, shown: (id: string) => boolean, botId?: string): ChatSource[] {
  return store.bots.filter((bot) => (!botId || bot.id === botId) && canReadBotProfile(from, bot)).flatMap((bot) =>
    store.tasks(bot.id).filter((task) => !task.routineRunId && !task.openedBy && !task.outside && !task.botApi && !task.shared && !task.sharedChat && shown(task.threadId))
      .map((task) => ({ botId: bot.id, botName: bot.name, threadId: task.threadId, task: task.title })));
}

function chatBodies(messages: readonly Message[], botId: string) {
  const automated = new Set(messages.filter((line) => line.role === "user" && (line.automated || line.aside)).map((line) => line.id));
  return messages.filter((line) => line.kind === "text" && typeof line.text === "string" && line.text.trim()
    && !line.automated && !line.aside && !line.tool && !line.card && !line.textCode && !line.automation
    && !line.serverCard && !line.settingsCard && !line.webhookPost && !line.threadPost
    && (!line.from || line.from.botId === botId) && (!line.requestMessageId || !automated.has(line.requestMessageId)))
    .map((line) => ({ messageId: line.id, role: line.role, at: line.at, text: line.text! }));
}

export function searchAccountChat(sources: readonly ChatSource[], messages: (id: string) => readonly Message[], input: { query: string; since?: number; until?: number; limit: number }) {
  const words = input.query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  return sources.flatMap((source) => chatBodies(messages(source.threadId), source.botId)
    .filter((line) => (input.since === undefined || line.at >= input.since) && (input.until === undefined || line.at <= input.until)
      && words.every((word) => line.text.toLocaleLowerCase().includes(word)))
    .map((line) => {
      const matchAt = words.length ? line.text.toLocaleLowerCase().indexOf(words[0]!) : 0;
      const start = Math.max(0, matchAt - 100);
      return { ...source, messageId: line.messageId, role: line.role, at: line.at, snippet: line.text.slice(start, start + 500) };
    })).sort((a, b) => b.at - a.at).slice(0, input.limit);
}

export function readAccountChat(source: ChatSource, messages: readonly Message[], messageId: string) {
  const bodies = chatBodies(messages, source.botId);
  const index = bodies.findIndex((line) => line.messageId === messageId);
  if (index < 0) return null;
  const clip = (line: (typeof bodies)[number]) => ({ ...line, text: line.text.slice(0, 8_000), ...(line.text.length > 8_000 ? { truncated: true } : {}) });
  return { ...source, ...clip(bodies[index]!), context: bodies.slice(Math.max(0, index - 2), index + 3).filter((line) => line.messageId !== messageId).map(clip) };
}
