// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CodeAIStatus } from "../../shared/codeai";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
import { DesktopAppCard } from "./DesktopAppCard";
let host: HTMLDivElement, root: Root;
const empty: CodeAIStatus = { supported: true, configured: false, connected: false };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en"); fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [] } : empty);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

test.each(["en", "zh"] as const)("highlights chat reading and accurately limits writes in %s", async locale => {
  setLocale(locale); await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
  expect(host.textContent).toContain(t("codeai.description")); expect(host.textContent).toContain(t("codeai.limit"));
  expect(host.textContent).not.toContain(t("desktopApps.discoveryOnly")); expect(host.querySelector("img")?.getAttribute("src")).toBe("/app-logos/codeai.svg");
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});

test("a desktop reopened independently recovers in the detail view with GET requests only", async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal("ogb", { platform: "win32" });
    fixture.api.mockResolvedValueOnce({ ...empty, configured: true, standby: true, problem: "offline" })
      .mockResolvedValueOnce({ ...empty, configured: true, connected: true });
    await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
    expect(host.textContent).toContain(t("codeai.standby"));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(host.textContent).toContain(t("codeai.serviceOnly"));
    expect(host.textContent).not.toContain(t("codeai.standby"));
    expect(fixture.api.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET"]);
  } finally { vi.useRealTimers(); }
});

test("compact listing opens details and reports only verified state", async () => {
  const connected = vi.fn(), open = vi.fn(); fixture.api.mockResolvedValue({ ...empty, configured: true, connected: true });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop", onOpen: open, onConnection: connected })));
  expect(host.textContent).toContain(t("apps.connected")); expect(connected).toHaveBeenCalledWith(true); expect(fixture.api).toHaveBeenCalledTimes(1);
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});

