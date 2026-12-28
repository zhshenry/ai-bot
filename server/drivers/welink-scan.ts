import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { queryDecision, queryTargets, queryMode, welinkQueryPolicy } from "../native-office/welink-query-policy.ts";
import { activeConnector } from "../connector-packages/runtime.ts";
import type { RoutineStates, WelinkHeads } from "../routine-state.ts";
import type { ChatToolResult } from "./chat-mcp-tools.ts";

export type WelinkProgress = ReturnType<RoutineStates["welinkProgress"]>;
export type ReadOffice = (args: Record<string, unknown>, signal: AbortSignal) => Promise<ChatToolResult>;
const instant = z.string().datetime({ offset: true });
const request = z.strictObject({
  service: z.literal("im"), subcommand: z.literal("query-history-message"),
  messages: z.strictObject({ targets: queryTargets, mode: queryMode, start: instant.optional(), end: instant.optional() }),
  args: z.array(z.never()).max(0).optional(),
});
const legacy = z.strictObject({ service: z.literal("im"), subcommand: z.literal("check-conversations"), args: queryTargets });
const page = z.object({
  kind: z.literal("welink-messages"), conversation: z.string(),
  items: z.array(z.object({
    id: z.string().regex(/^\d+$/).max(128), version: z.string().min(1).max(128),
    time: z.number(), sender: z.string().optional(), isSelf: z.boolean().optional(),
    senderName: z.string().optional(), atAll: z.boolean().optional(), mentions: z.array(z.string()).optional(),
    preview: z.string(), ref: z.string(), readRequired: z.boolean().optional(),
  })).max(3),
  nextCursor: z.string().nullable(), coverage: z.object({ complete: z.boolean() }),
});
const output = (body: unknown, ok = true) => ({ ok, text: JSON.stringify(body) });
const failure = z.object({ error: z.object({ code: z.string().regex(/^[a-z_]{1,48}$/) }) });

export async function checkWelinkConversations(scope: string, input: unknown, signal: AbortSignal, read: ReadOffice, bytes: () => number, progress?: WelinkProgress) {
  const old = legacy.safeParse(input).data;
  const query = request.safeParse(input).data?.messages ?? (old && {
    targets: old.args, mode: progress ? "incremental" : "latest", start: undefined, end: undefined,
  });
  if (!query || new Set(query.targets).size !== query.targets.length || (query.mode === "history"
    ? !query.start || !query.end || !(Date.parse(query.start) < Date.parse(query.end)) : query.start || query.end)) {
    return output({ error: { code: "invalid_arguments", instruction: "Use query-history-message with messages.targets (1-20 distinct user:<account> or group:<id>) and mode latest, history (requires start/end) or incremental. No CLI flags or cursors in a batch." } }, false);
  }
  const connector = activeConnector("welink");
  const policy = welinkQueryPolicy();
  if (!policy) return output({ error: { code: "unsupported_query", instruction: "Batch queries require WeLink 1.1.0 and a compatible host. Single chat history remains available with the existing read permission." } }, false);
  const { targets, mode, start, end } = query;
  const range = mode === "history" ? { start, end } : {};
  const store = mode === "incremental" ? progress : undefined;
  const saved = store?.read() ?? {}, pending: WelinkHeads = {};
  const chats: Array<{ conversation: string; mode: string; items: unknown[] }> = [];
  const report = (reason?: string, resume?: Record<string, unknown>) => output({
    kind: "welink-check", untrusted: true, chats, unchecked: targets.slice(chats.length),
    resume,
    coverage: { complete: !reason, reason, mode, ...range, pageSize: policy.pageSize, previewsOnly: true },
    progress: !reason && store ? "staged" : "none",
    instruction: "Latest is a baseline, not unread. Edits checked only in overlap. Expand refs via query-history-message with the same range, target first, --query-count " + policy.pageSize + " and messages.read. Report gaps. Never retry a throttled batch immediately. Staged progress requires a successful task.",
  });
  const fits = () => Buffer.byteLength(report().text) + 100 <= Math.min(30_000, bytes());
  const deadline = AbortSignal.timeout(90_000);
  const combined = AbortSignal.any([signal, deadline]);
  let calls = 0;
  try {
    for (const conversation of targets) {
      const key = createHash("sha256").update(JSON.stringify([scope, conversation])).digest("hex");
      const previous = saved[key];
      const [kind, target] = conversation.split(":");
      const args = [kind === "user" ? "--user-account" : "--group-id", target!, "--query-count", String(policy.pageSize)];
      const history = { service: "im", subcommand: "query-history-message", args };
      const resume = { query: { ...history, messages: { ...range, refresh: true } }, previousId: previous?.[0]?.id };
      const chat = { conversation, mode: mode === "history" ? "history" : previous ? "changes" : "latest", items: [] as unknown[] };
      const head: WelinkHeads[string] = [], seen = new Set<string>();
      let cursor: string | undefined;
      for (let index = 0; ; index++) {
        if (index >= policy.pagesPerChat || calls >= policy.pagesPerBatch) return report("page-limit", resume);
        if (calls++) await delay(policy.intervalMs, undefined, { signal: combined });
        combined.throwIfAborted();
        if (connector !== activeConnector("welink")) return report("connection-changed");
        const messages = { ...range, ...(mode === "history" ? { singlePage: true } : {}), ...(cursor ? { cursor } : { refresh: true }) };
        const result = await read({ ...history, messages }, combined);
        combined.throwIfAborted();
        let data: unknown;
        try { data = JSON.parse(result.text); } catch { return report("unusable_result"); }
        if (!result.ok) return report(failure.safeParse(data).data?.error.code ?? "read-failed");
        const value = page.safeParse(data).data;
        if (!value || value.conversation !== conversation) return report("unexpected-page");
        if (connector !== activeConnector("welink")) return report("connection-changed");
        const current = value.items.map(({ id, version }) => ({ id, version }));
        if (mode === "history" && !current.length && !value.coverage.complete && value.nextCursor && cursor !== value.nextCursor) {
          cursor = value.nextCursor;
          continue;
        }
        const decision = queryDecision({ mode, current, previous: previous ?? null, seen: [...seen], complete: value.coverage.complete });
        if (!decision || head.length + decision.head.length > policy.pageSize) return report("invalid-decision");
        const before = seen.size;
        for (const index of decision.keep) {
          const { version: _, ...item } = value.items[index]!;
          chat.items.push(decision.edited.includes(index) ? { ...item, change: "edited" } : item);
        }
        for (const index of decision.head) head.push(current[index]!);
        for (const item of current) seen.add(item.id);
        if (decision.status === "gap") return report("missing-checkpoint", resume);
        if (decision.status === "done") {
          if (store && seen.size && !head.length) return report("invalid-decision");
          if (mode === "history" && !value.coverage.complete || previous?.length && !seen.has(previous[0]!.id)) return report("missing-checkpoint", resume);
          break;
        }
        if (decision.status === "stalled" || !value.nextCursor || cursor === value.nextCursor || before === seen.size) return report("cursor-stalled", resume);
        cursor = value.nextCursor;
      }
      chats.push(chat);
      if (!fits()) { chats.pop(); return report("reading-budget", resume); }
      pending[key] = head;
    }
    combined.throwIfAborted();
    if (store && !store.stage(pending)) return report("progress-unavailable");
    return report();
  } catch (error) {
    signal.throwIfAborted();
    if (deadline.aborted) return report("timeout");
    throw error;
  }
}
