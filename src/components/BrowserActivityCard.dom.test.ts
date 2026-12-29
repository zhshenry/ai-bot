// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveToolsContext } from "@/hooks/use-live-tool-ids";
import { initialState, StoreContext, type AppState, type Bot, type Message } from "@/state/store";
import { BrowserActivityCard } from "./BrowserActivityCard";

const preview = vi.hoisted(() => ({ connect: vi.fn(), stop: vi.fn(), frames: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/lib/browser-stream-client", async (original) => ({
  ...await original<typeof import("@/lib/browser-stream-client")>(),
  createPreviewStreamClient: preview.connect,
  createPreviewFramePainter: () => ({ paint: vi.fn(), stop: vi.fn() }),
}));
vi.mock("@/lib/live-events", async original => ({
  ...await original<typeof import("@/lib/live-events")>(), listenLiveFrames: preview.frames,
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  preview.connect.mockReturnValue({ stop: preview.stop });
  preview.frames.mockReturnValue(preview.stop);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const step = (id: string, name: string, ok?: boolean, output?: string): Message => ({
  id, role: "bot", kind: "activity", at: 100, turnId: "turn", tool: { name, ok, output, input: "secret-value", summary: "private draft" },
});
const click = step("one", "agent_browser_click");
const read = step("two", "agent_browser_snapshot", true);
async function show(steps: Message[], options: { showTools?: boolean; active?: boolean; panel?: boolean; legacy?: boolean; denied?: boolean; thread?: string; personal?: boolean } = {}) {
  const bot = { id: "scout", name: "Scout", busy: !!options.active, threadId: options.thread ?? "thread", messages: steps,
    browserProfile: options.personal ? "mine" : undefined } as Bot;
  const state = { ...initialState, activeView: "chat", selectedId: bot.id, bots: [bot], computerOpen: !!options.panel,
    config: { features: { browser: true }, browserEngine: { kind: "engine", engine: options.legacy ? "agent-browser" : "chrome" },
      browserProfiles: [{ id: "mine", name: "Personal", browser: "chrome" }] } } as AppState;
  const value = { state, dispatch: preview.dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(StoreContext.Provider, { value },
    createElement(LiveToolsContext.Provider, { value: new Set(options.active ? steps.map(m => m.id) : []) },
      createElement(BrowserActivityCard, { botId: bot.id, threadId: "thread", botName: bot.name, steps, showTools: options.showTools ?? true, canPreview: !options.denied })))));
}

it("distinguishes the source from tool success without surfacing hidden process or overriding an uncertain submission", async () => {
  const partial = { ...read, tool: { ...read.tool!, browserReading: "preview" as const } };
  await show([partial]);
  expect(host.textContent).toMatch(/Public preview|公开预览/);
  expect(host.textContent).not.toContain("secret-value");
  await show([partial], { showTools: false });
  expect(host.innerHTML).toBe("");
  await show([{ ...read, tool: { ...read.tool!, browserReading: "unverified" } }]);
  expect(host.textContent).toMatch(/Page content unverified|未核实/);
  const timedOut = step("open", "agent_browser_open", false, "Timeout");
  await show([{ ...timedOut, tool: { ...timedOut.tool!, browserReading: "unknown" } }]);
  expect(host.textContent?.match(/Page content unverified|未核实/g)).toHaveLength(1);
  expect(host.textContent).not.toMatch(/Submission unverified|提交结果/);
  await show([step("submit", "agent_browser_click", false, "本次已尝试操作，业务结果待核实"), partial]);
  expect(host.textContent).toMatch(/Submission unverified|提交结果待核实/);
});

it("reports skipped reloads separately from a verified page response and an uncertain action", async () => {
  const original = { ...read, tool: { ...read.tool!, browserReading: "forbidden" as const, browserDispatch: "dispatched" as const } };
  const reload: Message = { ...step("reload", "agent_browser_reload"), tool: { name: "agent_browser_reload", ok: false, browserDispatch: "notOpened" } };
  const unknown: Message = { ...step("shot", "agent_browser_screenshot"), tool: { name: "agent_browser_screenshot", ok: false, browserDispatch: "unknown" } };
  await show([original, reload, unknown]);
  expect(header().textContent).toMatch(/403/);
  await act(async () => header().click());
  expect(host.querySelector('[data-mid="reload"]')?.textContent).toMatch(/Reload page.*Not performed|刷新网页.*未执行/);
  expect(host.querySelector('[data-mid="shot"]')?.textContent).toMatch(/Screenshot.*Result unknown|截图.*结果未知/);
  await show([reload]);
  expect(header().textContent).toMatch(/Not performed|未执行/);
  await show([original, reload], { showTools: false });
  expect(host.innerHTML).toBe("");
});

it("detaches on toggle and keeps only the submission warning and available handoff", async () => {
  await show([click], { active: true, showTools: false });
  expect(preview.connect).not.toHaveBeenCalled();
  expect(host.innerHTML).toBe("");
  await show([click], { active: true });
  expect(preview.connect).toHaveBeenCalledTimes(1);
  const unknown = step("one", "agent_browser_click", false, '{"code":"write_unknown"}');
  await show([unknown, read], { active: true, showTools: false });
  expect(preview.stop).toHaveBeenCalled();
  expect(host.textContent).toContain("Submission unverified");
  expect(host.textContent).not.toMatch(/secret-value|agent_browser|private draft/);
  expect(host.querySelector("li, [aria-expanded], [data-preview-phase]")).toBeNull();
  expect(host.querySelector("button")?.textContent).toBe("Open browser panel");
  await show([unknown], { active: true, denied: true, showTools: false });
  expect(host.querySelector("button")).toBeNull();
  expect(preview.connect).toHaveBeenCalledTimes(1);
});

const header = () => host.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
it("uses a watch-only stream, yields to the side panel and resumes only for the live turn", async () => {
  await show([click], { active: true });
  expect(header().getAttribute("aria-expanded")).toBe("true");
  expect(preview.connect).toHaveBeenCalledWith(expect.objectContaining({ interactive: false }), expect.anything());
  await act(async () => host.querySelector<HTMLButtonElement>("[data-preview-phase]")!.click());
  expect(preview.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "toggleComputer", open: true });
  await show([click], { active: true, panel: true });
  expect(preview.stop).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("Browser is open in the side panel");
  await show([click], { active: true });
  expect(preview.connect).toHaveBeenCalledTimes(2);
  await act(async () => preview.connect.mock.calls[1][1].onControl({ controller: "you" }));
  expect(host.textContent).toContain("Waiting for you");
  await act(async () => header().click());
  await show([click, read], { active: true });
  expect(header().getAttribute("aria-expanded")).toBe("false");
  await show([click, read]);
  expect(header().getAttribute("aria-expanded")).toBe("false");
  await act(async () => header().click());
  expect(host.querySelectorAll("li")).toHaveLength(2);
  expect(preview.connect).toHaveBeenCalledTimes(2);
  expect(host.textContent).not.toMatch(/secret-value|private draft|agent_browser/);
});

it("does not attach to historical, mismatched, personal or unauthorized sessions", async () => {
  await show([click]);
  await act(async () => header().click());
  await show([click], { active: true, thread: "other" });
  await show([click], { active: true, denied: true });
  await show([click], { active: true, personal: true });
  expect(preview.connect).not.toHaveBeenCalled();
  expect(preview.frames).not.toHaveBeenCalled();
});

it("uses only current browser frames for the legacy engine and releases them on panel open", async () => {
  await show([click], { active: true, legacy: true });
  const frame = preview.frames.mock.calls[0][0].onFrame;
  const good = { kind: "screen", botId: "scout", threadId: "thread", surface: "browser", png: "ok" };
  await act(async () => {
    frame({ ...good, threadId: "another" });
    frame({ ...good, botId: "other" });
    frame({ ...good, surface: "computer" });
    frame({ ...good, surface: undefined });
  });
  expect(host.querySelector("img")).toBeNull();
  await act(async () => frame(good));
  expect(host.querySelector("img")?.src).toContain("base64,ok");
  await show([click], { active: true, legacy: true, panel: true });
  expect(preview.stop).toHaveBeenCalledOnce();
  expect(host.querySelector("img")).toBeNull();
  expect(preview.connect).not.toHaveBeenCalled();
});

it("distinguishes blocked, failed and unverified writes, even after a later successful read", async () => {
  for (const [output, expected] of [
    ["AI Bot 安全检查 [form_check]：未执行该操作", "blocked"],
    ["network error", "failed"],
    ["AI Bot 已尝试提交，操作结果未知。", "unknown"],
    ["本次已尝试操作，业务结果待核实。", "unknown"],
  ]) {
    await show([step("one", "agent_browser_click", false, output), read]);
    expect(host.querySelector("section")?.dataset.browserActivity).toBe(expected);
    expect(host.textContent).not.toMatch(/secret-value|private draft|network error|已尝试|成功/);
  }
});
