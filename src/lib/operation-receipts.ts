import type { Message, OptionCardData } from "@/state/store";
import { PROFILE_REQUEST_FIELDS } from "../../shared/profile-request";
import { isToolStep } from "./activity-runs";
import { localDay } from "./transcript-derivations";

export type ReceiptField = { key: string; before?: unknown; after: unknown };
export type ReceiptTarget = { id: string; name: string; title?: string; action: "created" | "updated"; fields: ReceiptField[] };
export type BotOperationReceipt = { message: Message; card: OptionCardData; requestId: string; botId: string; threadId: string; targets: ReceiptTarget[]; canUndo: boolean; profile: boolean };

export function botOperationReceipt(message: Message): BotOperationReceipt | undefined {
  const card = message.kind === "options" ? message.card : undefined;
  if (!card?.autoApplied || card.answered !== "allow" || card.held || !card.requestId) return;
  const profile = card.profileRequest;
  if (profile) {
    const keys = [...PROFILE_REQUEST_FIELDS, "browserProfile" as const].filter((key) => profile.changes[key] !== undefined);
    if (!keys.length) return;
    return { message, card, requestId: card.requestId, botId: profile.botId, threadId: profile.threadId, canUndo: Boolean(profile.undo), profile: true,
      targets: [{ id: profile.targetBotId, name: profile.changes.name ?? profile.targetName, title: profile.changes.title ?? profile.before.title, action: "updated",
        fields: keys.map((key) => ({ key, ...(Object.hasOwn(profile.before, key) ? { before: profile.before[key] } : {}), after: profile.changes[key] })) }] };
  }
  const setup = card.teamSetupRequest;
  if (!setup || setup.deletion || setup.result?.state !== "applied" || !setup.result.bots.length || setup.result.bots.some((bot) => bot.action !== "created")) return;
  return { message, card, requestId: card.requestId, botId: setup.botId, threadId: setup.threadId, canUndo: Boolean(setup.undo), profile: false,
    targets: setup.result.bots.map((bot) => {
      const fields = setup.operations.find((operation) => operation.botId === bot.id)?.fields ?? {};
      return { id: bot.id, name: bot.name, title: fields.title, action: "created" as const,
        fields: Object.entries(fields).map(([key, after]) => ({ key, after })) };
    }) };
}

export function groupOperationReceipts(messages: readonly Message[], threadId: string, showToolCalls: boolean, boundaries: readonly (string | null | undefined)[] = [], sourceMessages: readonly Message[] = messages): Map<string, Message[] | null> {
  const grouped = new Map<string, Message[] | null>();
  const requests = new Map<string, string | undefined>();
  for (const message of sourceMessages) {
    const person = message.role === "user" && message.kind === "text" && !message.automated && !message.automation && !message.peerAsk && !message.from && !message.inbox;
    requests.set(message.id, message.requestMessageId ?? (message.role === "user" ? person ? message.id : undefined : message.parentId ? requests.get(message.parentId) : undefined));
  }
  let previous: { key: string; messages: Message[] } | undefined;
  for (const message of messages) {
    const receipt = botOperationReceipt(message);
    if (!receipt) {
      if (showToolCalls || !isToolStep(message)) previous = undefined;
      continue;
    }
    const source = message.turnId ? `turn:${message.turnId}` : message.requestMessageId ?? requests.get(message.id);
    const scoped = !message.inbox && !message.relay && !message.automation && !message.from && receipt.threadId === threadId;
    const key = receipt.profile && source && scoped
      ? JSON.stringify([source, receipt.botId, receipt.threadId, receipt.targets[0].id, localDay(message.at)]) : undefined;
    if (key && previous?.key === key && !boundaries.includes(message.id)) {
      previous.messages.push(message);
      grouped.set(message.id, null);
    } else {
      const rows = [message];
      grouped.set(message.id, rows);
      previous = key ? { key, messages: rows } : undefined;
    }
  }
  return grouped;
}

export function changedText(before: string, after: string): { before: [string, string, string]; after: [string, string, string] } {
  const old = Array.from(before), next = Array.from(after);
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let end = 0;
  while (end < old.length - start && end < next.length - start && old[old.length - end - 1] === next[next.length - end - 1]) end++;
  const parts = (text: string[]): [string, string, string] => [text.slice(0, start).join(""), text.slice(start, text.length - end).join(""), text.slice(text.length - end).join("")];
  return { before: parts(old), after: parts(next) };
}
