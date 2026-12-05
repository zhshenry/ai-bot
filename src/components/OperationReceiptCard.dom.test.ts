// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { profileReceipt } from "@/testing/operation-receipts";
import type { Message } from "@/state/store";
import { OperationReceiptCard } from "./OperationReceiptCard";

let root: Root, host: HTMLDivElement;
const requests = vi.fn<typeof fetch>();
beforeEach(() => {
  setLocale("en");
  requests.mockReset().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal("fetch", requests);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (messages: Message[]) => flushSync(() => root.render(createElement(OperationReceiptCard, { messages, threadId: "main", name: "母鸡BOT" })));
const entry = (id: string) => host.querySelector<HTMLElement>(`[data-receipt-entry="${id}"]`)!;
const button = (element: Element, text: string) => [...element.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.includes(text))!;
const click = (element: HTMLElement) => flushSync(() => element.click());

it("keeps independent Undo requests and updates the partial result after the second operation is undone", async () => {
  const rename = profileReceipt("rename"), role = profileReceipt("role", { soul: "我是CODEX监管员，负责查看 Codex 状态。" });
  render([rename, role]);
  expect(host.textContent).toContain("Updated 2 profile fields");
  expect(host.querySelectorAll("[data-receipt-target]")).toHaveLength(1);
  requests.mockResolvedValueOnce(Response.json({ error: "changed", code: "changed-since" }, { status: 409 }));
  click(button(entry("rename"), "Undo"));
  await vi.waitFor(() => expect(entry("rename").querySelector("[role=alert]")).not.toBeNull());
  expect(entry("role").querySelector("[role=alert]")).toBeNull();
  click(button(entry("role"), "Undo"));
  await vi.waitFor(() => expect(entry("role").dataset.undone).toBe("true"));
  expect(host.textContent).toContain("Updated 1 profile field");
  expect(host.textContent).toContain("1 operation undone");
  expect(requests.mock.calls.map(([path, init]) => ({ path, body: JSON.parse(String(init!.body)) }))).toEqual([
    { path: "/api/threads/main/undo", body: { requestId: "rename" } }, { path: "/api/threads/main/undo", body: { requestId: "role" } },
  ]);
});

it("treats several fields in one operation as one undo and blocks duplicate clicks", async () => {
  let finish!: (response: Response) => void;
  requests.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  render([profileReceipt("both", { name: "New", soul: "New role" })]);
  const undo = button(host, "Undo");
  flushSync(() => { undo.click(); undo.click(); });
  expect(undo.disabled).toBe(true);
  expect(undo.textContent).toContain("Undoing");
  expect(requests).toHaveBeenCalledOnce();
  finish(Response.json({ ok: true }));
  await vi.waitFor(() => expect(host.textContent).toContain("Changes undone"));
  expect(host.querySelectorAll("[data-receipt-entry]")).toHaveLength(1);
});

it("expands the original before and after values and returns focus without losing the receipt", () => {
  render([profileReceipt("role", { soul: "我是CODEX监管员，负责查看 Codex 状态。" })]);
  const details = button(host, "Details");
  click(details);
  const region = entry("role").querySelector<HTMLElement>("[role=region]")!;
  expect(region.textContent).toContain("我是咕咕，负责查看 Codex 状态。");
  expect(region.textContent).toContain("我是CODEX监管员，负责查看 Codex 状态。");
  expect([...region.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["咕咕", "CODEX监管员"]);
  region.focus();
  flushSync(() => region.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector("[role=region]")).toBeNull();
  expect(document.activeElement).toBe(details);
  expect(entry("role")).not.toBeNull();
  expect(requests).not.toHaveBeenCalled();
});

it("does not invent a missing prior value or offer undo without its recorded basis", () => {
  const message = profileReceipt("old", { soul: "Recorded new value" });
  message.card!.profileRequest!.before = {};
  delete message.card!.profileRequest!.undo;
  render([message]);
  expect(button(host, "Undo")).toBeUndefined();
  click(button(host, "Details"));
  expect(host.textContent).toContain("Previous value not recorded");
  expect(host.textContent).toContain("Recorded new value");
});
