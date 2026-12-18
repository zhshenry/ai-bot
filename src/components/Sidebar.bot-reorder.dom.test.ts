// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const mode = vi.hoisted(() => ({ advanced: false }));

vi.mock("@/lib/thread-preferences", async (original) => ({
  ...await original<typeof import("@/lib/thread-preferences")>(), useShowThreads: () => mode.advanced,
}));
vi.mock("./DesktopCapabilities", async (original) => ({
  ...await original<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: false, platform: "other" }, localComputer: { available: false } }, ready: true }),
}));
vi.mock("@/lib/cloud-guest", () => ({ useCanWriteIn: () => true }));

const { Sidebar } = await import("./Sidebar");
const { BotEditorStore, initialState } = await import("@/state/store");
const { setLocale } = await import("@/lib/i18n");
const BOT_TYPE = "application/x-ai-bot-sidebar-bot";

const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, name: id[0]!.toUpperCase() + id.slice(1), threadId: `${id}-t`, title: "", description: "", color: "green", unread: false,
  notifications: true, messages: [], modelSelection: { instanceId: "test", model: "test" },
  tasks: [{ threadId: `${id}-t`, title: "Chat", createdAt: 1 }], ...extra,
});
const dispatch = vi.fn();
let host: HTMLDivElement;
let root: Root;
const render = (bots: Bot[], pendingQueued = initialState.pendingQueued) => flushSync(() => root.render(createElement(BotEditorStore, {
  value: { state: { ...initialState, connected: true, bots, selectedId: bots[0]!.id, pendingQueued }, dispatch,
    flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
  children: createElement(Sidebar, { open: true, onClose: () => {} }),
})));

function dataTransfer() {
  const data = new Map<string, string>();
  return { data, effectAllowed: "all", dropEffect: "none", get types() { return [...data.keys()]; },
    setData: (type: string, value: string) => { data.set(type, value); }, getData: (type: string) => data.get(type) ?? "",
    setDragImage: () => {}, files: [], items: [] };
}
function fire(target: Element, type: string, transfer: ReturnType<typeof dataTransfer>, clientY = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: transfer });
  Object.defineProperty(event, "clientY", { value: clientY });
  flushSync(() => target.dispatchEvent(event));
  return event;
}
/** The draggable element around a bot's row: the one carrying the drag handlers. */
const dragHost = (id: string) => document.querySelector(`[data-sidebar-bot-row="${id}"]`)?.closest('[draggable="true"]') ?? null;

