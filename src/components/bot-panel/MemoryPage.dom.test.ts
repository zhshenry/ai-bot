// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, config: {} }, dispatch: vi.fn() }) };
});

const { MemoryPage } = await import("./pages");
const { AUTOSAVE_MS } = await import("./MemoryText");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const bot = (threadId: string, extra: Partial<Bot> = {}) => ({ id: "counsel", threadId, name: "Counsel", title: "", description: "", notifications: true, color: "green",
  unread: false, messages: [], modelSelection: { instanceId: "x", model: "x" }, ...extra }) as unknown as Bot;
const files: Record<string, string> = {};
let review: { token: string; changed: string[] } | null = null;
const puts: Array<{ url: string; text: string; expectedHash?: string }> = [];
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const hash = (text: string) => `h${text.length}:${text.split("\n").length}`;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  puts.length = 0;
  for (const key of Object.keys(files)) delete files[key];
  review = null;
  files["MEMORY.md"] = "- Prefers short replies.\n";
  // The memory routes with their hash check: a save against a stale hash is a 409 with the file as it is now.
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://x");
    const path = url.searchParams.get("path") ?? "MEMORY.md";
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { path?: string; text: string; expectedHash?: string };
      const target = body.path ?? path;
      puts.push({ url: url.pathname, text: body.text, expectedHash: body.expectedHash });
      const current = files[target] ?? "";
      if (body.expectedHash !== hash(current)) return reply(409, { error: "conflict", current, currentHash: hash(current) });
      files[target] = body.text;
      return reply(200, { path: target, text: body.text, hash: hash(body.text), exists: true, overview: {} });
    }
    if (url.pathname.endsWith("/memory/reviewed")) { review = null; return reply(200, { ok: true, lendingReview: false }); }
    if (url.pathname.endsWith("/memory")) return reply(200, { topics: Object.keys(files).filter(path => /^memory\/[^/]+\.md$/.test(path)).map(path => ({ path })), logs: [], ...(review ? { lendingReview: review } : {}) });
    const text = files[path] ?? "";
    return reply(200, { path, text, hash: hash(text), exists: path in files });
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const show = async (shown: Bot) => {
  await act(async () => root.render(createElement(MemoryPage, { bot: shown, derived: {} as never })));
  await settle();
};
const field = (scope: string) => host.querySelector<HTMLTextAreaElement>(`[data-memory-scope="${scope}"] textarea`);
const type = (scope: string, text: string) => act(() => {
  const element = field(scope)!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
});
const autosave = async () => {
  await act(async () => { vi.advanceTimersByTime(AUTOSAVE_MS + 10); });
  await settle();
};

it("reads a topic without its file header and keeps that header in the source", async () => {
  files["memory/project.md"] = "---\ntitle: workbuddy\naliases: [打卡]\n---\n\n- Claimed with reward 100\n";
  await show(bot("acme"));
  const block = host.querySelector('[data-memory-scope="memory/project.md"]')!;
  const reading = block.querySelector("[data-memory-reading]")!;
  expect(reading.textContent).toContain("Claimed with reward 100");
  expect(reading.textContent).not.toContain("aliases");
  expect(block.querySelector("textarea")?.hidden).toBe(true);
  await act(async () => block.querySelector<HTMLButtonElement>('[data-memory-mode="source"]')!.click());
  expect(block.querySelector("textarea")?.hidden).toBe(false);
  expect(block.querySelector("textarea")?.value).toContain("aliases: [打卡]");
});

it("shows this Bot's memory, as plain text that saves itself", async () => {
  await show(bot("main"));
  expect(field("thread")).toBeNull();
  expect(field("bot")?.value).toBe("- Prefers short replies.\n");
  expect(host.querySelector('[data-memory-scope="bot"] h3')?.textContent).toBe("Common notes");
  expect(host.textContent).not.toContain("All Bots");
  await type("bot", "- Prefers short replies.\n- Works from Pune.\n");
  expect(puts).toEqual([]);
  await autosave();
  expect(puts).toEqual([{ url: "/api/bots/counsel/memory/file", text: "- Prefers short replies.\n- Works from Pune.\n", expectedHash: hash("- Prefers short replies.\n") }]);
  expect(host.textContent).toContain("Saved");
});

it("shows current topic details without loading archive or old conversation notes", async () => {
  files["memory/threads/acme.md"] = "Old private conversation note";
  files["memory/archive.md"] = "Expired historical memory";
  files["memory/project.md"] = "Project owner: Ada";
  await show(bot("acme"));
  expect(field("thread")).toBeNull();
  expect(field("memory/archive.md")).toBeNull();
  expect(field("memory/project.md")?.value).toBe("Project owner: Ada");
  const privateMemory = host.querySelector('section[aria-label="Only this Bot"]');
  expect(privateMemory?.querySelector("h2")).toBeNull();
  expect(privateMemory?.contains(field("bot"))).toBe(true);
  expect(privateMemory?.contains(field("memory/project.md"))).toBe(true);
  expect(privateMemory?.textContent).not.toContain("All Bots");
  expect(vi.mocked(fetch).mock.calls.some(([url]) => new URL(String(url), "http://x").searchParams.get("path") === "memory/archive.md")).toBe(false);
  expect(host.textContent).not.toContain("Only this Bot");
  expect(host.textContent).not.toContain("This thread");
  await type("memory/project.md", "Project owner: Ada; deadline Friday");
  await autosave();
  expect(files["memory/project.md"]).toContain("deadline Friday");
  expect(files["memory/archive.md"]).toBe("Expired historical memory");
  expect(files["memory/threads/acme.md"]).toBe("Old private conversation note");
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/memory/thread/"))).toBe(false);
});

it("lets what is on disk win when the bot wrote meanwhile", async () => {
  await show(bot("main"));
  files["MEMORY.md"] = "- Counterparty is Supermouse Ltd";
  await type("bot", "- Signing on Friday");
  await autosave();
  expect(puts).toHaveLength(1);
  expect(field("bot")?.value).toBe("- Counterparty is Supermouse Ltd");
  expect(files["MEMORY.md"]).toBe("- Counterparty is Supermouse Ltd");
});

it("says memory is off and nothing else when it is off", async () => {
  await show(bot("main", { memoryEnabled: false }));
  expect(host.textContent).toBe("Memory is off for Counsel.");
  expect(host.querySelector("textarea")).toBeNull();
});

it("keeps the one review a lent computer needs: someone else's change to memory, until the owner has looked", async () => {
  review = { token: "a".repeat(64), changed: ["MEMORY.md"] };
  await show(bot("main"));
  expect(host.textContent).toContain("MEMORY.md");
  const looked = host.querySelector("button")!;
  await act(async () => looked.click());
  await settle();
  expect(review).toBeNull();
  expect(host.textContent).not.toContain("All Bots");
});
