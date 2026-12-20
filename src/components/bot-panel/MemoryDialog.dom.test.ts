// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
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
const detail = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Detail"]')!;
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
const type = (element: HTMLInputElement | HTMLTextAreaElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.team = false; fixture.request.mockReset(); close.mockReset();
  fixture.request.mockResolvedValue({ entries: [], loadedIds: [] });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("keeps a single Done button and shows the active scope's help beside the tabs", async () => {
  await mount();
  const done = document.querySelector<HTMLButtonElement>("footer button")!;
  const help = () => document.querySelector('header [role="tooltip"]')?.textContent;
  expect(help()).toBe(t("memoryPage.description"));
  expect(done.closest("footer")?.textContent).toBe(t("common.done"));
  await click(tab("All Bots"));
  expect(help()).toBe(t("teamMemory.description"));
  expect(document.querySelector("footer button")).toBe(done);
  expect(done.closest("footer")?.textContent).toBe(t("common.done"));
  await click(done);
  expect(close).toHaveBeenCalledOnce();
});

it("defaults to this Bot, loads shared notes on demand and protects dirty drafts in one dialog", async () => {
  await mount();
  expect(tab("This Bot").getAttribute("aria-selected")).toBe("true");
  expect(fixture.request).not.toHaveBeenCalled();
  const privateNotes = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Private notes"]')!;
  privateNotes.value = "Keep my private draft";
  await click(tab("All Bots"));
  const add = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.includes("Add an entry"))!;
  await click(add); await type(field("Name"), "Shared draft"); await type(detail(), "Keep this shared draft too");
  await click(tab("This Bot"));
  expect(document.querySelector('[role="alertdialog"]')).toBeTruthy();
  expect(tab("All Bots").getAttribute("aria-selected")).toBe("true");
  await click([...document.querySelectorAll("button")].find(node => node.textContent === "Keep editing")!);
  expect(field("Name").value).toBe("Shared draft"); expect(detail().value).toBe("Keep this shared draft too");
  await click(tab("This Bot"));
  await click([...document.querySelectorAll("button")].find(node => node.textContent === "Discard changes")!);
  expect(privateNotes.value).toBe("Keep my private draft");
  expect(privateNotes.closest("[hidden]")).toBeNull();
  await click(tab("All Bots"));
  expect(detail()).toBeNull();
  expect(document.querySelector("footer button")?.textContent).toBe(t("common.done"));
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
  expect(document.querySelector("footer")).toBeNull();
  const done = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === "Cancel")!;
  const exit = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;
  done.focus(); await press(done, "Tab"); expect(document.activeElement).toBe(exit);
  await press(exit, "Tab", true); expect(document.activeElement).toBe(done);
  await press(field("Name"), "Escape"); expect(close).not.toHaveBeenCalled();
  await press(tab("All Bots"), "Home"); expect(document.activeElement).toBe(tab("This Bot"));
  await press(tab("This Bot"), "End"); expect(document.activeElement).toBe(tab("All Bots"));
  await press(tab("All Bots"), "Escape"); expect(close).toHaveBeenCalledOnce();
});

it("saves shared edits by revision, with read-only sources and a visible length limit", async () => {
  const entry = { id: "e1", name: "CRM", detail: "Sales", kind: "term", status: "accepted", revision: "r1",
    aliases: [], source: { botName: "Scout", at: 1000 } };
  fixture.request.mockResolvedValue({ entries: [entry], loadedIds: ["e1"] });
  await mount();
  await click(tab("All Bots"));
  const panel = document.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
  await click(panel.querySelector('button[aria-label="View record details"]')!);
  expect(panel.textContent).toContain("Scout");
  await click([...panel.querySelectorAll("button")].find(button => button.textContent === "Edit")!);
  expect(detail().value).toBe("Sales");
  await type(field("Name"), "Customer records");
  await type(detail(), "A".repeat(601));
  const save = panel.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(save.disabled).toBe(true);
  expect(panel.querySelector('[role="alert"]')?.textContent).toContain("600");
  await type(detail(), "B".repeat(600));
  expect(fixture.request).toHaveBeenCalledTimes(1);
  await click(save);
  const [url, init] = fixture.request.mock.calls[1];
  expect([url, init.method]).toEqual(["/api/account-memory/e1", "PATCH"]);
  expect(JSON.parse(init.body)).toEqual({ name: "Customer records", detail: "B".repeat(600), expectedRevision: "r1" });
  expect(detail()).toBeNull();
});

