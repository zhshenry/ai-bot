import { expect, it } from "vitest";
import type { Bot, Message, Task } from "@/state/store";
import type { InboxRow, InboxView } from "../../shared/inbox";
import { mergeWorkRows, workAsks } from "./peer-work";

const work: Task = { threadId: "work", title: "Work", createdAt: 1, openedBy: { botId: "a", name: "A", at: 1 } };
const owner = { id: "b", mainThreadId: "main", threadId: "main", tasks: [work, { ...work, threadId: "other" }] };
const ask: InboxRow = {
  id: "one", kind: "ask", tab: "needs-you", at: 2, unread: true, text: "Which?", from: { botId: "b", name: "B" },
  origin: { botId: "b", threadId: "work", title: "Task" }, workingFor: { botId: "a", name: "A" },
  card: { requestId: "request", title: "Which?", subtitle: "", options: ["X", "Y"], requestType: "question" },
};
const view: InboxView = { botId: null, threadId: null, rows: [ask], anchor: null };

it("lists live cards once per origin, only in the executing bot's continuous chat", () => {
  const rows: InboxRow[] = [ask, { ...ask, id: "copy" }, { ...ask, id: "two", origin: { ...ask.origin!, threadId: "other" } },
    { ...ask, id: "group", origin: { ...ask.origin!, groupId: "room" } }, { ...ask, id: "done", tab: "done" }];
  expect(workAsks(owner, { ...view, rows }).map(row => row.id)).toEqual(["one", "two"]);
  expect(workAsks({ ...owner, id: "a" }, view)).toEqual([]);
  expect(workAsks({ ...owner, threadId: "work" }, view)).toEqual([]);
  expect(workAsks(owner, { ...view, threadId: "inbox" })).toEqual([]);
  expect(workAsks(owner, { ...view, rows: [{ ...ask, origin: { ...ask.origin!, groupId: "room" } }] })).toEqual([]);
  for (const patch of [{ stopped: true }, { expired: true }, { dismissed: true }, { answered: "deny" as const }]) {
    expect(workAsks(owner, { ...view, rows: [{ ...ask, card: { ...ask.card!, ...patch } }] })).toEqual([]);
  }
});

it("keeps self work, room lanes, routine runs and closed work separate", () => {
  for (const changed of [{ openedBy: { ...work.openedBy!, botId: "b" } }, { openedBy: { ...work.openedBy!, roomLane: true } },
    { routineRunId: "run" }, { closedBy: { botId: "a", name: "A", at: 4 } }]) {
    expect(workAsks({ ...owner, tasks: [{ ...work, ...changed }] }, view)).toEqual([]);
  }
});

it("interleaves deliveries with existing messages by time, drops duplicates and keeps the original receipt target", () => {
  const peer = { botId: "a", name: "A", color: "blue" as Bot["color"] };
  const ref = { id: "ref", requestId: "task", from: peer, to: { ...peer, botId: "b" }, source: { threadId: "work", messageId: "in" } };
  const incoming = { id: "in", at: 2, workThreadId: "work", botExchange: ref };
  const messages: Message[] = [{ id: "m1", at: 1, role: "user", kind: "text" }, { id: "m2", at: 4, role: "bot", kind: "text" }];
  const threads = new Set(["work"]);
  const merged = mergeWorkRows(messages, [incoming, incoming, { id: "receipt", at: 3, workThreadId: "work",
    card: { requestId: "change", answered: "allow", title: "Saved", subtitle: "", options: [] } }], threads);
  expect(merged.map(row => row.id)).toEqual(["m1", "work-in", "work-receipt", "m2"]);
  expect(merged[2]).toMatchObject({ workThreadId: "work", card: { requestId: "change" } });
  expect(mergeWorkRows(merged, [incoming], threads)).toEqual(merged);
  expect(mergeWorkRows(messages, [incoming], new Set())).toEqual(messages);
  expect(messages).toHaveLength(2);
});
