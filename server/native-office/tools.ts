import { isWelinkSend } from "../../shared/welink-send.ts";
import { officeToolAllowed } from "./enterprise.ts";
import { z } from "zod";
import type { officeRunner } from "./cli.ts";
import { setTimeout as delay } from "node:timers/promises";
import { OfficeOperationError, officeFailure } from "./errors.ts";
import { readWelinkAuth, type WelinkAuth } from "./welink-auth.ts";
import { isWelinkMessageRead, WELINK_MESSAGE_OPTIONS } from "./welink-messages.ts";
import { queryMode, queryTargets, welinkQueryPolicy } from "./welink-query-policy.ts";

const READS: Record<string, readonly string[]> = {
  im: ["query-recent-conversation", "query-history-message", "query-group-member"],
  meeting: ["list", "query-list", "info", "fuzzy-search"], mail: ["folders", "list", "get"], calendar: ["list", "get"],
  onebox: ["user-info", "folder-list", "file-info", "node-search", "file-share-link-get"], search: ["person", "group"], contact: ["detail", "favorite_list"],
};
const WRITES: Record<string, readonly string[]> = {
  im: ["send-to-user", "send-to-group", "create-group", "add-group-member"], meeting: ["create", "update", "cancel"],
  mail: ["send", "attachment"], calendar: ["create"],
  onebox: ["file-upload", "file-download", "file-copy", "file-move", "file-rename", "file-remove", "folder-new", "folder-rename", "folder-remove"],
};
const command = z.object({ service: z.string().max(30), subcommand: z.string().max(60), args: z.array(z.string().max(20_000)).max(100).default([]) }).strict();
const readFlags: Record<string, readonly string[]> = {
  "im/query-recent-conversation": ["--count"], "im/query-history-message": ["--user-account", "--group-id", "--query-count", "--message-id", "--query-direction"], "im/query-group-member": ["--group-id"],
  "meeting/list": [], "meeting/query-list": ["--meeting-start-time", "--meeting-end-time", "--type", "--meeting-sort", "--page", "--size"], "meeting/info": ["--meeting-id"], "meeting/fuzzy-search": ["--result-type", "--limit", "--offset", "--search-type", "--search-content", "--with-full-content"],
  "mail/folders": [], "mail/list": ["--folder-id", "--max", "--is-read", "--has-attachments", "--from", "--subject", "--start", "--end", "--query"], "mail/get": ["--item-id", "--body-type"],
  "calendar/list": ["--tz", "--timezone", "--start", "--end", "--max"], "calendar/get": ["--tz", "--timezone", "--item-id", "--body-type"],
  "onebox/user-info": [], "onebox/folder-list": ["--space-id", "--folder-id", "--offset", "--limit"], "onebox/file-info": ["--space-id", "--file-id"], "onebox/node-search": ["--space-id", "--query", "--keyword", "--offset", "--limit"], "onebox/file-share-link-get": ["--space-id", "--file-id"],
  "search/person": ["--text", "--page-size"], "search/group": ["--text", "--type"], "contact/detail": [], "contact/favorite_list": ["--pageIndex", "--pageSize"],
};
const blockedFlag = /^(?:--(?:config|config-file|profile|env|environment|base-url|url|host|endpoint|server|token|access-token|refresh-token|password|credential|credentials|proxy|help|version)|-[hV])(?:=|$)/i;
export function welinkTools() {
  const policy = welinkQueryPolicy();
  const messages = policy ? { ...WELINK_MESSAGE_OPTIONS, properties: {
    ...WELINK_MESSAGE_OPTIONS.properties, ...z.toJSONSchema(z.object({ mode: queryMode, targets: queryTargets }), { target: "draft-7", io: "input" }).properties,
  } } : WELINK_MESSAGE_OPTIONS;
  const im = policy?.help ?? "IM query-recent-conversation --count lists candidates only. For query-history-message use --query-count with --group-id or --user-account. Refresh for updates. Follow messages.cursor with unchanged args/range. Use messages.read for a ref.";
  return [
    { name: "WELINK_HELP", description: "Read the supported WeLink commands, exact read flags and operation examples before calling WELINK_READ or WELINK_WRITE. No platform request is made.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
    { name: "WELINK_READ", description: "Read WeLink IM, people, calendar, meetings and OneBox. Mail: WELINK_MAIL_* only. No --format. " + im + " Report gaps. Commands: " + JSON.stringify(READS), inputSchema: { type: "object", properties: { service: { type: "string", enum: Object.keys(READS) }, subcommand: { type: "string" }, args: { type: "array", items: { type: "string" }, maxItems: 100 }, messages }, required: ["service", "subcommand"], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
    { name: "WELINK_WRITE", description: "Perform one explicitly confirmed WeLink send, meeting/calendar change, mail operation or OneBox file operation. Every call asks the user, including Full access. Show the exact recipient, content, files and arguments. For IM use --receiver (user) or --group-id (group) and --text. Report only the returned state. A success receipt or similar history is not delivery or read evidence. Never automatically resend. Commands: " + JSON.stringify(WRITES), inputSchema: { type: "object", properties: { service: { type: "string", enum: Object.keys(WRITES) }, subcommand: { type: "string" }, args: { type: "array", items: { type: "string" }, maxItems: 100 } }, required: ["service", "subcommand"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
  ];
}
export function welinkHelp() {
  const policy = welinkQueryPolicy();
  return { readCommands: READS, readOptions: readFlags, writeCommands: WRITES,
    notes: ["Use real w3account from search person for messaging and attendees. A numeric employee number is not necessarily a message account.", "Use WELINK_MAIL_STATUS and the structured WELINK_MAIL_* tools for email. Legacy mail commands use the same host, permissions, reading budget and durable submission records. This reported mail build has no --format. Reply, forwarding, move, mark and delete remain unverified.", "Calendar dates use YYYY-MM-DD; end is exclusive. Meeting query-list/create times use millisecond timestamps.", "args is an argv array. Pass text as one element, without replacing its quotes. The adapter orders --tz/--timezone before the subcommand.", "Local file paths refer to this Windows host. Mail attachments use returned refs and a managed destination. Other file operations require confirmation and an explicitly selected path.", "Only use returned data for facts. Check receipt outcomes; never repeat an unknown send, booking or file operation automatically."],
    examples: [
      ...(policy ? [{ service: "im", subcommand: "query-history-message", messages: { targets: ["user:peer", "group:123"], mode: "latest" } }] : []),
      { service: "im", subcommand: "query-recent-conversation", args: ["--count", "20"] },
      { service: "im", subcommand: "query-history-message", args: ["--user-account", "<w3account>", "--query-count", "5"], messages: { refresh: true } },
      { service: "search", subcommand: "person", args: ["--text", "name"] },
      { service: "mail", subcommand: "get", args: ["--item-id", "<ItemId>"] },
      { service: "calendar", subcommand: "list", args: ["--tz", "China Standard Time", "--start", "YYYY-MM-DD", "--end", "YYYY-MM-DD"] },
      { service: "im", subcommand: "send-to-user", args: ["--receiver", "<w3account>", "--text", "message"] },
      { service: "im", subcommand: "send-to-group", args: ["--group-id", "<group ID>", "--text", "message"] },
      { service: "mail", subcommand: "send", args: ["--to", "recipient@example.com", "--subject", "subject", "--body", "body"] },
      { service: "meeting", subcommand: "create", args: ["--start-time", "<epoch-ms>", "--end-time", "<epoch-ms>", "--subject", "subject", "--meeting-user-list", "<w3account>"] },
      { service: "calendar", subcommand: "create", args: ["--subject", "subject", "--start", "YYYY-MM-DDTHH:mm:ss", "--end", "YYYY-MM-DDTHH:mm:ss"] },
      { service: "onebox", subcommand: "file-upload", args: ["--space-id", "<SpaceId>", "--parent", "<FolderId>", "<absolute local path>"] },
      { service: "onebox", subcommand: "file-download", args: ["--space-id", "<SpaceId>", "--file-id", "<FileId>", "--output", "<absolute local path>"] },
    ] };
}
export async function checkWelinkAccount(runner: Pick<ReturnType<typeof officeRunner>, "run">, account: string, signal: AbortSignal, maintenance?: WelinkAuth) {
  const auth = await readWelinkAuth(runner, signal);
  if (auth.state === "ready" && auth.account === account && (!maintenance || maintenance.snapshot().state === "ready")) return;
  if (auth.account === account && ["ready", "refreshable"].includes(auth.state) && maintenance) {
    try { await maintenance.ready(signal); return; }
    catch (error) {
      signal.throwIfAborted();
      const state = maintenance.snapshot().state;
      if (state === "ready") throw error;
      throw new OfficeOperationError(state === "account-changed" ? "account_changed" : state === "client-closed" ? "client_closed" : state === "needs-login" ? "authentication_required" : "connection_failed", "account_check");
    }
  }
  throw new OfficeOperationError(auth.account && auth.account !== account ? "account_changed" : auth.state === "client-closed" ? "client_closed"
    : auth.state === "needs-login" ? "authentication_required" : "connection_failed", "account_check");
}
export async function callWelink(runner: Pick<ReturnType<typeof officeRunner>, "run">, account: string, name: string, value: unknown, signal: AbortSignal, maintenance?: WelinkAuth, beforeRun?: () => void) {
  signal.throwIfAborted();
  const input = command.parse(value), reads = name === "WELINK_READ", list = reads ? READS : WRITES;
  const permitted = () => {
    if (!officeToolAllowed("welink", name, input)) throw Object.assign(new OfficeOperationError("permission_denied"), { preflight: true });
  };
  permitted();
  if (!["WELINK_READ", "WELINK_WRITE"].includes(name) || !list[input.service]?.includes(input.subcommand) || input.args.some(arg => blockedFlag.test(arg) || arg.includes("\0") || arg.startsWith("@"))) throw new Error("Office command is not permitted");
  if (reads && input.args.some(arg => arg.startsWith("-") && !readFlags[input.service + "/" + input.subcommand]?.includes(arg.split("=")[0]!))) throw new Error("Office read option is not permitted");
  if (input.service === "mail") throw new Error("Office mail is not permitted outside its conversation-scoped host");
  const checkAccount = () => checkWelinkAccount(runner, account, signal, maintenance);
  await checkAccount().catch(error => { if (error && typeof error === "object") Object.assign(error, { preflight: true }); throw error; });
  const global: string[] = [], local: string[] = [];
  for (let at = 0; at < input.args.length; at++) {
    const arg = input.args[at]!;
    if (["--tz", "--timezone", "--format"].includes(arg.split("=")[0]!)) { global.push(arg); if (!arg.includes("=") && input.args[at + 1] !== undefined) global.push(input.args[++at]!); }
    else local.push(arg);
  }
  let output: string;
  signal.throwIfAborted();
  permitted();
  beforeRun?.();
  try { output = await runner.run([input.service, ...global, input.subcommand, ...local], 30_000, signal); }
  catch (error) {
    if (!reads || !officeFailure(error, name).retryable) throw error;
    await delay(250, undefined, { signal });
    await checkAccount();
    permitted();
    beforeRun?.();
    output = await runner.run([input.service, ...global, input.subcommand, ...local], 30_000, signal);
  }
  try { await checkWelinkAccount(runner, account, signal); }
  catch (error) {
    if (reads) throw error;
    return { outcome: "unknown", error: officeFailure(error, name), instruction: "Account verification failed after this operation. Check the original operation in WeLink; do not repeat it automatically." };
  }
  if (reads) return isWelinkMessageRead(name, input) ? { output, partial: false } : { output: output.slice(0, 50_000), partial: output.length > 50_000 };
  let receipt: Record<string, unknown> | undefined;
  try { receipt = JSON.parse(output); } catch {}
  if (isWelinkSend(name, input)) {
    const flags = [receipt?.ok, receipt?.success].filter(value => value !== undefined);
    const codes = [receipt?.code, receipt?.resultCode].filter(value => value !== undefined);
    const valid = flags.every(value => typeof value === "boolean") && codes.every(value => typeof value === "number" || typeof value === "string" && /^\d+$/.test(value));
    const positive = flags.includes(true) || codes.some(value => ["0", "200"].includes(String(value)));
    const negative = flags.includes(false) || codes.some(value => !["0", "200"].includes(String(value)));
    const outcome = !valid || positive === negative ? "unknown" : positive ? "confirmed" : "rejected";
    return { outcome, instruction: "A positive IM receipt means CLI-reported success only. Never infer delivery or read status or automatically resend." };
  }
  const code = receipt?.code ?? receipt?.resultCode;
  const rejected = receipt?.ok === false || receipt?.success === false || code !== undefined && !["0", "200"].includes(String(code));
  const confirmed = !rejected && (receipt?.ok === true || receipt?.success === true || code !== undefined && ["0", "200"].includes(String(code)));
  return { outcome: rejected ? "rejected" : confirmed ? "confirmed" : "unknown", output: output.slice(0, 20_000), instruction: confirmed ? "The platform acknowledged this operation. This is not proof that a recipient read it or an approval became effective." : "Check the result in WeLink. Do not automatically repeat this operation." };
}
