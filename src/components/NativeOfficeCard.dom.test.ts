// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { NativeOfficeStatus } from "../../shared/native-office";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
import { NativeOfficeCard } from "./NativeOfficeCard";

let host: HTMLDivElement, root: Root;
const bound: NativeOfficeStatus = { id: "welink", supported: true, available: true, executable: "fixture-cli", configured: true, connected: true, account: "fixture", auth: { state: "ready" } };
const servers = { servers: [{ name: "welink", enabled: true }] };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.useFakeTimers(); setLocale("en"); fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? servers : bound);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const props = (extra = {}) => ({ id: "welink" as const, refreshKey: 0, onConnection: vi.fn(), ...extra });
const poll = () => act(async () => { await vi.advanceTimersByTimeAsync(3000); });

test.each(["en", "zh"] as const)("Tencent Meeting uses local device authorization, cancellation and status in %s", async locale => {
  setLocale(locale);
  const status: NativeOfficeStatus = { ...bound, id: "tmeet", configured: false, connected: false, account: undefined, auth: undefined };
  fixture.api.mockImplementation(async (_: string, init: RequestInit) => {
    if (init?.method === "POST") status.login = { state: "waiting", id: "request", url: "https://meeting.tencent.com/marketplace/tencentmeeting-cli-auth.html?code=fixture", qr: "data:image/gif;base64,R0lGODlh" };
    if (init?.method === "DELETE") status.login = undefined;
    return { ...status };
  });
  await act(async () => root.render(createElement(NativeOfficeCard, { ...props(), onOpen: vi.fn(), id: "tmeet" })));
  expect(host.querySelector("img")?.getAttribute("src")).toBe("/app-logos/tmeet.jpg");
  await act(async () => root.render(createElement(NativeOfficeCard, { ...props(), page: true, id: "tmeet" })));
  expect(host.querySelector("img")?.getAttribute("src")).toBe("/app-logos/tmeet.jpg");
  expect(host.textContent).toContain(t("nativeOffice.tmeetDescription"));
  expect(host.querySelector("input")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-connect]")!.click());
  const qr = () => host.querySelector<HTMLImageElement>(`img[alt="${t("nativeOffice.qr")}"]`);
  expect(qr()?.src).toBe(status.login?.qr);
  expect(host.textContent).not.toContain("code=fixture");
  await act(async () => Array.from(host.querySelectorAll("button")).find(button => button.textContent === t("mcp.auth.cancel"))!.click());
  expect(qr()).toBeNull();
  expect(host.querySelectorAll("img")).toHaveLength(1);
  expect(fixture.api).toHaveBeenCalledWith("/api/native-office/tmeet/login", expect.objectContaining({ method: "DELETE" }));
  Object.assign(status, { connected: true, configured: true, account: "Alice_1", auth: { state: "ready" } });
  await poll();
  expect(host.textContent).toContain("Alice_1");
  expect(host.textContent).not.toContain("WeLink");
  expect(host.textContent).toContain(t("apps.connected"));
});
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

test.each(["en", "zh"] as const)("keeps saved bindings and shows distinct health states in %s", async locale => {
  setLocale(locale); const report = vi.fn();
  for (const state of ["checking", "ready", "renewing", "unavailable", "needs-login", "client-closed", "account-changed"] as const) {
    fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? servers : { ...bound, connected: state === "ready", auth: { state } });
    await act(async () => root.render(createElement(NativeOfficeCard, props({ onOpen: vi.fn(), onConnection: report, refreshKey: state.length }))));
    await poll();
    expect(host.textContent).toContain(t(state === "ready" ? "apps.connected" : `nativeOffice.status.${state}`));
    expect(report).toHaveBeenLastCalledWith("welink", true);
    expect(host.querySelector("[data-app-summary] > span:last-child")?.textContent).not.toBe(t("connectors.action.connect"));
  }
});

