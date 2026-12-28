import { z } from "zod";
import { runAdapter } from "../connector-packages/adapter.ts";
import { activeConnector } from "../connector-packages/runtime.ts";
import { compareVersions } from "../connector-packages/format.ts";

const policy = z.strictObject({
  counts: z.strictObject({
    "query-recent-conversation": z.literal("--count"),
    "query-history-message": z.literal("--query-count"),
  }),
  help: z.string().min(1).max(1000),
  pageSize: z.int().min(1).max(3),
  intervalMs: z.int().min(300).max(5000),
  pagesPerBatch: z.int().min(1).max(48),
  pagesPerChat: z.int().min(1).max(8),
});

export function welinkQueryPolicy() {
  const current = activeConnector("welink");
  if (!current?.adapter || !current.tools.includes("read") || !current.version || compareVersions(current.version, "1.1.0") < 0) return;
  return policy.parse(runAdapter("welink", "im-policy", {}));
}

export const queryTargets = z.array(z.string().max(256).regex(/^(?:group:\d+|user:[a-zA-Z0-9_][a-zA-Z0-9_.@-]*)$/)).min(1).max(20);
export const queryMode = z.enum(["latest", "history", "incremental"]);
const indexes = z.array(z.int().min(0).max(2)).max(3);
const decision = z.strictObject({ status: z.enum(["more", "done", "gap", "stalled"]), keep: indexes, edited: indexes, head: indexes });

export function queryDecision(input: { mode: string; current: { id: string; version: string }[]; previous: { id: string; version: string }[] | null; seen: string[]; complete: boolean }) {
  const data = decision.safeParse(runAdapter("welink", "im-page", input)).data;
  if (!data || data.edited.some(i => !data.keep.includes(i))) return;
  for (const list of [data.keep, data.edited, data.head]) {
    if (new Set(list).size !== list.length || list.some(i => i >= input.current.length)) return;
  }
  return data;
}
