// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { RoutineFailureActions } from "./RoutineFailureActions";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (value: object) => unknown) => select(state) }));
const task = { id: "watch", botId: "a", target: "bot", enabled: true, updatedAt: 3, runOn: "maus", prompt: "查看提交" };
const run = { ...task, id: "r", routineId: task.id, status: "failed", createdAt: 4, approvalTimeout: { waitedMs: 900000 } };
let state: object, host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  api.mockReset();
  state = { routines: [task], routineRuns: [run] };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = () => act(async () => root.render(createElement(RoutineFailureActions, { botId: "a", runId: "r" })));
const click = (label: string) => act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === label)!.click());

it("checks the original task separately and starts only after explicit confirmation", async () => {
  await render();
  expect(api).not.toHaveBeenCalled();
  api.mockResolvedValueOnce({ updatedAt: 3, authorized: false, fingerprint: "now" });
  await click("核对任务指令");
  expect(host.textContent).toContain("查看提交");
  await click("重新运行");
  expect(host.textContent).toContain("可能会重复执行");
  await click("取消");
  expect(api).toHaveBeenCalledTimes(1);
  await click("重新运行");
  await click("重新运行");
  expect(api).toHaveBeenCalledTimes(2);
  expect(api).toHaveBeenLastCalledWith("/api/routines/watch/run?retryOf=r&updatedAt=3", { method: "POST" });
  expect(host.querySelector('[role="status"]')).toBeTruthy();
});

it("does not submit again after an ambiguous failure", async () => {
  await render();
  api.mockRejectedValueOnce({ status: 409 });
  await click("重新运行");
  await click("重新运行");
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.querySelector("button")).toBeNull();
});

it("hides stale, superseded, partial and inaccessible actions", async () => {
  for (const patch of [{ enabled: false }, { updatedAt: 5 }, { prompt: "changed" }, { botId: "b" }, { runOn: "cloud" }, { appAction: {} }]) {
    state = { routines: [{ ...task, ...patch }], routineRuns: [run] };
    await render();
    expect(host.textContent).toBe("");
  }
  for (const runs of [[{ ...run, partial: true }], [run, { ...run, id: "new", createdAt: 5 }], [run, { ...run, id: "old", createdAt: 2, status: "running" }]]) {
    state = { routines: [task], routineRuns: runs };
    await render();
    expect(host.textContent).toBe("");
  }
});