test("a saved connection stays in the catalog while stopped and can be removed without launching", async () => {
  vi.stubGlobal("ogb", { platform: "win32" });
  const report = vi.fn(), offline = { ...empty, configured: true, standby: true, problem: "offline" };
  fixture.api.mockResolvedValueOnce(offline).mockResolvedValueOnce(offline);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop", onOpen: vi.fn(), onConnection: report })));
  expect(report).toHaveBeenCalledWith(true);
  expect(host.textContent).toContain(t("apps.connected"));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop", key: "detail" })));
  expect(host.textContent).toContain(t("codeai.standby"));
  expect(host.querySelectorAll("[data-app-action]")).toHaveLength(1);
  const button = host.querySelector<HTMLButtonElement>("button")!;
  expect(button.textContent).toBe(t("connectors.disconnect"));
  await act(async () => button.click());
  expect(fixture.api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(fixture.api.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual(["GET", "GET", "DELETE"]);
  expect(button.textContent).toBe(t("connectors.action.connect"));
});

test.each(["en", "zh"] as const)("one explicit desktop action handles launch, pending, disconnect and reconnect in %s", async locale => {
  setLocale(locale);
  vi.stubGlobal("ogb", { platform: "win32" });
  fixture.api.mockResolvedValueOnce({ ...empty, configured: true, problem: "offline" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
  const button = host.querySelector<HTMLButtonElement>("[data-app-action]")!;
  expect(host.querySelectorAll("[data-app-action]")).toHaveLength(1);
  expect(button.textContent).toBe(t("connectors.action.reconnect"));
  expect(fixture.api.mock.calls.map(c => c[0])).toEqual(["/api/codeai"]);
  let finish!: (status: CodeAIStatus) => void;
  fixture.api.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { button.click(); button.click(); });
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe(t("codeai.connecting"));
  expect(fixture.api).toHaveBeenCalledTimes(2);
  expect(fixture.api).toHaveBeenLastCalledWith("/api/codeai/connect", expect.objectContaining({ method: "POST" }));
  await act(async () => finish({ ...empty, configured: true, connected: true, windowLinked: true, windowCapabilities: { open: true, sync: true } }));
  expect(host.textContent).toContain(t("codeai.windowLinked"));
  expect(button.textContent).toBe(t("connectors.disconnect"));
  await act(async () => button.click());
  expect(fixture.api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(fixture.api).toHaveBeenLastCalledWith("/api/codeai", expect.objectContaining({ method: "DELETE" }));
  expect(host.textContent).toContain(t("codeai.autoConnect"));
  expect(button.textContent).toBe(t("connectors.action.connect"));
  fixture.api.mockResolvedValueOnce({ ...empty, configured: true, connected: true });
  await act(async () => button.click());
  expect(fixture.api).toHaveBeenLastCalledWith("/api/codeai/connect", expect.objectContaining({ method: "POST" }));
  expect(host.textContent).toContain(t("codeai.connected"));
  expect(host.textContent).toContain(t("codeai.serviceOnly"));
  expect(button.textContent).toBe(t("connectors.disconnect"));
  expect(host.querySelectorAll("[data-app-action]")).toHaveLength(1);
});

test.each([
  [{ open: true, sync: false }, "codeai.windowOpenOnly"],
  [{ open: false, sync: true }, "codeai.windowSyncOnly"],
  [{ open: false, sync: false }, "codeai.windowUnsupported"],
  [undefined, "codeai.windowChecking"],
] as const)("reports partial window support separately from the API connection: %s", async (windowCapabilities, key) => {
  vi.stubGlobal("ogb", { platform: "win32" });
  fixture.api.mockResolvedValue({ ...empty, configured: true, connected: true, windowLinked: true, windowCapabilities });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
  expect(host.textContent).toContain(t("codeai.connected"));
  expect(host.querySelectorAll("details:not([open])")).toHaveLength(1);
  expect(host.querySelector<HTMLDetailsElement>("[data-connection-block]")?.open).toBe(true);
  expect(host.querySelector("[data-codeai-window]")?.textContent).toBe(t(key));
  expect(host.querySelectorAll("[data-app-action]")).toHaveLength(1);
  expect(host.querySelector("button")?.textContent).toBe(t("connectors.disconnect"));
});

test("connecting and disconnecting uses only the CodeAI endpoint without displaying Bot access", async () => {
  vi.stubGlobal("ogb", { platform: "win32", remoteClient: { active: true } });
  let connected = false;
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
    if (path === "/api/mcp/servers") return { servers: connected ? [{ name: "codeai", enabled: true }] : [] };
    if (init.method === "POST") connected = true; if (init.method === "DELETE") connected = false;
    return { ...empty, configured: connected, connected };
  });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(host.querySelector("[data-app-bot-access]")).toBeNull(); expect(host.textContent).toContain(t("codeai.connected"));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  expect(fixture.api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(fixture.api.mock.calls.map(([path, init]) => [path, init.method ?? "GET"])).toEqual([["/api/codeai", "GET"], ["/api/codeai", "POST"], ["/api/codeai", "DELETE"]]);
});

test("closing a pending detail aborts its request and ignores a late connection response", async () => {
  const report = vi.fn(); await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop", onConnection: report })));
  let finish!: (value: CodeAIStatus) => void; fixture.api.mockImplementation((path: string, init: RequestInit) => init.method === "POST" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(path === "/api/mcp/servers" ? { servers: [] } : empty));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  const call = fixture.api.mock.calls.find(([, init]) => init.method === "POST")!;
  await act(async () => root.render(null)); expect(call[1].signal.aborted).toBe(true);
  await act(async () => finish({ ...empty, connected: true, configured: true })); expect(report).not.toHaveBeenCalledWith(true);
});

test("an authorization requirement is shown as authorization rather than missing installation", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
  fixture.api.mockRejectedValue({ body: { problem: "auth" } });
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(host.textContent).toContain(t("codeai.problem.auth")); expect(host.textContent).not.toContain(t("codeai.error"));
});
