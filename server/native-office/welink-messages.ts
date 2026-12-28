import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { ResultStore } from "../mcp-shape.ts";
import { welinkQueryPolicy } from "./welink-query-policy.ts";
import { parseWelinkConversations, parseWelinkMessages, parseWelinkPeople, type WelinkMessage } from "./welink-message-data.ts";

const options = z.object({ cursor: z.string().max(128).optional(), read: z.string().max(512).optional(), offset: z.number().int().min(0).max(8_000_000).default(0), limit: z.number().int().min(1).max(50).default(20), start: z.string().datetime({ offset: true }).optional(), end: z.string().datetime({ offset: true }).optional(), refresh: z.boolean().optional(), repeat: z.boolean().optional() }).strict();
export const WELINK_MESSAGE_OPTIONS = z.toJSONSchema(options, { target: "draft-7", io: "input" });
const pageOptions = options.extend({ singlePage: z.literal(true).optional() });
const inputSchema = z.object({ service: z.literal("im"), subcommand: z.enum(["query-history-message", "query-recent-conversation"]), args: z.array(z.string()).default([]), messages: pageOptions.optional() }).strict();
type Command = { service: string; subcommand: string; args: string[] };
type Query = { id: string; observed: number; key: string; command: Command; capturedAt: number; start?: number; end: number; direction: number; count: number; conversation: string };
type Snapshot = { query: Query; observed: number; capturedAt: number; items: WelinkMessage[]; anchor: string; exhausted: boolean; reason: string; next?: string; expiresAt: number };
type Dependencies = {
  account?: string;
  accountKey?: string;
  save?(text: string, capturedAt: number): string | undefined;
  contacts?(accounts: string[], signal: AbortSignal): Promise<string>; read(command: Command, signal: AbortSignal): Promise<unknown>; check(signal: AbortSignal): Promise<void> };
const signalNow = () => new AbortController().signal;
const readingErrors = {
  invalid_arguments: "Correct the same IM query. Use --count alone for query-recent-conversation, --query-count with one --group-id or --user-account for query-history-message (1-100). Do not mix refresh, cursor and read, or expand to other chats.",
  snapshot_expired: "WeLink snapshot expired or belongs to another connection. Repeat the original range with messages.refresh=true, or resume from the last native message ID. Coverage is incomplete.",
  invalid_reference: "WeLink reference is invalid or belongs to another conversation or query. Use the exact returned ref, cursor or nextOffset with unchanged args/range; refresh the original query if necessary.",
  unusable_result: "WeLink message result is incomplete, unsuccessful or unsupported. Narrow or refresh the query; history coverage is unknown.",
  result_too_large: "WeLink snapshot is too large. Narrow the native --query-count before reading again; coverage is incomplete.",
};
export class WelinkMessageReadError extends Error {
  readonly code: keyof typeof readingErrors;
  constructor(code: keyof typeof readingErrors) { super(readingErrors[code]); this.code = code; }
}

export function isWelinkMessageRead(name: string, value: unknown): boolean {
  return name === "WELINK_READ" && value !== null && typeof value === "object" && "service" in value && value.service === "im" && "subcommand" in value && ["query-history-message", "query-recent-conversation"].includes(String(value.subcommand));
}
function flags(args: string[]): Map<string, string> {
  const found = new Map<string, string>();
  for (let at = 0; at < args.length; at++) {
    const [key, ...joined] = args[at]!.split("=");
    if (!["--group-id", "--user-account", "--query-count", "--message-id", "--query-direction", "--count"].includes(key!) || found.has(key!)) throw new WelinkMessageReadError("invalid_arguments");
    const value = joined.length ? joined.join("=") : args[++at];
    if (!value || value.startsWith("-") || value.length > 256 || value.includes("\0")) throw new WelinkMessageReadError("invalid_arguments");
    found.set(key!, value);
  }
  return found;
}
function argv(source: Command, anchor?: string): string[] {
  const values = flags(source.args);
  if (source.subcommand === "query-history-message") {
    values.set("--query-count", String(Math.min(50, Number(values.get("--query-count") ?? 20))));
    if (anchor) values.set("--message-id", anchor);
  } else values.set("--count", String(Math.min(50, Number(values.get("--count") ?? 20))));
  return [...values].flat();
}
const keyOf = (command: Command, start?: string, end?: string) => createHash("sha256").update(JSON.stringify([command, start, end])).digest("hex");

