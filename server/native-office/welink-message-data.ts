import { createHash } from "node:crypto";

export interface WelinkMessage {
  id: string; sender: string; time: number; text: string; version: string;
  contentType: string; replyTo?: string; mentions?: string[]; atAll?: boolean;
}
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function decode(raw: string): unknown {
  // WeLink message IDs can be 64-bit JSON numbers; quote them before JSON.parse loses precision.
  const value: unknown = JSON.parse(raw.replace(/("(?:msgId|msg_id|messageId|message_id|maxMsgId|group_id|groupId|replyToMsgId|quoteMsgId)"\s*:\s*)(\d{15,})/g, '$1"$2"'));
  if (object(value)) {
    const code = value.code ?? value.resultCode;
    if (value.success === false || value.ok === false || code !== undefined && !["0", "200"].includes(String(code))) throw new Error("WeLink message query was not successful.");
  }
  return value;
}
function rows(value: unknown, keys: string[], depth = 0): { items: Record<string, unknown>[]; hasMore?: boolean } {
  if (depth > 6) throw new Error("Unsupported WeLink message format; history completeness is unknown.");
  if (Array.isArray(value) && value.every(object)) return { items: value };
  if (!object(value)) throw new Error("Unsupported WeLink message format; history completeness is unknown.");
  const hasMore = value.hasMore ?? value.has_more;
  for (const key of [...keys, "data", "result", "payload", "respData"]) {
    if (value[key] === undefined) continue;
    const found = rows(value[key], keys, depth + 1);
    return { ...found, ...(typeof hasMore === "boolean" ? { hasMore } : {}) };
  }
  if (value.msgTotalCount === 0 && String(value.maxMsgId) === "0") return { items: [], hasMore: false };
  throw new Error("Unsupported WeLink message format; history completeness is unknown.");
}
function identity(value: unknown, label: string): string {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error(`Unsafe WeLink ${label}.`);
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  if (!text || text.length > 256) throw new Error(`Missing WeLink ${label}.`);
  return text;
}

export function parseWelinkMessages(raw: string): { items: WelinkMessage[]; hasMore?: boolean } {
  const page = rows(decode(raw), ["chatInfo", "messages", "message_list", "msgList", "history", "msgs"]);
  const unique = new Map<string, WelinkMessage>();
  for (const row of page.items) {
    const id = identity(row.msgId ?? row.msg_id ?? row.messageId ?? row.message_id, "message ID");
    if (!/^\d+$/.test(id)) throw new Error("Unsupported WeLink message ID.");
    const value = Number(row.serverSendTime ?? row.server_send_time ?? row.sendTime ?? row.send_time);
    const time = value < 1e11 ? value * 1000 : value;
    if (!Number.isSafeInteger(time) || time <= 0) throw new Error("Missing WeLink message timestamp.");
    const sender = identity(row.sender ?? row.sender_account ?? row.senderAccount, "sender");
    let content = row.content ?? row.msgContent ?? row.text ?? "";
    if (typeof content === "string" && /^\s*\{/.test(content)) { try { content = JSON.parse(content); } catch {} }
    const body = object(content) ? content.text ?? content.content ?? content : content;
    const text = typeof body === "string" ? body : JSON.stringify(body);
    const contentType = String(row.contentType ?? "text").slice(0, 64);
    const replyTo = row.replyToMsgId ?? row.quoteMsgId ?? (object(content) ? content.replyToMsgId ?? content.quoteMsgId : undefined);
    const mentions = Array.isArray(row.atAccountList) ? row.atAccountList.map(item => identity(item, "mention")) : undefined;
    if (mentions && mentions.length > 100) throw new Error("WeLink mention list is too large.");
    const atAll = [true, 1, "1", "true"].some(value => value === (row.atAll ?? row.atall ?? row.at_all)) || mentions?.some(item => /^(?:all|@all|@所有人|所有人)$/i.test(item)) || false;
    const message = { id, sender, time, text, contentType, ...(replyTo ? { replyTo: identity(replyTo, "reply ID") } : {}), ...(mentions ? { mentions } : {}), ...(atAll ? { atAll } : {}), version: hash({ id, sender, time, text, contentType, replyTo, mentions, atAll }) };
    const previous = unique.get(id);
    if (previous && previous.version !== message.version) throw new Error("Conflicting WeLink message versions in one page.");
    unique.set(id, message);
  }
  return { items: [...unique.values()], ...(page.hasMore === undefined ? {} : { hasMore: page.hasMore }) };
}

export function parseWelinkConversations(raw: string) {
  return rows(decode(raw), ["conversation_info", "conversations"]).items.map(row => {
    const group = row.recent_conversation_type === "CHAT_TYPE_GROUP_MSG" || row.recent_conversation_type !== "CHAT_TYPE_P2P_MSG" && Boolean(row.group_id) && String(row.group_id) !== "0" && !row.target_account;
    const id = identity(group ? row.group_id : row.target_account, "conversation ID");
    return { id, group, name: String(row.group_name ?? row.native_name ?? row.staff_name ?? id).slice(0, 256), version: hash(row) };
  });
}
