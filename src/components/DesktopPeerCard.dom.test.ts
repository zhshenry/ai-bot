// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { DesktopPeerStatus } from "../../shared/desktop-peer";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
vi.mock("./AppBotAccess", () => ({ AppBotAccess: (props: { access: { server: { name: string } } }) => createElement("div", { "data-bot-access": props.access.server.name }, "Bot permissions") }));
import { DesktopAppCard } from "./DesktopAppCard";
let host: HTMLDivElement, root: Root;
const empty: DesktopPeerStatus = { supported: true, configured: false, connected: false, state: "disconnected" };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en"); fixture.api.mockReset(); fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [] } : empty);
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s opens a concise detail with original icon, no automatic connection", async id => {
  await act(async () => root.render(createElement(DesktopAppCard, { id })));
  expect(host.textContent).toContain(t("desktopPeer.sessions")); expect(host.textContent).toContain(t("desktopPeer.checkin")); expect(host.textContent).not.toContain(t("desktopApps.discoveryOnly"));
  expect(host.querySelector("img")?.getAttribute("src")).toBe(`/app-logos/${id === "qoder-cn-desktop" ? "qoder-cn" : "trae-cn"}.png`);
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});
test.each(["en", "zh"] as const)("connected detail shows account and Bot permission in %s", async language => {
  setLocale(language); fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [{ name: "qoder-cn-desktop", enabled: true }] } : { ...empty, state: "ready", configured: true, connected: true, account: "native-account", version: "0.6.9" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(host.textContent).toContain("native-account"); expect(host.textContent).toContain(t("desktopPeer.state.ready")); expect(host.querySelector('[data-bot-access="qoder-cn-desktop"]')).not.toBeNull();
});
test("compact connected row stays one action and opens the existing detail", async () => {
  fixture.api.mockResolvedValue({ ...empty, configured: true, connected: true, state: "ready" }); const open = vi.fn(), report = vi.fn();
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop", onOpen: open, onConnection: report })));
  expect(host.querySelectorAll("button")).toHaveLength(1); expect(report).toHaveBeenCalledWith(true); expect(host.textContent).not.toContain(t("desktopPeer.sessions"));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});
test("closing during connect cancels exactly that request even before POST resolves", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  let finish!: (value: DesktopPeerStatus) => void;
  fixture.api.mockImplementation((_path, init) => init.method === "POST" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(empty));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  const post = fixture.api.mock.calls.find(([, init]) => init.method === "POST")!, id = JSON.parse(post[1].body).id;
  await act(async () => root.render(null)); expect(fixture.api.mock.calls.some(([path, init]) => path === "/api/desktop-peers/qoder-cn-desktop" && init.method === "DELETE" && JSON.parse(init.body).id === id)).toBe(true);
  await act(async () => finish({ ...empty, state: "connecting", requestId: id }));
});
