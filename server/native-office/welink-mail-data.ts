import { z } from "zod";
import { runAdapter } from "../connector-packages/adapter.ts";
import type { OfficeProcessResult } from "./cli.ts";

export class WelinkMailError extends Error {
  readonly code: string;
  readonly outcome?: "not_started" | "unknown";
  constructor(code: string, outcome?: "not_started" | "unknown") { super(code); this.name = "WelinkMailError"; this.code = code; this.outcome = outcome; }
}
export const mailObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const failed = (value: unknown) => mailObject(value) && (value.ok === false || value.success === false || [value.code, value.resultCode].some(code => code !== undefined && code !== 0 && code !== 200 && code !== "0" && code !== "200"));
export function mailDiagnostics(stderr: string) {
  if (!stderr.trim()) return "none";
  // welink-cli 1.0.16 retains intermediate HTTP 429 warnings even after a successful read.
  const retries = stderr.trim().split(/\r?\n/).every(line => {
    const match = /^\[WARN\] Rate limited \(HTTP 429\), retry ([1-9]\d?)\/([1-9]\d?) after \d{1,8}ms$/.exec(line.trim());
    return match && Number(match[1]) <= Number(match[2]);
  });
  return retries ? "rate_limit_retry" : "other";
}

export function assertMailProcess(result: OfficeProcessResult, read = false): unknown {
  if (!result.started) throw new WelinkMailError("cli_missing");
  if (result.cancelled || result.timedOut || result.truncated) throw new WelinkMailError(result.cancelled ? "cancelled" : result.timedOut ? "timeout" : "output_truncated");
  let output: unknown;
  for (const channel of ["stdout", "stderr"] as const) {
    const stream = result[channel];
    if (!stream.trim()) continue;
    let data: unknown; try { data = JSON.parse(stream); } catch {}
    if (channel === "stdout") output = data;
    if (read && mailObject(data) && [data.code, data.resultCode].some(code => code === 429 || code === "429")) throw new WelinkMailError("rate_limited");
    if (failed(data)) throw new WelinkMailError("business_error");
    if (data === undefined && /EWS client not initialized/i.test(stream)) throw new WelinkMailError("ews_not_initialized");
  }
  if (read && result.exitCode !== 0 && !result.stdout.trim() && /^(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN)$/i.test(result.stderr.trim())) throw new WelinkMailError("connection_failed");
  if (result.exitCode !== 0) throw new WelinkMailError("process_failed");
  if (/^(?:error|failed|exception|unauthorized|forbidden)\b/im.test(result.stderr)) throw new WelinkMailError("business_error");
  if (result.stderr.trim() && !(read && mailDiagnostics(result.stderr) === "rate_limit_retry")) throw new WelinkMailError("unsupported_diagnostics");
  return output;
}
export function mailProcess(result: OfficeProcessResult): unknown {
  const data = assertMailProcess(result, true);
  if (!result.stderr.trim() && result.stdout.trim() === "No messages found.") return [];
  if (data === undefined) throw new WelinkMailError("unsupported_output");
  if (!mailObject(data) || (data.code === undefined && data.resultCode === undefined && data.ok === undefined && data.success === undefined)) return data;
  const fields = ["data", "result", "payload", "respData"].filter(name => Object.hasOwn(data, name));
  const selected = runAdapter("welink", "mail-result", { fields, populated: fields.filter(name => data[name] != null) });
  if (selected === undefined) return "data" in data ? data.data : data;
  if (selected === null && !fields.length) return data;
  if (typeof selected !== "string" || !fields.includes(selected) || failed(data[selected])) throw new WelinkMailError("unsupported_output");
  return data[selected];
}
const nativeId = z.string().min(1).max(8192).refine(value => !value.startsWith("-") && !/[\r\n\0]/.test(value));
const sender = z.union([z.string().max(1000), z.object({ name: z.string().max(1000).optional(), address: z.string().max(320).optional(), emailAddress: z.string().max(320).optional() })]);
const summary = z.object({ itemId: nativeId, subject: z.string().max(4096).default(""), from: sender.nullish(), fromEmail: z.string().max(320).nullish(), displayTo: z.string().max(8192).nullish(), displayCc: z.string().max(8192).nullish(), conversationId: z.string().max(8192).nullish(), dateTimeReceived: z.string().datetime({ offset: true }).optional(), isRead: z.boolean().optional(), hasAttachments: z.boolean().optional(), bodyPreview: z.string().max(4000).optional(), changeKey: z.string().max(8192).optional() });
export type MailSummary = z.infer<typeof summary>;
export function parseMailList(value: unknown): { messages: MailSummary[]; hasMore?: boolean; total?: number } {
  const data = z.union([z.array(summary).max(500), z.object({ items: z.array(summary).max(500), hasMore: z.boolean().optional(), total: z.number().int().nonnegative().optional() })]).safeParse(value);
  if (!data.success) throw new WelinkMailError("unsupported_output");
  return Array.isArray(data.data) ? { messages: data.data } : { messages: data.data.items, hasMore: data.data.hasMore, total: data.data.total };
}
const attachment = z.object({ attachmentId: nativeId, name: z.string().max(4096), size: z.number().int().nonnegative(), contentType: z.string().max(256).optional(), isInline: z.boolean().optional(), contentId: z.string().max(1024).optional() });
export function parseMailDetail(value: unknown, expected: string) {
  const recipients = z.array(sender).max(1000).nullish();
  const parsed = summary.extend({ bodyType: z.string().optional(), toRecipients: recipients, ccRecipients: recipients, body: z.union([z.string(), z.object({ content: z.string(), bodyType: z.string().optional() })]).optional(), textBody: z.string().optional(), attachments: z.array(attachment).max(1000).default([]), to: recipients, cc: recipients }).safeParse(value);
  if (!parsed.success || parsed.data.itemId !== expected) throw new WelinkMailError("unsupported_output");
  const body = parsed.data.textBody ?? (typeof parsed.data.body === "string" ? parsed.data.body : parsed.data.body?.content);
  if (body === undefined || Buffer.byteLength(body) > 4_000_000) throw new WelinkMailError("unsupported_output");
  if (mailObject(parsed.data.body) && parsed.data.body.bodyType && parsed.data.body.bodyType.toLowerCase() !== "text") throw new WelinkMailError("unsupported_output");
  if (parsed.data.bodyType && parsed.data.bodyType.toLowerCase() !== "text") throw new WelinkMailError("unsupported_output");
  return { ...parsed.data, to: parsed.data.to ?? parsed.data.toRecipients, cc: parsed.data.cc ?? parsed.data.ccRecipients, text: body };
}
export function parseMailFolders(value: unknown) {
  const folder = z.object({ folderId: nativeId, name: z.string().min(1).max(4096), totalCount: z.number().int().nonnegative().optional(),
    unreadCount: z.number().int().nonnegative().optional(), folderClass: z.string().max(512).optional(), childFolderCount: z.number().int().nonnegative().optional(),
    parentFolderId: nativeId.optional(), changeKey: z.string().max(8192).optional() });
  const normalized = Array.isArray(value) ? value.map(item => {
    if (!mailObject(item)) return item;
    if ("FolderId" in item) return { folderId: item.FolderId, name: item.Name, totalCount: item.Total, unreadCount: item.Unread };
    return { ...item, name: item.name ?? item.displayName };
  }) : value;
  const parsed = z.array(folder).max(2000).safeParse(normalized);
  if (!parsed.success) throw new WelinkMailError("unsupported_output");
  return parsed.data;
}
export function mailSubmission(result: OfficeProcessResult): "cli-reported-success" | "rejected" | "unknown" {
  try { assertMailProcess(result); } catch (error) {
    if (error instanceof WelinkMailError && ["cli_missing", "business_error", "ews_not_initialized", "process_failed"].includes(error.code)) return result.started ? "unknown" : "rejected";
  }
  return result.started && result.exitCode === 0 && !result.timedOut && !result.cancelled && !result.truncated && result.stdout.trim() === "Mail sent successfully" && !result.stderr.trim() ? "cli-reported-success" : "unknown";
}
