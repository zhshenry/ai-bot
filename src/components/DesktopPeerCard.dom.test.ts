// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { DesktopPeerStatus } from "../../shared/desktop-peer";

const fixture = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn(async () => {}) }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: fixture.open }));
vi.mock("./AppBotAccess", () => ({ AppBotAccess: (props: { access: { server: { name: string } } }) => createElement("div", { "data-bot-access": props.access.server.name }, "Bot permissions") }));
import { DesktopAppCard } from "./DesktopAppCard";
let host: HTMLDivElement, root: Root;
const empty: DesktopPeerStatus = { supported: true, configured: false, connected: false, state: "disconnected" };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en"); fixture.api.mockReset(); fixture.open.mockClear(); fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [] } : empty);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s opens a concise detail with original icon, no automatic connection", async id => {
  await act(async () => root.render(createElement(DesktopAppCard, { id })));
  for (const key of ["desktopPeer.sessions", "desktopPeer.checkin"] as const) {
    const [name, ...actions] = t(key).split(" · ");
    expect(host.textContent).toContain(name); expect(host.textContent).toContain(actions.join(" · "));
  }
  expect(host.textContent).not.toContain(t("desktopApps.discoveryOnly"));
  expect(host.querySelector("img")?.getAttribute("src")).toBe(`/app-logos/${id === "qoder-cn-desktop" ? "qoder-cn" : "trae-cn"}.png`);
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});
test.each(["en", "zh"] as const)("connected detail shows account and Bot permission in %s", async language => {
  setLocale(language); fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [{ name: "qoder-cn-desktop", enabled: true }] } : { ...empty, state: "ready", configured: true, connected: true, account: "native-account", version: "0.6.9" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(host.textContent).toContain("native-account"); expect(host.textContent).toContain(t("desktopPeer.state.ready"));
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("ready");
  expect(host.querySelector('[data-bot-access="qoder-cn-desktop"]')).not.toBeNull();
});
test("compact connected row stays one action and opens the existing detail", async () => {
  fixture.api.mockResolvedValue({ ...empty, configured: true, connected: true, state: "ready" }); const open = vi.fn(), report = vi.fn();
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop", onOpen: open, onConnection: report })));
  expect(host.querySelectorAll("button")).toHaveLength(1); expect(report).toHaveBeenCalledWith(true); expect(host.textContent).not.toContain(t("desktopPeer.sessions"));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});
test.each(["en", "zh"] as const)("native compatibility and login problems explain the next action in %s", async language => {
  setLocale(language);
  for (const problem of ["version", "protocol", "login", "restart", "changed"] as const) {
    fixture.api.mockResolvedValue({ ...empty, problem, version: "3.4.33" });
    await act(async () => root.render(createElement(DesktopAppCard, { key: problem, id: "trae-cn-desktop" })));
    expect(host.textContent).toContain(t(`desktopPeer.problem.${problem}`, { version: "3.4.33" }));
    expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("attention");
    expect(host.querySelector('[data-bot-access="trae-cn-desktop"]')).toBeNull();
  }
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});
test("closing during connect cancels exactly that request even before POST resolves", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  let finish!: (value: DesktopPeerStatus) => void;
  fixture.api.mockImplementation((_path, init) => init.method === "POST" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(empty));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  const post = fixture.api.mock.calls.find(([, init]) => init.method === "POST")!, id = JSON.parse(post[1].body).id;
  await act(async () => root.render(null)); expect(fixture.api.mock.calls.some(([path, init]) => path === "/api/desktop-peers/qoder-cn-desktop/checkin/login" && init.method === "DELETE" && JSON.parse(init.body).id === id)).toBe(true);
  await act(async () => finish({ ...empty, state: "connecting", requestId: id }));
});

test.each(["en", "zh"] as const)("check-in remains connected with Desktop closed and opens only browser authorization in %s", async language => {
  setLocale(language);
  fixture.api.mockImplementation(async (path: string, init: any) => path === "/api/mcp/servers" ? { servers: [{ name: "trae-cn-desktop", enabled: true }] }
    : init.method === "POST" ? { supported: true, configured: false, connected: false, auth: "needs-login", login: { id: JSON.parse(init.body).id, state: "waiting", url: "https://www.trae.cn/authorization" } }
    : { ...empty, configured: true, checkin: { supported: true, configured: true, connected: true, auth: "ready", account: { id: "owner", name: "Check-in account" } } });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  expect(host.textContent).toContain(t("desktopPeer.signin.ready")); expect(host.textContent).toContain(t("desktopPeer.signin.desktop"));
  expect(host.textContent).not.toMatch(/CSV/); expect(host.querySelector('[data-bot-access="trae-cn-desktop"]')).not.toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  fixture.api.mockImplementation(async (_path: string, init: any) => ({ supported: true, configured: false, connected: false, auth: "needs-login", login: { id: JSON.parse(init.body).id, state: "waiting", url: "https://www.trae.cn/authorization" } }));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  expect(fixture.api.mock.calls.some(([path, init]) => init.method === "POST" && path === "/api/desktop-peers/trae-cn-desktop/checkin/login")).toBe(true);
  expect(fixture.api.mock.calls.some(([path, init]) => init.method === "POST" && path === "/api/desktop-peers/trae-cn-desktop")).toBe(false);
  expect(fixture.open).toHaveBeenCalledWith("https://www.trae.cn/authorization");
});

test("desktop control retains its separate native connection action", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-peer-desktop-action]")!.click());
  expect(fixture.api.mock.calls.some(([path, init]) => init.method === "POST" && path === "/api/desktop-peers/qoder-cn-desktop")).toBe(true);
  expect(fixture.open).not.toHaveBeenCalled();
});
