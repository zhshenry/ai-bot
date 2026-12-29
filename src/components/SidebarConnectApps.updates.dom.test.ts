// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState } from "@/state/store";
import { loadLocale, setLocale } from "@/lib/i18n";
import { api } from "@/state/api";
import {
  getPendingPluginsIntent,
  resetConnectorUpdatesForTest,
  setConnectorUpdatesSnapshotForTest,
  type ConnectorUpdatePreviewItem,
} from "@/lib/connector-updates";
import type { BatchUpgradeStatus } from "./BatchUpgrade";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  pluginsOpen: false,
  batchStatus: { active: false, running: false, total: 0, done: 0, failed: 0 } as BatchUpgradeStatus,
}));

vi.mock("@/state/store", async original => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({
    state: { ...initialState, pluginsOpen: fixture.pluginsOpen },
    dispatch: fixture.dispatch,
  }),
}));

vi.mock("@/state/api", async original => ({
  ...await original<typeof import("@/state/api")>(),
  api: vi.fn(async () => ({ servers: [], connectorPackages: true, enterpriseConnectorPackages: false })),
}));

vi.mock("./BatchUpgrade", async original => ({
  ...await original<typeof import("./BatchUpgrade")>(),
  useBatchUpgradeStatus: () => fixture.batchStatus,
}));

import { SidebarConnectApps } from "./SidebarConnectApps";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function sampleItems(count: number): ConnectorUpdatePreviewItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index === 0 ? "codex" : index === 1 ? "claude" : `app-${index + 1}`,
    product: index === 0 ? "cli-codex" : index === 1 ? "cli-claude" : `app-${index + 1}`,
    name: index === 0 ? "Codex" : index === 1 ? "Claude Code" : `Connector ${index + 1}`,
    current: "1.0.0",
    version: "1.1.0",
    changes: index === 0 ? "Warm pool & quota sync" : `Release notes ${index + 1}`,
    inUse: index === 0,
    addedPermissions: index === 1,
    sourceCount: 1,
    detailTarget: index === 0
      ? { kind: "native", id: "codex" }
      : index === 1
        ? { kind: "native", id: "claude" }
        : { kind: "hosted", id: "github" },
  }));
}

async function renderButton(props: { circle?: boolean; rail?: boolean } = { circle: true }) {
  await act(async () => {
    root.render(createElement(SidebarConnectApps, props));
  });
}

function trigger(): HTMLButtonElement {
  return host.querySelector<HTMLButtonElement>('[data-sidebar-nav="apps"]')!;
}

function popover(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-connector-update-popover]");
}

function firePointer(el: Element, type: "pointerover" | "pointerout" | "pointerdown", pointerType = "mouse") {
  const Ctor = typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
  const event = new Ctor(type, { bubbles: true, cancelable: true, ...(Ctor === PointerEvent ? { pointerType } : {}) });
  if (Ctor !== PointerEvent) Object.defineProperty(event, "pointerType", { value: pointerType });
  el.dispatchEvent(event);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fixture.pluginsOpen = false;
  fixture.batchStatus = { active: false, running: false, total: 0, done: 0, failed: 0 };
  resetConnectorUpdatesForTest();
  await loadLocale("zh");
  setLocale("zh");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.unstubAllGlobals();
  host.remove();
  resetConnectorUpdatesForTest();
  setLocale("en");
  vi.useRealTimers();
});

