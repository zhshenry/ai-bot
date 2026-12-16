import { accountKey, type MailLocator, type WelinkBodies } from "./welink-bodies.ts";
import { z } from "zod";
import { WELINK_MAIL_SCHEMAS, type WelinkMailOwner } from "../../shared/welink-mail.ts";
import { toolResultPrefix } from "../tool-results.ts";
import { mailHash, WelinkMailStore } from "./welink-mail-store.ts";
import { type MailSnapshot, type CachedMessage, WelinkMailCache } from "./welink-mail-cache.ts";
import { mailProcess, parseMailList, parseMailDetail, parseMailFolders, WelinkMailError, mailSubmission } from "./welink-mail-data.ts";
import { mailCapabilities, welinkMailSource, type WelinkMailSource } from "./welink-mail-capabilities.ts";
import { normalizeWelinkMail } from "./welink-mail-legacy.ts";
import { OfficeCommandError, officeRunner, type OfficeProcessResult } from "./cli.ts";
import type { WelinkBinding } from "./welink-auth.ts";
import { saveWelinkAttachment } from "./welink-mail-attachments.ts";
import { officeFailure } from "./errors.ts";

type Dependencies = { bodies?: WelinkBodies; dataDir: string; source?: (binding: WelinkBinding) => WelinkMailSource; process?: (binding: WelinkBinding, args: string[], signal: AbortSignal) => Promise<OfficeProcessResult>; now?: () => number };
const ownerSchema = z.object({ botId: z.string().min(1).max(200), threadId: z.string().min(1).max(200), turnId: z.string().min(1).max(200), interactive: z.boolean() }).strict();
const messages: Record<string, string> = {
  host_required: "Email tools require a live AI Bot conversation and its application permissions.",
  permission_denied: "This Bot does not have permission for this email operation.",
  unsupported_build: "This WeLink CLI build has no verified email adapter. Check email capabilities before continuing.",
  mailbox_unverified: "The actual Exchange mailbox identity has not been verified. Sending and saving attachments remain unavailable.",
  write_unverified: "This CLI's email submission behavior and internal retry policy are unverified. No email was submitted.",
  download_unverified: "This CLI's attachment download behavior is unverified. No file was downloaded.",
  background_unverified: "Background email reading is unavailable until mailbox identity and read side effects are verified. A CLI login check is not that verification.",
  unsupported_operation: "This email operation is not supported by the current adapter. Reply, reply-all, forwarding, move, mark and delete require separate verified contracts.",
  unsupported_option: "This CLI email option is unsupported. Use the structured email tools; this build has no --format option.",
  managed_attachment_required: "Attachments require a returned attachment reference and a connector-managed destination; arbitrary paths are not permitted.",
  reference_expired: "This email reference expired or belongs to another conversation or connection. Refresh the original query; do not guess a native ID.",
  source_changed: "The connected account or CLI build changed. The result is unverified; refresh the intended connection.",
  storage_unavailable: "The email operation record could not be safely read or saved. No new submission will be started.",
  unresolved_submission: "A matching email submission has an unresolved result. Inspect the existing operation and mailbox; do not submit it again automatically.",
  business_error: "The mail service returned a business error. CLI exit code zero does not prove success.",
  ews_not_initialized: "The mail service is not configured or initialized. Keep this separate from WeLink login health.",
  unsupported_output: "This mail response shape is unsupported. No missing content has been treated as an empty mailbox.",
  unsupported_diagnostics: "This CLI returned unverified stderr diagnostics. The connector cannot treat the response as a successful email read.",
};
export function welinkMailFailure(error: unknown, write = false) {
  const standard = officeFailure(error, write ? "WELINK_MAIL_SEND_MESSAGE" : "WELINK_READ");
  const code = error instanceof WelinkMailError ? error.code : error instanceof z.ZodError ? "invalid_arguments" : standard.code;
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code, message: messages[code] ?? standard.message, stage: standard.stage, retryable: false, ...(write ? { outcome: error instanceof WelinkMailError ? error.outcome ?? "not_started" : "not_started" } : {}), coverage: { complete: false } } }) }] };
}

