import { z } from "zod";
import type { OfficeProcessResult } from "./cli.ts";

export class WelinkMailError extends Error {
  readonly code: string;
  readonly outcome?: "not_started" | "unknown";
  constructor(code: string, outcome?: "not_started" | "unknown") { super(code); this.name = "WelinkMailError"; this.code = code; this.outcome = outcome; }
}
export const mailObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const failed = (value: unknown) => mailObject(value) && (value.ok === false || value.success === false || (value.code ?? value.resultCode) !== undefined && !["0", "200"].includes(String(value.code ?? value.resultCode)));
export function assertMailProcess(result: OfficeProcessResult): void {
  if (!result.started) throw new WelinkMailError("cli_missing");
  if (result.cancelled || result.timedOut || result.truncated) throw new WelinkMailError(result.cancelled ? "cancelled" : result.timedOut ? "timeout" : "output_truncated");
  for (const stream of [result.stdout, result.stderr]) {
    let data: unknown; try { data = JSON.parse(stream); } catch {}
    if (failed(data)) throw new WelinkMailError("business_error");
    if (/EWS client not initialized/i.test(stream)) throw new WelinkMailError("ews_not_initialized");
  }
  if (result.exitCode !== 0) throw new WelinkMailError("process_failed");
  if (/^(?:error|failed|exception|unauthorized|forbidden)\b/im.test(result.stderr)) throw new WelinkMailError("business_error");
  if (result.stderr.trim()) throw new WelinkMailError("unsupported_diagnostics");
}
export function mailProcess(result: OfficeProcessResult): unknown {
  assertMailProcess(result);
  const raw = result.stdout.trim();
  if (raw === "No messages found.") return [];
  try { const data: unknown = JSON.parse(raw); return mailObject(data) && "data" in data && (data.code !== undefined || data.ok !== undefined || data.success !== undefined) ? data.data : data; }
  catch { throw new WelinkMailError("unsupported_output"); }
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
  const row = z.object({ folderId: nativeId, name: z.string().max(4096), totalCount: z.number().int().nonnegative().optional(), unreadCount: z.number().int().nonnegative().optional() });
  const lower = Array.isArray(value) ? value.map(item => mailObject(item) && "FolderId" in item ? { folderId: item.FolderId, name: item.Name, totalCount: item.Total, unreadCount: item.Unread } : item) : value;
  const parsed = z.array(row).max(2000).safeParse(lower);
  if (!parsed.success) throw new WelinkMailError("unsupported_output");
  return parsed.data;
}
export function mailSubmission(result: OfficeProcessResult): "cli-reported-success" | "rejected" | "unknown" {
  try { mailProcess(result); } catch (error) {
    if (error instanceof WelinkMailError && ["cli_missing", "business_error", "ews_not_initialized", "process_failed"].includes(error.code)) return result.started ? "unknown" : "rejected";
  }
  return result.started && result.exitCode === 0 && !result.timedOut && !result.cancelled && !result.truncated && result.stdout.trim() === "Mail sent successfully" && !result.stderr.trim() ? "cli-reported-success" : "unknown";
}
