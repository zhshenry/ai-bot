import { createHash } from "node:crypto";
import type { ChatToolResult } from "./chat-mcp-tools.ts";

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const tokens = (text: string) => Math.ceil(Buffer.byteLength(text) / 3);
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const stopped = (resume?: unknown): ChatToolResult => ({ ok: true, text: JSON.stringify({ kind: "welink-reading-limit", coverage: { complete: false, reason: "reading-budget" }, ...(resume ? { resume } : {}), instruction: "This question's reading allowance or remaining context is exhausted. Summarize only evidence already read and report the uncovered range; do not claim all messages were read or repeatedly request the same material." }) });

export class WelinkReadBudget {
  private tail = Promise.resolve();
  private readonly seen = new Set<string>();
  private readonly queries = new Map<string, Set<string>>();
  private spent = 0;
  private limit?: number;
  private readonly headroom: (() => number) | undefined;
  constructor(headroom?: () => number) { this.headroom = headroom; }
  private remaining(): number {
    const value = this.headroom?.() ?? 64_000;
    const available = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    this.limit ??= Math.min(16_000, Math.floor(available * 0.6));
    return Math.max(0, Math.min(this.limit - this.spent, available));
  }
  async run(scope: string | undefined, tool: string, args: Record<string, unknown>, signal: AbortSignal, invoke: () => Promise<ChatToolResult>): Promise<ChatToolResult> {
    if (!scope || tool === "WELINK_WRITE" || tool === "WELINK_HELP") return invoke();
    const previous = this.tail; let release!: () => void;
    this.tail = new Promise<void>(done => { release = done; });
    await previous;
    try {
      signal.throwIfAborted();
      if (this.remaining() < 256) return stopped();
      const result = await invoke();
      if (!result.ok) return result;
      const room = this.remaining();
      let value: unknown; try { value = JSON.parse(result.text); } catch {}
      const repeat = object(args.messages) && args.messages.repeat === true;
      const committed: string[] = [];
      if (object(value) && (value.kind === "welink-messages" || value.kind === "welink-conversations") && Array.isArray(value.items)) {
        const all = value.items.filter(object), kept: Record<string, unknown>[] = [], unchanged: Array<{ id: unknown; ref: unknown }> = [];
        const body: Record<string, unknown> = { ...value, items: kept, unchanged };
        const query = typeof value.queryId === "string" ? this.queries.get(`${scope}/${value.queryId}`) ?? new Set<string>() : undefined;
        const viewed: string[] = [];
        let visited = 0;
        for (const item of all) {
          const key = fingerprint([scope, value.conversation, item.id, item.version, "preview"]);
          const duplicate = !repeat && this.seen.has(key);
          if (duplicate) unchanged.push({ id: item.id, ref: item.ref }); else kept.push(item);
          if (tokens(JSON.stringify(body)) > Math.max(0, room - 100)) { if (duplicate) unchanged.pop(); else kept.pop(); break; }
          if (!duplicate) committed.push(key);
          viewed.push(key);
          visited++;
        }
        if (visited < all.length) {
          const nextCursor = visited ? all[visited - 1]!.cursorAfter : value.startCursor;
          Object.assign(body, { nextCursor, coverage: { ...(object(value.coverage) ? value.coverage : {}), complete: false, reason: "reading-budget", returned: kept.length }, instruction: "Reading budget reached. The remaining records were NOT shown; retain this cursor and report partial coverage. Do not keep asking for the same material in this question." });
          if (object(body.coverage)) { const times = all.slice(0, visited).map(item => Number(item.time)).filter(Number.isFinite); body.coverage.oldestTime = times.length ? Math.min(...times) : undefined; body.coverage.newestTime = times.length ? Math.max(...times) : undefined; }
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
      } else if (object(value) && value.kind === "welink-message") {
        const key = fingerprint([scope, value.conversation, value.id, value.version, value.offset, "text"]);
        if (!repeat && this.seen.has(key)) result.text = JSON.stringify({ ...value, text: undefined, unchanged: true, instruction: "This exact text segment was already returned in this question. Use its evidence ID; messages.repeat=true explicitly rereads it within the same budget." });
        else committed.push(key);
      }
      const size = tokens(result.text);
      if (size > room) return stopped(object(value) ? { cursor: value.startCursor, snapshot: value.snapshot, id: value.id, offset: value.offset, source: value.source } : undefined);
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
