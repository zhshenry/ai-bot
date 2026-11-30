// @vitest-environment happy-dom
// The Status rows on This computer: each says its state, goes where it is dealt with, and asks only this computer.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NATIVE_APPS } from "../../../shared/native-cli";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  ctx: {} as Record<string, unknown>,
  capabilities: {} as Record<string, unknown>,
  ready: true,
  go: vi.fn(),
  dispatch: vi.fn(),
  instances: [] as Array<{ instanceId?: string; driverKind?: string; nativeConfig?: object; snapshot: { state: string; version?: string } }>,
  config: {} as Record<string, unknown>,
  requests: [] as string[],
  networkState: vi.fn(),
  retry: vi.fn(),
}));

vi.mock("./settings-shell", () => ({ useSettingsShell: () => ({ ctx: fx.ctx, go: fx.go }) }));
vi.mock("../DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: fx.capabilities, ready: fx.ready }) }));
vi.mock("@/state/store-select", () => ({
  useStoreDispatch: () => fx.dispatch,
  useStoreSelector: (select: (state: unknown) => unknown) => select({ instances: fx.instances, config: fx.config }),
}));
const { PlaceStatusRows } = await import("./PlaceStatusRows");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root | null = null;
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const mount = async () => {
  root = createRoot(host);
  await act(async () => { root!.render(createElement("div", { "data-settings-rows": "" }, createElement(PlaceStatusRows))); });
  await settle();
};
const row = (name: string) => host.querySelector<HTMLElement>(`[data-glance='${name}']`)!;
const rows = () => Array.from(host.querySelectorAll("[data-glance]")).map((node) => node.getAttribute("data-glance"));
const tone = (name: string) => row(name).querySelector(".bg-success") ? "success" : row(name).querySelector(".bg-warning") ? "warning" : null;
const nativePrograms = (available: number) => NATIVE_APPS.map((app, index) => ({ instanceId: app.instanceId, driverKind: app.driverKind,
  nativeConfig: { directory: "fixture", directoryExists: true, state: "detected" }, snapshot: index < available ? { state: "available", version: "1.0" } : { state: "unavailable" } }));
const windows = (localComputer: object) => ({ host: { platform: "win32", label: "Windows" }, localComputer: { available: false, enabled: false, status: "unavailable", ...localComputer } });

beforeEach(() => {
  setLocale("en");
  fx.ctx = { desktop: true, client: false, here: true, admin: true };
  fx.capabilities = windows({ available: true });
  fx.ready = true;
  fx.go.mockReset();
  fx.dispatch.mockReset();
  fx.instances = [...nativePrograms(3), { instanceId: "codex-api", driverKind: "codex", snapshot: { state: "available", version: "1.0" } }];
  fx.config = {};
  fx.requests = [];
  fx.networkState = vi.fn(async () => ({ kind: "intranet" }));
  fx.retry = vi.fn(async () => ({}));
  Object.assign(window, { ogb: { networkEnvironment: { state: (force?: boolean) => fx.networkState(force) }, localControl: { retry: fx.retry } } });
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    fx.requests.push(String(input instanceof Request ? input.url : input));
    return Promise.resolve(new Response("{}"));
  });
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
  vi.unstubAllGlobals();
});

it("on this computer's own page in the desktop app, the runtime rows retain their status and CLI connection entry", async () => {
  await mount();
  expect(rows()).toEqual(["cli", "screen-control"]);
  expect(row("cli").textContent).toBe("Local AI applications3 / 11 programs detected");
  expect(tone("cli")).toBe("success");
  expect(row("screen-control").textContent).toBe("Screen controlRunning");
  expect(row("screen-control").querySelector("button"), "nothing to start while it runs").toBeNull();
  await act(async () => row("cli").click());
  expect(fx.go).not.toHaveBeenCalled();
  expect(fx.dispatch.mock.calls.map(([action]) => action)).toEqual([
    { type: "toggleAppSettings", open: false }, { type: "togglePlugins", open: true, surface: "local-ai" },
  ]);
  await act(async () => window.dispatchEvent(new Event("focus")));
  await settle();
  expect(fx.requests).toEqual([]);
});

it("a Windows PC whose screen control isn't running says what to do and starts it from the row", async () => {
  fx.capabilities = windows({ reasonCode: "cua-driver-blocked", message: "cua-driver binary not found" });
  await mount();
  expect(row("screen-control").textContent).toContain("Not running");
  expect(row("screen-control").textContent).toContain("Windows Security may have stopped it");
  expect(row("screen-control").textContent, "never the part underneath").not.toContain("cua-driver binary not found");
  expect(tone("screen-control")).toBe("warning");
  let finish!: () => void;
  fx.retry.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  await act(async () => row("screen-control").querySelector("button")!.click());
  const button = row("screen-control").querySelector("button")!;
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe("Starting screen control…");
  await act(async () => finish());
  await settle();
  expect(row("screen-control").querySelector("button")!.textContent).toBe("Start screen control");
  fx.retry.mockRejectedValue(new Error("The helper could not be started."));
  await act(async () => row("screen-control").querySelector("button")!.click());
  await settle();
  expect(row("screen-control").querySelector(".text-danger")?.textContent).toBe("The helper could not be started.");
});

it("before the desktop app has read what this PC can do, the row only says it is checking", async () => {
  fx.capabilities = windows({});
  fx.ready = false;
  await mount();
  expect(row("screen-control").textContent).toBe("Screen controlChecking…");
  expect(row("screen-control").querySelector("button")).toBeNull();
});

it("on another computer's page, in a browser tab and in client mode, nothing of this computer is asked or shown", async () => {
  for (const ctx of [{ here: false }, { desktop: false, here: false }, { here: false, client: true }]) {
    Object.assign(fx.ctx, ctx);
    await mount();
    expect(rows(), JSON.stringify(ctx)).toEqual(ctx.client ? [] : ["cli"]);
    await act(async () => root!.unmount());
    root = null;
  }
  expect(fx.requests).toEqual([]);
  expect(fx.networkState).not.toHaveBeenCalled();
});

it("a team member sees that local AI applications are managed by an admin", async () => {
  Object.assign(fx.ctx, { admin: false });
  await mount();
  expect(rows()).not.toContain("private-desktop");
  expect(row("cli").textContent).toBe("Local AI applicationsSet by an admin");
});

it("distinguishes detected native programs from missing programs", async () => {
  fx.instances = nativePrograms(0);
  await mount();
  expect(row("cli").textContent).toBe("Local AI applicationsNo local program found");
  expect(tone("cli")).toBe("warning");
  await act(async () => root!.unmount());
  root = null;
  fx.instances = Array.from({ length: 7 }, () => ({ snapshot: { state: "unavailable" as const } }));
  await mount();
  expect(row("cli").textContent).toBe("Local AI applicationsNo local program found");
  await act(async () => root!.unmount());
  root = null;
  fx.instances = [];
  await mount();
  expect(row("cli").textContent).toBe("Local AI applicationsChecking this computer…");
});

it("leaves network status on the device card without rendering or probing it in the runtime rows", async () => {
  await mount();
  expect(rows()).not.toContain("network");
  expect(fx.networkState).not.toHaveBeenCalled();
});
