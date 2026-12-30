// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, type Action, type AppState, type Bot } from "./state/store";
import { closeInbox, currentInboxPanel, openInbox, readInboxLine, setInboxView, widenInbox } from "./state/inbox";

const scene = vi.hoisted(() => ({ initial: null as AppState | null, state: null as AppState | null, dispatch: (_action: Action) => {} }));
vi.mock("./state/store", async (original) => {
  const actual = await original<typeof import("./state/store")>();
  const react = await import("react");
  return {
    ...actual,
    StoreProvider: ({ children }: { children: ReactNode }) => {
      const [state, dispatch] = react.useReducer(actual.reducer, scene.initial!);
      scene.state = state;
      scene.dispatch = dispatch;
      return react.createElement(actual.StoreContext.Provider, { value: {
        state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
      } as never }, children);
    },
  };
});
vi.mock("./lib/onboarding-progress", () => ({ emailGateDone: () => true }));
const { default: App } = await import("./App");
await (await import("./components/lazy-screens")).InboxPanel.preload();

const bot = {
  id: "fixture", threadId: "fixture-thread", name: "Fixture", title: "", description: "", color: "blue",
  notifications: true, unread: false, busy: false, messages: [], computer: "off",
  modelSelection: { instanceId: "pi-agent", model: "fixture-model" },
  tasks: [{ threadId: "fixture-thread", title: "Main", createdAt: 1, approvalMode: "ask" }],
} as Bot;
const peers = ["settingsOpen", "computerOpen", "inspectorOpen", "activityOpen"] as const;
let root: Root;
let host: HTMLDivElement;
const mount = async (patch: Partial<AppState> = {}) => {
  scene.initial = { ...initialState, bots: [bot], selectedId: bot.id, connected: true, hydrated: true, ...patch };
  await act(async () => root.render(createElement(App)));
};
const clickInbox = () => act(async () => host.querySelector<HTMLButtonElement>("[data-sidebar-inbox]")!.click());
const allPeersClosed = () => peers.every((key) => !scene.state?.[key]);

beforeEach(() => {
  localStorage.clear();
  closeInbox();
  widenInbox(false);
  setInboxView({ botId: null, threadId: null, rows: [], anchor: null });
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width"), addEventListener() {}, removeEventListener() {} }));
  window.history.replaceState(null, "", "/");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  closeInbox();
  setInboxView(null);
  vi.unstubAllGlobals();
});

it.each(peers)("opening Inbox replaces %s and closing it reveals no previous panel", async (key) => {
  await mount({ [key]: true });
  await clickInbox();
  expect(currentInboxPanel().open).toBe(true);
  expect(allPeersClosed()).toBe(true);
  expect(host.querySelectorAll('[data-inbox-panel="side"]')).toHaveLength(1);
  expect(scene.state?.bots[0]).toBe(bot);
  expect(scene.state?.selectedId).toBe(bot.id);
  await clickInbox();
  expect(currentInboxPanel().open).toBe(false);
  expect(allPeersClosed()).toBe(true);
});

it("keeps the retired notification-list entry absent when old device flags are enabled", async () => {
  localStorage.setItem("aibot-notification-feed", "1");
  localStorage.setItem("aibot-notification-tray-pinned", "1");
  await mount();
  expect(host.querySelector("[data-notification-bell]")).toBeNull();
  expect(scene.state).not.toHaveProperty("notificationsOpen");
});

it.each(["toggleSettings", "toggleComputer", "toggleInspector", "toggleActivity"] as const)("%s replaces the open Inbox", async (type) => {
  await mount();
  await clickInbox();
  await act(async () => scene.dispatch({ type, open: true }));
  expect(currentInboxPanel().open).toBe(false);
  expect(host.querySelector('[data-inbox-panel="side"]')).toBeNull();
});

it("an already-open Inbox takes the shared slot on mount", async () => {
  openInbox();
  await mount({ settingsOpen: true, computerOpen: true });
  expect(currentInboxPanel().open).toBe(true);
  expect(allPeersClosed()).toBe(true);
});

it("reading, resizing and background updates do not dismiss Inbox", async () => {
  await mount();
  await clickInbox();
  await act(async () => { readInboxLine("item"); widenInbox(true); scene.dispatch({ type: "connected", value: true }); });
  expect(currentInboxPanel()).toMatchObject({ open: true, reading: "item", wide: true });
});

it("keeps the open Bot sidebar in place but resets editing when switching Bots", async () => {
  await (await import("./components/lazy-screens")).BotSettingsDialog.preload();
  const next = {
    ...bot, id: "second", name: "Second", threadId: "second-thread",
    tasks: bot.tasks?.map((task) => ({ ...task, threadId: "second-thread" })),
  };
  await mount({ settingsOpen: true, bots: [bot, next] });
  const panel = host.querySelector("#bot-panel")!;
  expect(panel.querySelector("#bot-settings-title")?.textContent).toContain(bot.name);
  await act(async () => panel.querySelector<HTMLButtonElement>("[data-panel-rename]")!.click());
  expect(panel.querySelector("[data-panel-rename-input]")).not.toBeNull();
  await act(async () => scene.dispatch({ type: "select", id: next.id }));
  expect(host.querySelector("#bot-panel") === panel).toBe(true);
  expect(panel.querySelector("[data-panel-rename-input]")).toBeNull();
  expect(panel.querySelector("#bot-settings-title")?.textContent).toContain(next.name);
});

it("keeps the Computer panel in place and restores each Bot's own tab", async () => {
  await (await import("./components/lazy-screens")).ComputerPanel.preload();
  const next = {
    ...bot, id: "second", name: "Second", threadId: "second-thread",
    tasks: bot.tasks?.map((task) => ({ ...task, threadId: "second-thread" })),
  };
  localStorage.setItem("aibot-computer-panel-view:second", "browser");
  await mount({ computerOpen: true, bots: [bot, next] });
  const panel = host.querySelector("[data-computer-panel]")!;
  for (const target of [bot, next, bot]) {
    await act(async () => scene.dispatch({ type: "select", id: target.id }));
    expect(host.querySelector("[data-computer-panel]") === panel).toBe(true);
    expect(panel.querySelector("#computer-panel-title")?.textContent).toContain(target.name);
    expect(panel.querySelector('[role="tab"][aria-selected="true"]')?.id)
      .toBe(`computer-panel-tabs-tab-${target === bot ? "computer" : "browser"}`);
  }
});

it("keeps existing panel combinations when Inbox is closed", async () => {
  await mount({ settingsOpen: true, computerOpen: true });
  expect(scene.state?.settingsOpen).toBe(true);
  expect(scene.state?.computerOpen).toBe(true);
  expect(currentInboxPanel().open).toBe(false);
});
