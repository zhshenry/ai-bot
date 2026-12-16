import { welinkSendFields } from "../../shared/welink-send";
import type { Message } from "@/state/store";

export interface CommunicationContent {
  kind: "message" | "mail";
  direction: "draft" | "received";
  text: string;
  from?: string;
  senderName?: string;
  isSelf?: boolean;
  messageId?: string;
  sourceId?: string;
  bodyKey?: string;
  pageQuery?: string;
  conversationName?: string;
  quotedText?: string;
  incompleteFields?: boolean;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  time?: number;
  conversation?: string;
  partial?: boolean;
  previewOnly?: boolean;
  hasAttachments?: boolean;
  attachments?: Array<{ name: string; size: number }>;
}

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): string[] | undefined => Array.isArray(value) && value.every(item => typeof item === "string") ? value : undefined;
const toolName = (value?: string) => value?.startsWith("welink_") ? value.slice("welink_".length).toUpperCase() : value?.replace(/^mcp__welink__/, "");

function decoded(text: string | undefined): Record<string, unknown> | undefined {
  let value: unknown = text;
  for (let depth = 0; depth < 5; depth++) {
    if (typeof value === "string") { try { value = JSON.parse(value); } catch { return; } }
    if (!object(value) || value.ok === false || value.isError === true) return;
    if (typeof value.kind === "string") return value;
    if (typeof value.result === "string" || object(value.result)) { value = value.result; continue; }
    if (Array.isArray(value.content) && value.content.length === 1 && object(value.content[0]) && value.content[0].type === "text") { value = value.content[0].text; continue; }
    return value;
  }
}

function calledTool(name: string, input: Record<string, unknown> | undefined) {
  return name === "call_tool" && typeof input?.name === "string" && object(input.arguments)
    ? { name: toolName(input.name), input: input.arguments } : { name: toolName(name), input };
}

export function communicationDraft(message: Message): CommunicationContent | undefined {
  const card = message.card;
  if (message.kind !== "options" || !card?.requestId || card.yourComputer || card.outboundRequest) return;
  const name = toolName(card.tool === "tool" ? card.title : card.tool);
  const input = decoded(card.subtitle);
  if (!input) return;
  if (name === "WELINK_MAIL_SEND_MESSAGE" && typeof input.subject === "string" && typeof input.text === "string" && strings(input.to)?.length) {
    if (Object.keys(input).some(key => !["to", "cc", "bcc", "subject", "text"].includes(key))) return;
    if (input.cc !== undefined && !strings(input.cc) || input.bcc !== undefined && !strings(input.bcc)) return;
    return { kind: "mail", direction: "draft", text: input.text, to: strings(input.to), cc: strings(input.cc), bcc: strings(input.bcc), subject: input.subject };
  }
  const fields = name === "WELINK_WRITE" && welinkSendFields(input);
  if (fields) return { kind: "message", direction: "draft", text: fields.text, to: [fields.recipient] };
}

export function isCommunicationActivity(message: Message): boolean {
  if (message.kind !== "activity" || message.tool?.ok !== true || message.tool.partial) return false;
  if (message.tool.name !== "call_tool" && !toolName(message.tool.name)?.startsWith("WELINK_")) return false;
  const { name, input } = calledTool(message.tool.name, decoded(message.tool.input));
  if (name === "WELINK_MAIL_GET_MESSAGE" || name === "WELINK_MAIL_LIST_MESSAGES") return true;
  return name === "WELINK_READ" && Boolean(input && (input.service === "im" && ["query-history-message", "query-recent-conversation"].includes(String(input.subcommand)) || input.service === "mail" && ["list", "get"].includes(String(input.subcommand))));
}

function address(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!object(value)) return;
  return [value.name, value.address ?? value.emailAddress].filter(item => typeof item === "string" && item).join(" · ") || undefined;
}

const recipients = (value: unknown) => Array.isArray(value) ? value.map(address).filter((item): item is string => item !== undefined) : undefined;

