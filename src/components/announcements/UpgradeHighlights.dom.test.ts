// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { LOCAL_VIEWER, WELCOME_VERSION } from "@/lib/onboarding";
import { BotEditorStore, initialState } from "@/state/store";
import { closeInbox, currentInboxPanel } from "@/state/inbox";
import { AppNotices } from "../AppNotices";
import { UpgradeHighlights } from "./UpgradeHighlights";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async importOriginal => ({ ...await importOriginal<object>(), api }));
vi.mock("../EngineLibrary", () => ({ engineReady: () => true }));
vi.mock("../MausBotWelcome", () => ({ useMausBotWelcomeDue: () => ({ due: false }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const seen = vi.fn(async () => {});
const dispatch = vi.fn();
const highlights = { id: "memory-routines-v1", version: "0.2.4", previous: [], items: ["memory", "routines", "vault", "calendar"] };
const seven = [...highlights.items, "connections", "codex", "filter"];
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map(tab => tab.getAttribute("aria-label"));
const menuTrigger = () => dialog()!.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
const task = { id: "hourly", updatedAt: 2, approval: true, progress: true };
let root: Root;
const button = (text: string) => [...document.querySelectorAll("button")].find(el => (el.getAttribute("aria-label") ?? el.textContent) === text)!;
const dialog = () => document.querySelector<HTMLElement>("[data-upgrade-highlights]");
const key = (key: string) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
});
const render = (quiet = false, instances: object[] = []) => act(async () => {
  const state = { ...initialState, connected: true, hydrated: true, routines: [task], instances, selectedId: "active", bots: [{ id: "other" }, { id: "active" }],
    config: { onboarding: { version: WELCOME_VERSION, completedAt: "2026-12-01", hintsSeen: [] } } };
  root.render(createElement(BotEditorStore, { value: { state, dispatch }, children: createElement(AppNotices, { quiet, viewer: LOCAL_VIEWER }) } as never));
});

function setHighlights(items: string[], previous: string[] = [], version = previous.length ? "0.2.5" : "0.2.4", previousVersion = previous.length ? "0.2.4" : undefined) {
  Object.defineProperty(window, "ogb", { configurable: true, value: {
    remoteClient: { active: false }, desktopNotices: { state: async () => ({ seen: [], cloud: false, highlights: {
      ...highlights, items, previous, version, previousVersion,
    } }), seen },
  } });
}

beforeEach(() => {
  setLocale("zh");
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  api.mockImplementation(async path => path === "/api/routines/upgrade" ? { tasks: [task, { approval: false, progress: false }] } : { rows: [] });
  setHighlights(highlights.items);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  closeInbox();
  document.body.replaceChildren();
  Reflect.deleteProperty(window, "ogb");
  vi.restoreAllMocks();
});

it("waits for the foreground and a quiet home, then stays open through updates and marks the whole notice once", async () => {
  vi.mocked(document.hasFocus).mockReturnValue(false);
  await render();
  expect(dialog()).toBeNull();
  await render(true);
  vi.mocked(document.hasFocus).mockReturnValue(true);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(seen).not.toHaveBeenCalled();
  await render();
  expect(dialog()?.textContent).toContain("30 天内");
  expect(dialog()?.textContent).not.toContain("已移除");
  await act(async () => button("下一项").click());
  expect(button("例行任务").getAttribute("aria-selected")).toBe("true");
  await render(true);
  expect(dialog()).toBeTruthy();
  await key("ArrowLeft");
  expect(document.activeElement).toBe(button("记忆"));
  await key("End");
  expect(document.activeElement).toBe(button("自动化日历"));
  await key("ArrowRight");
  expect(document.activeElement).toBe(button("记忆"));
  await key("Escape");
  await render();
  expect(dialog()).toBeNull();
  expect(seen).toHaveBeenCalledExactlyOnceWith(highlights.id);
  expect(currentInboxPanel().open).toBe(false);
});

it("keeps all four tabs in order and opens the vault without granting access", async () => {
  await render();
  expect([...document.querySelectorAll('[role="tab"]')].map(tab => tab.getAttribute("aria-label")))
    .toEqual(["记忆", "例行任务", "保险库", "自动化日历"]);
  await act(async () => button("下一项").click());
  await act(async () => button("下一项").click());
  expect(button("保险库").getAttribute("aria-selected")).toBe("true");
  expect(dialog()?.textContent).toContain("目前仅支持与本机的 Pi Bot 单聊");
  const vault = button("前往保险库");
  expect(vault.textContent).toContain("逐次确认");
  await act(async () => document.getElementById(vault.getAttribute("aria-describedby")!)!.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "vault" });
  expect(dialog()).toBeNull();
  expect(api.mock.calls.every(([path]) => !path.includes("vault"))).toBe(true);
});

it("opens the calendar independently of pending routine reviews", async () => {
  await render();
  await act(async () => button("自动化日历").click());
  expect(button("知道了")).toBeTruthy();
  const calendar = button("查看自动化日历");
  expect(calendar.textContent).toContain("周视图");
  await act(async () => calendar.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "calendar" });
  expect(dialog()).toBeNull();
  expect(seen).toHaveBeenCalledExactlyOnceWith(highlights.id);
});

