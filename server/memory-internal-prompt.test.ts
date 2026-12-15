import { expect, it } from "vitest";
import { memoryNotesPrompt, memoryRulesPrompt, writeMemoryFile, writeMemoryTopic } from "./workspace.ts";

it.each([true, false])("routes managed topic reads internally with native file tools %s", (fileTools) => {
  const bot = `internal-prompt-${fileTools}`;
  writeMemoryTopic(bot, "codex连接器.md", "---\ntitle: Codex\n---\nUse the connected Codex history.");
  const prompt = memoryNotesPrompt(bot, { managedWrites: true, fileTools });
  expect(prompt).toContain("session_search");
  expect(prompt).toContain("memory_file");
  expect(prompt).toContain("When more detail is needed");
  expect(prompt).toContain("Do not use computer_read_file");
  expect(prompt).not.toContain("read that file with your file tools before you answer");
  expect(prompt).toContain("memory/codex连接器.md");
});

it("names unavailable internal reads without falling back to computer access", () => {
  const bot = "internal-prompt-unavailable";
  writeMemoryTopic(bot, "topic.md", "A private topic");
  const prompt = memoryNotesPrompt(bot, { managedWrites: true, fileTools: true, internalRead: false });
  expect(prompt).toContain("Internal memory reading is unavailable");
  expect(prompt).toContain("do not request computer access");
  expect(prompt).not.toContain("look it up with session_search");
});

it("keeps a topic-only directory available when internal reads exist without memory writes", () => {
  const bot = "internal-prompt-readonly-topic";
  writeMemoryTopic(bot, "topic.md", "A private topic");
  const prompt = memoryNotesPrompt(bot, { fileTools: false, managedWrites: false, internalRead: true });
  expect(prompt).toContain("memory/topic.md");
  expect(prompt).toContain("memory_file");
  expect(prompt).not.toContain("memory_update");
  expect(memoryRulesPrompt(bot, { fileTools: false, managedWrites: false, internalRead: true })).toBe("");
});

it("keeps disabled memory and source-specific write refusal independent of reading", () => {
  const bot = "internal-prompt-refused";
  writeMemoryFile(bot, "- Private fact");
  writeMemoryTopic(bot, "topic.md", "A private topic");
  expect(memoryNotesPrompt(bot, { enabled: false, internalRead: true })).toBe("");
  const prompt = memoryNotesPrompt(bot, { managedWrites: true, internalRead: true, writesRefused: true });
  expect(prompt).toContain("do not call memory_update");
  expect(prompt).toContain("memory_file");
  expect(memoryRulesPrompt(bot, { managedWrites: true, internalRead: true })).toBe(memoryRulesPrompt(bot, { managedWrites: true, internalRead: true, writesRefused: true }));
});