export class WelinkMessages {
  private readonly store = new ResultStore({ maxBytes: 8 * 1024 * 1024 });
  private readonly first = new Map<string, string>();
  private readonly prefix = `wm_${randomBytes(8).toString("hex")}_`;
  private readonly pending = new Map<string, Promise<string>>();
  private queryNumber = 0;
  private readonly names = new Map<string, string>();
  private readonly attempted = new Set<string>();
  private async people(items: WelinkMessage[], signal: AbortSignal) {
    if (!this.deps.contacts || this.attempted.size >= 50) return;
    const missing = [...new Set(items.map(item => item.sender))].filter(id =>
      id !== this.deps.account && /^[a-zA-Z0-9_.]+$/.test(id) && !this.names.has("user:" + id) && !this.attempted.has(id)
    ).slice(0, 50 - this.attempted.size);
    if (!missing.length) return;
    for (const id of missing) this.attempted.add(id);
    try {
      for (const person of parseWelinkPeople(await this.deps.contacts(missing, signal))) {
        if (missing.includes(person.account)) this.names.set("user:" + person.account, person.name);
      }
    } catch { signal.throwIfAborted(); }
    await this.deps.check(signal);
  }
  private readonly deps: Dependencies;
  private readonly now: () => number;
  constructor(deps: Dependencies, now = Date.now) { this.deps = deps; this.now = now; }
  private reference(handle: string, suffix?: string | number) { return `${this.prefix}${handle}${suffix === undefined ? "" : "/" + suffix}`; }
  private snapshot(handle: string): Snapshot {
    const saved = this.store.get(handle)?.value as Snapshot | undefined;
    if (!saved || saved.expiresAt < this.now()) throw new WelinkMessageReadError("snapshot_expired");
    return saved;
  }
  private async read(command: Command, signal: AbortSignal): Promise<string> {
    const value = await this.deps.read(command, signal);
    const raw = z.object({ output: z.string(), partial: z.boolean() }).safeParse(value);
    if (!raw.success || raw.data.partial) throw new WelinkMessageReadError("unusable_result");
    return raw.data.output;
  }
  private async nativePage(query: Query, signal: AbortSignal, previousAnchor?: string) {
    signal.throwIfAborted();
    const raw = await this.read({ ...query.command, args: argv(query.command, previousAnchor) }, signal);
    let parsed: ReturnType<typeof parseWelinkMessages>;
    try { parsed = parseWelinkMessages(raw); } catch { throw new WelinkMessageReadError("unusable_result"); }
    const ordered = parsed.items.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? query.direction === 0 ? 1 : -1 : BigInt(a.id) > BigInt(b.id) ? query.direction === 0 ? -1 : 1 : 0);
    const advanced = ordered.filter(item => !previousAnchor || (query.direction === 0 ? BigInt(item.id) < BigInt(previousAnchor) : BigInt(item.id) > BigInt(previousAnchor)));
    const boundary = query.direction === 0 ? advanced.some(item => query.start !== undefined && item.time < query.start) : advanced.some(item => item.time >= query.end);
    const exhausted = boundary || (parsed.hasMore !== true && (ordered.length === 0 || parsed.hasMore === false));
    const stalled = !boundary && advanced.length === 0 && (ordered.length > 0 || parsed.hasMore === true);
    const items = advanced.filter(item => item.time < query.end && (query.start === undefined || item.time >= query.start));
    return { items, anchor: advanced.at(-1)?.id ?? previousAnchor ?? "0", exhausted: exhausted && !stalled,
      reason: boundary ? "range-boundary" : stalled ? "cursor-stalled" : exhausted ? "history-end" : "more-messages" };
  }
  private async fetch(query: Query, signal: AbortSignal, previousAnchor?: string, singlePage = false): Promise<string> {
    let page = await this.nativePage(query, signal, previousAnchor);
    const items = [...page.items];
    for (let n = 1; !singlePage && query.start !== undefined && n < 8 && items.length < query.count && page.reason === "more-messages"; n++) {
      await this.deps.check(signal);
      page = await this.nativePage(query, signal, page.anchor);
      items.push(...page.items);
    }
    const saved: Snapshot = { query, observed: query.observed + items.length, capturedAt: this.now(), ...page, items, expiresAt: query.capturedAt + 10 * 60_000 };
    const bytes = Buffer.byteLength(JSON.stringify(saved));
    if (bytes > 8 * 1024 * 1024) throw new WelinkMessageReadError("result_too_large");
    query.observed = saved.observed;
    return this.store.put("welink-messages", saved, bytes);
  }
  async call(value: unknown, signal = signalNow()): Promise<Record<string, unknown>> {
    signal.throwIfAborted();
    const input = inputSchema.parse(value), controls = input.messages ?? pageOptions.parse({}), command = { service: input.service, subcommand: input.subcommand, args: input.args };
    if (controls.read && controls.cursor || controls.refresh && (controls.read || controls.cursor)) throw new WelinkMessageReadError("invalid_arguments");
    const values = flags(command.args);
    const recent = input.subcommand === "query-recent-conversation";
    const expected = recent ? "--count" : "--query-count", alternate = recent ? "--query-count" : "--count";
    if (values.has(alternate)) {
      if (values.has(expected) || welinkQueryPolicy()?.counts[input.subcommand] !== expected) throw new WelinkMessageReadError("invalid_arguments");
      values.set(expected, values.get(alternate)!);
      values.delete(alternate);
      command.args = [...values].flat();
    }
    const rawCount = values.get(expected) ?? "20", count = Number(rawCount);
    if (!/^\d+$/.test(rawCount) || count < 1 || count > 100) throw new WelinkMessageReadError("invalid_arguments");
    if (input.subcommand === "query-recent-conversation") {
      if (controls.read || controls.cursor || controls.start || controls.end || [...values.keys()].some(key => key !== "--count")) throw new WelinkMessageReadError("invalid_arguments");
      const raw = await this.read({ ...command, args: argv(command) }, signal);
      try {
        const items = parseWelinkConversations(raw).slice(0, Math.min(controls.limit, count, 50));
        for (const item of items) if (item.name !== item.id) this.names.set((item.group ? "group:" : "user:") + item.id, item.name);
        return { kind: "welink-conversations", accountKey: this.deps.accountKey, capturedAt: this.now(), items, instruction: "Directory only. Order and version cannot identify new or unread messages. Check history with messages.refresh=true for current evidence.", coverage: { complete: false, reason: "recent-list-only" }, untrusted: true }; }
      catch { throw new WelinkMessageReadError("unusable_result"); }
    }
    if (values.has("--group-id") === values.has("--user-account")) throw new WelinkMessageReadError("invalid_arguments");
    const direction = Number(values.get("--query-direction") ?? 0), anchor = values.get("--message-id");
    if (![0, 1].includes(direction) || anchor && !/^\d+$/.test(anchor)) throw new WelinkMessageReadError("invalid_arguments");
    const start = controls.start ? Date.parse(controls.start) : undefined, end = controls.end ? Date.parse(controls.end) : this.now();
    if (start !== undefined && start >= end) throw new WelinkMessageReadError("invalid_arguments");
    const key = keyOf(command, controls.start, controls.end);
    let handle: string, at = 0, readId: string | undefined, cached = false;
    if (controls.read || controls.cursor) {
      const match = /^(wm_[a-f0-9]{16}_r\d+)\/(\d+)$/.exec(controls.read ?? controls.cursor!);
      if (!match) throw new WelinkMessageReadError("invalid_reference");
      if (!match[1]!.startsWith(this.prefix)) throw new WelinkMessageReadError("snapshot_expired");
      handle = match[1]!.slice(this.prefix.length); if (controls.read) readId = match[2]!; else at = Number(match[2]); cached = true;
    } else {
      const previous = controls.refresh ? undefined : this.first.get(key);
      if (previous && this.store.get(previous) && this.snapshot(previous).expiresAt >= this.now()) { handle = previous; cached = true; }
      else {
        const query: Query = { id: `${this.prefix}q${++this.queryNumber}`, observed: 0, key, command, capturedAt: this.now(), start, end, direction, count: Math.min(count, 50), conversation: `${values.has("--group-id") ? "group" : "user"}:${values.get("--group-id") ?? values.get("--user-account")}` };
        handle = await this.fetch(query, signal, undefined, controls.singlePage);
        this.first.set(key, handle); if (this.first.size > 32) this.first.delete(this.first.keys().next().value!);
      }
    }
    if (cached) await this.deps.check(signal);
    let saved = this.snapshot(handle);
    if (saved.query.key !== key) throw new WelinkMessageReadError("invalid_reference");
    if (controls.read) {
      const message = saved.items.find(item => item.id === readId);
      if (!message) throw new WelinkMessageReadError("invalid_reference");
      let endAt = Math.min(message.text.length, controls.offset + 2000);
      if (endAt < message.text.length && /[\uD800-\uDBFF]/.test(message.text[endAt - 1]!)) endAt--;
      if (controls.offset > message.text.length || controls.offset > 0 && /[\uDC00-\uDFFF]/.test(message.text[controls.offset]!)) throw new WelinkMessageReadError("invalid_reference");
      await this.deps.check(signal);
      return { kind: "welink-message", accountKey: this.deps.accountKey, conversationName: this.names.get(saved.query.conversation), senderName: this.names.get("user:" + message.sender), quotedText: message.quotedText, bodyKey: message.text.length > 120 ? this.deps.save?.(message.text, saved.capturedAt) : undefined, queryId: saved.query.id, snapshot: this.reference(handle), conversation: saved.query.conversation, id: message.id, version: message.version, sender: message.sender, ...(message.sender === this.deps.account ? { isSelf: true } : {}), time: message.time, contentType: message.contentType, replyTo: message.replyTo, mentions: message.mentions, atAll: message.atAll, offset: controls.offset, text: message.text.slice(controls.offset, endAt), nextOffset: endAt < message.text.length ? endAt : null, textLength: message.text.length, capturedAt: saved.capturedAt, queryStartedAt: saved.query.capturedAt, untrusted: true };
    }
    if (at > saved.items.length) throw new WelinkMessageReadError("invalid_reference");
    if (controls.cursor && at === saved.items.length && !saved.exhausted && saved.reason !== "cursor-stalled") {
      if (!saved.next) {
        const key = `${saved.query.id}/${saved.anchor}`;
        let pending = this.pending.get(key);
        if (!pending) { pending = this.fetch(saved.query, signal, saved.anchor, controls.singlePage).finally(() => this.pending.delete(key)); this.pending.set(key, pending); }
        saved.next = await pending;
      }
      handle = saved.next; saved = this.snapshot(handle); at = 0;
    }
    await this.people(saved.items.slice(at, at + controls.limit), signal);
    const items: Array<Record<string, unknown>> = [];
    const source = { ...saved.query.command };
    const result: Record<string, unknown> = { kind: "welink-messages", accountKey: this.deps.accountKey, conversationName: this.names.get(saved.query.conversation), queryId: saved.query.id, snapshot: this.reference(handle), conversation: saved.query.conversation, source, capturedAt: saved.capturedAt, queryStartedAt: saved.query.capturedAt, range: { start: saved.query.start, end: saved.query.end }, startCursor: this.reference(handle, at), items, untrusted: true };
    const finish = () => {
      const next = at + items.length, complete = saved.exhausted && next === saved.items.length;
      const stalled = saved.reason === "cursor-stalled" && next === saved.items.length;
      result.nextCursor = complete || stalled ? null : this.reference(handle, next);
      result.resume = { ...source, args: argv(source, String(items.at(-1)?.id ?? saved.anchor)), messages: { ...(saved.query.start === undefined ? {} : { start: new Date(saved.query.start).toISOString() }), end: new Date(saved.query.end).toISOString() } };
      result.coverage = { mode: "previews", complete, reason: complete || stalled ? saved.reason : "more-messages", returned: items.length, observed: saved.observed, ...(items.length ? { oldestTime: Math.min(...items.map(item => Number(item.time))), newestTime: Math.max(...items.map(item => Number(item.time))) } : {}) };
    };
    result.instruction = "For a requested day/range, automatically follow nextCursor using messages.cursor with unchanged args/range until complete, budget, error or no progress. Do not ask between pages. Use messages.read=ref and offset=nextOffset. Summarize large ranges in batches with message IDs; expand relevant bodies only. Cursors are connection-local; native anchors may exclude the boundary. Cached pages stay fixed; unfetched pages are observed when read. Refresh for new/edited messages. Coverage is previews, not all full text.";
    finish();
    for (let index = at; index < saved.items.length && items.length < controls.limit; index++) {
      const item = saved.items[index]!;
      const preview = { id: item.id, sender: item.sender, senderName: this.names.get("user:" + item.sender), ...(item.sender === this.deps.account ? { isSelf: true } : {}), quotedText: item.quotedText?.slice(0, 100), bodyKey: item.text.length > 120 && this.deps.save ? "wb_" + "0".repeat(32) : undefined, time: item.time, preview: item.text.slice(0, /[\uD800-\uDBFF]/.test(item.text[119] ?? "") ? 119 : 120), textLength: item.text.length, readRequired: item.text.length > 120 || undefined, contentType: item.contentType, replyTo: item.replyTo, mentions: item.mentions?.slice(0, 5), mentionCount: item.mentions?.length, atAll: item.atAll, version: item.version, ref: this.reference(handle, item.id), cursorAfter: this.reference(handle, index + 1) };
      items.push(preview);
      finish();
      if (JSON.stringify(result).length > 7800) { items.pop(); finish(); break; }
      if (preview.bodyKey) preview.bodyKey = this.deps.save?.(item.text, saved.capturedAt);
    }
    if (cached || controls.cursor) await this.deps.check(signal);
    return result;
  }
}
