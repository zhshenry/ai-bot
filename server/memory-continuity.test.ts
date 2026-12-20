import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { DATA_DIR } from "./config.ts";
import { closeMessageDb } from "./message-db.ts";
import { directCapture } from "./memory-learning.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { createMemoryUpkeep } from "./memory-upkeep.ts";
import { flushMemoryJournal, readMemoryJournal, revertMemoryChange } from "./memory-journal.ts";
import { loadMemory, readMemoryFile, readMemoryTopic, writeMemoryFile } from "./workspace.ts";
import { RECALL_OPEN, renderRecall, topicPassages } from "./recall.ts";
import type { Message } from "./store.ts";

const bot = { id: "continuity", name: "Memo", memoryEnabled: true };
const pending = join(DATA_DIR, "memory-capture-pending.json");
const messages: Message[] = [];
const prompts: string[] = [];
const old = "每日报告时间为09:00";
const fresh = "工作日报告时间为10:00";
const evidence = "以后报告时间改为工作日10:00";
let answer: () => unknown;
const turn = (sourceId: string, text: string, ok = true) => {
  messages.push({ role: "user", kind: "text", id: sourceId, text, at: Date.now() });
  const turnId = ok ? "turn-" + sourceId : "";
  if (ok) messages.push({ role: "bot", kind: "text", id: "r" + sourceId, text: "这是正常的回答。", turnId, requestMessageId: sourceId, at: Date.now() });
  return directCapture(messages, turnId, sourceId)!;
};
function loop() {
  return createMemoryUpkeep({
    bots: () => [bot], bot: () => bot, quietMs: () => 60_000, tidyHour: () => 3, busy: () => false,
    addToAboutMe: () => { throw new Error("unexpected profile write"); }, sourceLabel: () => 'chat "Personal"',
    restoreTurn: (_, __, id, source) => directCapture(messages, id, source),
    engine: () => ({ generateText: async prompt => {
      if (!prompt.includes(CAPTURE_MARKER)) return '{"moves":[]}';
      prompts.push(prompt);
      return JSON.stringify(answer());
    } }),
  });
}

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  messages.length = prompts.length = 0;
  bot.memoryEnabled = true;
  answer = () => [];
});
afterEach(async () => { await flushMemoryJournal(bot.id); });

it("only takes a direct, durable owner statement from an unfinished request", () => {
  expect(turn("a", "这次只发你好呀", false)).toBeNull();
  expect(turn("b", "以后都这样吗？", false)).toBeNull();
  expect(turn("c", evidence, false)).toMatchObject({ person: evidence, bot: "" });
  const user = messages.at(-1)!;
  for (const other of [{ automated: true }, { via: "api" as const }, { relayed: true }, { aside: true }, { requestCancelled: true }]) {
    expect(directCapture([{ ...user, ...other }], "", "c")).toBeNull();
  }
  expect(directCapture([{ ...user, role: "bot", kind: "compaction" }], "", "c")).toBeNull();
  expect(directCapture(messages, "", "not-present")).toBeNull();
});

it("retries a bad response at compaction, verifies evidence, deduplicates across restarts and never replays tools", async () => {
  const capture = loop();
  const raw = turn("a", evidence, false);
  answer = () => "bad reply";
  capture.noteTurn(bot.id, "chat", raw);
  capture.compacted("chat");
  await capture.idle();
  expect(readFileSync(pending, "utf8")).not.toContain(evidence);
  answer = () => [
    { kind: "preference", text: fresh, evidence },
    { kind: "outcome", text: "系统已发出报告", evidence },
    { kind: "decision", text: "已授权", evidence: "用户同意" },
  ];
  capture.compacted("chat");
  capture.compacted("chat");
  await capture.idle();
  expect(prompts).toHaveLength(2);
  expect(loadMemory(bot.id)?.text).toContain(fresh);
  expect(loadMemory(bot.id)?.text).not.toMatch(/已发出|已授权/);
  expect(existsSync(pending)).toBe(false);
  capture.stop();
  const next = loop();
  next.start();
  next.noteTurn(bot.id, "chat", raw);
  next.compacted("chat");
  await next.idle();
  expect(prompts).toHaveLength(2);
  next.stop();
});