it("opens the pending automation filter directly without opening the inbox, authorizing or changing progress", async () => {
  await render();
  await act(async () => button("例行任务").click());
  expect(dialog()?.textContent).toContain("1 个例行任务需要升级确认");
  expect(dialog()?.textContent).toContain("请核对旧指令或选择进度起点。确认前不执行下一轮。");
  expect(dialog()?.textContent).toContain("去确认");
  await act(async () => dialog()!.querySelector<HTMLElement>('section[aria-hidden="false"] strong')!.click());
  expect(dialog()).toBeNull();
  expect(dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "list", section: "upgrade" });
  expect(currentInboxPanel().open).toBe(false);
  expect(api.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("links to the real announcement list and makes no completion claim when status is unavailable", async () => {
  api.mockRejectedValue(new Error("offline"));
  await render();
  await act(async () => button("例行任务").click());
  expect(dialog()?.textContent).toContain("如需确认");
  expect(dialog()?.textContent).not.toContain("去确认");
  expect(dialog()?.textContent).not.toContain("已升级");
  await act(async () => button("查看全部更新").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "showAnnouncements" });
  expect(dialog()).toBeNull();
});

it("offers no popup without an approved desktop item", async () => {
  Reflect.deleteProperty(window, "ogb");
  await render();
  expect(dialog()).toBeNull();
  expect(seen).not.toHaveBeenCalled();
});

it("uses a single page without tabs for one item and returns focus on dismissal", async () => {
  const origin = document.body.appendChild(document.createElement("button"));
  origin.focus();
  const onClose = () => root.render(null);
  await act(async () => root.render(createElement(BotEditorStore, { value: { state: initialState, dispatch },
    children: createElement(UpgradeHighlights, { items: ["memory"], version: "0.2.4", previous: [], onClose, onUpdates: vi.fn() }) } as never)));
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  expect(dialog()?.textContent).not.toContain("例行任务");
  await act(async () => button("知道了").click());
  expect(document.activeElement).toBe(origin);
});

it("resumes the dismissed card across different page orders and resets only on Done without marking a replay seen", async () => {
  await render();
  await act(async () => button("保险库").click());
  await key("Escape");
  const replay = () => act(async () => root.render(createElement(BotEditorStore, { value: { state: initialState, dispatch },
    children: createElement(UpgradeHighlights, {
      items: ["management", "memory", "routines", "vault", "calendar"], version: "0.2.4", replay: true,
      onClose: () => root.render(null), onUpdates: vi.fn(),
    }) } as never)));
  await replay();
  expect(button("保险库").getAttribute("aria-selected")).toBe("true");
  await key("End");
  await act(async () => button("关闭").click());
  await replay();
  expect(menuTrigger().textContent).toBe("自动化日历");
  await act(async () => button("知道了").click());
  await replay();
  expect(button("应用管理").getAttribute("aria-selected")).toBe("true");
  await act(async () => button("记忆").click());
  const active = dialog()!.querySelector('section[aria-hidden="false"]')!;
  expect([...active.querySelectorAll("strong")].map(el => el.textContent)).toEqual(["偏好和项目决定", "30 天内可撤销"]);
  expect(active.textContent).toContain("手写内容和共享记忆都会保留");
  expect(button("查看本 Bot 的记忆")).toBeUndefined();
  expect(seen).toHaveBeenCalledExactlyOnceWith(highlights.id);
});

it("shows the approved 0.4.0 app composition and opens the apps list without making changes", async () => {
  setHighlights(["appArchitecture", "intelligentUi"], [], "0.4.0");
  await render();
  expect(tabs()).toEqual(["应用架构", "智能 UI"]);
  const page = dialog()!.querySelector("section[aria-hidden=false]")!;
  expect(page.querySelector("h2")?.textContent).toBe("多种连接方式，组成一个应用");
  expect(page.textContent).toContain("应用示例");
  expect(page.textContent).not.toContain("文档应用");
  expect([...page.querySelectorAll("li")].map(el => el.textContent)).toEqual(["MCP 服务搜索文档", "桌面端编辑内容", "命令行批量导出"]);
  await act(async () => button("管理应用").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "apps" });
  expect(seen).toHaveBeenCalledTimes(1);
});

