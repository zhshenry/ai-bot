// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ team: false, request: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: fixture.request, useStore: () => ({ state: { ...original.initialState, config: fixture.team ? { team: { id: "team" } } : {} }, dispatch: vi.fn() }) };
});
vi.mock("../Avatar", () => ({ BotAvatar: () => null }));
vi.mock("./pages", () => ({ MemoryPage: () => createElement("textarea", { "aria-label": "Private notes", defaultValue: "Private draft" }) }));
const { MemoryDialog } = await import("./MemoryDialog");
const bot = { id: "watch", name: "Watch" } as Bot;
let host: HTMLDivElement, root: Root;
const close = vi.fn();
const mount = () => act(async () => root.render(createElement(MemoryDialog, { bot, derived: {} as never, onClose: close })));
const tab = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]'), ...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((node) => node.textContent === name)!;
const click = (element: HTMLElement) => act(async () => element.click());
const press = (element: HTMLElement, key: string, shiftKey = false) => act(async () => { element.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true })); });
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
const type = (element: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.team = false; fixture.request.mockReset(); close.mockReset();
  fixture.request.mockResolvedValue({ entries: [], loadedIds: [] });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("defaults to this Bot, loads shared notes on demand and keeps both drafts in one dialog", async () => {
  await mount();
  expect(tab("This Bot").getAttribute("aria-selected")).toBe("true");
  expect(fixture.request).not.toHaveBeenCalled();
  const privateNotes = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Private notes"]')!;
  privateNotes.value = "Keep my private draft";
  await click(tab("All Bots"));
  const add = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.includes("Add an entry"))!;
  await click(add); await type(field("Name"), "Shared draft"); await type(field("Detail"), "Keep this shared draft too");
  await click(tab("This Bot"));
  expect(privateNotes.value).toBe("Keep my private draft");
  expect(privateNotes.closest("[hidden]")).toBeNull();
  await click(tab("All Bots"));
  expect(field("Name").value).toBe("Shared draft"); expect(field("Detail").value).toBe("Keep this shared draft too");
  expect(fixture.request.mock.calls.map(([path]) => path)).toEqual(["/api/account-memory"]);
  expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1);
});

it("supports tab keys, input methods and closing the native kind picker first", async () => {
  await mount(); tab("This Bot").focus();
  await press(tab("This Bot"), "ArrowRight");
  expect(document.activeElement).toBe(tab("All Bots")); expect(tab("All Bots").getAttribute("aria-selected")).toBe("true");
  const add = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.includes("Add an entry"))!;
  await click(add);
  const picker = document.querySelector<HTMLSelectElement>("select")!;
  const nativeOpen = vi.spyOn(picker, "matches").mockImplementation((selector) => selector === ":open");
  await press(picker.options[0], "Escape"); expect(close).not.toHaveBeenCalled(); nativeOpen.mockRestore();
  for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
    await act(async () => { field("Name").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...ime })); });
    expect(close).not.toHaveBeenCalled();
  }
  const done = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === "Done")!;
  const exit = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
  done.focus(); await press(done, "Tab"); expect(document.activeElement).toBe(exit);
  await press(exit, "Tab", true); expect(document.activeElement).toBe(done);
  await press(tab("All Bots"), "Home"); expect(document.activeElement).toBe(tab("This Bot"));
  await press(tab("This Bot"), "End"); expect(document.activeElement).toBe(tab("All Bots"));
  await press(tab("All Bots"), "Escape"); expect(close).toHaveBeenCalledOnce();
});

it("retains the existing team boundary without offering account shared memory", async () => {
  fixture.team = true; await mount();
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  expect(document.querySelector('textarea[aria-label="Private notes"]')).not.toBeNull();
  expect(fixture.request).not.toHaveBeenCalled();
});
