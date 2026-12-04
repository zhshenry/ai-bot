import { describe, expect, it } from "vitest";
import { reachThreads, THREAD_READ_BUDGET } from "./conversation-history.ts";

describe("authorized conversation history", () => {
  const threads = [{ threadId: "past", title: "Client A", updatedAt: 2 }, { threadId: "current", title: "Current", updatedAt: 3 }];
  const messages = (threadId: string) => threadId === "past" ? [
    { id: "m1", role: "user", kind: "text", text: "Clause 7 is agreed." },
    { id: "m2", role: "bot", kind: "text", text: "The term is two years." },
    { id: "m3", role: "bot", kind: "activity", text: "internal tool output" },
  ] : [];

  it("searches authorized message bodies and excludes the active chat", () => {
    expect(reachThreads({ current: "current", threads, messages, query: "Clause 7" })).toEqual({ total: 1, threads: [{ threadId: "past", title: "Client A", updatedAt: 2 }] });
    expect(reachThreads({ current: "current", threads, messages, query: "internal tool" })).toEqual({ total: 0, threads: [] });
  });

  it("reads only authorized history, without notes or internal records", () => {
    const read = reachThreads({ current: "current", threads, messages, threadId: "past" });
    expect(read).toMatchObject({ thread: { threadId: "past" }, messages: [{ messageId: "m2", by: "bot" }, { messageId: "m1", by: "person" }], earlier: null });
    expect(read).not.toHaveProperty("notes");
    for (const threadId of ["current", "another-bot", "missing"]) {
      expect(reachThreads({ current: "current", threads, messages, threadId })).toEqual({ error: "not-found" });
    }
  });

  it("bounds long reads and preserves the earlier-message cursor", () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, role: "user", kind: "text", text: "x".repeat(1000) }));
    const input = { current: "current", threads, messages: () => lines, threadId: "past", limit: 25 };
    const first = reachThreads(input);
    expect(first).toHaveProperty("messages");
    if (!first.messages) throw new Error("history missing");
    expect(first.messages.reduce((sum, line) => sum + line.text.length, 0)).toBeLessThanOrEqual(THREAD_READ_BUDGET);
    expect(first.earlier).toBe("m24");
    expect(reachThreads({ ...input, before: first.earlier! }).messages?.[0]).toMatchObject({ messageId: "m23" });
    expect(reachThreads({ ...input, before: "missing" })).toMatchObject({ messages: [], earlier: null });
  });
});