it("switches local examples without changing cards or enabling Intelligent UI", async () => {
  setHighlights(["appArchitecture", "intelligentUi"], [], "0.4.0");
  await render();
  await act(async () => button("下一项").click());
  const page = dialog()!.querySelector("section[aria-hidden=false]")!;
  expect(page.querySelector("h2")?.textContent).toBe("按你的需求，生成不同的界面");
  expect(page.textContent).toContain("默认关闭");
  const slider = page.querySelector("input")!;
  expect(page.querySelector("output")?.textContent).toBe("至少 8 人");
  await act(async () => {
    slider.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "5");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(page.querySelector("output")?.textContent).toBe("至少 7 人");
  await key("Home");
  await key("ArrowLeft");
  expect(button("智能 UI").getAttribute("aria-selected")).toBe("true");
  await act(async () => button("各组有多少单？").click());
  expect(page.querySelector("table")?.getAttribute("aria-hidden")).toBe("false");
  expect([...page.querySelectorAll("td")].map(cell => cell.textContent)).toEqual(["360", "260", "180", "800"]);
  await act(async () => button("各组有多少单？").focus());
  await key("ArrowLeft");
  expect(button("需要几个人？").getAttribute("aria-pressed")).toBe("true");
  expect(slider.value).toBe("5");
  expect(button("智能 UI").getAttribute("aria-selected")).toBe("true");
  await act(async () => button("前往 BETA 设置").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "beta" });
  expect(api.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  expect(seen).toHaveBeenCalledTimes(1);
});

it("keeps the archive out of automatic highlights and opens only the chosen destination", async () => {
  setHighlights(["connectorUpdate", "backgroundTask"], [], "0.3.0");
  await render();
  expect(tabs()).toEqual(["应用管理", "后台任务"]);
  expect(menuTrigger()).toBeNull();
  const page = dialog()!.querySelector("section[aria-hidden=false]")!;
  expect(page.querySelector("h2")?.textContent).toBe("一个应用，一个入口");
  expect(page.querySelector("p strong")?.textContent).toBe("单独管理、单独更新");
  expect([...page.querySelectorAll("ul li")].map(item => item.textContent)).toEqual([
    "MCP 服务", "桌面客户端", "命令行（CLI）", "网页版", "开放接口（API）", "本地服务",
  ]);
  expect(page.querySelector("ul button")).toBeNull();
  expect(button("管理应用").textContent).toContain("选择连接方式，按需设置权限。");
  await act(async () => button("下一项").click());
  expect(dialog()!.querySelector("section[aria-hidden=false] ul")).toBeNull();
  expect(dialog()!.querySelector('section[aria-hidden=false] p strong')?.textContent).toBe("在原聊天通知你");
  await act(async () => button("查看应用会话").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "toggleSettings", open: true, section: "overview", botId: "active" });
  expect(api.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  expect(seen).toHaveBeenCalledTimes(1);
});

it("switches catalogs only in replay, resumes an archived card and returns to the new release after Done", async () => {
  const replay = () => act(async () => root.render(createElement(BotEditorStore, { value: { state: initialState, dispatch },
    children: createElement(UpgradeHighlights, {
      items: ["connectorUpdate", "backgroundTask"], version: "0.3.0", replay: true,
      archive: { version: "0.2.4", items: ["management", "memory", "routines", "vault", "calendar"] },
      onClose: () => root.render(null), onUpdates: vi.fn(),
    }) } as never)));
  await replay();
  const picker = () => dialog()!.querySelector<HTMLButtonElement>("[data-highlight-version] button")!;
  expect(picker().textContent).toContain("0.3.0");
  await act(async () => picker().click());
  expect(document.querySelector('[data-menu-key="0.3.0"]')?.getAttribute("aria-checked")).toBe("true");
  await act(async () => document.querySelector<HTMLButtonElement>('[data-menu-key="0.2.4"]')!.click());
  expect(picker().textContent).toContain("0.2.4");
  expect(tabs()).toContain("记忆");
  await act(async () => button("保险库").click());
  await act(async () => button("关闭").click());
  await replay();
  expect(button("保险库").getAttribute("aria-selected")).toBe("true");
  await act(async () => button("下一项").click());
  await act(async () => button("知道了").click());
  await replay();
  expect(button("应用管理").getAttribute("aria-selected")).toBe("true");
  expect(button("查看应用会话")).toBeUndefined();
  await act(async () => button("管理应用").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "apps" });
  expect(seen).not.toHaveBeenCalled();
});

