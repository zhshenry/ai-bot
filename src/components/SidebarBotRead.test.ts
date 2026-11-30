// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { BotContextMenu } from "./Sidebar";
import { setLocale } from "@/lib/i18n";

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));
const mode = vi.hoisted(() => ({ advanced: true }));

const bot: Bot = { id: "reviewer", threadId: "selected", name: "Reviewer", title: "", description: "", color: "green",
  notifications: true, unread: true, messages: [], modelSelection: { instanceId: "fake", model: "test" },
  tasks: [
    { threadId: "selected", title: "Selected", createdAt: 1, unread: false },
    { threadId: "background", title: "Report", createdAt: 2, unread: true },
    { threadId: "next", title: "Another report", createdAt: 3, unread: true },
  ],
};
let root: Root, container: HTMLDivElement, state: AppState;
let menu: { botId: string; x: number; y: number } | null;
const onClose = vi.fn();
const dispatch = (action: Action) => { state = reducer(state, action); draw(); };
const draw = () => flushSync(() => root.render(createElement(BotEditorStore, {
  value: { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
  children: createElement(BotContextMenu, { menu, onClose, onArchive: vi.fn(), onDelete: vi.fn(), onMoveToSection: vi.fn(), onNewFolder: vi.fn(), onNewTaskFolder: vi.fn() }),
})));
const button = (label = "Mark all conversations as read") => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((node) => node.textContent === label)!;
const response = (threadId: string) => {
  const current = state.bots[0]!;
  return new Response(JSON.stringify({ bot: { ...current, tasks: current.tasks!.map((task) => task.threadId === threadId ? { ...task, unread: false } : task) } }), { headers: { "content-type": "application/json" } });
};

beforeEach(() => {
  mode.advanced = true;
  setLocale("en"); document.documentElement.dataset.reducedMotion = "true";
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  state = { ...initialState, bots: [structuredClone(bot)], selectedId: "another-bot" };
  menu = { botId: bot.id, x: 50, y: 50 }; onClose.mockReset();
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); delete window.ogb; setLocale("en"); });

describe("bot menu bulk reads", () => {
  it("remains available with the full thread tree hidden, including Portuguese copy", () => {
    setLocale("zh"); draw();
    expect(button("将所有对话标记为已读").disabled).toBe(false);
  });

  it("disables the action when there is no unread conversation", () => {
    state.bots[0]!.tasks!.forEach((task) => { task.unread = false; }); draw();
    expect(button().disabled).toBe(true);
  });

  it("guards repeat clicks, shows progress and closes only after the last read is confirmed", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { threadId } = JSON.parse(String(init?.body));
      await gate; return response(threadId);
    });
    vi.stubGlobal("fetch", fetch); draw();
    const trigger = button(); flushSync(() => { trigger.click(); trigger.click(); });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(button("Marking conversations as read…").disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    release();
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(state.selectedId).toBe("another-bot");
    expect(state.bots[0]!.threadId).toBe("selected");
    expect(state.bots[0]!.tasks!.every((task) => !task.unread)).toBe(true);
  });

  it("shows a recoverable failure, retains confirmed reads, and retries only the unread remainder", async () => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => response(JSON.parse(String(init?.body)).threadId));
    fetch.mockImplementationOnce(async () => response("background"));
    fetch.mockImplementationOnce(async () => new Response(JSON.stringify({ error: "Fixture read failed" }), { status: 500 }));
    vi.stubGlobal("fetch", fetch); draw(); flushSync(() => button().click());
    await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain("Completed reads were kept");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Fixture read failed");
    expect(onClose).not.toHaveBeenCalled();
    expect(state.bots[0]!.tasks!.find((task) => task.threadId === "background")?.unread).toBe(false);
    expect(state.bots[0]!.tasks!.find((task) => task.threadId === "next")?.unread).toBe(true);
    flushSync(() => button().click()); await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetch.mock.calls[2]![1]?.body)).threadId).toBe("next");
  });

  it("does not close a different menu opened while a read is in flight", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => { await gate; return response(JSON.parse(String(init?.body)).threadId); });
    vi.stubGlobal("fetch", fetch); draw(); flushSync(() => button().click());
    menu = { botId: bot.id, x: 60, y: 60 }; draw(); release();
    await expect.poll(() => state.bots[0]!.tasks!.every((task) => !task.unread)).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not expose bulk sibling reads to thread-pinned remote clients", () => {
    window.ogb = { remoteClient: { active: true } } as typeof window.ogb;
    draw(); expect(button()).toBeUndefined();
  });

  it("offers Simple mode Mark as read only while anything is unread", async () => {
    mode.advanced = false;
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => response(JSON.parse(String(init?.body)).threadId));
    vi.stubGlobal("fetch", fetch); draw();
    expect(button("Mark as unread")).toBeUndefined();
    flushSync(() => button("Mark as read").click());
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(state.bots[0]!.tasks!.every((task) => !task.unread)).toBe(true);
    draw();
    expect(button("Mark as read")).toBeUndefined();
    expect(button("Mark as unread")).toBeUndefined();
  });

  it("offers no read-state action when the only unread threads are archived or routine runs", () => {
    mode.advanced = false;
    state.bots[0]!.unread = false;
    state.bots[0]!.tasks = [
      { threadId: "selected", title: "Selected", createdAt: 1, unread: false },
      { threadId: "hidden", title: "Archived unread", createdAt: 2, unread: true, archivedAt: 10 },
      { threadId: "routine", title: "Routine run", createdAt: 3, unread: true, routineRunId: "run-1" },
    ];
    draw();
    expect(button("Mark as read")).toBeUndefined();
    expect(button("Mark as unread")).toBeUndefined();
  });
});

