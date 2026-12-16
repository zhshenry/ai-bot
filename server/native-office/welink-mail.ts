import { setTimeout as delay } from "node:timers/promises";
import { accountKey, type MailCardDetails, type MailLocator, type WelinkBodies } from "./welink-bodies.ts";
import { z } from "zod";
import { WELINK_MAIL_SCHEMAS, type WelinkMailOwner } from "../../shared/welink-mail.ts";
import { toolResultPrefix } from "../tool-results.ts";
import { mailHash, WelinkMailStore } from "./welink-mail-store.ts";
import { type MailDetail, type MailSnapshot, type CachedMessage, WelinkMailCache } from "./welink-mail-cache.ts";
import { mailDiagnostics, mailObject, mailProcess, parseMailList, parseMailDetail, parseMailFolders, WelinkMailError, mailSubmission } from "./welink-mail-data.ts";
import { mailCapabilities, welinkMailSource, type WelinkMailSource } from "./welink-mail-capabilities.ts";
import { normalizeWelinkMail } from "./welink-mail-legacy.ts";
import { officeRunner, type OfficeProcessResult } from "./cli.ts";
import type { WelinkBinding } from "./welink-auth.ts";
import { saveWelinkAttachment } from "./welink-mail-attachments.ts";
import { officeFailure } from "./errors.ts";

type Dependencies = { bodies?: WelinkBodies; dataDir: string; source?: (binding: WelinkBinding) => WelinkMailSource; process?: (binding: WelinkBinding, args: string[], signal: AbortSignal) => Promise<OfficeProcessResult>; now?: () => number };
type ReadMail = <T>(command: string[], parse: (value: unknown) => T) => Promise<T>;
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
  unsupported_output: "This WeLink email query returned an unexpected format. Do not infer an empty mailbox or missing access.",
  unsupported_diagnostics: "This WeLink email read returned unverified diagnostics. Report this query as inconclusive. Do not change accounts or try raw CLI flags.",
  rate_limited: "WeLink email is rate limited. Wait before requesting another read.",
  connection_failed: "WeLink email could not be reached on this attempt. This does not establish a login or permission failure.",
  process_failed: "The WeLink email command failed on this attempt. Do not infer an empty mailbox or missing email capability.",
};
export function welinkMailFailure(error: unknown, write = false) {
  const standard = officeFailure(error, write ? "WELINK_MAIL_SEND_MESSAGE" : "WELINK_READ");
  const code = error instanceof WelinkMailError ? error.code : error instanceof z.ZodError ? "invalid_arguments" : standard.code;
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code, message: messages[code] ?? standard.message, stage: standard.stage, retryable: false, ...(write ? { outcome: error instanceof WelinkMailError ? error.outcome ?? "not_started" : "not_started" } : {}), coverage: { complete: false } } }) }] };
}

function cardDetails(detail: MailDetail): MailCardDetails {
  const recipients = (list: MailDetail["to"]) => list?.slice(0, 20).map(person =>
    typeof person === "string" ? person : [person.name, person.address ?? person.emailAddress].filter(Boolean).join(" · ")).filter(Boolean);
  return {
    to: recipients(detail.to), cc: recipients(detail.cc),
    attachments: detail.attachments.slice(0, 20).map(({ name, size }) => ({ name: name.slice(0, 200), size })),
    incomplete: (detail.to?.length ?? 0) > 20 || (detail.cc?.length ?? 0) > 20 || detail.attachments.length > 20 ||
      detail.attachments.some(file => file.name.length > 200),
  };
}

