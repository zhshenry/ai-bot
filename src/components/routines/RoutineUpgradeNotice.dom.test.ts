// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { RoutineUpgradeNotice, useRoutineUpgrade } from "./RoutineUpgradeNotice";
import { RoutineUpgradeList } from "../automations/RoutineUpgradeList";

const api = vi.hoisted(() => vi.fn());
const dispatch = vi.hoisted(() => vi.fn());
const closeInbox = vi.hoisted(() => vi.fn());
const task = { id: "watch", name: "Watch", botId: "b", updatedAt: 42, prompt: "Read public commits", schedule: { type: "daily", time: "10:00", weekdays: [1] } };
vi.mock("@/state/api", () => ({ api }));
vi.mock("@/state/inbox", () => ({ closeInbox }));
vi.mock("../Avatar", () => ({ BotAvatar: () => null }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => dispatch, useStoreSelector: (select: (state: unknown) => unknown) =>
  select({ routines: [task], bots: [{ id: "b", name: "Monitor" }] }) }));

function Review() { return createElement(RoutineUpgradeList, useRoutineUpgrade()); }

function Panel() {
  const upgrade = useRoutineUpgrade();
  return upgrade.visible ? createElement(RoutineUpgradeNotice, upgrade) : null;
}
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); vi.clearAllMocks(); });
it("links the compact inbox reminder to Automations, confirms the exact task there and dismisses only the receipt", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  let confirmed = false;
  api.mockImplementation(async (path, init) => {
    if (path === "/api/routines/upgrade") return { tasks: [{ ...task, files: ["repo-state.json"], approval: !confirmed, progress: false }] };
    expect(path).toBe("/api/routines/watch/authorization");
    if (init) {
      expect(JSON.parse(init.body)).toEqual({ fingerprint: "proof", updatedAt: 42 });
      confirmed = true;
    }
    return { fingerprint: "proof", authorized: confirmed, updatedAt: 42 };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(Panel)));
    expect(host.textContent).toContain("1 个例行任务需要你确认");
    expect(host.querySelectorAll("button")).toHaveLength(1);
    await act(async () => host.querySelector("button")!.click());
    expect(closeInbox).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({ type: "showRoutines", section: "upgrade", view: "list" });
    expect(host.textContent).not.toContain(task.prompt);
    expect(api).toHaveBeenCalledOnce();
    await act(async () => root.render(createElement(Review)));
    expect(host.textContent).toContain(task.prompt);
    expect(host.textContent).toContain("repo-state.json");
    expect(host.textContent).toContain("Monitor");
    expect(confirmed).toBe(false);
    expect(host.textContent).toContain("旧版记录");
    expect(host.textContent).not.toContain("暂停");
    await act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent === "稍后处理")!.click());
    expect(dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "list" });
    expect(confirmed).toBe(false);
    await act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent === "确认使用这条指令")!.click());
    expect(host.textContent).toContain("暂无需要处理的例行任务");
    expect(confirmed).toBe(true);
    await act(async () => root.render(createElement(Panel)));
    expect(host.textContent).toContain("已升级 1 个定时任务");
    await act(async () => host.querySelector<HTMLButtonElement>("button[aria-label]")!.click());
    expect(host.textContent).toBe("");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it.each(["import", "initialize"])("shows only pending items and keeps %s separate from instruction approval", async choice => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  let progress = true;
  const writes: string[] = [];
  api.mockImplementation(async (path, init) => {
    if (init?.method === "POST") writes.push(path);
    if (path === "/api/routines/upgrade") return { tasks: [
      { ...task, approval: true, progress, files: ["repo-state.json"] },
      { ...task, id: "finished", name: "Already done", approval: false, progress: false, files: [] },
    ] };
    if (path === "/api/routines/watch/authorization") return { authorized: false, fingerprint: "proof", updatedAt: 42 };
    expect(path).toBe("/api/routines/watch/state?upgrade=42");
    expect(JSON.parse(init.body)).toEqual({ action: "import", revision: null, state: choice === "import" ? '{"cursor":7}' : "{}", alerts: "" });
    progress = false;
    return { checkpoint: {} };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(Review)));
    expect(host.textContent).not.toContain("Already done");
    expect(host.textContent).not.toContain("确认使用这条指令");
    expect(host.textContent).toContain("还需要单独确认");
    expect(host.textContent).toContain("可能漏掉");
    const action = choice === "import" ? "沿用上次进度" : "从下次巡检开始记录";
    await act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent?.includes(action))!.click());
    if (choice === "import") {
      const input = host.querySelector("input")!;
      Object.defineProperty(input, "files", { value: [new File(['{"cursor":7}'], "repo-state.json")] });
      await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    }
    expect(writes).toEqual([]);
    const label = choice === "import" ? "确认导入" : "确认从下次开始";
    await act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent?.includes(label))!.click());
    expect(writes).toEqual(["/api/routines/watch/state?upgrade=42"]);
    expect(host.textContent).toContain("确认使用这条指令");
    expect(host.querySelector("input")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("does not mistake an unavailable list for completion or accept a stale task after retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  api.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ tasks: [
    { ...task, updatedAt: 41, approval: true, progress: true, files: ["repo-state.json"] },
  ] });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(Review)));
    expect(host.textContent).toContain("未能加载");
    expect(host.textContent).not.toContain("暂无需要处理");
    await act(async () => host.querySelector("button")!.click());
    expect(host.textContent).toContain("刷新任务详情");
    expect(host.querySelector("li input, li button")).toBeNull();
    expect(api).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("reviews the effective draft locally and confirms only the displayed revision", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  const writes: unknown[] = [];
  api.mockImplementation(async (path, init) => {
    if (path === "/api/routines/upgrade") return { tasks: [{ ...task, files: [], approval: true, progress: false }] };
    if (init) { writes.push([init.method, JSON.parse(init.body)]); throw { status: 409 }; }
    return { fingerprint: "proof", updatedAt: 42, effective: "Managed instructions", authorized: false };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const click = (label: string) => act(async () => Array.from(host.querySelectorAll("button")).find(b => b.textContent === label)!.click());
  try {
    await act(async () => root.render(createElement(Review)));
    await click("修改指令");
    const field = host.querySelector("textarea")!;
    expect(field.value).toBe("Managed instructions");
    field.value = "Read issues";
    await click("返回核对");
    expect(host.textContent).toContain("Read issues");
    expect(writes).toEqual([]);
    await click("确认使用这条指令");
    expect(writes).toEqual([["PATCH", { prompt: "Read issues", fingerprint: "proof", updatedAt: 42 }]]);
    expect(host.textContent).toContain("刷新任务详情");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("lets a progress-only task defer its decision without suggesting approval or committing state", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  api.mockResolvedValue({ tasks: [{ ...task, files: ["repo-state.json"], approval: false, progress: true }] });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(Review)));
    expect(host.textContent).not.toContain("单独确认");
    const action = (text: string) => Array.from(host.querySelectorAll("button")).find(b => b.textContent?.includes(text))!;
    await act(async () => action("从下次巡检开始记录").click());
    expect(host.textContent).toContain("确认从下次开始");
    await act(async () => action("取消").click());
    expect(host.textContent).toContain("沿用上次进度");
    await act(async () => action("稍后处理").click());
    expect(api).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "list" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
