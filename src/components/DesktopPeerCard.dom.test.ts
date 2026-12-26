// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { DesktopPeerStatus } from "../../shared/desktop-peer";

const fixture = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn(async () => {}) }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: fixture.open }));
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
test.each(["en", "zh"] as const)("connected detail shows account without a Bot list in %s", async language => {
  setLocale(language); fixture.api.mockImplementation(async (path: string) => path === "/api/mcp/servers" ? { servers: [{ name: "qoder-cn-desktop", enabled: true }] } : { ...empty, state: "ready", configured: true, connected: true, account: "native-account", version: "0.6.9" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(host.textContent).toContain("native-account"); expect(host.textContent).toContain(t("desktopPeer.state.ready"));
  expect(host.querySelector("[data-connection-block] [data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("progress");
  expect(host.querySelector("[data-connection-block] [role=status]")?.textContent).toBe(t("hub.partial"));
  expect(host.querySelector("[data-connection-kind=desktop] [data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("ready");
  expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  expect(fixture.api.mock.calls.some(([path]) => path === "/api/mcp/servers")).toBe(false);
});
const qoder = {
  ...empty, installed: true, configured: true, onDemand: true, desktopConfigured: true, account: "desktop-account", version: "0.6.11",
  checkin: { supported: true, configured: true, connected: true, auth: "ready", account: { id: "owner", name: "OnOSaN" } },
} satisfies DesktopPeerStatus;

test.each(["zh", "en"] as const)("Qoder separates daily check-in and desktop status and folds technical details in %s", async language => {
  setLocale(language);
  fixture.api.mockResolvedValue(qoder);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect([...host.querySelectorAll("h4")].map(el => el.textContent)).toEqual([t("apps.detail.capabilities"), t("apps.detail.status"), t("apps.detail.tips")]);
  const rows = host.querySelectorAll<HTMLDetailsElement>('[data-app-detail-section="status"] [data-connection-row] > details');
  expect(host.querySelectorAll("[data-app-detail-section=status] details")).toHaveLength(3);
  expect(host.querySelector<HTMLDetailsElement>("[data-app-detail-section=status] [data-connection-block]")?.open).toBe(true);
  expect(host.querySelector("[data-app-detail-section=status] [data-connection-block] summary")?.textContent).toContain(t("hub.sourceDesktop"));
  expect(rows).toHaveLength(2);
  const [checkin, desktop] = [...rows].map(row => row.querySelector("summary")!.textContent!);
  expect(checkin).toContain("OnOSaN");
  expect(checkin).toContain(t("apps.connected"));
  expect(desktop).toContain(t("desktopDetail.authorized"));
  expect(desktop).toContain(t("desktopDetail.onDemand"));
  expect(desktop).not.toContain("desktop-account");
  expect(rows[1]!.open).toBe(false);
  expect(rows[1]!.textContent).toContain("desktop-account");
  expect(rows[1]!.textContent).toContain("0.6.11");
  expect(rows[1]!.textContent).toContain("0.6.9");
  expect(host.textContent).not.toMatch(/TRAE/i);
  const tips = host.querySelector('[data-app-detail-section="tips"]')!;
  expect(tips.querySelectorAll("li")).toHaveLength(2);
  await act(async () => tips.querySelector("button")!.click());
  expect(tips.textContent).toContain(t("desktopPeer.permission"));
  await act(async () => tips.querySelector("button")!.click());
  expect(tips.querySelectorAll("li")).toHaveLength(2);
  expect(fixture.api.mock.calls.every(([, init]) => !init.method || init.method === "GET")).toBe(true);
});

test.each(["zh", "en"] as const)("TRAE folds its own connection info and keeps IDE guidance in %s", async language => {
  setLocale(language);
  fixture.api.mockResolvedValue({ ...qoder, version: "3.4.33" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  const rows = host.querySelectorAll("[data-connection-row] > details");
  expect(rows).toHaveLength(2);
  expect(rows[0]!.querySelector("summary")!.textContent).toContain("OnOSaN");
  expect(rows[1]!.querySelector("summary")!.textContent).not.toContain("desktop-account");
  expect(rows[1]!.textContent).toContain("3.4.33");
  const tips = host.querySelector('[data-app-detail-section="tips"]')!;
  expect(tips.querySelectorAll("li")).toHaveLength(2);
  expect(tips.textContent).toContain("IDE");
  await act(async () => tips.querySelector("button")!.click());
  expect(tips.textContent).toContain(t("desktopPeer.permission"));
  expect(host.textContent).not.toMatch(/Qoder|0\.6\.9/i);
});

for (const id of ["qoder-cn-desktop", "trae-cn-desktop"] as const) {
  test.each(["checkin", "desktop", "all"])(id + " confirms before disconnecting %s and confines deletion to the selected scope", async target => {
    fixture.api.mockResolvedValue(qoder);
    await act(async () => root.render(createElement(DesktopAppCard, { id })));
    const row = host.querySelectorAll("[data-connection-kind]")[target === "desktop" ? 1 : 0]!;
    const button = target === "all" ? host.querySelector<HTMLButtonElement>("[data-app-action]")! : row.querySelector("button")!;
    const requests = () => fixture.api.mock.calls.filter(([, init]) => init.method === "DELETE").map(([path]) => path);
    const actions = () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button');
    await act(async () => button.click());
    expect(actions()).toHaveLength(2);
    if (id === "trae-cn-desktop") expect(document.body.textContent).not.toMatch(/Qoder/i);
    await act(async () => actions()[0]!.click());
    expect(requests()).toEqual([]);
    await act(async () => button.click());
    await act(async () => actions()[1]!.click());
    const path = "/api/desktop-peers/" + id;
    expect(requests()).toEqual(target === "all" ? [path + "/checkin", path] : [target === "checkin" ? path + "/checkin" : path]);
  });
}

test.each(["zh", "en"] as const)("TRAE distinguishes local device, expired login and provider denial in %s", async language => {
  setLocale(language);
  const messages = new Set<string>();
  for (const problem of ["device", "auth", "denied"] as const) {
    fixture.api.mockResolvedValue({ ...qoder, checkin: { ...qoder.checkin, connected: false, problem } });
    await act(async () => root.render(createElement(DesktopAppCard, { key: problem, id: "trae-cn-desktop" })));
    const message = t(`desktopPeer.signin.problem.${problem}`);
    expect(host.textContent).toContain(message);
    expect(message).not.toContain("desktopPeer.");
    expect(host.textContent).not.toContain(t("desktopPeer.error"));
    messages.add(message);
  }
  expect(messages.size).toBe(3);
});

test("Qoder keeps login problems visible above the folded controls", async () => {
  fixture.api.mockResolvedValue({ ...qoder, problem: "restart", checkin: { ...qoder.checkin, connected: false, problem: "auth" } });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  const alerts = [...host.querySelectorAll('[role="alert"]')].filter(el => !el.closest("details:not([open])")).map(el => el.textContent);
  expect(host.querySelector<HTMLDetailsElement>('[data-connection-kind="checkin"] > details')?.open).toBe(false);
  expect(alerts).toContain(t("desktopPeer.signin.problem.auth"));
  expect(alerts).toContain(t("desktopPeer.problem.restart"));
});

test("Qoder keeps the browser login link visible and cancels only the pending sign-in", async () => {
  const login = { id: "web-login", state: "waiting", url: "https://example.invalid/authorize" };
  fixture.api.mockResolvedValue({ ...qoder, checkin: { ...qoder.checkin, connected: false, login } });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  const link = host.querySelector<HTMLButtonElement>("[data-peer-checkin-status] [role=status] button")!;
  expect(link.closest("details:not([open])")).toBeNull();
  await act(async () => link.click());
  expect(fixture.open).toHaveBeenCalledWith(login.url);
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  const requests = fixture.api.mock.calls.filter(([, init]) => init.method === "DELETE");
  expect(requests).toHaveLength(1);
  expect(requests[0]![0]).toBe("/api/desktop-peers/qoder-cn-desktop/checkin/login");
  expect(JSON.parse(requests[0]![1].body)).toEqual({ id: login.id });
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
    expect(host.querySelector("[data-app-bot-access]")).toBeNull();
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
  expect(host.textContent).not.toMatch(/CSV/); expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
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

test.each(["trae-cn-desktop", "qoder-cn-desktop"] as const)("%s requests only selected permissions without launching Desktop", async id => {
  fixture.api.mockImplementation(async () => ({ ...empty, installed: true }));
  await act(async () => root.render(createElement(DesktopAppCard, { id })));
  expect(host.querySelector("select")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  const posts = fixture.api.mock.calls.filter(([, init]) => init.method === "POST");
  expect(posts).toHaveLength(1);
  expect(posts[0][0]).toBe("/api/desktop-peers/" + id + "/checkin/login");
  expect(JSON.parse(posts[0][1].body).onDemand).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>('[data-connection-kind="checkin"] button')!.click());
  expect(fixture.api.mock.calls.at(-1)![0]).toBe("/api/desktop-peers/" + id + "/checkin/login");
  expect(JSON.parse(fixture.api.mock.calls.at(-1)![1].body).onDemand).toBeUndefined();
  await act(async () => host.querySelector<HTMLButtonElement>('[data-connection-kind="desktop"] [data-peer-desktop-action]')!.click());
  expect(fixture.api.mock.calls.at(-1)![0]).toBe("/api/desktop-peers/" + id);
  expect(JSON.parse(fixture.api.mock.calls.at(-1)![1].body).onDemand).toBeUndefined();
  await act(async () => host.querySelector<HTMLButtonElement>('[data-connection-kind="desktop"] [data-enable-chats]')!.click());
  expect(fixture.api.mock.calls.at(-1)![0]).toBe("/api/desktop-peers/" + id);
  expect(JSON.parse(fixture.api.mock.calls.at(-1)![1].body).onDemand).toBe(true);
});

test.each(["trae-cn-desktop", "qoder-cn-desktop"] as const)("%s keeps manual connections until explicit opt-in", async id => {
  fixture.api.mockImplementation(async (_path: string, init: RequestInit) => ({ ...empty, installed: true, configured: true, connected: true, state: "ready", onDemand: init.method === "POST" }));
  await act(async () => root.render(createElement(DesktopAppCard, { id })));
  const button = host.querySelector<HTMLButtonElement>("[data-enable-chats]")!;
  expect(button.textContent).toBe(t("desktopScope.control"));
  await act(async () => button.click());
  const calls = fixture.api.mock.calls.filter(([, init]) => ["POST", "DELETE"].includes(init.method));
  expect(calls).toHaveLength(1);
  expect(calls[0][1].method).toBe("POST");
  expect(JSON.parse(calls[0][1].body).onDemand).toBe(true);
  expect(host.querySelector("[data-enable-chats]")).toBeNull();
});
