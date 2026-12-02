import { describe, expect, it } from "vitest";
import { accountChatSources, readAccountChat, searchAccountChat } from "./account-chat.ts";
import type { BotRecord, Message, Store, TaskRecord } from "./store.ts";

const bot = (id: string, reportsTo = "ada@example.com") => ({ id, name: id, reportsTo }) as BotRecord;
const task = (threadId: string, extra = {}) => ({ threadId, title: threadId, ...extra }) as TaskRecord;
const line = (id: string, extra: Partial<Message> = {}) => ({ id, at: 100, role: "bot", kind: "text", text: "shared word", ...extra }) as Message;

describe("explicit account conversation reads", () => {
  it("excludes other accounts, shared restrictions and automated execution threads", () => {
    const from = bot("from"), peer = bot("peer");
    const store = { bots: [from, peer, bot("foreign", "bea@example.com")], tasks: (id: string) => id === "peer" ? [
      task("chat"), task("routine", { routineRunId: "r" }), task("delegated", { openedBy: {} }), task("outside", { outside: true }),
      task("api", { botApi: true }), task("shared", { shared: true }), task("shared-main", { sharedChat: true }), task("unreadable"),
    ] : [task(id)] } as Pick<Store, "bots" | "tasks">;
    const sources = accountChatSources(store, from, (id) => id !== "unreadable");
    expect(sources.map((source) => source.threadId)).toEqual(["from", "chat"]);
    expect(accountChatSources(store, from, () => true, "foreign")).toEqual([]);
  });

  it("returns only visible body fields, never traces, prompts, private metadata or nearby internal lines", () => {
    const source = { botId: "peer", botName: "Peer", threadId: "chat", task: "Chat" };
    const messages = [line("user", { role: "user", text: "shared user word", sender: { name: "Ada", id: "private" } }),
      line("tool", { kind: "activity", text: "TOOL SECRET", tool: { name: "internal", ok: true } }),
      line("digest", { kind: "digest", text: "REASONING SECRET" }), line("card", { kind: "options", text: "CARD SECRET" }),
      line("automated", { role: "user", automated: true, text: "AUTOMATION PROMPT" }),
      line("automated-reply", { requestMessageId: "automated", text: "AUTOMATION OUTPUT" }),
      line("aside", { role: "user", aside: true, text: "INTERNAL ASIDE" }),
      line("reply", { at: 200, text: "shared reply word", requestMessageId: "user" })];
    const hits = searchAccountChat([source], () => messages, { query: "shared word", limit: 12 });
    expect(hits.map((hit) => hit.messageId)).toEqual(["reply", "user"]);
    const read = readAccountChat(source, messages, "user")!;
    expect(Object.keys(read).sort()).toEqual(["at", "botId", "botName", "context", "messageId", "role", "task", "text", "threadId"].sort());
    expect(read.context.map((item) => item.messageId)).toEqual(["reply"]);
    expect(JSON.stringify(read)).not.toMatch(/SECRET|AUTOMATION|INTERNAL|sender|requestMessageId/);
    expect(readAccountChat(source, messages, "tool")).toBeNull();
    expect(searchAccountChat([source], () => messages, { query: "", since: 150, limit: 1 })).toHaveLength(1);
  });
});
