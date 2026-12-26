// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: fixture.open }));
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
  expect([...host.querySelectorAll("[data-capability-name]")].map(n => n.textContent)).toEqual([t("desktopPeer.sessions"), t("desktopPeer.checkin")].map(line => line.split(" · ")[0]));
  expect(host.textContent).toContain(t("workbuddy.local.read")); expect(host.textContent).not.toContain(t("desktopApps.discoveryOnly"));
  expect(host.querySelector("img")?.getAttribute("src")).toBe("/app-logos/workbuddy.png"); expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});
test.each(["en", "zh"] as const)("shows distinct WorkBuddy control failure reasons in %s while preserving history and check-in", async locale => {
  setLocale(locale);
  for (const problem of ["version", "protocol", "timeout", "login", "account", "restart", "changed", "offline"] as const) {
    fixture.api.mockImplementation(async (path: string) => path === "/api/workbuddy/desktop" ? { supported: true, configured: true, connected: true, account: "fixture-user", control: { connected: false, problem } } : path === "/api/mcp/servers" ? { servers: [] } : { ...empty, connected: true, account: { id: "checkin-account" } });
    await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop", key: problem })));
    expect(host.querySelector("[data-workbuddy-control-status]")?.textContent).toBe(t(`workbuddy.control.problem.${problem}`));
    expect(host.querySelector("[data-workbuddy-control-status]")?.getAttribute("role")).toBe("alert");
    expect(host.textContent).toContain(t("workbuddy.local.connected")); expect(host.textContent).toContain("checkin-account");
  }
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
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
test("connected detail omits Bot permissions and separates check-in from Desktop chats", async () => {
  fixture.api.mockImplementation(async (path: string) => path === "/api/workbuddy/desktop" ? empty : path === "/api/mcp/servers" ? { servers: [{ name: "workbuddy", enabled: true }] } : { ...empty, connected: true, configured: true, auth: "ready", account: { id: "wb-fixture", name: "Fixture" }, checkin: { status: "ready" } });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  expect(host.textContent).toContain("wb-fixture"); expect(host.textContent).toContain(t("workbuddy.checkin.ready")); expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  expect(fixture.api.mock.calls.some(([path]) => path === "/api/mcp/servers")).toBe(false);
  expect(host.textContent).toContain(t("workbuddy.control.usage")); expect(host.querySelector("[data-workbuddy-control-action]")).not.toBeNull();
  const tips = host.querySelector('[data-app-detail-section="tips"]')!;
  expect(tips.querySelectorAll("li")).toHaveLength(2);
  expect(tips.textContent).toContain(t("workbuddy.tips.daily"));
  expect(tips.textContent).toContain(t("workbuddy.tips.chat"));
  await act(async () => tips.querySelector("button")!.click());
  expect(tips.textContent).toContain(t("workbuddy.tips.busy"));
  expect(tips.textContent).toContain(t("workbuddy.tips.restart"));
});

test("local history connects without check-in login without requesting Bot access", async () => {
  let connected = false;
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
    if (path === "/api/workbuddy/desktop") { if (init.method === "POST") connected = true; if (init.method === "DELETE") connected = false; return { supported: true, configured: connected, connected, ...(connected ? { account: "local-account" } : {}) }; }
    return path === "/api/mcp/servers" ? { servers: connected ? [{ name: "workbuddy-desktop", enabled: true }] : [] } : empty;
  });
  const report = vi.fn(); await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop", onConnection: report })));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-workbuddy-local-action]")!.click());
  expect(host.textContent).toContain("local-account"); expect(report).toHaveBeenLastCalledWith(true);
  expect(host.querySelector("[data-app-bot-access]")).toBeNull();
  expect(fixture.api.mock.calls.some(([path]) => path === "/api/workbuddy/login")).toBe(false);
});

