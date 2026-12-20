import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DATA_DIR } from "./config.ts";
import { flushAllMemoryJournals, JOURNAL_DIR, journalMemoryWrite, readMemoryJournal } from "./memory-journal.ts";
import { readMemoryDoc, writeMemoryDoc } from "./memory-store.ts";
import { createMemoryUpkeep, type MemoryUpkeep, type UpkeepBot } from "./memory-upkeep.ts";
import { memoryUpgradeStatus, undoMemoryUpgrade } from "./memory-upgrade.ts";

const bot = { id: "upgrade-a", name: "大总管" };
const other = { id: "upgrade-b", name: "Minutes" };
const common = "MEMORY.md";
const topic = "memory/assistants.md";
const line = (body: string) => '- 2026-12-18 · from chat "Bots" (noticed) · ' + body + "\r\n";
const rename = line("2026-12-18 用户把我（总BOT / Chief of Staff）的显示名改为「大总管」。");
const keep = line("I call the assistant 小秘书.");
const path = join(JOURNAL_DIR, "private-cleanup-v1", "bot-upgrade-a.json");
const capture = (id: string, file: string, text: string) => journalMemoryWrite(id, file, text, { actor: "upkeep", via: "capture" });
const read = (file = common, id = bot.id) => readMemoryDoc(id, file).text;
let loop: MemoryUpkeep;
let bots: UpkeepBot[];
const busy = new Set<string>();
const model = vi.fn(() => null);

async function start(localUpgrade = true) {
  loop?.stop();
  await flushAllMemoryJournals();
  loop = createMemoryUpkeep({
    localUpgrade, bots: () => bots, bot: id => bots.find(b => b.id === id), busy: id => busy.has(id),
    engine: model, quietMs: () => 60_000, tidyHour: () => 24, addToAboutMe: () => 0, sourceLabel: () => "chat",
  });
  loop.start();
}

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  bots = [bot, other];
  busy.clear();
  model.mockClear();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout", "clearInterval", "clearTimeout"] });
  vi.setSystemTime(new Date(2026, 11, 19, 10));
});

afterEach(async () => {
  loop?.stop();
  await flushAllMemoryJournals();
  vi.useRealTimers();
});

it("cleans eligible legacy Bots on their first idle tick even across skipped releases and restarts, without inference", async () => {
  capture(bot.id, common, rename + keep + keep);
  const header = "---\r\ntitle: assistants\r\n---\r\n";
  capture(bot.id, topic, header + line("The robot list now contains both 大总管 and Minutes."));
  capture(other.id, common, line("The Bot was renamed to Minutes.") + keep);
  busy.add(bot.id);
  await start();
  await vi.advanceTimersByTimeAsync(59_999);
  expect(read(common, other.id)).toContain("renamed");
  await loop.tick();
  expect(read(common, other.id)).toBe(keep);
  expect(read()).toContain(rename);
  busy.clear();
  await start();
  await loop.tick();
  expect(read()).toBe(keep);
  expect(read(topic)).toBe(header);
  expect(model).not.toHaveBeenCalled();
  const saved = memoryUpgradeStatus(bot.id)!;
  expect(saved.removed).toBe(3);
  await start();
  await loop.tick();
  expect(memoryUpgradeStatus(bot.id)).toEqual(saved);
  expect(readMemoryJournal(bot.id).filter(row => row.via === "upgrade")).toHaveLength(2);
  writeMemoryDoc(bot.id, common, keep + "- Later\n");
  undoMemoryUpgrade(bot.id, saved.id);
  expect(read()).toBe(rename + keep + keep + "- Later\n");
  expect(read(topic)).toContain("both");
  await start();
  await loop.tick();
  expect(read()).toContain(rename);
  expect(memoryUpgradeStatus(bot.id)).toBeUndefined();
});

