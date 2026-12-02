// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

let advanced = false, here = true;
const go = vi.fn();
vi.mock("../settings-shell", () => ({ useSettingsShell: () => ({
  ctx: { desktop: true, advanced, client: false, home: false, here, cloud: false },
  place: { kind: "server", name: "hetzner-1", color: null, named: true }, go, page: "app", anchor: null,
}) }));
vi.mock("../settings-context", () => ({ useOtherPlaces: () => [], versionLine: () => "MausBot 0.1.178" }));
vi.mock("../inert", () => ({ useSwitchToComputer: () => ({ name: "This computer" }), InertRow: ({ title }: { title: string }) => createElement("div", { "data-inert": title }) }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => vi.fn() }));
vi.mock("./AccountPages", () => ({ AccountPage: () => null }));
vi.mock("../DeviceCallModeRow", () => ({ DeviceCallModeRow: () => null }));
vi.mock("../../ConnectedWorkspacesSettings", () => ({ ConnectedWorkspacesSettings: ({ label }: { label: string }) => createElement("section", { "data-your-computers": label }) }));
vi.mock("../../RemoteComputerSection", () => ({ RemoteComputerSection: () => null }));
vi.mock("../../NotificationSettingsRows", () => ({ NotificationRows: () => null }));
vi.mock("../../AppSettingsRows", async (original) => ({ ...(await original<object>()), LanguageRow: () => null, UpdatesRow: () => null }));
vi.mock("../../AboutAppInfo", () => ({ AboutAppInfo: () => null }));
vi.mock("../../DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: { host: { label: "Windows", platform: "win32" }, localComputer: { reasonCode: "remote-server", available: false } }, ready: true }) }));
const { AppPage } = await import("./AppPages");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root | null = null;
const mount = async (children?: ReactNode) => {
  root = createRoot(host);
  await act(async () => { root!.render(children ?? createElement(AppPage)); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

beforeEach(() => { setLocale("en"); advanced = false; here = true; go.mockReset(); host = document.createElement("div"); document.body.append(host); });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host.remove(); });

it.each([false, true])("omits the redundant device jump in advanced=%s", async (mode) => {
  advanced = mode;
  const lendComputer = { state: vi.fn() };
  Object.assign(window, { ogb: { environments: { state: vi.fn() }, lendComputer } });
  await mount();
  expect(host.querySelector("[data-your-computers]")).toBeNull();
  expect(host.querySelector("[data-lend-switch]")).toBeNull();
  expect(lendComputer.state).not.toHaveBeenCalled();
  expect(host.querySelector("[data-manage-devices]")).toBeNull();
  expect(go).not.toHaveBeenCalled();
  for (const block of ["typing", "startup"]) {
    expect(Boolean(host.querySelector('[data-settings-block="' + block + '"]')), block).toBe(true);
  }
  expect(host.querySelector('[data-settings-block="privacy"]')).toBeNull();
});

it("omits the device jump on another place's app page too", async () => {
  here = false;
  const openComputer = vi.fn(async () => {});
  Object.assign(window, { ogb: { rail: { openComputer } } });
  await mount();
  expect(host.querySelector("[data-manage-devices]")).toBeNull();
  expect(openComputer).not.toHaveBeenCalled();
  expect(go).not.toHaveBeenCalled();
});
