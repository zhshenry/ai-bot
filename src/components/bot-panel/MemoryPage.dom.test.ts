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

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const bot = (threadId: string, extra: Partial<Bot> = {}) => ({ id: "counsel", threadId, name: "Counsel", title: "", description: "", notifications: true, color: "green",
  unread: false, messages: [], modelSelection: { instanceId: "x", model: "x" }, ...extra }) as unknown as Bot;
const files: Record<string, string> = {};
let review: { token: string; changed: string[] } | null = null;
let upgrade: { id: string; removed: number; expires: number } | undefined;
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
  upgrade = undefined;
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
    if (url.pathname.endsWith("/memory/review/undo") && JSON.parse(String(init?.body)).upgrade === upgrade?.id) {
      upgrade = undefined;
      files["MEMORY.md"] += "- Restored after upgrade\n";
      return reply(200, { ok: true });
    }
    if (url.pathname.endsWith("/memory")) return reply(200, { upgrade, topics: Object.keys(files).filter(path => /^memory\/[^/]+\.md$/.test(path)).map(path => ({ path })), logs: [], ...(review ? { lendingReview: review } : {}) });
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
const click = async (selector: string) => {
  const button = host.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).toBeTruthy();
  await act(async () => button!.click());
  await settle();
};
const save = () => click('button[type="submit"]');
const edit = () => click('[data-memory-scope="bot"] [data-memory-edit]');

it("shows the upgrade receipt on reopening and refreshes notes after undo", async () => {
  upgrade = { id: "first-upgrade", removed: 2, expires: Date.now() + 86_400_000 };
  await show(bot("acme"));
  expect(host.textContent).toContain("Upgrade removed 2 notes");
  await click("[data-memory-restore]");
  expect(host.textContent).toContain("Restored after upgrade");
  expect(host.querySelector("[data-memory-restore]")).toBeNull();
});

it("reads and edits the whole topic while keeping its protected header, dates and source", async () => {
  const header = "---\ntitle: workbuddy\naliases: [打卡]\n---\n\n";
  const line = '- 2026-12-04 · from chat "Check" (noticed) · Claimed with reward 100 · until 2032-01-02\n';
  files["memory/project.md"] = header + line;
  await show(bot("acme"));
  const selector = '[data-memory-scope="memory/project.md"]';
  expect(host.querySelector(selector + " [data-memory-reading]")).toBeNull();
  await click(selector + " button");
  const reading = host.querySelector(selector + " [data-memory-reading]")!;
  expect(reading.textContent).toContain("Claimed with reward 100");
  expect(reading.textContent).toContain("2032-01-02");
  expect(reading.textContent).not.toMatch(/aliases|noticed|from chat/);
  expect(host.querySelector("textarea")).toBeNull();
  await click(selector + ' button[aria-label="View record details"]');
  expect(host.textContent).toContain('chat "Check" (noticed)');
  await click(selector + ' [data-memory-edit]');
  expect(field("memory/project.md")?.value).toBe("\n- Claimed with reward 100\n");
  type("memory/project.md", "\n- Claimed with reward 200\n");
  await save();
  expect(files["memory/project.md"]).toBe(header + line.replace("100", "200"));
});

it("saves the complete Markdown only on explicit save, never on blur or timeout", async () => {
  await show(bot("main"));
  expect(field("thread")).toBeNull();
  expect(host.querySelector('[data-memory-scope="bot"] h3')?.textContent).toBe("Common notes");
  expect(host.textContent).not.toContain("All Bots");
  await edit();
  expect(field("bot")?.value).toBe("- Prefers short replies.\n");
  const text = "## Style\n\n- Prefers short replies.\n- Works from Pune.\n";
  type("bot", text);
  await act(async () => { field("bot")!.blur(); vi.advanceTimersByTime(2000); });
  expect(puts).toEqual([]);
  await save();
  expect(puts).toEqual([{ url: "/api/bots/counsel/memory/file", text, expectedHash: hash("- Prefers short replies.\n") }]);
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.querySelector("[data-memory-reading] h2")?.textContent).toBe("Style");
});

it("shows current topics without loading archive or old conversation notes", async () => {
  files["memory/threads/acme.md"] = "Old private conversation note";
  files["memory/archive.md"] = "Expired historical memory";
  files["memory/project.md"] = "Project owner: Ada";
  await show(bot("acme"));
  const privateMemory = host.querySelector('section[aria-label="Only this Bot"]')!;
  expect(privateMemory.textContent).toContain("Topics");
  expect(privateMemory.textContent).not.toMatch(/All Bots|Only this Bot|This thread|archive|Expired historical|Old private/);
  await click('[data-memory-scope="memory/project.md"] button');
  await click('[data-memory-scope="memory/project.md"] [data-memory-edit]');
  expect(field("memory/project.md")?.value).toBe("Project owner: Ada");
  type("memory/project.md", "Project owner: Ada; deadline Friday");
  await save();
  expect(files["memory/project.md"]).toContain("deadline Friday");
  expect(files["memory/archive.md"]).toBe("Expired historical memory");
  expect(files["memory/threads/acme.md"]).toBe("Old private conversation note");
  expect(vi.mocked(fetch).mock.calls.some(([url]) => /archive|threads?\//.test(decodeURIComponent(String(url))))).toBe(false);
});

it("retains both the draft and the bot's newer disk copy after a conflict", async () => {
  await show(bot("main"));
  await edit();
  files["MEMORY.md"] = "- Counterparty is Supermouse Ltd";
  type("bot", "- Signing on Friday");
  await save();
  expect(puts).toHaveLength(1);
  expect(field("bot")?.value).toBe("- Signing on Friday");
  expect(files["MEMORY.md"]).toBe("- Counterparty is Supermouse Ltd");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("draft");
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
});

it("creates Unicode topics against the missing file hash and refuses existing or reserved names", async () => {
  files["memory/owner.md"] = "Ada";
  await show(bot("main"));
  await click('button[aria-label="Add topic"]');
  type("new", "## 分支\n\n使用 dev");
  for (const name of ["../other", "archive", "Owner", "版本发布"]) {
    const input = host.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await save();
    if (name !== "版本发布") expect(puts).toHaveLength(0);
  }
  expect(puts[0].expectedHash).toBe(hash(""));
  expect(files["memory/版本发布.md"]).toContain("使用 dev");
  expect(host.querySelector('[data-memory-scope="memory/版本发布.md"] [data-memory-reading]')).toBeTruthy();
});

it("hides cleared topics and keeps their aliases when the name is reused", async () => {
  const header = "---\ntitle: assistants\naliases: [bots]\n---\n";
  files["memory/assistants.md"] = header;
  await show(bot("main"));
  expect(host.textContent).not.toContain("assistants");
  await click('button[aria-label="Add topic"]');
  const input = host.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "assistants");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  type("new", "Keep this");
  await save();
  expect(puts[0].expectedHash).toBe(hash(header));
  expect(files["memory/assistants.md"]).toBe(header + "Keep this");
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