it("retains the existing team boundary without offering account shared memory", async () => {
  fixture.team = true; await mount();
  expect(document.body.textContent).not.toContain(t("memoryReview.title"));
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  expect(document.querySelector('header [role="tooltip"]')).toBeNull();
  expect(document.querySelector('textarea[aria-label="Private notes"]')).not.toBeNull();
  expect(fixture.request).not.toHaveBeenCalled();
});

const reviewButton = (name: string) => [...document.querySelectorAll("button")].find(b => b.textContent === name)!;
const review = { skipped: 0, groups: [{
  path: "memory/assistants.md", hash: "revision", hidesWhenAllSelected: true,
  items: [{ line: 4, text: "Bot renamed", reason: "rename" }, { line: 7, text: "Bot list", reason: "configuration" }],
}] };

it("shows the originals and result, requires opting in to edits, and opens the applied changes without inference", async () => {
  const edit = { kind: "merge", lines: [1, 2], after: "One ledger", proof: "server-proof" };
  fixture.request.mockResolvedValueOnce({ groups: [{ path: "memory/ledger.md", hash: "source",
    items: [{ line: 1, text: "One ledger", others: ["共用一个台账"], edit, reason: "merge" }] }], skipped: 0 })
    .mockResolvedValueOnce({ changes: ["reviewed"], removed: 0, edited: 1, hidden: 0, remaining: 1 });
  await mount();
  await click(reviewButton(t("memoryReview.title")));
  expect(document.body.textContent).toContain("共用一个台账");
  expect(document.body.textContent).toContain(t("memoryReview.after"));
  const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(checkbox.checked).toBe(false);
  expect(reviewButton(t("memoryReview.confirm", { count: 0 })).disabled).toBe(true);
  await click(checkbox);
  await click(reviewButton(t("memoryReview.confirm", { count: 1 })));
  expect(JSON.parse(fixture.request.mock.calls[1][1].body)).toEqual([{ path: "memory/ledger.md", hash: "source", lines: [], edits: [edit] }]);
  expect(document.body.textContent).toContain(t("memoryReview.remaining", { count: 1 }));
  await click(reviewButton(t("memoryReview.details")));
  expect(document.body.textContent).toContain("共用一个台账");
  expect(document.querySelector('input[type="checkbox"]')).toBeNull();
  await click(reviewButton(t("memoryReview.back")));
  expect(fixture.request).toHaveBeenCalledTimes(2);
  await click(reviewButton(t("common.undo")));
  expect(reviewButton(t("memoryReview.details"))).toBeUndefined();
});

it("offers a read-only preview, applies just the checked lines and can undo", async () => {
  fixture.request.mockResolvedValueOnce(review).mockResolvedValueOnce({ changes: ["journal-id"], removed: 1, hidden: 0 });
  await mount();
  await click(reviewButton(t("memoryReview.title")));
  expect(document.body.textContent).toContain(t("memoryReview.hiddenOne", { topic: "assistants" }));
  await click(reviewButton(t("memoryReview.clear")));
  expect(reviewButton(t("memoryReview.apply", { count: 0 })).disabled).toBe(true);
  await click(reviewButton(t("memoryReview.select")));
  await click(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
  expect(document.body.textContent).toContain(t("memoryReview.keep"));
  expect(fixture.request).toHaveBeenCalledTimes(1);
  await click(reviewButton(t("memoryReview.apply", { count: 1 })));
  const [url, init] = fixture.request.mock.calls[1];
  expect(url).toBe("/api/bots/watch/memory/review/apply");
  expect(JSON.parse(init.body)).toEqual([{ path: "memory/assistants.md", hash: "revision", lines: [7] }]);
  await click(reviewButton(t("common.undo")));
  expect(fixture.request.mock.calls[2]).toEqual(["/api/bots/watch/memory/review/undo", { method: "POST", body: '["journal-id"]' }]);
  expect(reviewButton(t("common.undo"))).toBeUndefined();
});

it("returns from a failed scan or Escape without saving or closing the memory panel", async () => {
  fixture.request.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(review);
  await mount();
  await click(reviewButton(t("memoryReview.title")));
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(t("memoryReview.error"));
  await click(reviewButton(t("chat.retry")));
  await press(reviewButton(t("common.cancel")), "Escape");
  expect(tab("This Bot").getAttribute("aria-selected")).toBe("true");
  expect(close).not.toHaveBeenCalled();
  expect(fixture.request.mock.calls.map(([url]) => url)).toEqual(Array(2).fill("/api/bots/watch/memory/review"));
});
