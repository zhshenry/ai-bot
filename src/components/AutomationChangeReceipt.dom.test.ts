// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { ApprovalCard } from "./ApprovalCard";

let root: Root, host: HTMLDivElement;
const requests = vi.fn<typeof fetch>();
const message: Message = { id: "change", role: "bot", kind: "options", at: 1, card: {
  title: "Update automation", subtitle: "Action: Update routine\nName: Morning check\nTime: 10:30", options: [], answered: "allow", autoApplied: true, dismissed: true, requestId: "change-1", tool: "manage_routine",
  routineRequest: { version: 1, requestId: "change-1", threadId: "main", botId: "bot-1", createdAt: 1,
    operation: { action: "update", routineId: "routine-1", expectedUpdatedAt: 1, changes: { name: "Morning check" } },
    undo: { name: "Morning check", appliedUpdatedAt: 2, before: { name: "Old check", instructions: "Read the fixture.", schedule: { type: "daily", time: "10:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, runOn: "maus", durationMinutes: 30, enabled: true } },
  },
} };
const render = (value = message) => flushSync(() => root.render(createElement(ApprovalCard, { message: value, threadId: "main", bot: { name: "WB打卡鸡" } })));
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(one => one.textContent?.trim() === text)!;
const click = (element: HTMLElement) => flushSync(() => element.click());
beforeEach(() => {
  setLocale("en");requests.mockReset().mockResolvedValue(Response.json({ ok: true }));vi.stubGlobal("fetch", requests);
  host = document.body.appendChild(document.createElement("div"));root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount());host.remove();vi.unstubAllGlobals();setLocale("en"); });

it("opens the original change details and returns focus when Escape closes them", () => {
  render();const details = button("Details");click(details);
  const region = host.querySelector<HTMLPreElement>("pre")!;
  expect(region.textContent).toBe(message.card!.subtitle);expect(details.getAttribute("aria-controls")).toBe(region.id);
  region.focus();flushSync(() => region.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector("pre")).toBeNull();expect(document.activeElement).toBe(details);expect(details.getAttribute("aria-expanded")).toBe("false");
});

it("keeps Undo tied to the original request, blocks a pending click and reports failure in the card", async () => {
  let finish!: (response: Response) => void;
  requests.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render();click(button("Undo"));
  expect(button("Undoing…").disabled).toBe(true);click(button("Undoing…"));expect(requests).toHaveBeenCalledOnce();
  const [path, init] = requests.mock.calls[0];expect(path).toBe("/api/threads/main/undo");expect(JSON.parse(String(init!.body))).toEqual({ requestId: "change-1" });
  finish(Response.json({ error: "changed", code: "changed-since" }, { status: 409 }));
  await vi.waitFor(() => expect(host.querySelector("[role=alert]")?.textContent).toBe("Changed since, so it can't be undone here."));
  expect(host.querySelector("[data-automation-change]")!.contains(host.querySelector("[role=alert]"))).toBe(true);expect(button("Undo").disabled).toBe(false);
});

it("shows a Chinese applied result and keeps details after the original change is undone", () => {
  setLocale("zh");render();expect(host.querySelector("h3")?.textContent).toBe("已更新例行任务");
  render({ ...message, card: { ...message.card!, undone: true } });
  expect(host.querySelector("h3")?.textContent).toBe("已撤销");expect(button("撤销")).toBeUndefined();click(button("详情"));expect(host.querySelector("pre")?.textContent).toBe(message.card!.subtitle);
});
