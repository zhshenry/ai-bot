// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { CompactionChip } from "./DigestChip";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

const summary: Message = {
  id: "context", role: "bot", kind: "compaction", at: 1,
  compaction: { summary: "The user wants X.", firstKeptId: "", foldedThroughId: "old", tokensBefore: 1, by: "harness" },
};
const engine: Message = { id: "engine", role: "bot", kind: "compaction", at: 1, engineCompaction: true };
const fresh: Message = { ...summary, compaction: { ...summary.compaction!, summary: "", fresh: true } };

function render(message: Message) {
  flushSync(() => root.render(createElement(CompactionChip, { message })));
  return host.querySelector<HTMLElement>("[data-testid=new-chat-hint]");
}

it.each(["en", "zh"])("keeps summarized and engine-compacted context in the same chat (%s)", (language) => {
  setLocale(language);
  for (const message of [summary, engine]) {
    expect(render(message)).toBeNull();
    expect(host.querySelector("[data-testid=compaction-chip], [data-testid=engine-compaction-chip]")).not.toBeNull();
    expect(host.querySelector("button")).toBeNull();
  }
});

it("keeps the Start fresh divider and compression notices without a new-chat hint", () => {
  expect(render(fresh)).toBeNull();
  expect(host.querySelector("[data-testid=fresh-start-divider]")).not.toBeNull();
  expect(render(summary)).toBeNull();
  expect(host.querySelector("[data-testid=compaction-chip]")).not.toBeNull();
  expect(render(engine)).toBeNull();
  expect(host.querySelector("[data-testid=engine-compaction-chip]")).not.toBeNull();
});