beforeEach(() => {
  dispatch.mockReset();
  localStorage.clear();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  // Each row 50px tall, one under another, so a drop on a row's lower edge lands after it.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const rows = [...document.querySelectorAll('[draggable="true"]')];
    const index = Math.max(0, rows.indexOf(this));
    return { top: index * 50, bottom: index * 50 + 50, height: 50, left: 0, right: 200, width: 200, x: 0, y: index * 50, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const order = () => [...document.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")].map((row) => row.dataset.sidebarBotRow);
/** Drags `moving` onto the top or bottom edge of `onto`'s row and lets go. */
function dragOnto(moving: string, onto: string, edge: "top" | "bottom") {
  const from = dragHost(moving), target = dragHost(onto);
  expect(from, `${moving} is draggable`).not.toBeNull();
  expect(target, `${onto} is draggable`).not.toBeNull();
  const transfer = dataTransfer();
  fire(from!, "dragstart", transfer);
  expect(transfer.types).toContain(BOT_TYPE);
  const box = target!.getBoundingClientRect();
  const y = edge === "top" ? box.top + 2 : box.bottom - 2;
  fire(target!, "dragover", transfer, y);
  fire(target!, "drop", transfer, y);
  fire(from!, "dragend", transfer);
}
const saved = () => dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "botsOrdered");

function pointer(target: EventTarget, type: string, clientY: number, button = 0) {
  const event = new PointerEvent(type, { pointerId: 1, pointerType: "mouse", button, buttons: type === "pointerup" ? 0 : 1, clientY, bubbles: true, cancelable: true });
  flushSync(() => target.dispatchEvent(event));
  return event;
}

for (const advanced of [false, true]) {
  describe(`dragging a bot in ${advanced ? "Advanced" : "Simple"} mode`, () => {
    beforeEach(() => { mode.advanced = advanced; });

    it("drags a bot by name without a native drag session and saves once on release", () => {
      render([bot("alpha"), bot("bravo"), bot("charlie")]);
      const from = dragHost("charlie")!, target = dragHost("alpha")!;
      const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(target.querySelector("[data-sidebar-bot-row]"));
      const y = target.getBoundingClientRect().top + 2;
      pointer(from.querySelector("[data-sidebar-bot-row]")!, "pointerdown", y + 100);
      pointer(window, "pointermove", y);
      expect(target.getAttribute("data-bot-drop")).toBe("before");
      expect(saved()).toEqual([]);
      hit.mockReturnValue(dragHost("bravo")!.querySelector("[data-sidebar-bot-row]"));
      pointer(window, "pointerup", y);
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["charlie", "alpha", "bravo"] }]);
      expect(target.hasAttribute("data-bot-drop")).toBe(false);
    });

    it("keeps the temporary ungrouping target after the teams during a mouse drag", () => {
      render([bot("alpha", { section: "Work" }), bot("bravo", { section: "Work" })]);
      const from = dragHost("bravo")!, target = dragHost("alpha")!;
      const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(target.querySelector("[data-sidebar-bot-row]"));
      const y = target.getBoundingClientRect().top + 2;
      pointer(from.querySelector("[data-sidebar-bot-row]")!, "pointerdown", y + 50);
      pointer(window, "pointermove", y);
      const slot = document.querySelector("[data-bot-drop-slot]")!;
      expect(slot.closest("[data-sidebar-section-id]")?.classList.contains("order-last")).toBe(true);
      hit.mockReturnValue(slot);
      pointer(window, "pointermove", y + 150);
      pointer(window, "pointerup", y + 150);
      expect(dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "bravo", patch: { section: "" } });
      expect(document.querySelector("[data-bot-drop-slot]")).toBeNull();
    });

    it("does not save a previous target when released outside the sidebar", () => {
      render([bot("alpha"), bot("bravo")]);
      const from = dragHost("bravo")!, target = dragHost("alpha")!;
      const hit = vi.spyOn(document, "elementFromPoint").mockReturnValue(target.querySelector("[data-sidebar-bot-row]"));
      const y = target.getBoundingClientRect().top + 2;
      pointer(from.querySelector("[data-sidebar-bot-row]")!, "pointerdown", y + 50);
      pointer(window, "pointermove", y);
      expect(target.hasAttribute("data-bot-drop")).toBe(true);
      hit.mockReturnValue(document.body);
      pointer(window, "pointerup", y - 100);
      expect(saved()).toEqual([]);
    });

    it("ignores small movements and right clicks and cancels an interrupted drag", () => {
      render([bot("alpha"), bot("bravo")]);
      const from = dragHost("bravo")!.querySelector("[data-sidebar-bot-row]")!, target = dragHost("alpha")!;
      vi.spyOn(document, "elementFromPoint").mockReturnValue(target.querySelector("[data-sidebar-bot-row]"));
      const y = target.getBoundingClientRect().top + 2;
      expect(pointer(from, "pointerdown", y + 50, 2).defaultPrevented).toBe(false);
      pointer(window, "pointermove", y);
      pointer(window, "pointerup", y);
      pointer(from, "pointerdown", y + 2);
      pointer(window, "pointermove", y);
      pointer(window, "pointerup", y);
      for (const cancel of [new KeyboardEvent("keydown", { key: "Escape" }), new Event("blur"), new PointerEvent("pointercancel", { pointerId: 1 })]) {
        pointer(from, "pointerdown", y + 50);
        pointer(window, "pointermove", y);
        expect(target.hasAttribute("data-bot-drop")).toBe(true);
        flushSync(() => window.dispatchEvent(cancel));
        expect(target.hasAttribute("data-bot-drop")).toBe(false);
        pointer(window, "pointerup", y);
      }
      expect(saved()).toEqual([]);
    });

    it("keeps saved positions and mounted rows through status changes", () => {
      const alpha = bot("alpha"), bravo = bot("bravo"), charlie = bot("charlie");
      render([alpha, bravo, charlie]);
      const row = document.querySelector('[data-sidebar-bot-row="bravo"]');
      const states: Partial<Bot>[] = [
        { busy: true },
        { activity: "working" },
        { activity: "waiting-on-you" },
        { tasks: [{ threadId: "bravo-job", title: "Job", createdAt: 1, busy: true, activity: "working" }] },
        { tasks: [{ threadId: "bravo-job", title: "Job", createdAt: 1, activity: "waiting-on-you" }] },
        { waitingForTeammates: true },
        { unread: true },
        {},
      ];
      for (const state of states) {
        render([alpha, { ...bravo, ...state }, charlie]);
        expect(order(), JSON.stringify(state)).toEqual(["alpha", "bravo", "charlie"]);
        expect(document.querySelector('[data-sidebar-bot-row="bravo"]')).toBe(row);
        expect(saved()).toEqual([]);
      }
      render([alpha, bravo, charlie], { "bravo-t": [{ queueId: "queued", text: "Next task" }] });
      expect(order()).toEqual(["alpha", "bravo", "charlie"]);
      expect(document.querySelector('[data-sidebar-bot-row="bravo"]')).toBe(row);
      expect(saved()).toEqual([]);
    });

    it("moves it below another bot and saves the order", () => {
      render([bot("alpha"), bot("bravo"), bot("charlie"), bot("delta")]);
      expect(order()).toEqual(["alpha", "bravo", "charlie", "delta"]);
      dragOnto("delta", "bravo", "bottom");
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["alpha", "bravo", "delta", "charlie"] }]);
    });

    it("lets a working bot move manually from its saved place", () => {
      render([bot("alpha"), bot("bravo"), bot("charlie"), bot("delta", { busy: true })]);
      expect(order()).toEqual(["alpha", "bravo", "charlie", "delta"]);
      dragOnto("delta", "alpha", "top");
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["delta", "alpha", "bravo", "charlie"] }]);
    });

    it("moves by keyboard through working bots in the saved order", () => {
      render([bot("alpha"), bot("bravo"), bot("delta", { busy: true })]);
      expect(order()).toEqual(["alpha", "bravo", "delta"]);
      const press = (id: string, key: string) => flushSync(() => document.querySelector(`[data-sidebar-bot-row="${id}"]`)!
        .dispatchEvent(new KeyboardEvent("keydown", { key, altKey: true, bubbles: true, cancelable: true })));
      press("alpha", "ArrowUp");
      expect(saved()).toEqual([]);
      expect(document.body.textContent).not.toContain("moved to position");
      press("bravo", "ArrowDown");
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["alpha", "delta", "bravo"] }]);
      expect(document.body.textContent).toContain("Bravo moved to position 3 of 3");
    });

    it("moves a bot below a waiting bot at its saved position", () => {
      render([bot("alpha"), bot("bravo", { activity: "waiting-on-you" }), bot("charlie"), bot("delta")]);
      expect(order()).toEqual(["alpha", "bravo", "charlie", "delta"]);
      dragOnto("delta", "bravo", "bottom");
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["alpha", "bravo", "delta", "charlie"] }]);
    });

    it("includes unread bots in the saved order alongside the rest of their list", () => {
      const unread = bot("echo", { tasks: [{ threadId: "echo-t", title: "Chat", createdAt: 1, unread: true }] });
      render([bot("alpha"), bot("bravo"), bot("charlie"), bot("delta", { busy: true }), unread]);
      expect(order()).toEqual(["alpha", "bravo", "charlie", "delta", "echo"]);
      dragOnto("charlie", "alpha", "top");
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["charlie", "alpha", "bravo", "delta", "echo"] }]);
      dispatch.mockReset();
      flushSync(() => document.querySelector('[data-sidebar-bot-row="alpha"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true, cancelable: true })));
      expect(saved()).toEqual([{ type: "botsOrdered", botIds: ["bravo", "alpha", "charlie", "delta", "echo"] }]);
      expect(document.body.textContent).toContain("Alpha moved to position 2 of 5");
    });
  });
}
