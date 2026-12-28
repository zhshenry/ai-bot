import { createHash } from "node:crypto";
import { checkWelinkConversations, type ReadOffice, type WelinkProgress } from "./welink-scan.ts";
import type { ChatToolResult } from "./chat-mcp-tools.ts";
import { isNativeOfficeWrite } from "../../shared/native-office.ts";

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const tokens = (text: string) => Math.ceil(Buffer.byteLength(text) / 3);
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const stopped = (resume?: unknown): ChatToolResult => ({ ok: true, text: JSON.stringify({ kind: "welink-reading-limit", coverage: { complete: false, reason: "reading-budget" }, ...(resume ? { resume } : {}), instruction: "This result's size limit, this question's reading allowance or remaining context is exhausted. Summarize only evidence already read and report the uncovered range; do not claim all messages were read or repeatedly request the same material." }) });

export class WelinkReadBudget {
  private tail = Promise.resolve();
  private readonly seen = new Set<string>();
  private readonly queries = new Map<string, Set<string>>();
  private spent = 0;
  private limit?: number;
  private readonly headroom: (() => number) | undefined;
  private readonly progress?: WelinkProgress;
  constructor(headroom?: () => number, progress?: WelinkProgress) { this.headroom = headroom; this.progress = progress; }
  private remaining(): number {
    const value = this.headroom?.() ?? 64_000;
    const available = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    this.limit ??= Math.min(16_000, Math.floor(available * 0.6));
    return Math.max(0, Math.min(this.limit - this.spent, available));
  }
  async run(scope: string | undefined, tool: string, args: Record<string, unknown>, signal: AbortSignal, invoke: ReadOffice): Promise<ChatToolResult> {
    if (!scope || isNativeOfficeWrite(tool) || tool === "WELINK_HELP" || tool === "WELINK_MAIL_STATUS") return invoke(args, signal);
    const previous = this.tail; let release!: () => void;
    this.tail = new Promise<void>(done => { release = done; });
    await previous;
    try {
      signal.throwIfAborted();
      if (this.remaining() < 256) return stopped();
      const batch = args.subcommand === "check-conversations" || args.subcommand === "query-history-message" &&
        object(args.messages) && ("targets" in args.messages || "mode" in args.messages);
      const result = tool === "WELINK_READ" && batch
        ? await checkWelinkConversations(scope, args, signal, invoke, () => this.remaining() * 3, this.progress)
        : await invoke(args, signal);
      if (!result.ok) return result;
      const room = this.remaining();
      const singleLimit = tool.startsWith("WELINK_MAIL_") || args.service === "mail" ? 8000 : Infinity;
      let value: unknown; try { value = JSON.parse(result.text); } catch {}
      const repeat = args.repeat === true || object(args.messages) && args.messages.repeat === true;
      const committed: string[] = [];
      if (object(value) && ["welink-messages", "welink-conversations", "welink-mail-messages", "welink-mail-folders"].includes(String(value.kind)) && Array.isArray(value.items)) {
        const all = value.items.filter(object), kept: Record<string, unknown>[] = [], unchanged: Array<{ id: unknown; ref: unknown }> = [];
        const body: Record<string, unknown> = { ...value, items: kept, unchanged };
        const query = typeof value.queryId === "string" ? this.queries.get(`${scope}/${value.queryId}`) ?? new Set<string>() : undefined;
        const viewed: string[] = [];
        let visited = 0;
        for (const item of all) {
          const key = fingerprint([scope, value.conversation, item.id, item.version, "preview"]);
          const duplicate = !repeat && this.seen.has(key);
          if (duplicate) unchanged.push({ id: item.id, ref: item.ref }); else kept.push(item);
          const text = JSON.stringify(body);
          if (tokens(text) > Math.max(0, room - 100) || text.length > singleLimit - 800) { if (duplicate) unchanged.pop(); else kept.pop(); break; }
          if (!duplicate) committed.push(key);
          viewed.push(key);
          visited++;
        }
        if (visited < all.length) {
          const nextCursor = visited ? all[visited - 1]!.cursorAfter : value.startCursor;
          Object.assign(body, { nextCursor, coverage: { ...(object(value.coverage) ? value.coverage : {}), complete: false, reason: "reading-budget", returned: kept.length }, instruction: "Reading budget reached. The remaining records were NOT shown; retain this cursor and report partial coverage. Do not keep asking for the same material in this question." });
          if (object(body.coverage)) { const times = all.slice(0, visited).flatMap(item => typeof item.time === "number" && Number.isFinite(item.time) ? [item.time] : []); body.coverage.oldestTime = times.length ? Math.min(...times) : undefined; body.coverage.newestTime = times.length ? Math.max(...times) : undefined; }
          if (value.kind === "welink-mail-messages" && object(value.resume)) body.resume = { ...value.resume, cursor: nextCursor };
          if (value.kind === "welink-mail-folders") body.nextOffset = Number(value.offset ?? 0) + visited;
          if (object(value.source) && Array.isArray(value.source.args) && object(value.resume)) {
            const args = value.source.args.filter((arg): arg is string => typeof arg === "string"), position = args.findIndex(arg => arg === "--message-id" || arg.startsWith("--message-id="));
            if (visited) { if (position >= 0) args.splice(position, args[position]!.includes("=") ? 1 : 2); args.push("--message-id", String(all[visited - 1]!.id)); }
            body.resume = { ...value.resume, ...value.source, args };
          }
        }
        if (query && object(body.coverage)) {
          const read = new Set([...query, ...viewed]).size;
          body.coverage = { ...body.coverage, read, complete: body.coverage.complete === true && typeof body.coverage.observed === "number" && read >= body.coverage.observed, ...(body.coverage.complete === true && typeof body.coverage.observed === "number" && read < body.coverage.observed ? { reason: "unread-pages" } : {}) };
          if (tokens(JSON.stringify(body)) <= room) { for (const key of viewed) query.add(key); this.queries.set(`${scope}/${value.queryId}`, query); }
        }
        result.text = JSON.stringify(body);
      } else if (object(value) && ["welink-message", "welink-mail-message"].includes(String(value.kind))) {
        if (value.kind === "welink-mail-message") {
          let omitted = 0;
          for (const field of ["attachments", "to", "cc"]) {
            const items = value[field];
            if (!Array.isArray(items)) continue;
            while (items.length && (JSON.stringify(value).length > singleLimit - 400 || tokens(JSON.stringify(value)) > Math.max(0, room - 100))) {
              items.pop(); omitted++;
              const count = field === "attachments" ? "omittedAttachments" : "omittedRecipients";
              value[count] = Number(value[count] ?? 0) + 1;
            }
          }
          if (omitted) { value.instruction = "Recipient or attachment metadata was omitted to fit this result. Report the omitted counts; do not claim all metadata was read."; if (object(value.coverage)) value.coverage.complete = false; }
          result.text = JSON.stringify(value);
        }
        const key = fingerprint([scope, value.conversation, value.id, value.version, value.offset, "text"]);
        if (!repeat && this.seen.has(key)) result.text = JSON.stringify({ ...value, text: undefined, unchanged: true, instruction: "This exact text segment was already returned in this question. Reuse its evidence ID. Explicit repeat uses the same reading allowance." });
        else committed.push(key);
      }
      const size = tokens(result.text);
      if (size > room || result.text.length > singleLimit) return stopped(object(value) ? { cursor: value.startCursor, snapshot: value.snapshot, id: value.id, offset: value.offset, source: value.source } : undefined);
      this.spent += size;
      for (const key of committed) this.seen.add(key);
      return result;
    } finally { release(); }
  }
}

export function welinkReadingHeadroom(contextWindow: number | undefined, request: Record<string, unknown>, tools: unknown): number {
  const used = tokens(JSON.stringify({ request, tools }));
  if (!contextWindow || !Number.isFinite(contextWindow)) return Math.max(0, 8000 - used);
  const output = Number(request.max_completion_tokens ?? request.max_tokens ?? request.max_output_tokens ?? 4096);
  return Math.max(0, contextWindow - (Number.isFinite(output) && output > 0 ? output : 4096) - Math.max(1024, Math.ceil(contextWindow * 0.02)) - used);
}
