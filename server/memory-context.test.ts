import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { closeMessageDb } from "./message-db.ts";
import { memoryContextSnippet } from "./memory-entries.ts";
import { readMemoryDoc, writeMemoryDoc } from "./memory-store.ts";
import { buildRecall, renderRecall, topicPassages } from "./recall.ts";
import { loadMemory, memoryNotesPrompt, memoryRulesPrompt, readMemoryFile, readMemoryTopic, searchMemoryFiles, updateMemory, writeMemoryFile, writeMemoryTopic } from "./workspace.ts";

const BOT = "memory-context";
const SOURCE = '- 2026-12-13 · from chat "WorkBuddy Usage Inquiry" (noticed) · ';
const BODY = "Deliver on 2026-12-20; keep the check-in status unverified. · until 2099-12-31";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

it("uses compact record dates in every automatic prompt while preserving the editable source and hash", () => {
  const original = SOURCE + BODY + "\n";
  writeMemoryFile(BOT, original);
  const before = readMemoryDoc(BOT, "MEMORY.md");
  for (const options of [{}, { managedWrites: true }, { managedWrites: true, fileTools: false }, { fileTools: false }, { writesRefused: true }]) {
    const prompt = memoryNotesPrompt(BOT, options);
    expect(prompt).toContain("- [recorded 2026-12-13] " + BODY);
    expect(prompt).not.toContain("WorkBuddy Usage Inquiry");
    expect(prompt).not.toContain("from chat");
  }
  expect(memoryNotesPrompt(BOT, { enabled: false })).toBe("");
  expect(readMemoryFile(BOT).text).toBe(original);
  expect(loadMemory(BOT)?.text).toBe(original);
  expect(readMemoryDoc(BOT, "MEMORY.md").hash).toBe(before.hash);
  const saved = writeMemoryDoc(BOT, "MEMORY.md", original + "- Edited in the panel\n", { expectedHash: before.hash });
  expect(saved.after).toContain("Edited in the panel");
  expect(() => writeMemoryDoc(BOT, "MEMORY.md", "Stale edit", { expectedHash: before.hash })).toThrow(/changed since/);
});

it("retains dates and strike-through status and does not load expired entries", () => {
  const original = [
    SOURCE + "Long-expired agreement · until 2000-01-01",
    SOURCE + "~~Previous agreement~~ · superseded 2026-12-14",
    SOURCE + BODY,
  ].join("\n");
  writeMemoryFile(BOT, original);
  const prompt = memoryNotesPrompt(BOT);
  expect(prompt).not.toContain("Long-expired agreement");
  expect(prompt).toContain("~~Previous agreement~~ · superseded 2026-12-14");
  expect(prompt).toContain("Deliver on 2026-12-20");
  expect(prompt).toContain("until 2099-12-31");
  expect(readMemoryFile(BOT).text).toBe(original);
});

it("keeps topic sources available on demand while compacting automatic topic recall", () => {
  const original = "---\ntitle: WorkBuddy\naliases: [checkin]\n---\n" + SOURCE + "Checkin status: unverified. · until 2099-12-31\n";
  writeMemoryTopic(BOT, "workbuddy.md", original);
  expect(topicPassages(BOT, "checkin")[0]?.snippet).toContain("- [recorded 2026-12-13] Checkin status");
  const recalled = buildRecall({ botId: BOT, message: "checkin status unverified", threadIds: [], label: () => "", author: () => "" });
  expect(recalled?.text).toContain("unverified");
  expect(recalled?.text).not.toContain("WorkBuddy Usage Inquiry");
  expect(readMemoryTopic(BOT, "workbuddy.md")).toBe(original);
  expect(searchMemoryFiles(BOT, "WorkBuddy Usage Inquiry")[0]?.snippet).toContain("Usage");
  const memoryPassage = topicPassages(BOT, "checkin")[0]!;
  const conversation = { source: "conversation" as const, label: "Earlier conversation", snippet: SOURCE + BODY };
  const rendered = renderRecall([memoryPassage, conversation])!;
  expect(rendered.text).toContain("- [recorded 2026-12-13]");
  expect(rendered.text).toContain(SOURCE);
});

it("still matches edits against the original text after generating a compact prompt", () => {
  writeMemoryFile(BOT, SOURCE + "Status is ready\n");
  expect(memoryRulesPrompt(BOT, { managedWrites: true })).toContain("Match old fact text, without its shown record-date prefix");
  expect(memoryRulesPrompt(BOT)).toContain("read it before you update it with your file tools");
  memoryNotesPrompt(BOT);
  const edited = updateMemory(BOT, { action: "replace", oldText: "Status is ready", text: "Status is claimed" });
  expect(edited.ok).toBe(true);
  expect(readMemoryFile(BOT).text).toContain("from chat");
  expect(memoryNotesPrompt(BOT)).toContain("Status is claimed");
  expect(memoryNotesPrompt(BOT)).not.toContain("Status is ready");
});

it("does not reinterpret a code example after the source-aware excerpt check", () => {
  const example = SOURCE + "Literal source syntax";
  const original = ["```text", example, "```", SOURCE + "Actual note"].join("\n");
  const snippet = memoryContextSnippet(original, example);
  expect(snippet).toBe(example);
  const rendered = renderRecall([{ source: "memory", label: "memory/examples.md", snippet }])!;
  expect(rendered.text).toContain(example);
});