function received(value: Record<string, unknown>, mail: boolean, context = value): CommunicationContent | undefined {
  const text = typeof value.text === "string" ? value.text : typeof value.preview === "string" ? value.preview : undefined;
  if (text === undefined) return;
  const attachments = Array.isArray(value.attachments) ? value.attachments.filter(object).filter(item => typeof item.name === "string" && typeof item.size === "number" && item.size >= 0).map(item => ({ name: item.name as string, size: item.size as number })) : undefined;
  return { kind: mail ? "mail" : "message", direction: "received", text,
    bodyKey: typeof value.bodyKey === "string" && value.bodyKey || undefined,
    conversationName: typeof value.conversationName === "string" ? value.conversationName : undefined,
    quotedText: typeof value.quotedText === "string" ? value.quotedText : undefined,
    incompleteFields: value.subjectTruncated === true || Number(value.omittedRecipients) > 0 || Number(value.omittedAttachments) > 0,
    isSelf: mail ? context.mailboxVerified === true && typeof context.mailbox === "string" && !!context.mailbox &&
      object(value.from) && String(value.from.address ?? value.from.emailAddress ?? "").toLowerCase() === context.mailbox.toLowerCase() : value.isSelf === true,
    previewOnly: context.kind === "welink-mail-messages",
    hasAttachments: value.hasAttachments === true,
    messageId: typeof value.id === "string" ? value.id : undefined,
    from: address(value.from ?? value.sender), senderName: typeof value.senderName === "string" ? value.senderName : object(value.from) && typeof value.from.name === "string" ? value.from.name : undefined,
    to: recipients(value.to), cc: recipients(value.cc), subject: typeof value.subject === "string" ? value.subject : undefined,
    time: typeof value.time === "number" && Number.isFinite(value.time) ? value.time : typeof value.dateTimeReceived === "string" && Number.isFinite(Date.parse(value.dateTimeReceived)) ? Date.parse(value.dateTimeReceived) : undefined,
    conversation: mail ? typeof value.conversationId === "string" ? value.conversationId : undefined : typeof value.conversation === "string" ? value.conversation : undefined,
    partial: value.nextOffset != null || typeof value.offset === "number" && value.offset > 0 || value.readRequired === true || value.subjectTruncated === true || Number(value.omittedRecipients) > 0 || Number(value.omittedAttachments) > 0,
    attachments,
  };
}

function distinctMail(records: CommunicationContent[]) {
  const result: CommunicationContent[] = [];
  const positions = new Map<string, number>();
  for (const item of records) {
    const index = item.messageId ? positions.get(item.messageId) : undefined;
    if (index === undefined) {
      if (item.messageId) positions.set(item.messageId, result.length);
      result.push(item);
    } else {
      const previous = result[index]!;
      const best = previous.partial && (!item.partial || previous.previewOnly && !item.previewOnly || !previous.bodyKey && item.bodyKey) ? item : previous;
      result[index] = { ...best, conversation: best.conversation || previous.conversation || item.conversation,
        time: best.time ?? previous.time ?? item.time, subject: best.subject || previous.subject || item.subject };
    }
  }
  return result;
}

export function communicationGroups(records: CommunicationContent[]): CommunicationContent[][] {
  const groups: CommunicationContent[][] = [];
  const threads = new Map<string, CommunicationContent[]>();
  const rows = records.every(item => item.kind === "mail") ? distinctMail(records) : records;
  for (const record of rows) {
    if (record.direction !== "received" || !record.conversation?.trim()) {
      groups.push([record]);
      continue;
    }
    let thread = threads.get(record.conversation);
    if (!thread) {
      thread = [];
      threads.set(record.conversation, thread);
      groups.push(thread);
    }
    const duplicate = record.messageId ? thread.findIndex(row => row.messageId === record.messageId) : -1;
    if (duplicate < 0) thread.push(record);
    else if (thread[duplicate]!.partial || !record.partial) thread[duplicate] = record;
  }
  for (const thread of threads.values()) {
    if (thread.every(item => item.time !== undefined)) {
      thread.sort((a, b) => a.time! - b.time! || (a.messageId ?? "").localeCompare(b.messageId ?? "", "en", { numeric: true }));
    }
  }
  return groups;
}

function communicationResult(message: Message) {
  if (message.kind !== "activity" || message.tool?.ok !== true || message.tool.clipped || message.tool.partial) return;
  const { name } = calledTool(message.tool.name, decoded(message.tool.input));
  if (!["WELINK_READ", "WELINK_MAIL_GET_MESSAGE", "WELINK_MAIL_LIST_MESSAGES"].includes(name ?? "")) return;
  return decoded(message.tool.output);
}