it("preserves unverified, manually edited, ambiguous, expired, protected and non-private content", async () => {
  const protectedNotes = keep + line("The Bot was renamed to Other.") + line("用户把我的显示名改为「大总管」。每次发送需先确认。")
    + line("当前 Bot 名称为「大总管」。 · until 2027-01-01") + "- 手写\n- 手写\n" + "~~~\n" + rename + "~~~\n";
  capture(bot.id, common, protectedNotes + rename);
  capture(bot.id, topic, rename);
  journalMemoryWrite(bot.id, topic, rename + "Edited\n", { actor: "person", via: "api" });
  capture(bot.id, "memory/archive.md", rename);
  capture(bot.id, "memory/log/2026-12-18.md", rename);
  writeMemoryDoc(other.id, common, keep + keep);
  await start();
  await loop.tick();
  expect(read()).toBe(protectedNotes);
  expect(read(topic)).toBe(rename + "Edited\n");
  expect(read("memory/archive.md")).toBe(rename);
  expect(read("memory/log/2026-12-18.md")).toBe(rename);
  expect(read(common, other.id)).toBe(keep + keep);
});

it("keeps the initial scope and cutoff, respecting disabled maintenance, pause and new installs", async () => {
  bots = [{ ...bot, memoryUpkeep: false }, { ...other, memoryEnabled: false }, { id: "third", name: bot.name }];
  for (const b of bots) capture(b.id, common, keep + keep);
  await start(false);
  await loop.tick();
  expect(existsSync(path)).toBe(false);
  await start();
  vi.setSystemTime(Date.now() + 1000);
  capture("third", topic, rename);
  bots.push({ id: "new", name: bot.name });
  capture("new", common, rename);
  loop.pause();
  await loop.tick();
  expect(read(common, "third")).toBe(keep + keep);
  loop.resume();
  bots[0] = bot;
  bots[1] = other;
  await start();
  await loop.tick();
  expect(read(common, "third")).toBe(keep);
  expect(read(topic, "third")).toBe(rename);
  expect(read(common, "new")).toBe(rename);
  expect(read()).toBe(keep + keep);
  expect(read(common, other.id)).toBe(keep + keep);
});

it("requires intact snapshots and never replaces intervening edits across files", async () => {
  capture(bot.id, common, keep + rename);
  capture(bot.id, topic, rename);
  await start();
  await loop.tick();
  const saved = memoryUpgradeStatus(bot.id)!;
  writeMemoryDoc(bot.id, topic, "User edited");
  expect(() => undoMemoryUpgrade(bot.id, saved.id)).toThrow(/changed/);
  expect(read()).toBe(keep);
  expect(read(topic)).toBe("User edited");
  vi.setSystemTime(saved.expires);
  expect(() => undoMemoryUpgrade(bot.id, saved.id)).toThrow(/changed/);
  await loop.tick();
  expect(readFileSync(path, "utf8")).not.toContain("noticed");
  await start();
  await loop.tick();
  expect(memoryUpgradeStatus(bot.id)).toBeUndefined();
});

it("recovers only completed writes after interruption and does not repeat the batch", async () => {
  capture(bot.id, common, rename);
  capture(bot.id, topic, rename);
  await start();
  await loop.tick();
  const saved = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...saved, pending: true }));
  writeMemoryDoc(bot.id, topic, rename);
  await start();
  await loop.tick();
  expect(memoryUpgradeStatus(bot.id)?.removed).toBe(1);
  expect(read(topic)).toBe(rename);
  undoMemoryUpgrade(bot.id, saved.id);
  expect(read()).toBe(rename);
  expect(read(topic)).toBe(rename);
});

it("keeps fresh installs out of the batch even on later versions", async () => {
  bots = [];
  await start();
  bots = [bot];
  capture(bot.id, common, rename);
  await start();
  await loop.tick();
  expect(read()).toBe(rename);
  expect(existsSync(path)).toBe(false);
});

it("fails closed on unreadable markers and discards the private backup on Bot deletion", async () => {
  capture(bot.id, common, rename);
  await start();
  writeFileSync(path, "{");
  await loop.tick();
  expect(read()).toBe(rename);
  expect(memoryUpgradeStatus(bot.id)).toBeUndefined();
  loop.forgetBot(bot.id);
  expect(existsSync(path)).toBe(false);
});