test("shows checking before the first response and connect only after an unbound response", async () => {
  const pending = deferred<NativeOfficeStatus>();
  fixture.api.mockImplementation((path: string) => path === "/api/mcp/servers" ? Promise.resolve(servers) : pending.promise);
  await act(async () => root.render(createElement(NativeOfficeCard, props({ onOpen: vi.fn() }))));
  expect(host.textContent).toContain(t("nativeOffice.status.checking"));
  expect(host.textContent).not.toContain(t("connectors.action.connect"));
  await act(async () => pending.resolve({ ...bound, configured: false, connected: false, auth: undefined }));
  expect(host.textContent).toContain(t("connectors.action.connect"));
});

test("catalog health recovers without requesting Bot access", async () => {
  let status = { ...bound, connected: false, auth: { state: "renewing" as const } } as NativeOfficeStatus;
  fixture.api.mockImplementation(async () => status);
  await act(async () => root.render(createElement(NativeOfficeCard, props({ onOpen: vi.fn() }))));
  expect(host.textContent).toContain(t("nativeOffice.status.renewing"));
  status = bound; await poll(); expect(host.textContent).toContain(t("apps.connected"));
  expect(fixture.api.mock.calls.map(([path]) => path)).toEqual(["/api/native-office/welink", "/api/native-office/welink"]);
});

test("connected details poll health without requesting or displaying Bot access", async () => {
  await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true }))));
  await poll();
  expect(host.textContent).toContain(t("apps.connected"));
  expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  expect(fixture.api.mock.calls.map(([path]) => path)).toEqual(["/api/native-office/welink", "/api/native-office/welink"]);
});

test("successful health refresh clears an earlier transport error", async () => {
  let failed = true;
  fixture.api.mockImplementation(async (path: string) => { if (path === "/api/mcp/servers") return servers; if (failed) throw new Error("owned status failure"); return bound; });
  await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true }))));
  expect(host.textContent).toContain(t("nativeOffice.error"));
  failed = false; await poll(); expect(host.textContent).not.toContain(t("nativeOffice.error"));
});

test("a failed status refresh removes the live check while keeping the saved binding", async () => {
  let failed = false; const report = vi.fn();
  fixture.api.mockImplementation(async (path: string) => { if (path === "/api/mcp/servers") return servers; if (failed) throw new Error("owned status failure"); return bound; });
  await act(async () => root.render(createElement(NativeOfficeCard, props({ onOpen: vi.fn(), onConnection: report }))));
  expect(host.querySelector("[data-app-summary] > span:last-child svg")).not.toBeNull();
  failed = true; await poll();
  expect(host.textContent).toContain(t("nativeOffice.status.unavailable")); expect(host.querySelector("[data-app-summary] > span:last-child svg")).toBeNull();
  expect(report).toHaveBeenLastCalledWith("welink", true);
  failed = false; await poll(); expect(host.textContent).toContain(t("apps.connected")); expect(host.querySelector("[data-app-summary] > span:last-child svg")).not.toBeNull();
});

test("a delayed poll cannot restore a binding after a successful disconnect", async () => {
  const pending = deferred<NativeOfficeStatus>(); let reads = 0; const report = vi.fn();
  fixture.api.mockImplementation((path: string, init: RequestInit) => path === "/api/mcp/servers" ? Promise.resolve(servers)
    : init.method === "DELETE" ? Promise.resolve({ ...bound, configured: false, connected: false, auth: undefined })
      : ++reads === 1 ? Promise.resolve(bound) : pending.promise);
  await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true, onConnection: report }))));
  await poll();
  await act(async () => host.querySelector<HTMLButtonElement>('[data-app-action]')!.click());
  expect(fixture.api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  await act(async () => pending.resolve(bound));
  expect(report).toHaveBeenLastCalledWith("welink", false);
  expect(host.querySelector('[data-app-connect]')).not.toBeNull();
});

test("reauthorization and recheck remain distinct actions while a saved connection can be disconnected", async () => {
  for (const state of ["needs-login", "unavailable"] as const) {
    fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? servers : { ...bound, connected: false, auth: { state } });
    await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true, refreshKey: state.length }))));
    await poll();
    const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.some(button => button.textContent === t("connectors.disconnect"))).toBe(true);
    expect(buttons.some(button => button.textContent === t(state === "needs-login" ? "nativeOffice.reauthorize" : "nativeCli.rescan"))).toBe(true);
    expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  }
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});