it("keeps the version picker when the latest catalog has one page, and Escape only dismisses the menu", async () => {
  await act(async () => root.render(createElement(BotEditorStore, { value: { state: initialState, dispatch },
    children: createElement(UpgradeHighlights, {
      items: ["connectorUpdate"], version: "0.3.0", replay: true,
      archive: { version: "0.2.4", items: ["management", "memory", "routines", "vault", "calendar"] },
      onClose: () => root.render(null), onUpdates: vi.fn(),
    }) } as never)));
  expect(tabs()).toEqual([]);
  const picker = menuTrigger();
  await act(async () => picker.click());
  await key("Escape");
  expect(picker.getAttribute("aria-expanded")).toBe("false");
  expect(dialog()).toBeTruthy();
  await act(async () => picker.click());
  await act(async () => document.querySelector<HTMLButtonElement>('[data-menu-key="0.2.4"]')!.click());
  expect(dialog()?.textContent).toContain("5");
  await act(async () => picker.click());
  await act(async () => document.querySelector<HTMLButtonElement>('[data-menu-key="0.3.0"]')!.click());
  expect(tabs()).toEqual([]);
  expect(dialog()?.textContent).not.toContain("保险库");
  expect(seen).not.toHaveBeenCalled();
});

it("keeps the first four tabs fixed and names the overflow trigger until a fixed tab is selected", async () => {
  setHighlights(seven);
  await render();
  const initial = tabs();
  expect(initial).toEqual(["记忆", "例行任务", "保险库", "自动化日历"]);
  await act(async () => menuTrigger().click());
  expect([...document.querySelectorAll('[role="menuitemradio"]')].map(row => row.textContent))
    .toEqual([...initial, "应用连接", "Codex 状态", "记忆筛选"]);
  await act(async () => document.querySelector<HTMLButtonElement>('[data-menu-key="connections"]')!.click());
  expect(tabs()).toEqual(initial);
  expect(menuTrigger().textContent).toBe("应用连接");
  const strong = () => [...dialog()!.querySelectorAll('section[aria-hidden="false"] > p strong')].map(el => el.textContent);
  expect(strong()).toEqual(["CodeAI", "WorkBuddy", "Qoder CN", "TRAE CN"]);
  await key("ArrowRight");
  expect(menuTrigger().textContent).toBe("Codex 状态");
  expect(strong()).toEqual([]);
  await key("End");
  expect(strong()).toEqual(["偏好和项目决定"]);
  expect(tabs()).toEqual(initial);
  await key("Home");
  expect(menuTrigger().textContent).toBe("更多");
  expect(document.activeElement).toBe(button("记忆"));
  expect(seen).toHaveBeenCalledTimes(1);
});

