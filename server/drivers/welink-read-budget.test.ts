import { expect, test, vi } from "vitest";
import { WelinkReadBudget, welinkReadingHeadroom } from "./welink-read-budget.ts";
import { piReadingHeadroom } from "./pi-context-budget.ts";

const signal = () => new AbortController().signal;
const result = (value: unknown) => ({ ok: true, text: JSON.stringify(value) });
const page = (count = 20) => ({ kind: "welink-messages", conversation: "user:peer", startCursor: "r1/0", nextCursor: "r1/20", items: Array.from({ length: count }, (_, id) => ({ id: String(id), version: "original", preview: "body ".repeat(30), ref: `r1/${id}`, cursorAfter: `r1/${id + 1}` })), coverage: { complete: false, reason: "more-messages" } });

test("six identical reads return previews once, while updated content and explicit repeat remain readable", async () => {
  const budget = new WelinkReadBudget(), value = page(3), invoke = vi.fn(async () => result(value));
  const read = (args = {}) => budget.run("bound-owner", "WELINK_READ", args, signal(), invoke);
  expect(JSON.parse((await read()).text).items).toHaveLength(3);
  for (let count = 0; count < 5; count++) { const next = JSON.parse((await read()).text); expect(next.items).toEqual([]); expect(next.unchanged).toHaveLength(3); expect(next).not.toHaveProperty("output"); }
  value.items[1]!.version = "edited";
  expect(JSON.parse((await read()).text).items.map((item: { id: string }) => item.id)).toEqual(["1"]);
  expect(JSON.parse((await read({ messages: { repeat: true } })).text).items).toHaveLength(3);
});

test("full-text deduplication distinguishes version and offset, and is isolated to one question and account", async () => {
  const budget = new WelinkReadBudget(); let offset = 0;
  const invoke = async () => result({ kind: "welink-message", conversation: "user:peer", id: "1", version: "same", offset, text: "正文" });
  const read = (owner = "a") => budget.run(owner, "WELINK_READ", {}, signal(), invoke);
  expect(JSON.parse((await read()).text).text).toBe("正文"); expect(JSON.parse((await read()).text).unchanged).toBe(true);
  offset = 2; expect(JSON.parse((await read()).text).text).toBe("正文");
  expect(JSON.parse((await read("b")).text).text).toBe("正文");
  expect(JSON.parse((await new WelinkReadBudget().run("a", "WELINK_READ", {}, signal(), invoke)).text).text).toBe("正文");
});

test("cumulative allowance stops repeated native reads and cannot be exceeded by concurrent calls", async () => {
  const budget = new WelinkReadBudget(() => 3300), invoke = vi.fn(async () => ({ ok: true, text: "x".repeat(1800) }));
  const replies = await Promise.all(Array.from({ length: 6 }, () => budget.run("a", "query_result", {}, signal(), invoke)));
  expect(invoke).toHaveBeenCalledTimes(3);
  expect(replies.slice(0, 3).every(item => item.text.length === 1800)).toBe(true);
  for (const reply of replies.slice(3)) expect(JSON.parse(reply.text)).toMatchObject({ kind: "welink-reading-limit", coverage: { complete: false } });
});

test("a shrinking model headroom leaves an exact cursor and does not mark unseen records as already read", async () => {
  let headroom = 64000; const budget = new WelinkReadBudget(() => headroom), value = page();
  const first = JSON.parse((await budget.run("a", "WELINK_READ", {}, signal(), async () => { headroom = 1500; return result(value); })).text);
  expect(first.items.length).toBeGreaterThan(0); expect(first.items.length).toBeLessThan(20);
  expect(first.nextCursor).toBe(`r1/${first.items.length}`); expect(first.coverage).toMatchObject({ complete: false, reason: "reading-budget" });
  headroom = 64000;
  const next = JSON.parse((await budget.run("a", "WELINK_READ", {}, signal(), async () => result(value))).text);
  expect(next.items).toHaveLength(20 - first.items.length); expect(next.unchanged).toHaveLength(first.items.length);
});

test("budget checks account for model changes and never suppress writes or other connectors", async () => {
  let headroom = 64000; const budget = new WelinkReadBudget(() => headroom), invoke = vi.fn(async () => result(page(1)));
  await budget.run("a", "WELINK_READ", {}, signal(), invoke); headroom = 0;
  expect(JSON.parse((await budget.run("a", "WELINK_READ", {}, signal(), invoke)).text).coverage.complete).toBe(false); expect(invoke).toHaveBeenCalledTimes(1);
  await budget.run("a", "WELINK_WRITE", {}, signal(), invoke); await budget.run(undefined, "another-read", {}, signal(), invoke);
  expect(invoke).toHaveBeenCalledTimes(3);
  const invalid = new WelinkReadBudget(() => NaN); await invalid.run("a", "WELINK_READ", {}, signal(), invoke); expect(invoke).toHaveBeenCalledTimes(3);
});

test("known model input space reserves answers and counts both messages and tool definitions", () => {
  const body = { messages: [{ role: "user", content: "history" }], max_tokens: 1024 };
  const short = welinkReadingHeadroom(8192, body, []);
  expect(short).toBeLessThan(8192 - 2048);
  expect(welinkReadingHeadroom(8192, { ...body, max_tokens: 2048 }, [])).toBe(short - 1024);
  expect(welinkReadingHeadroom(8192, body, [{ description: "x".repeat(3000) }])).toBeLessThan(short - 900);
  expect(welinkReadingHeadroom(undefined, { messages: ["x".repeat(30_000)] }, [])).toBe(0);
});

test("Pi reading space includes current history, system prompt, tool schemas and the reply reserve", () => {
  const context = { messages: [{ role: "user" as const, content: "Current question", timestamp: 1 }], systemPrompt: "System rules" };
  const room = piReadingHeadroom(context, 8192, 1024);
  expect(piReadingHeadroom({ ...context, systemPrompt: "x".repeat(3000) }, 8192, 1024)).toBeLessThan(room - 900);
  expect(piReadingHeadroom(context, 8192, 2048)).toBe(room - 1024);
  expect(piReadingHeadroom({ ...context, messages: [{ ...context.messages[0]!, content: "x".repeat(30_000) }] }, 8192, 1024)).toBe(0);
});

test("reaching the native history end cannot hide pages that were never shown to this question", async () => {
  const budget = new WelinkReadBudget(), value = { ...page(40), queryId: "captured-query", items: page(40).items.slice(0, 20), coverage: { complete: false, observed: 40, mode: "previews" } };
  const read = () => budget.run("a", "WELINK_READ", {}, signal(), async () => result(value));
  await read();
  value.items = page(40).items.slice(30); value.coverage.complete = true;
  expect(JSON.parse((await read()).text).coverage).toMatchObject({ complete: false, reason: "unread-pages", read: 30 });
  value.items = page(40).items.slice(20);
  expect(JSON.parse((await read()).text).coverage).toMatchObject({ complete: true, read: 40 });
});