test("desktop control connects the local account once and cancels the same pending request", async () => {
  let localConnected = false, requestId: string | undefined;
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
    if (path === "/api/workbuddy/desktop") { if (init.method === "POST") localConnected = true; return { supported: true, configured: localConnected, connected: localConnected }; }
    if (path === "/api/workbuddy/desktop/control") { requestId = init.method === "POST" ? JSON.parse(init.body as string).id : undefined; return { supported: true, configured: true, connected: true, control: { connected: false, ...(requestId ? { starting: true, requestId } : {}) } }; }
    return path === "/api/mcp/servers" ? { servers: [] } : empty;
  });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-workbuddy-control-action]")!.click());
  expect(fixture.api.mock.calls.some(([path, init]) => path.endsWith("/control") && init.method === "POST")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(host.textContent).toContain(t("workbuddy.control.starting"));
  const started = fixture.api.mock.calls.find(([path, init]) => path.endsWith("/control") && init.method === "POST")!, id = JSON.parse(started[1].body).id;
  expect(id).toMatch(/^[a-f0-9-]{36}$/); expect(fixture.api.mock.calls.filter(([path, init]) => path === "/api/workbuddy/desktop" && init.method === "POST")).toHaveLength(1);
  await act(async () => host.querySelector<HTMLButtonElement>("[data-workbuddy-control-action]")!.click());
  expect(fixture.api.mock.calls.some(([path, init]) => path.endsWith("/control") && init.method === "DELETE" && JSON.parse(init.body).id === id)).toBe(true);
  expect(fixture.api.mock.calls.some(([path]) => path === "/api/workbuddy/login")).toBe(false);
});

test("closing a pending desktop control connection cancels its owned request without disconnecting history", async () => {
  let finish!: (value: unknown) => void;
  fixture.api.mockImplementation((path: string, init: RequestInit) => path.endsWith("/control") && init.method === "POST" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(path === "/api/mcp/servers" ? { servers: [] } : path === "/api/workbuddy/desktop" ? { supported: true, configured: true, connected: true } : empty));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-workbuddy-control-action]")!.click());
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  const started = fixture.api.mock.calls.find(([path, init]) => path.endsWith("/control") && init.method === "POST")!, id = JSON.parse(started[1].body).id;
  await act(async () => root.render(null));
  expect(fixture.api.mock.calls.some(([path, init]) => path.endsWith("/control") && init.method === "DELETE" && JSON.parse(init.body).id === id)).toBe(true);
  expect(fixture.api.mock.calls.some(([path, init]) => path === "/api/workbuddy/desktop" && init.method === "DELETE")).toBe(false);
  await act(async () => finish({ supported: true, configured: true, connected: true, control: { connected: true } }));
  expect(host.textContent).toBe("");
});

test("disconnecting desktop control preserves account and local-history access", async () => {
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => path === "/api/workbuddy/desktop" || path.endsWith("/control") ? { supported: true, configured: true, connected: true, account: "local-account", control: { connected: init.method !== "DELETE" } } : path === "/api/mcp/servers" ? { servers: [{ name: "workbuddy-desktop", enabled: true }] } : empty);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  expect(host.textContent).toContain(t("workbuddy.control.connected"));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-workbuddy-control-action]")!.click());
  expect(fixture.api.mock.calls.some(([, init]) => init.method === "DELETE")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(host.textContent).toContain("local-account"); expect(host.textContent).toContain(t("workbuddy.local.connected"));
  expect(fixture.api.mock.calls.some(([path, init]) => path.endsWith("/control") && init.method === "DELETE" && init.body === "{}")).toBe(true);
  expect(fixture.api.mock.calls.some(([path, init]) => path === "/api/workbuddy/desktop" && init.method === "DELETE")).toBe(false);
});