test("keeps login and renewal diagnostics collapsed without treating an unconfirmed extension as success", async () => {
  fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? servers : { ...bound, auth: {
    state: "ready", lastReadyAt: 1800000000000, lastRecovery: { at: 1800000000000, result: "unchanged" }, nextRetryAt: 1800000300000,
  } });
  await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true }))));
  const record = [...host.querySelectorAll("details")].find(element => element.querySelector("summary")?.textContent === t("nativeOffice.connectionRecord"));
  expect(record?.open).toBe(false);
  expect(record?.textContent).toContain(t("nativeOffice.lastReady")); expect(record?.textContent).toContain(t("nativeOffice.nextRetry"));
  expect(record?.textContent).toContain(t("nativeOffice.recovery.unchanged")); expect(record?.textContent).not.toContain(t("nativeOffice.recovery.renewed"));
});

test("native file selection saves only the tool preference; cancel and reset never connect", async () => {
  const selected = "D:/Custom/UniAssistant/welink-cli.exe", picker = vi.fn(async (): Promise<string | null> => selected);
  Object.defineProperty(window, "ogb", { configurable: true, value: { pickWelinkCli: picker } });
  let status: NativeOfficeStatus = { ...bound, connected: false, configured: false, cliPath: "E:/automatic/welink-cli.exe", cliInstall: { phase: "idle" } };
  fixture.api.mockImplementation(async (path: string, init: RequestInit = {}) => {
    if (path === "/api/mcp/servers") return { servers: [] };
    if (init.method === "POST") { const body = JSON.parse(String(init.body)); status = { ...status, cliPath: body.executable || "E:/automatic/welink-cli.exe", cliSelectedPath: body.executable }; }
    return status;
  });
  const click = (key: Parameters<typeof t>[0]) => act(async () => { [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === t(key))!.click(); });
  try {
    await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true }))));
    await click("welinkCli.choose"); expect(host.textContent).toContain(selected);
    expect(fixture.api).toHaveBeenCalledWith("/api/native-office/welink/cli", expect.objectContaining({ method: "POST", body: JSON.stringify({ executable: selected }) }));
    const before = fixture.api.mock.calls.length; picker.mockResolvedValueOnce(null);
    await click("welinkCli.reselect"); expect(fixture.api.mock.calls.length).toBe(before);
    await click("welinkCli.reset"); expect(host.textContent).toContain("E:/automatic/welink-cli.exe");
    expect(fixture.api.mock.calls.some(([path]) => /connect|login/.test(path))).toBe(false);
  } finally { Reflect.deleteProperty(window, "ogb"); }
});

test("a connected WeLink user checks metadata before explicitly switching to a managed copy", async () => {
  const calls: string[] = [];
  fixture.api.mockImplementation(async (path: string, init: RequestInit = {}) => {
    if (path === "/api/mcp/servers") return servers;
    if (init.method === "POST") calls.push(path);
    return { ...bound, cliInstall: path.endsWith("/updates")
      ? { phase: "checked", path: bound.executable, current: "1.2.3", latest: "1.3.0", update: true }
      : { phase: "idle" } };
  });
  await act(async () => root.render(createElement(NativeOfficeCard, props({ page: true }))));
  await poll();
  expect(calls).toEqual([]);
  const click = (label: string) => act(async () => { [...host.querySelectorAll<HTMLButtonElement>("[data-company-cli] button")].find(b => b.textContent === label)!.click(); });
  await click(t("companyCli.check"));
  expect(calls).toEqual(["/api/native-office/welink/updates"]);
  expect(host.textContent).toContain(t("companyCli.copy"));
  await click(t("companyCli.upgrade", { version: "1.3.0" }));
  expect(fixture.api).toHaveBeenLastCalledWith("/api/native-office/welink/upgrade", expect.objectContaining({ body: JSON.stringify({ expected: "1.3.0" }) }));
});
