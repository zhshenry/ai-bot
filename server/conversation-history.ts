/** One of the bot's own conversations another may reach, as the caller found it allowed. */
export interface ReachableThread {
  threadId: string;
  title?: string;
  updatedAt?: number;
  createdAt?: number;
}

interface ThreadLine {
  id?: string;
  role: string;
  kind: string;
  text?: string;
  at?: number;
}

export const THREAD_LIST_LIMIT = 10;
export const THREAD_LIST_MAX = 25;
export const THREAD_READ_LIMIT = 10;
export const THREAD_LINE_CHARS = 500;
export const THREAD_READ_BUDGET = 8_000;

const cut = (text: string, max: number) => {
  if (text.length <= max) return { text, truncated: false };
  const end = /[\uD800-\uDBFF]/.test(text[max - 1] ?? "") ? max - 1 : max;
  return { text: text.slice(0, end), truncated: true };
};

export function reachThreads(input: {
  current: string;
  threads: readonly ReachableThread[];
  messages(threadId: string): readonly ThreadLine[];
  query?: string;
  threadId?: string;
  before?: string;
  limit?: number;
}) {
  const others = input.threads.filter((thread) => thread.threadId !== input.current);
  if (input.threadId) {
    const thread = others.find((candidate) => candidate.threadId === input.threadId);
    if (!thread) return { error: "not-found" as const };
    const lines = input.messages(thread.threadId).filter((line) => (line.role === "user" || line.role === "bot") && line.kind === "text" && line.text?.trim());
    const end = input.before ? lines.findIndex((line) => line.id === input.before) : lines.length;
    const limit = Math.min(Math.max(1, input.limit ?? THREAD_READ_LIMIT), THREAD_LIST_MAX);
    let budget = THREAD_READ_BUDGET;
    const page: Array<{ messageId?: string; by: "person" | "bot"; at?: number; text: string; truncated: boolean }> = [];
    for (let index = (end === -1 ? 0 : end) - 1; index >= 0 && page.length < limit && budget > 0; index -= 1) {
      const line = lines[index]!;
      const shown = cut(line.text!.trim(), Math.min(THREAD_LINE_CHARS, budget));
      budget -= shown.text.length;
      page.push({ ...(line.id ? { messageId: line.id } : {}), by: line.role === "user" ? "person" : "bot", ...(line.at ? { at: line.at } : {}), ...shown });
    }
    const oldest = (end === -1 ? 0 : end) - page.length;
    return {
      thread: { threadId: thread.threadId, ...(thread.title ? { title: thread.title } : {}) },
      messages: page,
      earlier: oldest > 0 ? page.at(-1)?.messageId ?? null : null,
    };
  }
  const words = (input.query ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);
  const includes = (text: string, word: string) => /^\d+$/.test(word) ? (text.match(/\d+/g)?.includes(word) ?? false) : text.includes(word);
  const found = others.flatMap((thread) => {
    const title = (thread.title ?? "").toLowerCase();
    const body = input.messages(thread.threadId).filter((line) => (line.role === "user" || line.role === "bot") && line.kind === "text").map((line) => line.text ?? "").join("\n");
    const haystack = `${title}\n${body.toLowerCase()}`;
    if (!words.every((word) => includes(haystack, word))) return [];
    return [{ thread, titled: words.filter((word) => includes(title, word)).length }];
  }).sort((a, b) => b.titled - a.titled || (b.thread.updatedAt ?? b.thread.createdAt ?? 0) - (a.thread.updatedAt ?? a.thread.createdAt ?? 0));
  const limit = Math.min(Math.max(1, input.limit ?? THREAD_LIST_LIMIT), THREAD_LIST_MAX);
  return {
    total: found.length,
    threads: found.slice(0, limit).map(({ thread }) => ({
      threadId: thread.threadId,
      ...(thread.title ? { title: thread.title } : {}),
      ...(thread.updatedAt ?? thread.createdAt ? { updatedAt: thread.updatedAt ?? thread.createdAt } : {}),
    })),
  };
}
