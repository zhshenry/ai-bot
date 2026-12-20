// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { CompactionChip } from "./DigestChip";
import { EXCERPT_SUMMARY_HEADER } from "../../shared/wire";
import { LATEST_USER_BASIS, SUMMARY_HEADER } from "../../shared/compaction";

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

it("keeps the summary inert while collapsing and cancels cleanup when reopened", async () => {
  render(summary);
  const trigger = host.querySelector("button")!;
  const toggle = () => flushSync(() => trigger.click());
  toggle();
  const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
  const region = host.querySelector("[role=region]");
  const motion = Promise.withResolvers<Animation>();
  vi.spyOn(panel, "getAnimations").mockReturnValue([{ finished: motion.promise } as Animation]);
  toggle();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(panel.inert).toBe(true);
  expect(host.querySelector("[role=region]")).toBe(region);
  toggle();
  motion.resolve({} as Animation);
  await Promise.allSettled([motion.promise]);
  expect(panel.inert).toBe(false);
  expect(host.querySelector("[role=region]")).toBe(region);
  toggle();
  await vi.waitFor(() => expect(host.querySelector("[role=region]")).toBeNull());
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

const fact = (text: string, basis = "user message") => ({ text, basis, sources: ["hidden-source-id"] });
const facts = {
  goals: [fact("Start a CodeAI session")], constraints: [fact("Send 你好呀")], decisions: [],
  completed: [fact("The session was created", "assistant claim / historical summary")],
  pending: [], evidence: [fact("Check output.csv")],
};

function expand(value: string) {
  render({ ...summary, compaction: { ...summary.compaction!, summary: value } });
  flushSync(() => host.querySelector<HTMLButtonElement>("button")!.click());
  return host.querySelector<HTMLElement>("[role=region]")!;
}

it("renders facts with attribution and optional sources, hiding technical fields and empty sections", () => {
  const region = expand([SUMMARY_HEADER, JSON.stringify(facts), "", EXCERPT_SUMMARY_HEADER,
    '[hidden-source-id] User message: "Please send 你好呀"', '[app] Tool observation (send: failed): "{\\"input\\":\\"raw-input\\"}"'].join("\n"));
  expect(region.textContent).toContain("Start a CodeAI session");
  expect(region.textContent).toContain("Bot reported");
  expect(region.textContent).toContain("Send 你好呀");
  expect(region.textContent).not.toMatch(/hidden-source-id|sources":|historical summary|raw-input|Pending|Decisions/);
  expect(region.querySelector("details")?.open).toBe(false);
  expect(region.querySelector("details")?.textContent).toContain("Check output.csv");
  const toggle = region.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  flushSync(() => toggle.click());
  expect(region.textContent).toContain("Please send 你好呀");
  expect(region.textContent).toContain("send");
  expect(region.textContent).not.toMatch(/hidden-source-id|raw-input/);
});

it("keeps an omitted user correction distinct from older goals", () => {
  const value = { ...facts, goals: [fact("Only 你好呀", LATEST_USER_BASIS), ...facts.goals] };
  const region = expand(JSON.stringify(value));
  expect(region.textContent).toContain("Latest user message");
  expect(region.textContent).toContain("Earlier goal");
  expect(region.textContent!.indexOf("Only 你好呀")).toBeLessThan(region.textContent!.indexOf("Start a CodeAI session"));
});

it.each([SUMMARY_HEADER + '\n{"goals":[{"text":"raw-data"', EXCERPT_SUMMARY_HEADER + '\n' + SUMMARY_HEADER + '\n{"goals":[{"text":"raw-data"'])("hides damaged technical payloads and keeps available excerpts", prefix => {
  const region = expand(prefix + '\n' + EXCERPT_SUMMARY_HEADER + '\n[hidden-source-id] User message: "Keep this"');
  expect(region.textContent).toContain("Keep this");
  expect(region.textContent).not.toMatch(/hidden-source-id|raw-data|Model-written|goals/);
});

it("keeps the Start fresh divider and compression notices without a new-chat hint", () => {
  expect(render(fresh)).toBeNull();
  expect(host.querySelector("[data-testid=fresh-start-divider]")).not.toBeNull();
  expect(render(summary)).toBeNull();
  expect(host.querySelector("[data-testid=compaction-chip]")).not.toBeNull();
  expect(render(engine)).toBeNull();
  expect(host.querySelector("[data-testid=engine-compaction-chip]")).not.toBeNull();
});