export function communicationRecords(value: Record<string, unknown>): CommunicationContent[] {
  const mail = value.kind === "welink-mail-message" || value.kind === "welink-mail-messages";
  if (value.kind === "welink-message" || value.kind === "welink-mail-message") {
    const content = received(value, mail); return content ? [content] : [];
  }
  if (!["welink-messages", "welink-mail-messages"].includes(String(value.kind)) || !Array.isArray(value.items)) return [];
  return value.items.filter(object).flatMap(item => {
    const content = received({ conversationName: value.conversationName, ...item, conversation: typeof item.conversation === "string" ? item.conversation : value.conversation, readRequired: mail || item.readRequired }, mail, value);
    return content ? [content] : [];
  });
}

export function communicationResults(message: Message): CommunicationContent[] {
  const value = communicationResult(message);
  return value ? communicationRecords(value) : [];
}

interface Batch {
  key: string;
  mail: boolean;
  messages: Message[];
  records: CommunicationContent[];
  contacts: Map<string, string>;
  folders: Set<string>;
  checked: Set<string>;
  gaps: Map<string, string>;
  pending: Map<string, { source: string; conversation: string; cursor?: string }>;
}

export function communicationBatches(messages: readonly Message[]) {
  const batches = new Map<string, Batch>();
  for (const message of messages) {
    const result = communicationResult(message);
    const mail = result?.kind === "welink-mail-message" || result?.kind === "welink-mail-messages";
    const key = JSON.stringify([mail, typeof result?.accountKey === "string" && result.accountKey.trim() ? ["account", result.accountKey] : ["row", message.id]]);
    let batch = batches.get(key);
    if (!batch) {
      batch = { key, mail, messages: [], records: [], contacts: new Map(), folders: new Set(), checked: new Set(), gaps: new Map(), pending: new Map() };
      batches.set(key, batch);
    }
    batch.messages.push(message);
    if (!result) continue;
    if (result.kind === "welink-messages" && typeof result.conversation === "string" && result.conversation.trim() && Array.isArray(result.items)) {
      batch.checked.add(result.conversation);
    }
    if (result.kind === "welink-mail-messages") {
      batch.folders.add(object(result.resume) && typeof result.resume.folder === "string" ? result.resume.folder : "");
      if (typeof result.queryId === "string") {
        if (typeof result.nextCursor === "string" && result.nextCursor) {
          batch.pending.set(result.queryId, { source: message.id, conversation: "", cursor: result.nextCursor });
        } else batch.pending.delete(result.queryId);
      }
    }
    if (object(result.coverage) && result.kind !== "welink-mail-message") {
      const query = typeof result.queryId === "string" ? result.queryId : message.id;
      if (result.kind === "welink-messages" && typeof result.conversation === "string") {
        if (result.coverage.complete === true) batch.pending.delete(query);
        if (result.coverage.complete === false) {
          const flags = object(result.source) && Array.isArray(result.source.args) ? result.source.args : [];
          const forward = flags.some((v, i) => v === "--query-direction" ? Number(flags[i + 1]) === 1 : typeof v === "string" && v.startsWith("--query-direction=") && Number(v.split("=")[1]) === 1);
          const cursor = !forward && typeof result.nextCursor === "string" && typeof result.queryId === "string" &&
            ["more-messages", "reading-budget"].includes(String(result.coverage.reason)) ? result.nextCursor : undefined;
          batch.pending.set(query, { source: message.id, conversation: result.conversation, cursor });
        }
      }
      if (result.coverage.complete === true) batch.gaps.delete(query);
      else if (result.coverage.complete === false) batch.gaps.set(query, String(result.coverage.reason ?? "unknown"));
    }
    if (result.kind === "welink-conversations" && Array.isArray(result.items)) {
      for (const contact of result.items.filter(object)) {
        if (typeof contact.id === "string") batch.contacts.set((contact.group ? "group:" : "user:") + contact.id, typeof contact.name === "string" ? contact.name : contact.id);
      }
    } else {
      for (const data of communicationRecords(result)) batch.records.push({ ...data, sourceId: message.id });
    }
  }
  return [...batches.values()].map(batch => {
    const groups = communicationGroups(batch.records);
    for (const group of groups) {
      const last = group[group.length - 1]!;
      if (!batch.mail && last.conversation) last.conversationName ||= batch.contacts.get(last.conversation);
    }
    groups.sort((a, b) => (b.at(-1)?.time ?? 0) - (a.at(-1)?.time ?? 0));
    return { ...batch, groups, reasons: [...new Set(batch.gaps.values())] };
  });
}