describe("SidebarConnectApps REL027 blue ring & quick-preview popover", () => {
  it("renders calm button at 0, numeric badge for 1/3, and 9+ for 12 updates", async () => {
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 0, items: [] });
    await renderButton({ circle: true });
    expect(trigger().getAttribute("data-apps-update-state")).toBe("idle");
    expect(trigger().querySelector("[data-apps-update-badge]")).toBeNull();

    await act(async () => { setConnectorUpdatesSnapshotForTest({ supported: true, count: 1, items: sampleItems(1) }); });
    expect(trigger().getAttribute("data-apps-update-state")).toBe("updates");
    expect(trigger().querySelector('[data-apps-update-badge="count"]')?.textContent).toBe("1");

    await act(async () => { setConnectorUpdatesSnapshotForTest({ supported: true, count: 3, items: sampleItems(3) }); });
    expect(trigger().querySelector('[data-apps-update-badge="count"]')?.textContent).toBe("3");

    await act(async () => { setConnectorUpdatesSnapshotForTest({ supported: true, count: 12, items: sampleItems(12) }); });
    expect(trigger().querySelector('[data-apps-update-badge="count"]')?.textContent).toBe("9+");
  });

  it("enforces 180ms hover-enter delay, 220ms hover-leave bridge, and skips hover on touch", async () => {
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 12, items: sampleItems(12) });
    await renderButton({ circle: true });

    await act(async () => { firePointer(trigger(), "pointerover", "touch"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(popover()).toBeNull();

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(120); });
    expect(popover()).toBeNull();
    await act(async () => { firePointer(trigger(), "pointerout", "mouse"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(popover()).toBeNull();

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(180); });
    expect(popover()?.getAttribute("data-connector-update-popover")).toBe("updates");
    expect(popover()?.querySelectorAll("[data-connector-update-item]").length).toBe(3);
    expect(popover()?.querySelector("[data-connector-update-more]")?.textContent).toContain("9");

    await act(async () => { firePointer(trigger(), "pointerout", "mouse"); });
    await act(async () => { await vi.advanceTimersByTimeAsync(140); });
    expect(popover()).not.toBeNull();
    await act(async () => { popover()!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(popover()).not.toBeNull();

    await act(async () => { popover()!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(220); });
    expect(popover()).toBeNull();
  });

  it("supports keyboard focus open, Escape close keeping button focus, and outside pointerdown dismiss", async () => {
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 2, items: sampleItems(2) });
    await renderButton({ circle: true });

    await act(async () => { trigger().focus(); });
    expect(popover()).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(trigger());

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); await vi.advanceTimersByTimeAsync(180); });
    expect(popover()).not.toBeNull();
    await act(async () => { firePointer(document.body, "pointerdown", "mouse"); });
    expect(popover()).toBeNull();
  });

  it("routes circle click, view-all, single detail item, and update-all cleanly", async () => {
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 2, items: sampleItems(2) });
    await renderButton({ circle: true });

    await act(async () => { trigger().click(); });
    expect(getPendingPluginsIntent()).toMatchObject({ filter: "updates" });
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true, surface: "apps" });

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); await vi.advanceTimersByTimeAsync(180); });
    await act(async () => { popover()!.querySelector<HTMLButtonElement>('[data-connector-update-item="claude"]')!.click(); });
    expect(getPendingPluginsIntent()).toMatchObject({ filter: "updates", detailTarget: { kind: "native", id: "claude" } });
    expect(popover()).toBeNull();

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); await vi.advanceTimersByTimeAsync(180); });
    await act(async () => { popover()!.querySelector<HTMLButtonElement>('[data-connector-update-action="update-all"]')!.click(); });
    expect(getPendingPluginsIntent()).toMatchObject({ filter: "updates", openBatchUpgrade: true });
  });

  it.each([
    { scenario: "up to date", snapshot: {} },
    { scenario: "checking", snapshot: { checking: true } },
    { scenario: "offline", snapshot: { offline: true } },
    { scenario: "public outage", snapshot: { offline: true, offlineSource: "public" as const } },
    { scenario: "enterprise outage", snapshot: { offline: true, offlineSource: "enterprise" as const } },
  ])("keeps hover and focus quiet with no updates ($scenario) and still opens all apps", async ({ snapshot }) => {
    const state = vi.fn().mockResolvedValue({ kind: "intranet" });
    vi.stubGlobal("ogb", { networkEnvironment: { state } });
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 0, items: [], ...snapshot });
    await renderButton();
    expect(trigger().getAttribute("data-apps-update-state")).toBe("idle");
    expect(trigger().querySelector("[data-apps-update-badge]")).toBeNull();
    await act(async () => { firePointer(trigger(), "pointerover"); await vi.advanceTimersByTimeAsync(300); });
    expect(popover()).toBeNull();
    expect(trigger().hasAttribute("title")).toBe(false);
    await act(async () => { trigger().focus(); window.dispatchEvent(new Event("online")); });
    expect(popover()).toBeNull();
    expect(trigger().hasAttribute("aria-expanded")).toBe(false);
    expect(trigger().hasAttribute("aria-controls")).toBe(false);
    expect(state).not.toHaveBeenCalled();
    await act(async () => { trigger().click(); });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true });
    expect(getPendingPluginsIntent()).toBeNull();
  });

  it("dismisses the rail preview when the last update clears and waits for another hover", async () => {
    const available = { supported: true, count: 1, items: sampleItems(1) };
    setConnectorUpdatesSnapshotForTest(available);
    await renderButton({ circle: true, rail: true });
    await act(async () => { trigger().focus(); });
    expect(popover()?.getAttribute("data-connector-update-popover")).toBe("updates");
    await act(async () => { setConnectorUpdatesSnapshotForTest({ supported: true, count: 0, items: [] }); });
    expect(popover()).toBeNull();
    expect(trigger().hasAttribute("aria-controls")).toBe(false);
    await act(async () => { setConnectorUpdatesSnapshotForTest(available); });
    expect(popover()).toBeNull();
    await act(async () => { firePointer(trigger(), "pointerover"); await vi.advanceTimersByTimeAsync(180); });
    expect(popover()?.getAttribute("data-popover-placement")).toBe("right");
  });

  it("still offers refresh for known updates when another source is offline", async () => {
    setConnectorUpdatesSnapshotForTest({ supported: true, offline: true, count: 1, items: sampleItems(1) });
    await renderButton();
    await act(async () => { firePointer(trigger(), "pointerover"); await vi.advanceTimersByTimeAsync(180); });
    expect(popover()?.getAttribute("data-connector-update-popover")).toBe("updates");
    await act(async () => { popover()!.querySelector<HTMLButtonElement>('[data-connector-update-action="refresh"]')!.click(); });
    expect(vi.mocked(api)).toHaveBeenCalled();
  });

  it("shows spinning micro-badge during background batch upgrade and recovers cleanly when finished", async () => {
    fixture.batchStatus = { active: true, running: true, total: 3, done: 1, failed: 0, currentName: "Codex" };
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 3, items: sampleItems(3) });
    await renderButton({ circle: true, rail: true });

    expect(trigger().getAttribute("data-apps-update-state")).toBe("updating");
    expect(trigger().querySelector('[data-apps-update-badge="updating"]')).not.toBeNull();

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); await vi.advanceTimersByTimeAsync(180); });
    expect(popover()?.getAttribute("data-connector-update-popover")).toBe("updating");
    expect(popover()?.getAttribute("data-popover-placement")).toBe("right");
    expect(popover()?.textContent).toContain("Codex");

    await act(async () => { popover()!.querySelector<HTMLButtonElement>('[data-connector-update-action="view-progress"]')!.click(); });
    expect(getPendingPluginsIntent()).toMatchObject({ filter: "updates", openBatchUpgrade: true });

    fixture.batchStatus = { active: false, running: false, total: 0, done: 0, failed: 0 };
    await act(async () => { setConnectorUpdatesSnapshotForTest({ supported: true, count: 0, items: [] }); });
    await renderButton({ circle: true, rail: true });
    expect(trigger().getAttribute("data-apps-update-state")).toBe("idle");
    expect(trigger().querySelector("[data-apps-update-badge]")).toBeNull();
  });

  it("renders English strings cleanly when locale is switched to en", async () => {
    setLocale("en");
    setConnectorUpdatesSnapshotForTest({ supported: true, count: 2, items: sampleItems(2) });
    await renderButton({ circle: true });
    expect(trigger().getAttribute("aria-label")).toContain("2 updates available");

    await act(async () => { firePointer(trigger(), "pointerover", "mouse"); await vi.advanceTimersByTimeAsync(180); });
    expect(popover()?.textContent).toContain("Connector updates");
    expect(popover()?.textContent).toContain("View all");
    expect(popover()?.textContent).toContain("Update all");
  });
});
