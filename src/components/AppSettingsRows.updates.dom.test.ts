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

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state = { status: "idle", enabled: true, allowPrerelease: false };
  save.mockReset().mockImplementation(async (enabled: boolean) => {
    state = { ...state, allowPrerelease: enabled };
    listener?.(state);
    return state;
  });
  window.ogb = { updater: {
    check: vi.fn(), install: vi.fn(), setPrerelease: save,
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
const toggle = () => container.querySelector<HTMLButtonElement>('[role="switch"]')!;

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
  await show();
  expect(container.querySelector('[role="switch"]')).toBeNull();
  expect(container.textContent).toContain("Check for updates");
});
