// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CodeAIStatus } from "../../shared/codeai";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
vi.mock("./AppBotAccess", () => ({ AppBotAccess: () => createElement("div", { "data-bot-access": "codeai" }, "Bot permissions") }));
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

test("compact listing opens details and reports only verified state", async () => {
  const connected = vi.fn(), open = vi.fn(); fixture.api.mockResolvedValue({ ...empty, configured: true, connected: true });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop", onOpen: open, onConnection: connected })));
  expect(host.textContent).toContain(t("apps.connected")); expect(connected).toHaveBeenCalledWith(true); expect(fixture.api).toHaveBeenCalledTimes(1);
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});

test("connecting and disconnecting refreshes Bot access without exposing session contents", async () => {
  let connected = false;
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
    if (path === "/api/mcp/servers") return { servers: connected ? [{ name: "codeai", enabled: true }] : [] };
    if (init.method === "POST") connected = true; if (init.method === "DELETE") connected = false;
    return { ...empty, configured: connected, connected };
  });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "codeai-desktop" })));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(host.querySelector("[data-bot-access]")).not.toBeNull(); expect(host.textContent).toContain(t("codeai.connected"));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(host.querySelector("[data-bot-access]")).toBeNull();
  expect(fixture.api.mock.calls.every(([path]) => !path.includes("sessions"))).toBe(true);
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
