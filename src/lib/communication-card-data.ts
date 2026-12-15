import type { Message } from "@/state/store";

export interface CommunicationContent {
  kind: "message" | "mail";
  direction: "draft" | "received";
  text: string;
  from?: string;
  senderName?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  time?: number;
  conversation?: string;
  partial?: boolean;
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
  if (name !== "WELINK_WRITE" || input.service !== "im" || !["send-to-user", "send-to-group"].includes(String(input.subcommand))) return;
  const args = strings(input.args);
  if (!args || args.length !== 4) return;
  const fields = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i]?.startsWith("--") || fields.has(args[i]!)) return;
    fields.set(args[i]!, args[i + 1]!);
  }
  const recipient = input.subcommand === "send-to-user" ? fields.get("--receiver") : fields.get("--group-id");
  const text = fields.get("--text");
  if (!recipient || text === undefined) return;
  return { kind: "message", direction: "draft", text, to: [recipient] };
}

export function isCommunicationActivity(message: Message): boolean {
  if (message.kind !== "activity" || message.tool?.ok !== true || message.tool.partial) return false;
  const { name, input } = calledTool(message.tool.name, decoded(message.tool.input));
  if (name === "WELINK_MAIL_GET_MESSAGE" || name === "WELINK_MAIL_LIST_MESSAGES") return true;
  return name === "WELINK_READ" && Boolean(input && (input.service === "im" && input.subcommand === "query-history-message" || input.service === "mail" && ["list", "get"].includes(String(input.subcommand))));
}

function address(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!object(value)) return;
  return [value.name, value.address ?? value.emailAddress].filter(item => typeof item === "string" && item).join(" · ") || undefined;
}

const recipients = (value: unknown) => Array.isArray(value) ? value.map(address).filter((item): item is string => item !== undefined) : undefined;

function received(value: Record<string, unknown>, mail: boolean): CommunicationContent | undefined {
  const text = typeof value.text === "string" ? value.text : typeof value.preview === "string" ? value.preview : undefined;
  if (text === undefined) return;
  const attachments = Array.isArray(value.attachments) ? value.attachments.filter(object).filter(item => typeof item.name === "string" && typeof item.size === "number" && item.size >= 0).map(item => ({ name: item.name as string, size: item.size as number })) : undefined;
  return { kind: mail ? "mail" : "message", direction: "received", text,
    from: address(value.from ?? value.sender), senderName: object(value.from) && typeof value.from.name === "string" ? value.from.name : undefined,
    to: recipients(value.to), cc: recipients(value.cc), subject: typeof value.subject === "string" ? value.subject : undefined,
    time: typeof value.time === "number" && Number.isFinite(value.time) ? value.time : typeof value.dateTimeReceived === "string" && Number.isFinite(Date.parse(value.dateTimeReceived)) ? Date.parse(value.dateTimeReceived) : undefined,
    conversation: typeof value.conversation === "string" ? value.conversation : undefined,
    partial: value.nextOffset != null || typeof value.offset === "number" && value.offset > 0 || value.readRequired === true || value.subjectTruncated === true || Number(value.omittedRecipients) > 0 || Number(value.omittedAttachments) > 0,
    attachments,
  };
}

export function communicationResults(message: Message): CommunicationContent[] {
  if (message.kind !== "activity" || message.tool?.ok !== true || message.tool.clipped || message.tool.partial) return [];
  const { name } = calledTool(message.tool.name, decoded(message.tool.input));
  if (!["WELINK_READ", "WELINK_MAIL_GET_MESSAGE", "WELINK_MAIL_LIST_MESSAGES"].includes(name ?? "")) return [];
  const value = decoded(message.tool.output);
  if (!value) return [];
  const mail = value.kind === "welink-mail-message" || value.kind === "welink-mail-messages";
  if (value.kind === "welink-message" || value.kind === "welink-mail-message") {
    const content = received(value, mail); return content ? [content] : [];
  }
  if (!["welink-messages", "welink-mail-messages"].includes(String(value.kind)) || !Array.isArray(value.items)) return [];
  return value.items.filter(object).flatMap(item => {
    const content = received({ ...item, conversation: value.conversation, readRequired: mail || item.readRequired }, mail);
    return content ? [content] : [];
  });
}