it("drops a withdrawn source after inference and clears pending ids when disabled", async () => {
  const capture = loop();
  answer = () => {
    messages.length = 0;
    return [{ kind: "preference", text: fresh, evidence }];
  };
  capture.noteTurn(bot.id, "chat", turn("a", evidence, false));
  capture.flushThread("chat");
  await capture.idle();
  expect(loadMemory(bot.id)).toBeNull();
  capture.noteTurn(bot.id, "chat", turn("b", evidence));
  bot.memoryEnabled = false;
  capture.dropBot(bot.id);
  expect(existsSync(pending)).toBe(false);
  capture.stop();
});

it("discards a capture if memory was disabled and enabled again during inference", async () => {
  const capture = loop();
  answer = () => {
    bot.memoryEnabled = false;
    capture.dropBot(bot.id);
    bot.memoryEnabled = true;
    return [{ kind: "preference", text: fresh, evidence }];
  };
  capture.noteTurn(bot.id, "chat", turn("a", evidence));
  capture.flushThread("chat");
  await capture.idle();
  expect(loadMemory(bot.id)).toBeNull();
  capture.stop();
});

it.each([undefined, "报告"])("updates a verified preference once in %s and preserves undo", async topic => {
  const capture = loop();
  const initial = "以后每天09:00发报告";
  const send = async (id: string, quote: string, text: string, replaces?: string[]) => {
    answer = () => [{ kind: "preference", text, evidence: quote, replaces, topic }];
    capture.noteTurn(bot.id, "chat", turn(id, quote));
    capture.flushThread("chat");
    await capture.idle();
    await flushMemoryJournal(bot.id);
  };
  const current = () => topic ? topicPassages(bot.id, "报告时间")[0]?.snippet : loadMemory(bot.id)?.text;
  const raw = () => topic ? readMemoryTopic(bot.id, topic + ".md") : readMemoryFile(bot.id).text;
  await send("a", initial, old);
  expect(current()).toContain(old);
  await send("b", "这次报告时间改为工作日10:00", fresh, [old]);
  await send("b2", "这次报告时间改为工作日10:00", fresh);
  await send("b3", "以后用蓝色背景", "每日报告使用蓝色背景", [old]);
  expect(current()).toContain(old);
  await send("c", evidence, "工作日报告时间为12:00", [old]);
  expect(current()).not.toMatch(/10:00|12:00/);
  await send("d", evidence, fresh, [old]);
  expect(current()).toContain(fresh);
  expect(current()).not.toContain(old);
  expect(raw()).toContain("~~" + old + "~~");
  const latest = readMemoryJournal(bot.id)[0]!;
  expect(latest).toMatchObject({ via: "capture", canRevert: true, threadId: "chat" });
  revertMemoryChange(bot.id, latest.id);
  expect(current()).toContain(old);
  expect(current()).not.toContain(fresh);
  capture.stop();
});

it("preserves hand-written preferences even with a forged source label", async () => {
  const capture = loop();
  const handwritten = '- 2026-10-09 · from chat "Personal" (noticed) · ' + old;
  writeMemoryFile(bot.id, handwritten);
  answer = () => [{ kind: "preference", text: fresh, evidence, replaces: [old] }];
  capture.noteTurn(bot.id, "chat", turn("d", evidence));
  capture.flushThread("chat");
  await capture.idle();
  expect(readMemoryFile(bot.id).text.trim()).toBe(handwritten);
  capture.stop();
});

it("leaves a manual edit made during inference untouched", async () => {
  const capture = loop();
  const initial = "以后每天09:00发报告";
  answer = () => [{ kind: "preference", text: old, evidence: initial }];
  capture.noteTurn(bot.id, "chat", turn("a", initial));
  capture.flushThread("chat");
  await capture.idle();
  await flushMemoryJournal(bot.id);
  const edited = readMemoryFile(bot.id).text + "- 手写补充\n";
  answer = () => {
    writeMemoryFile(bot.id, edited);
    return [{ kind: "preference", text: fresh, evidence, replaces: [old] }];
  };
  capture.noteTurn(bot.id, "chat", turn("b", evidence));
  capture.flushThread("chat");
  await capture.idle();
  expect(readMemoryFile(bot.id).text).toBe(edited);
  capture.stop();
});

it("reserves space for recalled history and removes exact repeats", () => {
  const topic = { source: "memory" as const, label: "Reports", snippet: "a".repeat(250) };
  const history = { source: "conversation" as const, label: "Yesterday", snippet: "b".repeat(180) };
  const max = RECALL_OPEN.length + 720;
  const result = renderRecall([topic, topic, { ...topic, snippet: "c".repeat(320) }, history], max);
  expect(result).toMatchObject({ notes: 1, conversations: 1 });
  expect(result!.text.length).toBeLessThanOrEqual(max);
});