test.each(["checkin", "history", "control", "all"])("WorkBuddy confirms %s disconnect without changing unrelated access", async target => {
  fixture.api.mockImplementation(async (path: string, init: RequestInit) => path.startsWith("/api/workbuddy/desktop")
    ? { supported: true, configured: true, connected: true, account: "local-account", onDemand: init.method !== "DELETE" }
    : { ...empty, configured: true, connected: true, account: { id: "web-id", name: "Owner" } });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
  const rows = host.querySelectorAll<HTMLDetailsElement>("[data-connection-row] > details");
  expect(rows).toHaveLength(3);
  expect([...rows].every(row => !row.open)).toBe(true);
  expect(host.querySelector<HTMLDetailsElement>("[data-connection-block]")?.open).toBe(true);
  expect(host.querySelectorAll("details")).toHaveLength(4);
  expect(rows[0]!.querySelector("summary")!.textContent).toContain("Owner");
  expect(rows[1]!.querySelector("summary")!.textContent).not.toContain("local-account");
  const row = rows[["checkin", "history", "control"].indexOf(target)];
  const button = row ? [...row.querySelectorAll("button")].find(b => b.textContent === t("connectors.disconnect"))! : host.querySelector<HTMLButtonElement>("[data-app-action]")!;
  const actions = () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button');
  const writes = () => fixture.api.mock.calls.filter(([, init]) => init.method === "DELETE" || init.method === "POST").map(([path]) => path);
  const requestDisconnect = async () => {
    await act(async () => button.click());
    if (target === "all") {
      expect(actions()).toHaveLength(0);
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-labelledby="workbuddy-manager"] .text-danger')!.click());
    }
  };
  await requestDisconnect();
  expect(actions()).toHaveLength(2);
  expect(document.body.textContent).not.toMatch(/Qoder|TRAE/i);
  await act(async () => actions()[0]!.click());
  expect(writes()).toEqual([]);
  await requestDisconnect();
  await act(async () => actions()[1]!.click());
  const web = "/api/workbuddy", desktop = web + "/desktop";
  expect(writes()).toEqual(target === "all" ? [desktop, web] : [target === "checkin" ? web : target === "history" ? desktop : desktop + "/control"]);
});

test("WorkBuddy connects history after browser login without launching Desktop", async () => {
  vi.useFakeTimers();
  let login = false;
  try {
    fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
      if (path === "/api/workbuddy/desktop") return { ...empty, installed: true, connected: init.method === "POST", onDemand: init.method === "POST" };
      if (path.endsWith("/login")) {
        login = true;
        return { ...empty, login: { id: JSON.parse(String(init.body)).id, state: "waiting" } };
      }
      return { ...empty, connected: login, configured: login, account: login ? { id: "web", name: "Browser" } : undefined };
    });
    await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
    await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
    expect(fixture.api.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    const posts = fixture.api.mock.calls.filter(([, init]) => init.method === "POST");
    expect(posts.map(([path]) => path)).toEqual(["/api/workbuddy/login", "/api/workbuddy/desktop"]);
    expect(JSON.parse(posts[1][1].body)).toEqual({ onDemand: true, expectedAccount: "web" });
    const control = host.querySelectorAll("[data-connection-row] summary")[2]!;
    expect(control.textContent).toContain(t("desktopDetail.onDemand"));
    expect(control.querySelector("[role=status]")!.textContent).toBe(t("desktopDetail.authorized"));
  } finally { vi.useRealTimers(); }
});

test("WorkBuddy keeps sign-in and asks for confirmation after an account mismatch", async () => {
  vi.useFakeTimers();
  try {
    fixture.api.mockImplementation(async (path: string, init: RequestInit) => {
      if (path === "/api/workbuddy/desktop") {
        if (init.method === "POST") throw { body: { problem: "changed" } };
        return { ...empty, installed: true };
      }
      return { ...empty, configured: true, connected: true, account: { id: "web", name: "Browser" } };
    });
    await act(async () => root.render(createElement(DesktopAppCard, { id: "workbuddy-desktop" })));
    await act(async () => host.querySelector<HTMLButtonElement>("[data-enable-chats]")!.click());
    await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
    await act(async () => { await vi.advanceTimersByTimeAsync(6200); });
    expect(host.textContent).toContain(t("desktopScope.accountMismatch"));
    const posts = fixture.api.mock.calls.filter(([, init]) => init.method === "POST");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toEqual({ onDemand: true, expectedAccount: "web" });
  } finally { vi.useRealTimers(); }
});
