// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Message } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { ApprovalCard } from "./ApprovalCard";

const session = vi.hoisted(() => ({ admin: true }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => session.admin }));
const memory: Message = { id: "memory", role: "bot", kind: "options", at: Date.UTC(2026, 11, 9), card: { title: "Remember", subtitle: "Decision: Project reports — Conclusion first.", options: [], answered: "allow", dismissed: true, autoApplied: true,
  requestId: "memory-write", tool: "propose_team_memory", teamMemoryRequest: { section: "", entryId: "entry", kind: "decision", revision: "v1" } } };
const webhook: Message = { id: "webhook", role: "bot", kind: "options", at: 1, card: { title: "Webhook changed", subtitle: "Update Orders; add order.paid.", options: [], answered: "allow", dismissed: true, autoApplied: true,
  requestId: "webhook-update", tool: "manage_trigger", webhookRequest: { version: 1, requestId: "webhook-update", botId: "bot", threadId: "chat", createdAt: 1, resultId: "hook",
    operation: { action: "update", webhookId: "hook", changes: { eventTypes: ["order.created", "order.paid"] } },
    undo: { name: "Orders", appliedUpdatedAt: 2, before: { name: "Orders", instructions: "Fixture only", runOn: "maus", enabled: true, eventTypes: ["order.created"] } },
  } } };
let root: Root, host: HTMLDivElement;
const requests = vi.fn<typeof fetch>();
const render = (message: Message) => flushSync(() => root.render(createElement(ApprovalCard, { message, threadId: "chat", bot: { name: "Luna" } })));
const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.trim() === name)!;
const click = (element: HTMLElement) => flushSync(() => element.click());
beforeEach(() => { setLocale("en");session.admin = true;requests.mockReset().mockResolvedValue(Response.json({ ok: true }));vi.stubGlobal("fetch", requests);host = document.body.appendChild(document.createElement("div"));root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount());host.remove();vi.unstubAllGlobals();setLocale("en"); });

it("shows saved memory content and scope, and returns focus after details close", () => {
  render(memory);expect(host.textContent).toContain("Project reports");expect(host.textContent).toContain("Conclusion first.");expect(host.textContent).toContain("All Bots in this account can use this");
  const details = button("Details");click(details);
  const region = host.querySelector<HTMLElement>("[role=region]")!;
  expect(region.textContent).toContain("Luna · this chat");expect(region.textContent).not.toContain("Before");expect(region.querySelector("pre")?.textContent).toBe(memory.card!.subtitle);
  region.focus();flushSync(() => region.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector("[role=region]")).toBeNull();expect(document.activeElement).toBe(details);
});

it("keeps memory Undo behind its original role and revision boundary", () => {
  session.admin = false;render(memory);expect(button("Undo")).toBeUndefined();
  session.admin = true;render(memory);expect(button("Undo")).toBeDefined();
  render({ ...memory, card: { ...memory.card!, teamMemoryRequest: { ...memory.card!.teamMemoryRequest!, revision: undefined } } });expect(button("Undo")).toBeUndefined();
});

it("uses the saved webhook snapshot and highlights only the added event", () => {
  render(webhook);expect(host.textContent).toContain("External trigger updated");expect(host.textContent).toContain("Events received: added order.paid");
  click(button("Details"));const field = host.querySelector('[data-receipt-field="eventTypes"]')!;
  expect(field.textContent).toContain("Beforeorder.created");expect(field.textContent).toContain("Afterorder.createdorder.paid");expect(field.querySelector("mark")?.textContent).toBe("order.paid");
  expect(host.querySelector("pre")?.textContent).toBe(webhook.card!.subtitle);
});

it("sends only the original undo request, disables a pending click and keeps rejection inside its card", async () => {
  let finish!: (response: Response) => void;requests.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(webhook);click(button("Undo"));expect(button("Undoing…").disabled).toBe(true);click(button("Undoing…"));expect(requests).toHaveBeenCalledOnce();
  expect(requests.mock.calls[0][0]).toBe("/api/threads/chat/undo");expect(JSON.parse(String(requests.mock.calls[0][1]!.body))).toEqual({ requestId: "webhook-update" });
  finish(Response.json({ error: "Changed", code: "changed-since" }, { status: 409 }));
  await vi.waitFor(() => expect(host.querySelector("[role=alert]")?.textContent).toBe("Changed since, so it can't be undone here."));
  expect(host.querySelector("[data-change-receipt]")!.contains(host.querySelector("[role=alert]"))).toBe(true);expect(button("Undo").disabled).toBe(false);
});

it("preserves missing history, all-event changes and non-undoable run receipts", () => {
  const missing = structuredClone(webhook);delete missing.card!.webhookRequest!.undo!.before;
  render(missing);expect(button("Undo")).toBeUndefined();click(button("Details"));expect(host.querySelector("[role=region]")?.textContent).toContain("Previous value not recorded");
  const all = structuredClone(webhook);all.card!.webhookRequest!.operation = { action: "update", webhookId: "hook", changes: { eventTypes: [] } };
  render(all);expect(host.querySelector('[data-receipt-field="eventTypes"]')?.textContent).toContain("All events");
  const narrowed = structuredClone(webhook);narrowed.card!.webhookRequest!.undo!.before!.eventTypes = [];
  render(narrowed);expect(host.textContent).toContain("Updated: Events received");expect(host.querySelector('[data-receipt-field="eventTypes"] mark')).toBeNull();
  all.card!.webhookRequest!.operation = { action: "run_now", webhookId: "hook" };render(all);expect(host.textContent).toContain("Run request submitted");expect(button("Undo")).toBeUndefined();
});

it("keeps Chinese undone history readable and pending approvals on their original route", () => {
  setLocale("zh");render({ ...memory, card: { ...memory.card!, undone: true } });expect(host.querySelector("h3")?.textContent).toBe("已撤销本次共享记忆写入");expect(button("撤销")).toBeUndefined();click(button("详情"));expect(host.querySelector("pre")?.textContent).toBe(memory.card!.subtitle);
  render({ ...memory, card: { ...memory.card!, autoApplied: false, answered: undefined, dismissed: false, options: ["Remember", "Skip"] } });expect(host.querySelector("[data-change-receipt]")).toBeNull();
});
