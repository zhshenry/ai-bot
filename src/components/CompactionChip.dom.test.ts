// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { CompactionChip } from "./DigestChip";
import { EXCERPT_SUMMARY_HEADER } from "../../shared/wire";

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
    expect(host.querySelector("button")?.getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelector("[role=region]")).toBeNull();
  }
});

it("expands the saved summary and returns focus on Escape without changing its contents", () => {
  render(summary);
  const trigger = host.querySelector<HTMLButtonElement>("button")!;
  trigger.focus();
  flushSync(() => trigger.click());
  const region = host.querySelector<HTMLElement>("[role=region]")!;
  expect(region.textContent).toContain(summary.compaction!.summary);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  region.focus();
  flushSync(() => region.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector("[role=region]")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(summary.compaction!.summary).toBe("The user wants X.");
});

it("expands an engine event with its explanation and does not invent summary text", () => {
  render(engine);
  flushSync(() => host.querySelector<HTMLButtonElement>("button")!.click());
  const region = host.querySelector("[role=region]")!;
  expect(region.textContent).toContain("The AI summarized earlier messages");
  expect(region.querySelectorAll("p")).toHaveLength(1);
});

it("expands saved historical text without creating executable markup", () => {
  render({ ...summary, compaction: { ...summary.compaction!, summary: "Latest correction: <script>bad()</script> x < -5" } });
  flushSync(() => host.querySelector<HTMLButtonElement>("button")!.click());
  const region = host.querySelector<HTMLElement>("[role=region]")!;
  expect(region.textContent).toContain("Your full conversation is still here");
  expect(region.textContent).toContain("<script>bad()</script>");
  expect(region.querySelector("script")).toBeNull();
});

it("explains the limits of excerpt-only context when expanded", () => {
  render({ ...summary, compaction: { ...summary.compaction!, summary: `${EXCERPT_SUMMARY_HEADER}\nUser message: "hi"` } });
  flushSync(() => host.querySelector<HTMLButtonElement>("button")!.click());
  const region = host.querySelector<HTMLElement>("[role=region]")!;
  expect(region.textContent).toContain("Older details may be missing");
  expect(region.textContent).toContain('User message: "hi"');
  expect(host.textContent).not.toContain("Earlier context summarized");
});

it("leaves a draft focused when an automatic summary appears", () => {
  const composer = document.body.appendChild(document.createElement("textarea"));
  composer.value = "Unsent draft";
  composer.focus();
  render(summary);
  expect(document.activeElement).toBe(composer);
  expect(composer.value).toBe("Unsent draft");
  composer.remove();
});

it("keeps the Start fresh divider and compression notices without a new-chat hint", () => {
  expect(render(fresh)).toBeNull();
  expect(host.querySelector("[data-testid=fresh-start-divider]")).not.toBeNull();
  expect(render(summary)).toBeNull();
  expect(host.querySelector("[data-testid=compaction-chip]")).not.toBeNull();
  expect(render(engine)).toBeNull();
  expect(host.querySelector("[data-testid=engine-compaction-chip]")).not.toBeNull();
});