export class WelinkMail {
  private readonly store: WelinkMailStore;
  private readonly cache: WelinkMailCache;
  private tail: Promise<unknown> = Promise.resolve();
  private readonly deps: Dependencies;
  constructor(deps: Dependencies) { this.deps = deps; this.store = new WelinkMailStore(deps.dataDir); this.cache = new WelinkMailCache(deps.now); }
  close() { this.cache.clear(); }
  private source(binding: WelinkBinding) {
    const value = this.deps.source ? this.deps.source(binding) : welinkMailSource(binding, this.deps.dataDir);
    return { ...value, key: mailHash([value.key, value.account, value.build, value.verification ?? null]) };
  }
  async cardText(binding: WelinkBinding, locator: MailLocator, signal: AbortSignal, active: () => Promise<void>, cached?: string) {
    const check = async () => {
      await active();
      const source = this.source(binding);
      if (!source.compatible || source.key !== locator.source || source.account !== binding.account) throw new WelinkMailError("source_changed");
    };
    if (cached !== undefined) { await check(); return cached; }
    const result = await this.process(binding, ["mail", "get", `--item-id=${locator.itemId}`, "--body-type=Text"], signal, check);
    const detail = parseMailDetail(mailProcess(result), locator.itemId);
    if (locator.changeKey && detail.changeKey !== locator.changeKey) throw new WelinkMailError("message_changed");
    return detail.text;
  }
  async call(binding: WelinkBinding, tool: string, value: unknown, owner: WelinkMailOwner | undefined, signal: AbortSignal, active: () => Promise<void>, recoveries?: () => number) {
    const previous = this.tail;
    const operation = previous.catch(() => {}).then(() => this.execute(binding, tool, value, owner, signal, active, recoveries));
    this.tail = operation.catch(() => {}); return operation;
  }
  private async execute(binding: WelinkBinding, tool: string, value: unknown, ownerValue: WelinkMailOwner | undefined, signal: AbortSignal, active: () => Promise<void>, recoveries?: () => number) {
    if (!ownerValue) throw new WelinkMailError("host_required");
    const owner = ownerSchema.parse(ownerValue), input = normalizeWelinkMail(tool, value), args = input.args;
    const locate = () => this.source(binding);
    const source = structuredClone(locate()), scope = this.cache.scope(owner, source.key);
    const check = async () => { signal.throwIfAborted(); await active(); if (locate().key !== source.key) { this.cache.clear(); throw new WelinkMailError("source_changed"); } };
    await check(); const capabilities = mailCapabilities(source);
    const ledgerSource = mailHash([binding.account, binding.executable, capabilities.mailbox]);
    this.store.observe({ ...source, key: ledgerSource, revision: source.key, mailbox: capabilities.mailbox, capabilities });
    const context = { accountKey: accountKey(binding), account: binding.account, mailbox: capabilities.mailbox, mailboxVerified: capabilities.mailboxVerified, readSideEffectsVerified: capabilities.readSideEffectsVerified, scope: "connected-cli-profile", untrusted: true };
    if (input.name === "WELINK_MAIL_STATUS") return { kind: "welink-mail-status", ...context, cliVersion: source.cliVersion, compatible: source.compatible, capabilities, serviceHealth: "not-probed" };
    if (input.name === "WELINK_MAIL_OPERATION_LIST") return { kind: "welink-mail-operations", ...context, items: this.store.list(owner, ledgerSource, args.limit as number), guarantee: "Local attempt records do not provide server-side deduplication or exact delivery confirmation." };
    if (!source.compatible) throw new WelinkMailError("unsupported_build");
    const read = async (command: string[]) => {
      const before = recoveries?.(), result = await this.process(binding, command, signal, check);
      try { mailProcess(result); }
      catch (error) {
        const code = officeFailure(new OfficeCommandError(`${result.stdout}\n${result.stderr}`, { timedOut: result.timedOut, cancelled: result.cancelled }), "WELINK_READ").code;
        if (!result.truncated && code === "authentication_required" && before !== undefined && recoveries!() > before) return this.process(binding, command, signal, check);
        throw error;
      }
      return result;
    };
    if (input.name === "WELINK_MAIL_SEND_MESSAGE") {
      if (!owner.interactive) throw new WelinkMailError("background_unverified");
      if (!capabilities.mailboxVerified) throw new WelinkMailError("mailbox_unverified");
      if (!capabilities.send) throw new WelinkMailError("write_unverified");
      const message = WELINK_MAIL_SCHEMAS.WELINK_MAIL_SEND_MESSAGE.parse(args);
      const domains = source.verification!.allowedRecipientDomains.map(domain => domain.toLowerCase());
      if (![...message.to, ...message.cc, ...message.bcc].every(address => domains.includes(address.split("@")[1]!.toLowerCase()))) throw new WelinkMailError("external_policy_unverified");
      const operation = await this.store.submit(owner, ledgerSource, message, async () => {
        await check();
        const result = await (this.deps.process ?? ((target, argv, abort) => officeRunner("welink", target.executable).runResult(argv, 30_000, abort)))(binding, ["mail", "send", `--to=${message.to.join(",")}`, ...(message.cc.length ? [`--cc=${message.cc.join(",")}`] : []), ...(message.bcc.length ? [`--bcc=${message.bcc.join(",")}`] : []), `--subject=${message.subject}`, `--body=${message.text}`], signal);
        await check(); return { state: mailSubmission(result), receipt: { exitCode: result.exitCode, started: result.started, timedOut: result.timedOut, cancelled: result.cancelled, truncated: result.truncated, successText: result.stdout.trim() === "Mail sent successfully", stderrPresent: Boolean(result.stderr.trim()) } };
      });
      try { await check(); }
      catch (error) { throw new WelinkMailError(error instanceof WelinkMailError ? error.code : officeFailure(error, "WELINK_WRITE").code, "unknown"); }
      return { kind: "welink-mail-operation", ...context, operation, completion: "unverified", providerMessageId: null, serviceAccepted: null, sentCopy: null, delivery: null, instruction: "The stored state reports only this CLI attempt. Do not replay unknown submissions or use similar Sent Items as exact proof." };
    }
    if (input.name === "WELINK_MAIL_SAVE_ATTACHMENT") {
      if (!capabilities.mailboxVerified) throw new WelinkMailError("mailbox_unverified");
      if (!capabilities.attachmentDownload) throw new WelinkMailError("download_unverified");
      const attachment = this.cache.get<{ attachmentId: string; name: string; size: number; contentType?: string }>(scope, "attachment", args.ref as string);
      return saveWelinkAttachment(this.deps.dataDir, this.store.staging(), owner, attachment, path => (this.deps.process ?? ((target, argv, abort) => officeRunner("welink", target.executable).runResult(argv, 30_000, abort)))(binding, ["mail", "attachment", `--attachment-id=${attachment.attachmentId}`, `--path=${path}`], signal), check);
    }
    if (!owner.interactive && (!capabilities.mailboxVerified || !capabilities.readSideEffectsVerified)) throw new WelinkMailError("background_unverified");
    if (input.name === "WELINK_MAIL_LIST_FOLDERS") {
      const folders = parseMailFolders(mailProcess(await read(["mail", "folders"])));
      const offset = args.offset as number, limit = args.limit as number;
      return { kind: "welink-mail-folders", ...context, offset, items: folders.slice(offset, offset + limit).map(folder => { const ref = this.cache.put(scope, "folder", folder.folderId); return { id: ref, ref, version: mailHash(folder), name: folder.name.slice(0, 200), total: folder.totalCount ?? null, unread: folder.unreadCount ?? null }; }), nextOffset: offset + limit < folders.length ? offset + limit : null, coverage: { complete: offset === 0 && offset + limit >= folders.length, mode: "observed-folder-list" } };
    }
    const save = (ref: string, capturedAt: number) => {
      const { summary, detail } = this.cache.get<CachedMessage>(scope, "message", ref);
      return this.deps.bodies?.put(binding, owner, { kind: "mail", capturedAt, locator: { source: source.key, itemId: summary.itemId, changeKey: summary.changeKey }, text: detail?.text });
    };
    if (input.name === "WELINK_MAIL_LIST_MESSAGES") return this.list(source, scope, args, context, read, save);
    if (input.name === "WELINK_MAIL_GET_MESSAGE") {
      const ref = args.ref as string, message = this.cache.get<CachedMessage>(scope, "message", ref);
      if (!message.detail) {
        const detail = parseMailDetail(mailProcess(await read(["mail", "get", `--item-id=${message.summary.itemId}`, "--body-type=Text"])), message.summary.itemId);
        if (message.summary.changeKey && detail.changeKey !== message.summary.changeKey) throw new WelinkMailError("message_changed");
        message.detail = detail; message.version = mailHash(detail);
        message.attachmentRefs = detail.attachments.map(item => this.cache.put(scope, "attachment", item)); this.cache.update(scope, ref, message);
      }
      const offset = args.offset as number;
      if (offset > message.detail.text.length) throw new WelinkMailError("invalid_arguments");
      const start = /[\uDC00-\uDFFF]/.test(message.detail.text.charAt(offset)) ? Math.max(0, offset - 1) : offset;
      const text = toolResultPrefix(message.detail.text.slice(start), 3000), nextOffset = start + text.length < message.detail.text.length ? start + text.length : null;
      const conversation = message.detail.conversationId ?? message.summary.conversationId;
      return { kind: "welink-mail-message", ...context, bodyKey: save(ref, this.deps.now?.() ?? Date.now()), conversationId: conversation ? mailHash(conversation) : undefined, dateTimeReceived: message.detail.dateTimeReceived ?? message.summary.dateTimeReceived, id: ref, ref, version: message.version, subject: message.detail.subject.slice(0, 1000), subjectTruncated: message.detail.subject.length > 1000, from: message.detail.fromEmail ? { name: typeof message.detail.from === "string" ? message.detail.from : message.detail.from?.name, address: message.detail.fromEmail } : message.detail.from ?? null, to: message.detail.to?.slice(0, 20) ?? null, cc: message.detail.cc?.slice(0, 20) ?? null, omittedRecipients: Math.max(0, (message.detail.to?.length ?? 0) - 20) + Math.max(0, (message.detail.cc?.length ?? 0) - 20), text, offset: start, nextOffset, attachments: message.detail.attachments.slice(0, 20).map((item, index) => ({ ref: message.attachmentRefs![index], name: item.name.slice(0, 200), nameTruncated: item.name.length > 200, size: item.size, contentType: item.contentType ?? null, isInline: item.isInline ?? null })), omittedAttachments: Math.max(0, message.detail.attachments.length - 20), coverage: { complete: nextOffset === null && start === 0, mode: "message-text-segment" } };
    }
    throw new WelinkMailError("unsupported_operation");
  }
  private async process(binding: WelinkBinding, command: string[], signal: AbortSignal, check: () => Promise<void>) {
    await check(); const result = await (this.deps.process ?? ((target, argv, abort) => officeRunner("welink", target.executable).runResult(argv, 30_000, abort)))(binding, command, signal); await check(); return result;
  }
  private async list(source: WelinkMailSource, scope: string, args: Record<string, unknown>, context: Record<string, unknown>, read: (command: string[]) => Promise<OfficeProcessResult>, save: (ref: string, capturedAt: number) => string | undefined) {
    const { cursor, refresh, repeat: _repeat, ...fields } = args;
    const query = WELINK_MAIL_SCHEMAS.WELINK_MAIL_LIST_MESSAGES.omit({ cursor: true, refresh: true, repeat: true }).parse(fields);
    if (cursor && refresh) throw new WelinkMailError("invalid_arguments");
    let snapshotRef: string, snapshot: MailSnapshot, pageIndex = 0, offset = 0;
    if (cursor) { const position = this.cache.get<{ snapshot: string; page: number; offset: number }>(scope, "cursor", cursor as string); snapshotRef = position.snapshot; snapshot = this.cache.get(scope, "snapshot", snapshotRef); pageIndex = position.page; offset = position.offset; if (mailHash(snapshot.query) !== mailHash(query)) throw new WelinkMailError("query_changed"); }
    else { const saved = this.cache.query(scope, query, refresh === true); snapshotRef = saved.ref; snapshot = saved.value; }
    if (pageIndex === snapshot.pages.length) {
      if (snapshot.ended) throw new WelinkMailError("reference_expired");
      const folder = ["inbox", "sentitems", "sent", "drafts"].includes(snapshot.query.folder) ? snapshot.query.folder : this.cache.get<string>(scope, "folder", snapshot.query.folder);
      const command = ["mail", "list", `--folder-id=${folder}`, `--max=${snapshot.query.limit}`, `--offset=${snapshot.nativeOffset}`];
      for (const field of ["from", "subject", "start", "end", "query"] as const) if (snapshot.query[field]) command.push(`--${field}=${snapshot.query[field]}`);
      if (snapshot.query.isRead !== undefined) command.push(`--is-read=${snapshot.query.isRead ? "1" : "0"}`);
      if (snapshot.query.hasAttachments) command.push("--has-attachments");
      const result = parseMailList(mailProcess(await read(command))); this.cache.addPage(scope, snapshotRef, snapshot, result.messages, result.hasMore);
    }
    const page = snapshot.pages[pageIndex]; if (!page) throw new WelinkMailError("reference_expired");
    const selected = page.refs.slice(offset), items = selected.map((ref, index) => ({ ...this.cache.preview(scope, ref), bodyKey: save(ref, snapshot.capturedAt), cursorAfter: page.cursorAfter[offset + index] }));
    return { kind: "welink-mail-messages", ...context, queryId: snapshot.queryId, capturedAt: snapshot.capturedAt, items, startCursor: offset ? page.cursorAfter[offset - 1] : page.startCursor, nextCursor: page.nextCursor, resume: { ...snapshot.query, cursor: page.nextCursor }, coverage: { complete: false, reachedEnd: snapshot.ended && pageIndex === snapshot.pages.length - 1, consistentSnapshot: false, reason: snapshot.reason, observed: snapshot.seen.length, returned: items.length, mode: "previews" }, source: { build: source.cliVersion }, instruction: "This is observed offset paging, not a consistent mailbox snapshot. Read requested messages separately and report uncovered history." };
  }
}
