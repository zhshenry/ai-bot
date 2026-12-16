import { describe, expect, it } from "vitest";
import { readBotExchange, workExchanges } from "./bot-exchange.ts";
import type { BotRecord, Message, Store } from "./store.ts";
import { botExchangeRef, recordBotExchange } from "./host/bot-exchange.ts";

const ono = { id: "ono", name: "Ono", color: "blue" } as BotRecord;
const calendar = { id: "calendar", name: "Calendar", color: "purple" } as BotRecord;
const message = (id: string, text: string, at = 1): Message => ({ id, text, at, role: "bot", kind: "text" });

function fixture() {
  const threads = new Map<string, Message[]>([["main", []], ["work", []], ["private", []]]);
  const tasks = (id: string) => (id === "ono" ? ["main", "private"] : ["work"]).map((threadId) => ({ threadId }));
  const store = {
    tasks,
    messagesFor: (threadId: string) => threads.get(threadId)!,
    patchMessage(threadId: string, id: string, patch: Partial<Message>) {
      const row = threads.get(threadId)!.find((value) => value.id === id);
      if (row) Object.assign(row, patch);
      return row ?? null;
    },
    appendMessage(threadId: string, body: Omit<Message, "id" | "at">) {
      const row = { id: `row-${threads.get(threadId)!.length}`, at: 10, ...body };
      threads.get(threadId)!.push(row);
      return row;
    },
    bot: (id: string) => [ono, calendar].find((bot) => bot.id === id),
    taskByThread: (id: string, threadId: string) => tasks(id).find((task) => task.threadId === threadId),
  } as unknown as Pick<Store, "tasks" | "messagesFor" | "patchMessage" | "appendMessage" | "bot" | "taskByThread">;
  return { store, threads };
}