export class WelinkMail {
  private readonly store: WelinkMailStore;
  private readonly cache: WelinkMailCache;
  private readonly cardCursors = new Set<string>();
  private tail: Promise<unknown> = Promise.resolve();
  private readonly deps: Dependencies;
  constructor(deps: Dependencies) { this.deps = deps; this.store = new WelinkMailStore(deps.dataDir); this.cache = new WelinkMailCache(deps.now); }
  close() { this.cache.clear(); this.cardCursors.clear(); }
  private source(binding: WelinkBinding) {
    const value = this.deps.source ? this.deps.source(binding) : welinkMailSource(binding, this.deps.dataDir);
    return { ...value, key: mailHash([value.key, value.account, value.build, value.verification ?? null]) };
  }
  async cardPage(binding: WelinkBinding, owner: WelinkMailOwner, query: string, cursor: string, original: boolean, signal: AbortSignal, active: () => Promise<void>) {
    const ticket = (key: string) => mailHash([owner.botId, owner.threadId, owner.turnId, query, key]);
    if (!original && !this.cardCursors.has(ticket(cursor))) return;
    const scope = this.cache.scope(owner, this.source(binding).key);
    const position = this.cache.get<{ snapshot: string }>(scope, "cursor", cursor);
    const snapshot = this.cache.get<MailSnapshot>(scope, "snapshot", position.snapshot);
    if (snapshot.queryId !== query) return;
    const page = await this.call(binding, "WELINK_MAIL_LIST_MESSAGES", { ...snapshot.query, cursor }, owner, signal, active);
    await active();
    if (page.kind !== "welink-mail-messages" || !("queryId" in page) || page.queryId !== query) return;
    if (page.nextCursor) {
      this.cardCursors.add(ticket(page.nextCursor));
      if (this.cardCursors.size > 512) this.cardCursors.delete(this.cardCursors.values().next().value!);
    }
    return { kind: page.kind, queryId: query, items: page.items, nextCursor: page.nextCursor, coverage: page.coverage,
      mailbox: page.mailbox, mailboxVerified: page.mailboxVerified };
  }
  async cardText(binding: WelinkBinding, locator: MailLocator, signal: AbortSignal, active: () => Promise<void>, cached?: string) {
    const check = async () => {
      await active();
      const source = this.source(binding);
      if (!source.compatible || source.key !== locator.source || source.account !== binding.account) throw new WelinkMailError("source_changed");
    };
    if (cached !== undefined) { await check(); return { text: cached }; }
    const detail = await this.reader(binding, locator.source, signal, check)(["mail", "get", `--item-id=${locator.itemId}`, "--body-type=Text"], value => parseMailDetail(value, locator.itemId));
    if (locator.changeKey && detail.changeKey !== locator.changeKey) throw new WelinkMailError("message_changed");
    return { text: detail.text, details: cardDetails(detail) };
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
    if (input.name === "WELINK_MAIL_STATUS") {
      const lastRead = this.store.lastRead(source.key);
      const age = (this.deps.now?.() ?? Date.now()) - (lastRead?.at ?? 0);
      const serviceHealth = !lastRead ? "not-probed" : age < 0 || age > 300_000 ? "stale"
        : lastRead.code === "ok" ? "available" : lastRead.code.startsWith("unsupported_") ? "unsupported_response"
        : lastRead.code === "business_error" ? "read_failed" : lastRead.code;
      return { kind: "welink-mail-status", ...context, cliVersion: source.cliVersion, compatible: source.compatible, capabilities, serviceHealth, lastRead };
    }
    if (input.name === "WELINK_MAIL_OPERATION_LIST") return { kind: "welink-mail-operations", ...context, items: this.store.list(owner, ledgerSource, args.limit as number), guarantee: "Local attempt records do not provide server-side deduplication or exact delivery confirmation." };
    if (!source.compatible) throw new WelinkMailError("unsupported_build");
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
    const read = this.reader(binding, source.key, signal, check, recoveries);
    if (input.name === "WELINK_MAIL_LIST_FOLDERS") {
      const folders = await read(["mail", "folders"], parseMailFolders);
      const offset = args.offset as number, limit = args.limit as number;
      return { kind: "welink-mail-folders", ...context, offset, items: folders.slice(offset, offset + limit).map(folder => { const ref = this.cache.put(scope, "folder", folder.folderId); return { id: ref, ref, version: mailHash(folder), name: folder.name.slice(0, 200), total: folder.totalCount ?? null, unread: folder.unreadCount ?? null }; }), nextOffset: offset + limit < folders.length ? offset + limit : null, coverage: { complete: offset === 0 && offset + limit >= folders.length, mode: "observed-folder-list" } };
    }
    const save = (ref: string, capturedAt: number, queryId?: string) => {
      const { summary, detail } = this.cache.get<CachedMessage>(scope, "message", ref);
      return this.deps.bodies?.put(binding, owner, { kind: "mail", capturedAt, locator: { source: source.key, itemId: summary.itemId, changeKey: summary.changeKey }, text: detail?.text, details: detail && cardDetails(detail), queryId });
    };
    if (input.name === "WELINK_MAIL_LIST_MESSAGES") return this.list(source, scope, args, context, read, save);
    if (input.name === "WELINK_MAIL_GET_MESSAGE") {
      const ref = args.ref as string, message = this.cache.get<CachedMessage>(scope, "message", ref);
      if (!message.detail) {
        const detail = await read(["mail", "get", `--item-id=${message.summary.itemId}`, "--body-type=Text"], value => parseMailDetail(value, message.summary.itemId));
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
  private reader(binding: WelinkBinding, source: string, signal: AbortSignal, check: () => Promise<void>, recoveries?: () => number): ReadMail {
    return async (command, parse) => {
      const operation = command[1] as "folders" | "list" | "get";
      for (let attempt = 0; ; attempt++) {
        await check();
        const before = recoveries?.();
        const result = await (this.deps.process ? this.deps.process(binding, command, signal)
          : officeRunner("welink", binding.executable).runResult(command, 30_000, signal));
        await check();
        let stdoutJson = false;
        const record = (code: string) => this.store.recordRead(source, {
          at: this.deps.now?.() ?? Date.now(), operation, code, exitCode: result.exitCode, stdoutJson,
          stderr: mailDiagnostics(result.stderr), retried: attempt > 0,
        });
        try {
          const data = mailProcess(result);
          stdoutJson = result.stdout.trim() !== "No messages found.";
          const value = parse(data);
          record("ok");
          return value;
        } catch (error) {
          if (!(error instanceof WelinkMailError)) throw error;
          let envelope: unknown;
          if (!stdoutJson) {
            try { envelope = JSON.parse(result.stdout); stdoutJson = true; } catch {}
          }
          const denied = mailObject(envelope) && [envelope.code, envelope.resultCode].some(code => code === 403 || code === "403");
          const authText = /^(?:Token expired|Token refresh failed|unauthenticated|not authenticated)\b/i;
          const auth = !denied && error.code !== "rate_limited" && (mailObject(envelope) && [envelope.code, envelope.resultCode].some(code => code === 401 || code === "401")
            || !stdoutJson && (authText.test(result.stdout.trim()) || !result.stdout.trim() && authText.test(result.stderr.trim())));
          const recovered = auth && before !== undefined && recoveries!() > before;
          const network = error.code === "connection_failed" && operation !== "get";
          record(denied ? "permission_denied" : auth ? "authentication_required" : error.code);
          if (attempt || signal.aborted || result.cancelled || result.timedOut || result.truncated || !(recovered || network)) throw error;
          if (network) await delay(250, undefined, { signal });
        }
      }
    };
  }
  private async list(source: WelinkMailSource, scope: string, args: Record<string, unknown>, context: { mailbox: string | null; mailboxVerified: boolean }, read: ReadMail, save: (ref: string, capturedAt: number, queryId?: string) => string | undefined) {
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
      const result = await read(command, parseMailList); this.cache.addPage(scope, snapshotRef, snapshot, result.messages, result.hasMore);
    }
    const page = snapshot.pages[pageIndex]; if (!page) throw new WelinkMailError("reference_expired");
    const selected = page.refs.slice(offset), items = selected.map((ref, index) => ({ ...this.cache.preview(scope, ref), bodyKey: save(ref, snapshot.capturedAt, snapshot.queryId), cursorAfter: page.cursorAfter[offset + index] }));
    return { kind: "welink-mail-messages", ...context, queryId: snapshot.queryId, capturedAt: snapshot.capturedAt, items, startCursor: offset ? page.cursorAfter[offset - 1] : page.startCursor, nextCursor: page.nextCursor, resume: { ...snapshot.query, cursor: page.nextCursor }, coverage: { complete: false, reachedEnd: snapshot.ended && pageIndex === snapshot.pages.length - 1, consistentSnapshot: false, reason: snapshot.reason, observed: snapshot.seen.length, returned: items.length, mode: "previews" }, source: { build: source.cliVersion }, instruction: "This is observed offset paging, not a consistent mailbox snapshot. Read requested messages separately and report uncovered history." };
  }
}