describe("Advanced mode's bot menu", () => {
  const paused = (all: boolean) => { state = { ...state, config: { ...state.config!, pausedByPerson: { bots: [], departments: [], ...(all ? { all: true as const } : {}) }, heldBots: all ? [bot.id] : [] } }; };

  it("omits the removed pause actions while nothing is paused", () => {
    paused(false); draw();
    expect(button("Pause bot")).toBeUndefined();
    expect(button("Pause every bot")).toBeUndefined();
  });

  it("omits the removed pause actions while every bot is paused", () => {
    const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify({ stopped: 0 }), { headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetch); paused(true); draw();
    expect(button("Pause bot")).toBeUndefined();
    expect(button("Resume every bot")).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the pause items off a paired desktop's menu", () => {
    window.ogb = { remoteClient: { active: true } } as typeof window.ogb;
    paused(true); draw();
    expect(button("Resume every bot")).toBeUndefined();
  });
});

describe("Simple mode's bot menu", () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const sheet = () => document.querySelector<HTMLElement>('[data-bot-menu][aria-label="Actions for Reviewer"]')!;
  const more = () => document.querySelector<HTMLElement>("[data-bot-menu-more]")!;
  const flyout = () => document.querySelector('[role="menu"][aria-label="More"]');
  const point = (target: Element, y: number) => target.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, clientX: 60, clientY: y }));
  beforeEach(() => { mode.advanced = false; });

  it("keeps Pin, Move, Mark as read, More, Archive and Delete without the removed actions", () => {
    draw();
    expect([...sheet().querySelectorAll("button")].map((node) => node.textContent)).toEqual([
      "Pin", "Move to group", "Mark as read", "More", "Archive", "Delete",
    ]);
    expect([...sheet().children].map((node) => node.getAttribute("role") === "separator" ? "|" : node.textContent)).toEqual([
      "Pin", "Move to group", "Mark as read", "More", "|", "Archive", "Delete",
    ]);
    expect(button("Rename")).toBeUndefined();
    expect(button("Copy conversation ID")).toBeUndefined();
  });

  it("offers Delete all conversations only with two or more, last and in danger, and asks with its count", () => {
    draw();
    flushSync(() => more().click());
    const deleteAll = [...flyout()!.querySelectorAll("button")].at(-1)!;
    expect(deleteAll.textContent).toBe("Delete all conversations…");
    expect(deleteAll.className).toContain("text-danger");
    flushSync(() => deleteAll.click());
    expect(document.body.textContent).toContain("Delete all conversations (3)?");
    state = { ...state, bots: [{ ...structuredClone(bot), tasks: [bot.tasks![0]!] }] };
    menu = { botId: bot.id, x: 50, y: 50 };
    draw();
    expect(more()).toBeNull();
    expect(flyout()).toBeNull();
  });

  it("keeps only the retained conversation action in More, including while paused", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch); draw();
    flushSync(() => more().click());
    const labels = () => [...flyout()!.querySelectorAll<HTMLButtonElement>("button")].map((node) => node.textContent);
    expect(labels()).toEqual(["Delete all conversations…"]);
    expect(flyout()!.firstElementChild?.getAttribute("role")).toBe("menuitem");
    state = { ...state, config: { ...state.config!, pausedByPerson: { bots: [], departments: [], all: true }, heldBots: [bot.id] } };
    menu = { botId: bot.id, x: 50, y: 50 };
    draw();
    await wait(20);
    flushSync(() => more().click());
    await wait(20);
    expect(labels()).toEqual(["Delete all conversations…"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("opens More only after the pointer rests on it, closes it when a sibling row takes the pointer, and opens it at once on a click", async () => {
    draw();
    const pin = button("Pin");
    point(more(), 200);
    await wait(100);
    expect(flyout()).toBeNull();
    point(pin, 80);
    await wait(400);
    expect(flyout()).toBeNull();
    point(more(), 200);
    await wait(320);
    expect(flyout()).not.toBeNull();
    expect([...flyout()!.querySelectorAll("button")].map((node) => node.textContent)).toEqual(["Delete all conversations…"]);
    point(pin, 80);
    await wait(20);
    expect(flyout()).toBeNull();
    flushSync(() => more().click());
    await wait(20);
    expect(flyout()).not.toBeNull();
  });
});
