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
const render = (messages: Message[], name = "母鸡BOT") => flushSync(() => root.render(createElement(OperationReceiptCard, { messages, threadId: "main", name })));
const entry = (id: string) => host.querySelector<HTMLElement>(`[data-receipt-entry="${id}"]`)!;
const button = (element: Element, text: string) => [...element.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.includes(text))!;
const click = (element: HTMLElement) => flushSync(() => element.click());

it.each([
  { locale: "en" as const, status: "Role instructions updated", size: 1 },
  { locale: "en" as const, status: "Role instructions updated", size: 80 },
  { locale: "zh" as const, status: "角色设定已更新", size: 1 },
  { locale: "zh" as const, status: "角色设定已更新", size: 80 },
])("names a $locale role-only update ($size) and keeps the original values in Details", ({ locale, status, size }) => {
  setLocale(locale);
  const before = "ORIGINAL_ROLE ".repeat(size), after = "UPDATED_ROLE ".repeat(size);
  const message = profileReceipt("role", { soul: after });
  message.card!.profileRequest!.before.soul = before;
  render([message]);
  expect(entry("role").textContent).toContain(status);
  expect(entry("role").textContent).not.toContain(before.trim());
  expect(entry("role").textContent).not.toContain(after.trim());
  click(button(entry("role"), locale === "zh" ? "详情" : "Details"));
  const details = entry("role").querySelector("[role=region]")!;
  expect(details.textContent).toContain(before);
  expect(details.textContent).toContain(after);
});

it("keeps a changed job in details without repeating it in the profile identity", () => {
  const message = profileReceipt("role", { soul: "Updated role", title: "New job" });
  message.card!.profileRequest!.before.title = "Codex 任务看守";
  message.card!.profileRequest!.botId = "target";
  render([message]);
  expect(host.querySelector("[data-receipt-target]")?.textContent).toBe("咕咕");
  click(button(entry("role"), "Details"));
  const details = entry("role").querySelector("[role=region]")!;
  expect(details.textContent).toContain("Codex 任务看守");
  expect(details.textContent).toContain("New job");
  expect(message.card!.profileRequest!.before.title).toBe("Codex 任务看守");
});

it("still introduces a created Bot with its saved job", () => {
  const message = profileReceipt("created");
  message.card!.profileRequest = undefined;
  message.card!.tool = "create_bot";
  message.card!.teamSetupRequest = { version: 1, requestId: "created", botId: "actor", threadId: "main", reason: "asked", createdAt: 1, requesterRevision: "r", newTeams: [],
    operations: [{ action: "create", botId: "new", fields: { name: "New Bot", title: "Researcher" } }],
    result: { state: "applied", newTeams: [], bots: [{ id: "new", name: "New Bot", action: "created" }] } };
  render([message]);
  expect(host.querySelector("[data-receipt-target]")?.textContent).toBe("New BotResearcher");
  expect(host.querySelector("[data-receipt-executor]")).not.toBeNull();
});

it("omits the duplicate executor row and divider for self-updates while preserving details and undo", async () => {
  const role = profileReceipt("role", { soul: "Updated role" });
  role.card!.profileRequest!.botId = "target";
  render([role]);
  expect(host.querySelector("[data-receipt-executor]")).toBeNull();
  expect(host.querySelector("[data-operation-receipt]")!.lastElementChild).toBe(entry("role").parentElement);
  click(button(entry("role"), "Details"));
  expect(entry("role").querySelector("[role=region]")?.textContent).toContain("Updated role");
  click(button(entry("role"), "Undo"));
  await vi.waitFor(() => expect(entry("role").dataset.undone).toBe("true"));
  expect(requests).toHaveBeenCalledOnce();
  expect(host.querySelector("[data-receipt-executor]")).toBeNull();
});

it("keeps the executor when a different Bot with the same display name changes the profile", () => {
  render([profileReceipt("rename")], "CODEX监管员");
  expect(host.querySelector("[data-receipt-target]")?.textContent).toContain("CODEX监管员");
  expect(host.querySelector("[data-receipt-executor]")?.textContent).toContain("CODEX监管员");
});

it("omits the shared executor footer for grouped self-updates", () => {
  const receipts = [profileReceipt("first", { soul: "First role" }), profileReceipt("second", { soul: "Second role" })];
  for (const receipt of receipts) receipt.card!.profileRequest!.botId = "target";
  render(receipts);
  expect(host.querySelectorAll("[data-receipt-entry]")).toHaveLength(2);
  expect(host.querySelector("[data-receipt-executor]")).toBeNull();
  expect(button(entry("first"), "Undo")).toBeDefined();
  expect(button(entry("second"), "Undo")).toBeDefined();
});

it("keeps each entry independent while details collapse and reopen", async () => {
  render([profileReceipt("rename"), profileReceipt("role", { soul: "New role" })]);
  const trigger = button(entry("rename"), "Details");
  click(trigger);
  const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
  const region = entry("rename").querySelector("[role=region]");
  const motion = Promise.withResolvers<Animation>();
  vi.spyOn(panel, "getAnimations").mockReturnValue([{ finished: motion.promise } as Animation]);
  click(trigger);
  expect(panel.inert).toBe(true);
  expect(entry("rename").querySelector("[role=region]")).toBe(region);
  click(button(entry("role"), "Details"));
  click(trigger);
  motion.resolve({} as Animation);
  await Promise.allSettled([motion.promise]);
  expect(panel.inert).toBe(false);
  expect(entry("rename").querySelector("[role=region]")).toBe(region);
  click(trigger);
  await vi.waitFor(() => expect(entry("rename").querySelector("[role=region]")).toBeNull());
  expect(entry("role").querySelector("[role=region]")?.textContent).toContain("New role");
});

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
