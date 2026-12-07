import type { ThreadReadVersion } from "../shared/thread-read.ts";
import { createHash } from "node:crypto";
import type { Store } from "./store.ts";

export function threadReadVersion(store: Pick<Store, "activePath" | "botByThread" | "groupByThread">, threadId: string): ThreadReadVersion {
  const owner = store.botByThread(threadId) ?? store.groupByThread(threadId);
  const task = owner?.tasks?.find((one) => one.threadId === threadId);
  const newest = store.activePath(threadId).at(-1);
  return { messageId: newest?.id ?? null, updatedAt: task?.updatedAt ?? 0, contentHash: createHash("sha256").update(JSON.stringify(newest ?? null)).digest("hex") };
}

export function matchesThreadReadVersion(expected: unknown, actual: ThreadReadVersion): boolean {
  if (expected === undefined) return true;
  if (!expected || typeof expected !== "object") return false;
  const value = expected as Partial<ThreadReadVersion>;
  return value.messageId === actual.messageId && value.updatedAt === actual.updatedAt && value.contentHash === actual.contentHash;
}
