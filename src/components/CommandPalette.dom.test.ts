// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppState, Bot } from "@/state/store";
import type { SearchHit } from "@/lib/search-hit";

const fixture = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn(), search: vi.fn(), land: vi.fn() }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: (...args: unknown[]) => fixture.search(...args),
}));
vi.mock("@/lib/default-bot", async (original) => ({ ...await original<typeof import("@/lib/default-bot")>(), useViewerEmail: () => null }));
vi.mock("@/lib/focus-message", () => ({ landOnSearchHit: (...args: unknown[]) => fixture.land(...args) }));

import { initialState } from "@/state/store";
import { SIMPLE_SIDEBAR_SECTION_ORDER_KEY } from "@/lib/sidebar-preferences";
import { CommandPalette, openCommandPalette } from "./CommandPalette";

const bot = (id: string, section = "", extra: Partial<Bot> = {}): Bot => ({
  id, name: id, section, threadId: `${id}-thread`, title: `${id} role`, description: "", color: "blue",
  notifications: false, unread: false, busy: false, messages: [], modelSelection: { instanceId: "pi", model: "fake" }, ...extra,
});
let host: HTMLDivElement, root: Root, opener: HTMLButtonElement;
beforeEach(() => {
  vi.useFakeTimers();
  fixture.dispatch.mockReset(); fixture.search.mockReset().mockResolvedValue({ hits: [] }); fixture.land.mockReset().mockResolvedValue(undefined);
  fixture.state = { ...initialState, bots: [bot("main", "", { chiefOfStaff: true }), bot("advisor", "Advice"), bot("developer", "Development"), bot("archived", "", { hidden: true })], sections: ["Advice", "Development"], groups: [{ id: "room", threadId: "room-thread", name: "Design review", memberIds: [], defaultResponder: { kind: "everyone" }, bulletin: "", unread: false, createdAt: 1, messages: [] }] };
  localStorage.clear();
  localStorage.setItem(SIMPLE_SIDEBAR_SECTION_ORDER_KEY, JSON.stringify(["section:Development", "section:Advice"]));
  host = document.createElement("div"); opener = document.createElement("button");
  document.body.append(opener, host); root = createRoot(host);
  flushSync(() => root.render(createElement(CommandPalette)));
  opener.focus(); flushSync(() => openCommandPalette());
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); opener.remove(); document.body.removeAttribute("tabindex"); localStorage.clear(); vi.useRealTimers(); });

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const input = () => dialog().querySelector<HTMLInputElement>("input")!;
const rows = () => [...dialog().querySelectorAll<HTMLElement>("[data-palette-bot]")].map(row => row.dataset.paletteBot);
const choose = (kind: string) => flushSync(() => dialog().querySelector<HTMLButtonElement>(`[data-palette-filter="${kind}"]`)!.click());
function type(value: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function press(key: string, init: KeyboardEventInit = {}) {
  flushSync(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })));
}
async function settle() { await vi.advanceTimersByTimeAsync(200); flushSync(() => {}); }

it("uses the compact sidebar type scale and avatar size in search results", () => {
  const row = dialog().querySelector<HTMLElement>('[data-palette-bot="main"]')!;
  const label = [...row.querySelectorAll("span")].find(span => span.textContent === "main")!;
  expect(input().classList.contains("text-[16px]")).toBe(true);
  expect(label.className.split(" ")).toEqual(expect.arrayContaining(["text-[14px]", "font-medium"]));
  expect(label.nextElementSibling?.classList.contains("text-[13px]")).toBe(true);
  expect(row.querySelector<HTMLElement>(".ono-avatar")?.style.getPropertyValue("--ono-size")).toBe("42px");
});

it("opens the Bot directory in saved section order without changing Bot order during work", () => {
  expect(rows()).toEqual(["main", "developer", "advisor"]);
  expect(dialog().querySelector('[data-palette-filter="bot"]')?.getAttribute("aria-pressed")).toBe("true");
  fixture.state = { ...fixture.state, bots: fixture.state.bots.map(value => ({ ...value, busy: true, unread: true })) };
  flushSync(() => root.render(createElement(CommandPalette)));
  expect(rows()).toEqual(["main", "developer", "advisor"]);
  expect(fixture.search).not.toHaveBeenCalled();
});

it("searches all existing categories when typing and keeps an explicit category selection", async () => {
  type("Design"); await settle();
  expect(dialog().querySelector('[data-palette-filter="all"]')?.getAttribute("aria-pressed")).toBe("true");
  expect(dialog().textContent).toContain("Design review");
  choose("bot"); expect(dialog().textContent).not.toContain("Design review");
  type("developer"); expect(rows()).toEqual(["developer"]);
  choose("room"); type("Design"); press("Enter");
  expect(fixture.dispatch).toHaveBeenCalledWith({ type: "select", id: "room" });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("returns focus after Escape and traps Tab within the modal", () => {
  expect(document.activeElement).toBe(input());
  press("Tab", { shiftKey: true });
  expect(document.activeElement).toBe(dialog().querySelector('[data-palette-filter="message"]'));
  press("Tab"); expect(document.activeElement).toBe(input());
  press("Escape"); expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(document.activeElement).toBe(opener);
});

it("keeps failure visible instead of presenting it as an empty search", async () => {
  fixture.search.mockRejectedValue(new Error("fixture offline"));
  type("records"); await settle();
  expect(dialog().querySelector('[role="alert"]')?.textContent).toContain("fixture offline");
  expect(dialog().textContent).not.toContain('No matches for');
});

it("keeps cancellation focus after the browser applies backdrop mouse-down focus", async () => {
  document.body.tabIndex = -1;
  const backdrop = dialog().parentElement!;
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  flushSync(() => backdrop.dispatchEvent(event));
  if (!event.defaultPrevented) document.body.focus();
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("ignores an older search and opens the selected current message through the original landing flow", async () => {
  let oldResult!: (result: { hits: SearchHit[] }) => void;
  fixture.search.mockImplementationOnce(() => new Promise(resolve => { oldResult = resolve; }));
  type("old"); await settle();
  const current: SearchHit = { botId: "main", threadId: "main-thread", messageId: "current-message", name: "Current result", snippet: "current text", matchStart: 0, matchLength: 7, at: 1, role: "assistant", kind: "message", onActivePath: true };
  fixture.search.mockResolvedValueOnce({ hits: [current] });
  type("current"); await settle();
  oldResult({ hits: [{ ...current, messageId: "old-message", name: "Old result" }] }); await settle();
  expect(dialog().textContent).toContain("Current result"); expect(dialog().textContent).not.toContain("Old result");
  await act(async () => { press("Enter"); });
  expect(fixture.land).toHaveBeenCalledWith(current, expect.anything(), fixture.dispatch, expect.any(Boolean));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
