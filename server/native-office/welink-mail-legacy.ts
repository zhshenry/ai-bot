import { z } from "zod";
import { WELINK_MAIL_SCHEMAS, welinkMailTool, type WelinkMailTool } from "../../shared/welink-mail.ts";
import { WelinkMailError } from "./welink-mail-data.ts";

export function normalizeWelinkMail(name: string, value: unknown): { name: WelinkMailTool; args: Record<string, unknown> } {
  if (name in WELINK_MAIL_SCHEMAS) return { name: name as WelinkMailTool, args: WELINK_MAIL_SCHEMAS[name as WelinkMailTool].parse(value) as Record<string, unknown> };
  const command = z.object({ service: z.literal("mail"), subcommand: z.string(), args: z.array(z.string().max(64_000)).max(100).default([]) }).strict().parse(value);
  const target = welinkMailTool(name, command);
  if (!target || !(target in WELINK_MAIL_SCHEMAS) || name === "WELINK_READ" && !["folders", "list", "get"].includes(command.subcommand) || name === "WELINK_WRITE" && !["send", "attachment"].includes(command.subcommand)) throw new WelinkMailError("unsupported_operation");
  const flags = new Map<string, string>();
  for (let at = 0; at < command.args.length; at++) {
    const [key, ...inline] = command.args[at]!.split("="), text = inline.length ? inline.join("=") : key === "--has-attachments" && (at + 1 === command.args.length || command.args[at + 1]!.startsWith("--")) ? "1" : command.args[++at];
    if (!key?.startsWith("--") || !text || flags.has(key) || /[\0]/.test(text)) throw new WelinkMailError("invalid_arguments");
    flags.set(key, text);
  }
  const list: Record<string, string> = { "--folder-id": "folder", "--from": "from", "--subject": "subject", "--start": "start", "--end": "end", "--query": "query", "--max": "limit", "--is-read": "isRead", "--has-attachments": "hasAttachments" };
  const send: Record<string, string> = { "--to": "to", "--cc": "cc", "--bcc": "bcc", "--subject": "subject", "--body": "text" };
  const allowed = command.subcommand === "list" ? list : command.subcommand === "get" ? { "--item-id": "ref", "--body-type": "bodyType" } : command.subcommand === "send" ? send : {};
  const args: Record<string, unknown> = {};
  for (const [key, text] of flags) {
    const field = allowed[key]; if (!field) throw new WelinkMailError("unsupported_option");
    if (field === "bodyType") { if (text !== "Text") throw new WelinkMailError("unsupported_option"); continue; }
    if (["isRead", "hasAttachments"].includes(field)) { if (!["0", "1"].includes(text)) throw new WelinkMailError("invalid_arguments"); args[field] = text === "1"; }
    else args[field] = field === "limit" ? Number(text) : ["to", "cc", "bcc"].includes(field) ? text.split(",").map(part => part.trim()) : text;
  }
  if (command.subcommand === "attachment") throw new WelinkMailError("managed_attachment_required");
  return { name: target as WelinkMailTool, args: WELINK_MAIL_SCHEMAS[target as WelinkMailTool].parse(args) as Record<string, unknown> };
}
