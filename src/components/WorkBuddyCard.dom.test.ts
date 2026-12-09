// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: fixture.open }));
vi.mock("./AppBotAccess", () => ({ AppBotAccess: (props: { access: { server: { name: string } } }) => createElement("div", { "data-bot-access": props.access.server.name }, "Bot permissions") }));
import { DesktopAppCard } from "./DesktopAppCard";
let host: HTMLDivElement, root: Root;
const empty: WorkBuddyStatus = { supported: true, configured: false, connected: false, auth: "needs-login" };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en"); fixture.api.mockReset(); fixture.open.mockReset();
  fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [] } : empty);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
test.each(["en", "zh"] as const)("shows an account connection rather than installation-only status in %s", async locale => {
  setLocale(locale); await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  expect(host.textContent).toContain(t("workbuddy.description")); expect(host.textContent).toContain(t("workbuddy.local.read")); expect(host.textContent).not.toContain(t("desktopApps.discoveryOnly"));
  expect(host.querySelector("img")?.getAttribute("src")).toBe("/app-logos/workbuddy.png"); expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});
test("the compact card reports verified connection state without granting access", async () => {
  const connected = vi.fn(), open = vi.fn(); fixture.api.mockResolvedValue({ ...empty, configured: true, connected: true, auth: "ready" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop", onOpen: open, onConnection: connected })));
  expect(host.textContent).toContain(t("apps.connected")); expect(connected).toHaveBeenCalledWith(true); expect(fixture.api).toHaveBeenCalledTimes(2);
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});
test("browser login uses an owned ID and closing before its response cancels that same attempt", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  let finish!: (value: WorkBuddyStatus) => void;
  fixture.api.mockImplementation((path: string, init: RequestInit) => init.method === "POST" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(path === "/api/mcp/servers" ? { servers: [] } : empty));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  const posted = fixture.api.mock.calls.find(([, init]) => init.method === "POST")!, id = JSON.parse(posted[1].body).id;
  await act(async () => root.render(null));
  expect(fixture.api.mock.calls.some(([path, init]) => path === "/api/workbuddy/login" && init.method === "DELETE" && JSON.parse(init.body).id === id)).toBe(true);
  await act(async () => finish({ ...empty, login: { id, state: "waiting", url: "https://www.workbuddy.cn/authorize" } })); expect(fixture.open).not.toHaveBeenCalled();
});
test("connected detail shows Bot permissions and separates check-in from Desktop chats", async () => {
  fixture.api.mockImplementation(async (path: string) => path === "/api/workbuddy/desktop" ? empty : path === "/api/mcp/servers" ? { servers: [{ name: "workbuddy", enabled: true }] } : { ...empty, connected: true, configured: true, auth: "ready", account: { id: "wb-fixture", name: "Fixture" }, checkin: { status: "ready" } });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  expect(host.textContent).toContain("wb-fixture"); expect(host.textContent).toContain(t("workbuddy.checkin.ready")); expect(host.querySelector("[data-bot-access]")).not.toBeNull();
  expect(host.textContent).toContain(t("desktopApps.pending")); expect(host.textContent).toContain(t("workbuddy.usage"));
});

test("local history connects without check-in login and exposes independent Bot access", async () => {
  let connected = false;
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
    if (path === "/api/workbuddy/desktop") { if (init.method === "POST") connected = true; if (init.method === "DELETE") connected = false; return { supported: true, configured: connected, connected, ...(connected ? { account: "local-account" } : {}) }; }
    return path === "/api/mcp/servers" ? { servers: connected ? [{ name: "workbuddy-desktop", enabled: true }] : [] } : empty;
  });
  const report = vi.fn(); await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop", onConnection: report })));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-workbuddy-local-action]")!.click());
  expect(host.textContent).toContain("local-account"); expect(report).toHaveBeenLastCalledWith(true);
  expect(host.querySelector('[data-bot-access="workbuddy-desktop"]')).not.toBeNull(); expect(host.querySelector('[data-bot-access="workbuddy"]')).toBeNull();
  expect(fixture.api.mock.calls.some(([path]) => path === "/api/workbuddy/login")).toBe(false);
});
