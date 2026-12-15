import type { Message } from "@/state/store";

export interface Communication {
  kind: "message" | "mail";
  direction: "draft" | "received";
  sender?: string;
  recipient?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  conversation?: string;
  time?: string;
  text: string;
  partial?: boolean;
  attachments?: Array<{ name: string; size?: number }>;
}

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string => typeof value === "string" ? value : "";
const toolName = (value: string) => value.replace(/^mcp__welink__/, "");
const addresses = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === "string") ? value.join(", ") : undefined;

export function communicationJson(value: string | undefined): Record<string, unknown> | undefined {
  if (!value) return;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!object(parsed) || parsed.ok === false || parsed.isError === true) return;
    if (typeof parsed.result === "string") return communicationJson(parsed.result);
    return parsed;
  } catch { return; }
}

function flags(value: unknown): Map<string, string> | undefined {
  if (!Array.isArray(value) || value.some(item => typeof item !== "string")) return;
  const result = new Map<string, string>();
  for (let index = 0; index < value.length; index++) {
    const argument = value[index] as string, split = argument.indexOf("=");
    const key = split < 0 ? argument : argument.slice(0, split);
    const content = split < 0 ? value[++index] : argument.slice(split + 1);
    if (!key.startsWith("--") || typeof content !== "string" || content.startsWith("--") || result.has(key)) return;
    result.set(key, content);
  }
  return result;
}

export function communicationDraft(tool: string, detail: string): Communication | undefined {
  const input = communicationJson(detail);
  if (!input) return;
  if (toolName(tool) === "WELINK_MAIL_SEND_MESSAGE") {
    const recipient = addresses(input.to), cc = addresses(input.cc), bcc = addresses(input.bcc);
    if (!recipient || typeof input.subject !== "string" || typeof input.text !== "string") return;
    return { kind: "mail", direction: "draft", recipient, cc, bcc, subject: input.subject, text: input.text };
  }
  if (toolName(tool) !== "WELINK_WRITE" || input.service !== "im" || !["send-to-user", "send-to-group"].includes(text(input.subcommand))) return;
  const args = flags(input.args);
  if (!args || [...args.keys()].some(key => !["--receiver", "--user-account", "--group-id", "--text"].includes(key))) return;
  const recipients = [args.get("--receiver"), args.get("--user-account"), args.get("--group-id")].filter(Boolean);
  if (recipients.length !== 1 || !args.has("--text")) return;
  return { kind: "message", direction: "draft", recipient: recipients[0], text: args.get("--text")! };
}

export function isCommunicationActivity(message: Message): boolean {
  if (message.kind !== "activity" || message.tool?.ok !== true) return false;
  const name = toolName(message.tool.name);
  if (["WELINK_MAIL_LIST_MESSAGES", "WELINK_MAIL_GET_MESSAGE"].includes(name)) return true;
  const input = communicationJson(message.tool.input);
  return name === "WELINK_READ" && Boolean(input && (input.service === "im" && input.subcommand === "query-history-message" || input.service === "mail" && ["list", "get"].includes(text(input.subcommand))));
}

function sender(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!object(value)) return;
  return [text(value.name), text(value.address ?? value.emailAddress)].filter(Boolean).join(" · ") || undefined;
}

export function communicationResults(output: string | undefined): Communication[] {
  const result = communicationJson(output);
  if (!result) return [];
  const items = Array.isArray(result.items) ? result.items : [result];
  if (result.kind === "welink-message" || result.kind === "welink-messages") {
    return items.filter(object).filter(item => typeof (item.text ?? item.preview) === "string").map(item => ({
      kind: "message", direction: "received", sender: sender(item.sender), conversation: text(result.conversation),
      time: typeof item.time === "number" && Number.isFinite(item.time) ? new Date(item.time).toLocaleString() : undefined,
      text: text(item.text ?? item.preview), partial: item.readRequired === true || item.nextOffset != null || Number(item.offset) > 0,
    }));
  }
  if (result.kind === "welink-mail-message" || result.kind === "welink-mail-messages") {
    return items.filter(object).filter(item => typeof (item.text ?? item.preview ?? item.bodyPreview) === "string").map(item => ({
      kind: "mail", direction: "received", sender: sender(item.from), recipient: addresses(item.to), cc: addresses(item.cc),
      subject: text(item.subject), time: text(item.dateTimeReceived) || undefined,
      text: text(item.text ?? item.preview ?? item.bodyPreview), partial: result.kind === "welink-mail-messages" || item.nextOffset != null || Number(item.offset) > 0 || Number(item.omittedRecipients) > 0 || Number(item.omittedAttachments) > 0,
      attachments: Array.isArray(item.attachments) ? item.attachments.filter(object).filter(file => typeof file.name === "string").map(file => ({ name: text(file.name), size: typeof file.size === "number" ? file.size : undefined })) : undefined,
    }));
  }
  return [];
}