it("prioritizes pending reviews on a merged upgrade and groups menu entries by their own release", async () => {
  setHighlights(["connections", "codex", "filter", "memory", "routines", "vault"], ["memory", "routines", "vault"]);
  await render();
  expect(tabs()[0]).toBe("例行任务");
  await act(async () => menuTrigger().click());
  const menu = document.querySelector('[role="menu"]')!;
  expect(menu.textContent).toMatch(/0.2.5.*应用连接.*0.2.4.*例行任务/);
  expect(menu.querySelector('[aria-checked="true"]')?.textContent).toBe("例行任务");
  await key("Escape");
  expect(dialog()).toBeTruthy();
  expect(menuTrigger().getAttribute("aria-expanded")).toBe("false");
  await key("Escape");
  expect(dialog()).toBeNull();
});

it("shows only two new pages for returning RC10 users and opens GitHub with no grant", async () => {
  setHighlights(["management", "github"]);
  await render();
  expect(tabs()).toEqual(["应用管理", "GitHub"]);
  expect(menuTrigger()).toBeNull();
  expect(dialog()!.querySelector('section[aria-hidden="false"] strong')?.textContent).toBe("连接状态和已授权功能");
  await act(async () => button("下一项").click());
  expect(dialog()!.querySelector('section[aria-hidden="false"] strong')?.textContent).toBe("只读查询你拥有的仓库");
  expect(dialog()!.textContent).toContain("默认关闭。填写密钥时，由你决定是否开启。");
  await act(async () => button("查看 GitHub 连接").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "apps", detail: "github" });
  expect(api.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("groups both RC batches, prioritizes pending tasks and keeps the same four tabs across all eight pages", async () => {
  const previous = ["memory", "routines", "vault", "calendar", "codex", "filter"];
  setHighlights(["management", "github", ...previous], previous, "0.2.4-rc.11", "0.2.4-rc.10");
  await render();
  const fixed = ["例行任务", "应用管理", "GitHub", "记忆"];
  expect(tabs()).toEqual(fixed);
  await act(async () => menuTrigger().click());
  const menu = document.querySelector('[role="menu"]')!;
  expect(menu.textContent).toMatch(/0.2.4-rc.11.*应用管理.*GitHub.*0.2.4-rc.10.*例行任务/);
  expect(menu.querySelectorAll('[role="menuitemradio"]')).toHaveLength(8);
  await act(async () => menu.querySelector<HTMLButtonElement>('[data-menu-key="filter"]')!.click());
  expect(tabs()).toEqual(fixed);
  expect(menuTrigger().textContent).toBe("记忆筛选");
  expect(dialog()!.textContent).toContain("8 / 8");
  expect(seen).toHaveBeenCalledTimes(1);
});

it.each([
  ["management", "管理应用连接", { type: "togglePlugins", open: true, surface: "apps" }],
  ["connections", "管理应用连接", { type: "togglePlugins", open: true, surface: "local-ai" }],
  ["codex", "查看 Codex 连接", { type: "togglePlugins", open: true, surface: "local-ai", detail: "codex-desktop" }],
  ["memory", "查看本 Bot 的记忆", { type: "toggleSettings", open: true, section: "memory", botId: "active" }],
  ["filter", "查看本 Bot 的记忆", { type: "toggleSettings", open: true, section: "memory", botId: "active" }],
] as const)("opens %s without modifying permissions", async (item, action, target) => {
  setHighlights([item]);
  await render();
  await act(async () => button(action).click());
  expect(dispatch).toHaveBeenCalledWith(target);
  expect(dialog()).toBeNull();
  expect(api.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("opens the CLI connection when only the CLI is connected", async () => {
  setHighlights(["codex"]);
  await render(false, [{ instanceId: "codex", cliConnected: true }]);
  await act(async () => button("查看 Codex 连接").click());
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ detail: "codex" }));
});
