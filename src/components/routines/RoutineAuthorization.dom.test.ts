// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { RoutineAuthorization } from "./RoutineAuthorization";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api }));
let host: HTMLDivElement, root: Root;
const routine = { id: "monitor", updatedAt: 42, prompt: "Read public commits" } as Routine;
const current = { authorized: false, updatedAt: 42, fingerprint: "current" };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  api.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = () => act(async () => root.render(createElement(RoutineAuthorization, { routine, shownPrompt: "Earlier instructions" })));

it("shows the current instructions even inside an older run and confirms only the version reviewed", async () => {
  api.mockResolvedValueOnce(current).mockResolvedValueOnce({ ...current, authorized: true });
  await render();
  expect(host.textContent).toContain(routine.prompt);
  expect(api).toHaveBeenCalledTimes(1);
  await act(async () => host.querySelector("button")!.click());
  expect(api).toHaveBeenLastCalledWith("/api/routines/monitor/authorization", {
    method: "POST", body: JSON.stringify({ fingerprint: "current", updatedAt: 42 }),
  });
  expect(host.textContent).toContain("任务指令已确认");
  expect(host.querySelector("button")).toBeNull();
});

it.each([["取消", "cancel"], ["仅运行一次", "once"], ["总是允许", "always"]])("binds %s to this scheduled request", async (label, decision) => {
  api.mockResolvedValueOnce(current).mockResolvedValueOnce({ expired: false });
  const pending: Routine = { ...routine, name: "每日签到", schedule: { type: "daily", time: "09:30", weekdays: [0,1,2,3,4,5,6] },
    authorizationRequest: { id: "pending", at: 100, trigger: "schedule", updatedAt: 42, fingerprint: "current" } };
  await act(async () => root.render(createElement(RoutineAuthorization, { routine: pending, shownPrompt: "" })));
  expect(host.textContent).toContain("每日签到");
  expect(host.textContent).toContain("09:30");
  expect(host.textContent).toContain(routine.prompt);
  const buttons = [...host.querySelectorAll("button")];
  expect(buttons.map(b => b.textContent)).toEqual(["取消", "仅运行一次", "总是允许"]);
  await act(async () => buttons.find(b => b.textContent === label)!.click());
  expect(api).toHaveBeenLastCalledWith("/api/routines/monitor/authorization", {
    method: "POST", body: JSON.stringify({ fingerprint: "current", updatedAt: 42, requestId: "pending", decision }),
  });
  expect(host.querySelector("button")).toBeNull();
});

it("cannot confirm stale details or show success on conflicts", async () => {
  api.mockResolvedValueOnce(current).mockRejectedValueOnce({ status: 409 });
  await render();
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.querySelector("button")).toBeNull();
});

it("does not offer authorization when the visible task is outdated", async () => {
  api.mockResolvedValueOnce({ ...current, updatedAt: 43 });
  await render();
  expect(host.querySelector("button")).toBeNull();
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
});