describe("delivered Bot originals", () => {
  it("projects only readable work and sources without internal text or pending cards", () => {
    const { store, threads } = fixture();
    const post = message("reply", "internal");
    threads.get("private")!.push(post);
    recordBotExchange(store, { ref: botExchangeRef("id", "root", calendar, ono), threadId: "private", message: post, mirrorThreadId: "work" });
    threads.get("work")!.push({ ...message("pending", ""), kind: "options", card: { requestId: "ask", title: "Which?", subtitle: "", options: [] } });
    const source = { tasks: () => [{ threadId: "work", openedBy: { botId: ono.id } }], activePath: (id: string) => threads.get(id)! } as unknown as Pick<Store, "tasks" | "activePath">;
    const visible = { bot: () => true, thread: () => true };
    const shown = workExchanges(source, calendar.id, visible, 0);
    expect(shown).toHaveLength(1);
    expect(shown[0].botExchange?.id).toBe("id");
    expect(JSON.stringify(shown)).not.toContain("internal");
    expect(workExchanges(source, calendar.id, { ...visible, bot: id => id !== ono.id }, 0)).toEqual([]);
    for (const denied of ["private", "work"]) expect(workExchanges(source, calendar.id, { ...visible, thread: id => id !== denied }, 0)).toEqual([]);
    expect(workExchanges(source, calendar.id, visible, 11)).toEqual([]);
  });
  it("links a pending sender row to one original and deduplicates repeated acknowledgements", () => {
    const { store, threads } = fixture();
    const ref = botExchangeRef("delivery", "root", ono, calendar);
    const original = message("original", "Check the date");
    threads.get("main")!.push({ ...message("sent", ""), kind: "activity", botExchange: ref });
    threads.get("work")!.push(original);
    const input = { ref, threadId: "work", message: original, mirrorThreadId: "main" };
    recordBotExchange(store, input);
    recordBotExchange(store, input);
    expect(threads.get("main")).toHaveLength(1);
    expect(threads.get("main")![0].botExchange?.source).toEqual({ threadId: "work", messageId: "original" });
    expect(readBotExchange(store, [ono, calendar], () => true)?.messages.map((row) => row.text)).toEqual(["Check the date"]);
  });

  it("uses the helper's existing answer without appending another message for the same reply", () => {
    const { store, threads } = fixture();
    const original = message("delivered", "The build passed");
    const reply = message("helper-reply", "The build passed");
    threads.get("main")!.push(original);
    threads.get("work")!.push(reply);
    recordBotExchange(store, { ref: botExchangeRef("reply", "root", calendar, ono), threadId: "main", message: original, mirrorThreadId: "work", mirrorMessageId: reply.id });
    expect(threads.get("work")).toHaveLength(1);
    expect(reply.botExchange?.source).toEqual({ threadId: "main", messageId: "delivered" });
    expect(readBotExchange(store, [ono, calendar], () => true)?.messages).toHaveLength(1);
  });

  it("returns only the pair's originals from readable conversations, including source-scoped attachments", () => {
    const { store, threads } = fixture();
    const original = { ...message("answer", "Two release times"), attachments: [{ kind: "file", path: "schedule.txt" }] } as Message;
    threads.get("work")!.push(original, message("tools", "Internal tool output"));
    recordBotExchange(store, { ref: botExchangeRef("answer", "root", calendar, ono), threadId: "work", message: original, mirrorThreadId: "main" });
    const privateMessage = message("private-answer", "Private details");
    threads.get("private")!.push(privateMessage);
    recordBotExchange(store, { ref: botExchangeRef("private-answer", "root", ono, calendar), threadId: "private", message: privateMessage, mirrorThreadId: "work" });
    const page = readBotExchange(store, [ono, calendar], (threadId) => threadId !== "private")!;
    expect(page.messages.map((row) => row.text)).toEqual(["Two release times"]);
    expect(page.messages[0]).toMatchObject({ threadId: "work", messageId: "answer", attachments: original.attachments });
    expect(readBotExchange(store, [ono, calendar], (threadId) => threadId !== "private", { around: "private-answer" })).toBeNull();
  });

  it("pages before and after an original across different tasks without losing or duplicating messages", () => {
    const { store, threads } = fixture();
    for (let i = 0; i < 8; i++) {
      const row = message(`m${i}`, `message ${i}`, i);
      threads.get("work")!.push(row);
      recordBotExchange(store, { ref: botExchangeRef(row.id, "root", ono, calendar), threadId: "work", message: row, mirrorThreadId: "main" });
    }
    const around = readBotExchange(store, [ono, calendar], () => true, { around: "m3", limit: 4 })!;
    expect(around.messages.map((row) => row.id)).toEqual(["m1", "m2", "m3", "m4"]);
    expect(around.hasEarlier && around.hasLater).toBe(true);
    expect(readBotExchange(store, [ono, calendar], () => true, { before: "m1", limit: 4 })!.messages.map((row) => row.id)).toEqual(["m0"]);
    expect(readBotExchange(store, [ono, calendar], () => true, { after: "m4", limit: 4 })!.messages.map((row) => row.id)).toEqual(["m5", "m6", "m7"]);
  });

  it("keeps a third Bot's replies and relayed human messages out of older pair history", () => {
    const { store, threads } = fixture();
    threads.get("work")!.push(
      { ...message("ask", "Our question"), role: "user", peerAsk: { botId: ono.id, name: ono.name } },
      message("answer", "Our answer", 2),
      { ...message("third", "Other Bot's task", 3), from: { botId: "third", name: "Third", color: "green" }, roomRequest: { id: "third-task", phase: "request" } },
      message("third-answer", "Private third-party result", 4),
      { ...message("person", "A person's forwarded words", 5), role: "user", peerAsk: { botId: ono.id, name: ono.name }, relay: { kind: "reply", email: "person@fixture.test", name: "Person" } } as Message,
      message("person-answer", "Answer to the person's forwarded words", 6),
    );
    expect(readBotExchange(store, [ono, calendar], () => true)!.messages.map((row) => row.text)).toEqual(["Our question", "Our answer"]);
  });
});
