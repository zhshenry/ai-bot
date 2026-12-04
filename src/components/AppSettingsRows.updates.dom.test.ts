// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { UpdaterState } from "@/lib/updater";
import { UpdatesRow } from "./AppSettingsRows";

let root: Root;
let container: HTMLDivElement;
let listener: ((state: UpdaterState) => void) | undefined;
let state: UpdaterState;
const save = vi.fn();
const saveAutomatic = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state = { status: "idle", enabled: true, checked: false, autoUpdate: true, allowPrerelease: false };
  saveAutomatic.mockReset().mockImplementation(async (enabled: boolean) => {
    state = { ...state, autoUpdate: enabled };
    listener?.(state);
    return state;
  });
  save.mockReset().mockImplementation(async (enabled: boolean) => {
    state = { ...state, allowPrerelease: enabled };
    listener?.(state);
    return state;
  });
  window.ogb = { updater: {
    check: vi.fn(), install: vi.fn(), setPrerelease: save, setAutomaticUpdates: saveAutomatic,
    onState: (cb: (state: UpdaterState) => void) => { listener = cb; cb(state); return () => { listener = undefined; }; },
  } } as unknown as typeof window.ogb;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  setLocale("en");
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete window.ogb;
  vi.unstubAllGlobals();
  setLocale("en");
});

const show = async () => { await act(async () => root.render(createElement(UpdatesRow))); };
const toggle = () => container.querySelector<HTMLButtonElement>('[aria-label="Receive prerelease updates"], [aria-label="接收预发布更新"]')!;
const automaticToggle = () => container.querySelector<HTMLButtonElement>('[aria-label="Automatic updates"], [aria-label="自动更新"]')!;

it("saves the device choice, retains it on reopening, and leaves failed saves retryable", async () => {
  await show();
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  await act(async () => toggle().click());
  expect(save).toHaveBeenCalledWith(true);
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  await act(async () => root.render(null));
  await show();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  save.mockRejectedValueOnce(new Error("disk unavailable"));
  await act(async () => toggle().click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("Could not save the update preference. Try again.");
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(toggle().disabled).toBe(false);
  await act(async () => toggle().click());
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("disables repeated saves and installation-time changes, and translates its scope", async () => {
  setLocale("zh");
  await show();
  expect(toggle().getAttribute("aria-label")).toBe("接收预发布更新");
  expect(container.textContent).toContain("关闭后不会降级");
  let finish!: (state: UpdaterState) => void;
  save.mockImplementationOnce(() => new Promise<UpdaterState>(resolve => { finish = resolve; }));
  await act(async () => toggle().click());
  expect(toggle().disabled).toBe(true);
  await act(async () => toggle().click());
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => finish(state));
  await act(async () => listener?.({ ...state, status: "installing" }));
  expect(toggle().disabled).toBe(true);
});

it("keeps older desktop bridges usable without showing an inert preview switch", async () => {
  delete window.ogb!.updater!.setPrerelease;
  delete window.ogb!.updater!.setAutomaticUpdates;
  await show();
  expect(container.querySelector('[role="switch"]')).toBeNull();
  expect(container.textContent).toContain("Check for updates");
});

it("saves automatic updates independently and keeps the manual check available when off", async () => {
  await show();
  expect(automaticToggle().getAttribute("aria-checked")).toBe("true");
  await act(async () => automaticToggle().click());
  expect(saveAutomatic).toHaveBeenCalledWith(false);
  expect(automaticToggle().getAttribute("aria-checked")).toBe("false");
  expect(container.textContent).toContain("Automatic updates are off.");
  const check = [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Check for updates")!;
  expect(check.disabled).toBe(false);
  await act(async () => check.click());
  expect(window.ogb!.updater!.check).toHaveBeenCalledTimes(1);
  await act(async () => toggle().click());
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(automaticToggle().getAttribute("aria-checked")).toBe("false");
  await act(async () => root.render(null));
  await show();
  expect(automaticToggle().getAttribute("aria-checked")).toBe("false");
});

it("keeps automatic preference failures retryable without changing the shown value", async () => {
  setLocale("zh");
  await show();
  expect(automaticToggle().getAttribute("aria-label")).toBe("自动更新");
  expect(container.textContent).toContain("由你确认重启安装");
  saveAutomatic.mockRejectedValueOnce(new Error("disk unavailable"));
  await act(async () => automaticToggle().click());
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(automaticToggle().getAttribute("aria-checked")).toBe("true");
  expect(automaticToggle().disabled).toBe(false);
  await act(async () => automaticToggle().click());
  expect(automaticToggle().getAttribute("aria-checked")).toBe("false");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("locks both preference switches and manual checks during saving and installation", async () => {
  await show();
  let finish!: (state: UpdaterState) => void;
  saveAutomatic.mockImplementationOnce(() => new Promise<UpdaterState>(resolve => { finish = resolve; }));
  await act(async () => automaticToggle().click());
  expect(automaticToggle().disabled).toBe(true);
  expect(toggle().disabled).toBe(true);
  const check = [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Check for updates")!;
  expect(check.disabled).toBe(true);
  await act(async () => automaticToggle().click());
  expect(saveAutomatic).toHaveBeenCalledTimes(1);
  await act(async () => finish(state));
  await act(async () => listener?.({ ...state, status: "installing" }));
  expect(automaticToggle().disabled).toBe(true);
});

it("keeps prerelease controls usable on a bridge without the automatic update capability", async () => {
  delete window.ogb!.updater!.setAutomaticUpdates;
  delete state.autoUpdate;
  await show();
  expect(automaticToggle()).toBeNull();
  expect(toggle().disabled).toBe(false);
  await act(async () => toggle().click());
  expect(save).toHaveBeenCalledWith(true);
});
