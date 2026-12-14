import { expect, it } from "vitest";

import { memoryContextSnippet, memoryContextText } from "./memory-entries.ts";

const PREFIX = '- 2026-12-13 · from chat "WorkBuddy Usage Inquiry" (noticed) · ';
const COMPACT = "- [recorded 2026-12-13] ";

it.each(["\n", "\r\n"])("preserves bodies, dates, statuses and continuation lines with %j endings", (newline) => {
  const body = 'Due 2026-12-20; literal from chat "Example". · until 2099-12-31';
  const raw = [PREFIX + body, "  Continued detail", PREFIX + "~~Previous fact~~ · superseded 2026-12-14", ""].join(newline);
  const expected = [COMPACT + body, "  Continued detail", COMPACT + "~~Previous fact~~ · superseded 2026-12-14", ""].join(newline);
  expect(memoryContextText(raw)).toBe(expected);
  expect(memoryContextText(expected)).toBe(expected);
  expect(Buffer.byteLength(expected)).toBeLessThan(Buffer.byteLength(raw));
});

it.each(["```", "~~~", "````"])("preserves examples inside a %s code fence", (marker) => {
  const raw = [marker + "text", PREFIX + "Literal example", marker, PREFIX + "Actual note"].join("\n");
  expect(memoryContextText(raw)).toBe([marker + "text", PREFIX + "Literal example", marker, COMPACT + "Actual note"].join("\n"));
});

it("keeps frontmatter, quoted content, hand-written dates and invalid metadata unchanged", () => {
  const untouched = [
    "---", "example: |", PREFIX + "Literal YAML example", "---",
    '> ' + PREFIX + "Quoted example",
    'A sentence mentions from chat "Example" on 2026-12-13.',
    "- 2026-12-13 · A hand-written date",
    "- 2026-02-30 · from chat Example · Invalid date",
    "- 2026-12-13 · from  · Missing source",
  ].join("\n");
  expect(memoryContextText(untouched)).toBe(untouched);
});

it("matches flattened search excerpts back to real note prefixes", () => {
  const raw = ["---", "title: Project", "---", PREFIX + "Approval due 2026-12-20.", PREFIX + "Balance remains -10."].join("\n");
  const flattened = raw.replace(/\s+/g, " ");
  expect(memoryContextSnippet(raw, flattened)).toBe("--- title: Project --- " + COMPACT + "Approval due 2026-12-20. " + COMPACT + "Balance remains -10.");
  expect(memoryContextSnippet(raw, "…" + PREFIX + "Balance remains -10.")).toBe("…" + COMPACT + "Balance remains -10.");
});

it("retains a partial body while replacing only a fully identified source prefix", () => {
  const raw = PREFIX + "Approval due 2026-12-20. " + "Long detail. ".repeat(50);
  expect(memoryContextSnippet(raw, PREFIX + "Approval due 2026-12-20.…")).toBe(COMPACT + "Approval due 2026-12-20.…");
  const partialPrefix = '…from chat "WorkBuddy Usage Inquiry" (noticed) · Approval due 2026-12-20.…';
  expect(memoryContextSnippet(raw, partialPrefix)).toBe(partialPrefix);
});

it("does not guess between identical excerpts in real notes and quoted code", () => {
  const example = PREFIX + "A literal example";
  const raw = [example, "```text", example, "```"].join("\n");
  expect(memoryContextSnippet(raw, example)).toBe(example);
  expect(memoryContextSnippet(raw, "No matching excerpt")).toBe("No matching excerpt");
});
