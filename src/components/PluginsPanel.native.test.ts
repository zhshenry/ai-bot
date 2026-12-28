// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HOSTED_MCP_APPS } from "@/lib/hosted-mcp-apps";
import type { InstanceInfo } from "@/state/store";
import type { HostedCardsProps } from "./McpServersPanel";

const fixture = vi.hoisted(() => ({
  state: { pluginsSurface: "apps", bots: [], instances: [] as InstanceInfo[], config: null },
  admin: true, weixin: false, discovery: false, reads: [] as string[],
  newPermissions: false, packages: {} as Record<string, unknown>, packageCalls: [] as string[],
  dynamic: [] as unknown[], workbuddy: false,
  sessions: [] as { path: string; body?: Record<string, unknown> }[], bound: false,
  connected: {} as Record<string, boolean>, email: false, x: false, postiz: false,
  office: { welink: false, weclaw: false, tmeet: false },
  refresh: [] as number[], dispatch: vi.fn(), refreshInstances: vi.fn(),
}));
vi.mock("@/state/store", () => ({ api: vi.fn(), useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("@/state/api", () => ({ api: vi.fn(async (path: string, init?: RequestInit) => {
  if (path.startsWith("/api/local-ai/sessions")) {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    fixture.sessions.push({ path, body });
    if (body?.action === "bind" || body?.action === "unbind") fixture.bound = body.action === "bind";
    if (body) return { ok: true, focused: body.action === "open" };
    return { selectedBotId: "dev", bots: [{ id: "dev", name: "Engineering", approvalMode: "ask", canBind: true }],
      threads: [{ id: "t1", title: "Native workspace", state: "idle", canRename: true,
        ...(fixture.bound ? { boundBotId: "dev", boundBotName: "Engineering" } : {}) }],
      capabilities: { canBind: true } };
  }
  if (path === "/api/managed-apps") return { apps: fixture.dynamic, bots: [] };
  if (path.startsWith("/api/connector-packages?includeAvailable=1&source=")) return { packages: fixture.packages };
  if (path.startsWith("/api/connector-packages/")) {
    const id = path.split("/")[3];
    if (init?.body) {
      const { action, expectedVersion } = JSON.parse(String(init.body));
      if (action === "prepare" && id === "codex-desktop") expect(expectedVersion).toBe("1.1.0");
      fixture.packageCalls.push(id + ":" + action);
      if (action === "prepare") return { token: "mock", source: "Fixture", version: "1.2.3", permissions: [], addedPermissions: fixture.newPermissions ? ["read"] : [], dependencies: [], changes: "", bytes: 100 };
      if (action === "install") return { configured: true, installed: { version: "1.2.3", enabled: true, revoked: false } };
    }
    return fixture.packages[id] ?? { configured: true };
  }
  if (path.startsWith("/api/workbuddy") && fixture.workbuddy) {
    if (init?.method) fixture.packageCalls.push(path + ":" + init.method);
    return path === "/api/workbuddy" ? { supported: true, configured: true, connected: true, checkin: { status: "claimed", reward: 100 } }
      : { supported: true, installed: true, configured: false, connected: false };
  }
  if (!path.startsWith("/api/im-channels/")) return { supported: true, configured: false, connected: false, auth: "needs-login" };
  fixture.reads.push(path);
  if (path.endsWith("/login")) return { state: "idle" };
  if (path.endsWith("/feishu") && fixture.connected.feishu) return { enabled: true, state: "connected", appId: "cli_fixture", hasSecret: true,
    bots: [{ id: "a", name: "Alice" }], accounts: [{ id: "f", openId: "private", botId: null, routedBotId: "a" }], pendingPairings: 0 };
  if (path.endsWith("/qq") && fixture.connected.qq) return { enabled: true, state: "connected", appId: "100001", bots: [{ id: "a", name: "Alice" }],
    accounts: [{ id: "x", openId: "person", botId: "a" }, { id: "y", openId: "group:test", botId: "a", group: true }], pendingPairings: 0 };
  const enabled = path.endsWith("/weixin") && fixture.weixin;
  return { enabled, state: enabled ? "connected" : "disconnected", appId: "", bots: [], accounts: [], pendingPairings: 0 };
}) }));
vi.mock("./SavedKeysReset", () => ({ SavedKeysReset: () => null }));
vi.mock("./ProviderIcons", () => ({ InstanceProviderMark: () => null }));
vi.mock("./AppGrantPrompt", () => ({ useAppGrants: () => ({ changing: null }), AppGrantPrompt: () => null }));
vi.mock("./McpServersPanel", () => ({ McpServersPanel: ({ embedded, hostedCards, refreshKey = 0 }: {
  embedded?: boolean; hostedCards?: HostedCardsProps; refreshKey?: number;
}) => {
  useEffect(() => { fixture.refresh.push(refreshKey); hostedCards?.onConnections(fixture.connected); hostedCards?.onServers?.([]); }, [refreshKey, hostedCards?.onConnections, hostedCards?.onServers]);
  useEffect(() => { hostedCards?.onPackages?.({ public: !!Object.keys(fixture.packages).length, enterprise: fixture.discovery, discovery: fixture.discovery }); }, [hostedCards?.onPackages]);
  const cards = HOSTED_MCP_APPS.filter(app => hostedCards?.shown(app.id)).map(app => ({ app, element: createElement("button", { key: app.id, "data-hosted-app": app.id }, app.label) }));
  return embedded ? createElement("div", { "data-mcp-servers": "" }, "Custom MCP servers")
    : hostedCards?.renderCatalog ? hostedCards.renderCatalog(cards, [], null) : createElement("div", null, cards.map(card => card.element));
} }));
vi.mock("./NativeOfficeCard", () => ({
  NATIVE_OFFICE_APPS: ["welink", "weclaw", "tmeet"],
  NativeOfficeCard: ({ id, onConnection }: { id: "welink" | "weclaw" | "tmeet"; onConnection(id: string, connected: boolean): void }) => {
    useEffect(() => onConnection(id, fixture.office[id]), [id, onConnection]);
    return createElement("button", { "data-office-app": id }, id);
  },
}));
vi.mock("./EmailCard", () => ({ EmailCard: ({ onConnection }: { onConnection(value: boolean): void }) => {
  useEffect(() => onConnection(fixture.email), [onConnection]); return createElement("button", null, "Native Email");
} }));
vi.mock("./XCard", () => ({ X_CARD_SEARCH: "x research", XCard: ({ onConnection }: { onConnection(value: boolean): void }) => {
  useEffect(() => onConnection(fixture.x), [onConnection]); return createElement("button", null, "Native X");
} }));
vi.mock("./PostizCard", () => ({ PostizCard: ({ onConnection }: { onConnection(value: boolean): void }) => {
  useEffect(() => onConnection(fixture.postiz), [onConnection]); return createElement("button", null, "Native Postiz");
} }));

import { PluginsPanel } from "./PluginsPanel";
import { StoreSourceContext } from "@/state/store-context";
import { api } from "@/state/store";
import { loadLocale, setLocale, t } from "@/lib/i18n";
import { connectedInventoryCopy } from "@/lib/connector-status";
import { CLI_DEFAULT_MODEL } from "../../shared/native-cli";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const source = { getState: () => fixture.state, subscribe: () => () => {}, dispatch: fixture.dispatch, refreshInstances: fixture.refreshInstances } as never;
const draw = async () => { await act(async () => { root.render(createElement(StoreSourceContext, { value: source }, createElement(PluginsPanel))); }); };
const click = async (selector: string) => { await act(async () => { host.querySelector<HTMLButtonElement>(selector)!.click(); }); };
const way = (id: string) => host.querySelector<HTMLDetailsElement>(`[data-app-detail-section="status"] [data-connection-id="${id}"]`)!;
const search = async (text: string) => {
  const input = host.querySelector("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  await act(async () => { input.dispatchEvent(new Event("input", { bubbles: true })); });
};
const nativeShown = (id: string) => !host.querySelector(`[data-native-card="${id}"]`)!.classList.contains("hidden");
const officeShown = (id: string) => !host.querySelector(`[data-office-app="${id}"]`)!.parentElement!.classList.contains("hidden");
beforeEach(() => {
  fixture.state = { pluginsSurface: "apps", bots: [], instances: [], config: null };
  fixture.connected = Object.fromEntries(HOSTED_MCP_APPS.map(app => [app.id, false])); fixture.email = false; fixture.x = false; fixture.postiz = false; fixture.refresh = [];
  fixture.admin = true; fixture.weixin = false; fixture.reads = []; fixture.discovery = false;
  fixture.newPermissions = false; fixture.packages = {}; fixture.packageCalls = []; fixture.dynamic = []; fixture.workbuddy = false;
  fixture.sessions = []; fixture.bound = false;
  fixture.office = { welink: false, weclaw: false, tmeet: false };
  fixture.dispatch.mockClear(); vi.mocked(api).mockClear();
  fixture.refreshInstances.mockClear();
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("shows installed enterprise apps offline and hides undiscovered ones on a public network", async () => {
  fixture.discovery = true;
  fixture.packages = { welink: { installed: { version: "1.0.0", enabled: false }, offline: true },
    weclaw: { configured: true, offline: true } };
  await draw();
  expect(officeShown("welink")).toBe(true);
  expect(officeShown("weclaw")).toBe(false);
  expect(officeShown("tmeet")).toBe(true);
});

it("discovers enterprise apps on reconnect without reopening the panel", async () => {
  fixture.discovery = true;
  fixture.packages = { codehub: { configured: true, offline: true, problem: "dns" } };
  await draw();
  expect(officeShown("weclaw")).toBe(false);
  fixture.packages = { weclaw: { configured: true, available: { version: "1.0.0" } } };
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(officeShown("weclaw")).toBe(true);
});

it("shows verified enterprise offers without requiring a managed file", async () => {
  fixture.discovery = true;
  fixture.packages = { weclaw: { configured: true, available: { version: "1.0.0" } } };
  await draw();
  expect(officeShown("weclaw")).toBe(true);
});

it("opens native and direct MCP apps without requesting the Composio catalog, inventory or suggestions", async () => {
  await draw();
  const header = host.querySelector("#plugins-title")!.closest("header")!;
  expect(header.querySelector("p")).toBeNull();
  expect(header.querySelector("input")?.placeholder).toBe(t("hub.search"));
  expect(host.querySelectorAll("[data-hosted-app]").length).toBe(HOSTED_MCP_APPS.length);
  expect(fixture.refresh).toEqual([0]);
  expect(nativeShown("email")).toBe(true); expect(host.querySelector('[data-native-card="x"]')).toBeNull(); expect(host.querySelector('[data-native-card="postiz"]')).toBeNull();
  expect(host.querySelector("[data-mcp-servers]")).toBeNull();
  expect(api).not.toHaveBeenCalled();
  expect(host.textContent).not.toMatch(/Composio|Slack|Notion|Google Calendar/);
  expect(host.textContent).toContain("GitHub");
  expect(host.textContent).not.toContain(t("connectors.setupNeeded"));
  expect(Array.from(host.querySelectorAll("[data-apps-category]")).map(button => button.getAttribute("data-apps-category"))).toEqual(["all", "messaging", "email", "local-ai", "developer-tools", "company", "meetings", "travel", "food"]);
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(7);
  const local = host.querySelector('[data-apps-section="apps-local-ai-title"]')!;
  expect(local.querySelectorAll("h2, h3")).toHaveLength(1);
  expect(local.querySelectorAll("[data-native-cli]")).toHaveLength(7);
  const grid = local.querySelector('[data-app-tile="cli-grok"]')!.parentElement;
  expect(local.querySelector('[data-app-tile="cli-pi"]')!.parentElement).toBe(grid);
  expect(local.querySelector('[data-app-tile="cli-hermes"]')!.parentElement).toBe(grid);
  expect([...host.querySelectorAll('[data-apps-grid] h2, [data-apps-grid] h3')].map(heading => heading.textContent)).toEqual([
    t("imChannels.title"), t("apps.filter.email"), t("piAgent.cliApps"),
    t("apps.category.developerTools"), t("apps.filter.company"), t("apps.filter.meetings"), t("apps.filter.travel"), t("apps.filter.food"),
  ]);
  expect(host.querySelector('[data-office-app="welink"]')?.closest("section")?.getAttribute("aria-labelledby")).toBe("apps-category-company-title");
  expect(host.querySelector('[data-office-app="weclaw"]')?.closest("section")?.getAttribute("aria-labelledby")).toBe("apps-category-company-title");
  expect(host.querySelector('[data-office-app="tmeet"]')?.closest("section")?.getAttribute("aria-labelledby")).toBe("apps-category-meetings-title");
  expect(host.querySelector('[data-hosted-app="gmail"]')?.closest("section")?.getAttribute("aria-labelledby")).toBe("apps-category-email-title");
  expect(host.querySelector('[data-native-card="email"]')?.closest("section")?.getAttribute("aria-labelledby")).toBe("apps-category-email-title");
  expect(host.querySelector('[data-hosted-app="github"]')?.closest("section")?.getAttribute("aria-labelledby")).toBe("apps-category-developer-tools-title");
  expect(host.querySelector('[data-apps-section="apps-local-ai-title"] [data-app-tile="cli-grok"]')).not.toBeNull();
  expect(host.querySelector("#apps-local-ai-title")?.textContent).toBe(t("piAgent.cliApps"));
});

it("shows private chats in Apps with searchable detail, refreshed status and connected count", async () => {
  await draw();
  await click('[data-apps-filter="messaging"]');
  const tiles = () => [...host.querySelectorAll("[data-apps-section=apps-category-messaging-title] [data-app-tile]")].map(row => row.getAttribute("data-app-tile"));
  expect(tiles()).toEqual(["weixin", "qq", "feishu"]);
  expect(fixture.reads).not.toContain("/api/im-channels/weixin/login");
  await search("WeChat");
  expect(tiles()).toEqual(["weixin"]);
  await click('[data-app-tile="weixin"]');
  expect(host.querySelector("[data-im-channel=weixin]")?.textContent).toContain(t("imChannels.getQr"));
  fixture.weixin = true;
  await click("[data-apps-back]");
  expect(host.querySelector("[data-apps-filter=connected]")?.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  await search("");
  await click("[data-apps-filter=connected]");
  expect(tiles()).toEqual(["weixin"]);
});

it("defaults Feishu to QR setup with a reception Bot and keeps manual credentials available", async () => {
  await draw();
  expect(fixture.reads).not.toContain("/api/im-channels/feishu/login");
  await click('[data-app-tile="feishu"]');
  const card = host.querySelector("[data-im-channel=feishu]")!;
  expect(card.querySelector("details")?.open).toBe(true);
  expect(card.textContent).toContain(t("imChannels.getQr"));
  expect(card.textContent).toContain(t("imChannels.reception"));
  expect(card.querySelector('input[type="password"]')).toBeNull();
  await click('[data-im-channel=feishu] [role=radio][aria-checked=false]');
  expect(card.querySelector('input[type="password"]')).not.toBeNull();
  expect(card.textContent).toContain(t("imChannels.connect"));
  expect(card.textContent).not.toContain(t("imChannels.getQr"));
});

it("keeps table access opt-in and defaults to read-only desktop access", async () => {
  fixture.connected.feishu = true;
  await draw();
  await click('[data-app-tile="feishu"]');
  const card = host.querySelector("[data-im-channel=feishu]")!;
  expect(card.querySelectorAll("[data-connection-block]")).toHaveLength(4);
  expect(card.querySelectorAll('details:not([open])')).toHaveLength(0);
  const disconnect = Array.from(card.querySelectorAll("button")).find(item => item.textContent === t("imChannels.disconnect"))!;
  await act(async () => disconnect.click());
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(t("appDetails.feishuDisconnect"));
  await act(async () => document.querySelector<HTMLButtonElement>('[role="alertdialog"] button')!.click());
  expect(card.isConnected).toBe(true);
  const toggle = card.querySelector<HTMLButtonElement>(`[aria-label="${t("imChannels.qqNotify")} · private"]`)!;
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(toggle.disabled).toBe(false);
  const button = (key: "add" | "check") => Array.from(card.querySelectorAll("button")).find(item => item.textContent === t(`imChannels.base.${key}`))!;
  await act(async () => button("add").click());
  expect(button("check").disabled).toBe(true);
  expect(card.querySelector(`[aria-label="${t("imChannels.base.write")}"]`)?.getAttribute("aria-checked")).toBe("false");
  expect(card.querySelector<HTMLSelectElement>(`select[aria-label="${t("imChannels.base.account")}"]`)?.disabled).toBe(true);
});

it("offers QQ group pairing, private-only result notifications and no personal access", async () => {
  fixture.connected.qq = true;
  await draw();
  await click('[data-app-tile="qq"]');
  const card = host.querySelector("[data-im-channel=qq]")!;
  expect(card.textContent).toContain(t("imChannels.qqPair"));
  expect(card.textContent).toContain(t("imChannels.qqPrivacy"));
  expect(card.querySelectorAll('[role="switch"]')).toHaveLength(1);
  expect(card.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("false");
  expect(card.textContent).toContain(t("imChannels.qqGroup", { name: "Alice" }));
});

it("hides messaging apps and never fetches private configuration without access", async () => {
  fixture.admin = false;
  await draw();
  expect(host.querySelector("[data-apps-filter=messaging], [data-app-tile=qq]")).toBeNull();
  expect(fixture.reads).toEqual([]);
});

it.each([
  ["company", [], true, false],
  ["messaging", [], false, false],
  ["meetings", [], false, false],
  ["travel", ["amap", "amap-ride", "didi"], false, false],
  ["food", ["mcd", "luckin"], false, false],
  ["email", ["gmail"], false, true],
  ["developer-tools", ["github"], false, false],
] as const)("browses only %s applications", async (category, hosted, office, email) => {
  await draw(); await click(`[data-apps-filter="${category}"]`);
  expect(host.querySelector(`[data-apps-filter="${category}"]`)!.getAttribute("aria-pressed")).toBe("true");
  expect(Array.from(host.querySelectorAll("[data-hosted-app]")).map(card => card.getAttribute("data-hosted-app"))).toEqual(hosted);
  expect(officeShown("welink")).toBe(office); expect(officeShown("weclaw")).toBe(office); expect(officeShown("tmeet")).toBe(category === "meetings");
  expect(nativeShown("email")).toBe(email);
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(0);
  expect(host.querySelector("[data-mcp-servers]")).toBeNull();
  expect([...host.querySelectorAll('[id^="apps-category-"]')].filter(heading => !heading.closest(".hidden")).map(heading => heading.id)).toEqual([`apps-category-${category}-title`]);
});

it("finds Tencent Meeting once outside company even without messaging access", async () => {
  fixture.admin = false;
  fixture.office.tmeet = true;
  await draw(); await search(t("nativeOffice.tmeet"));
  expect(host.querySelectorAll('[data-office-app="tmeet"]')).toHaveLength(1);
  expect(officeShown("tmeet")).toBe(true);
  expect(host.querySelector("#apps-category-company-title")?.closest(".hidden")).toBeTruthy();
  await click('[data-apps-filter="connected"]');
  expect(officeShown("tmeet")).toBe(true);
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 1 }));
});

it("keeps search inside its category and restores that category when cleared", async () => {
  await draw(); await click('[data-apps-filter="company"]'); await search("WeLink");
  expect(officeShown("welink")).toBe(true); expect(officeShown("weclaw")).toBe(false);
  await search("didi");
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(0);
  expect(host.querySelector('[role="status"]')!.textContent).toContain(t("connectors.noAppsFound"));
  await click('[data-apps-filter="travel"]'); expect(host.querySelector('[data-hosted-app="didi"]')).not.toBeNull();
  await search(""); expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(3);
  await click('[data-apps-filter="all"]');
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(HOSTED_MCP_APPS.length);
  expect(officeShown("welink")).toBe(true); expect(officeShown("weclaw")).toBe(true);
  expect(nativeShown("email")).toBe(true); expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(7);
});

it("keeps the global connected count and connection filter while changing categories", async () => {
  fixture.office.welink = true; fixture.connected.didi = true; fixture.email = true;
  await draw(); await click('[data-apps-filter="company"]');
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 3 }));
  await click('[data-apps-filter="connected"]');
  expect(officeShown("welink")).toBe(true); expect(officeShown("weclaw")).toBe(false);
  expect(Array.from(host.querySelectorAll("[data-hosted-app]")).map(card => card.getAttribute("data-hosted-app"))).toEqual(["didi"]);
  expect(nativeShown("email")).toBe(true);
  await click('[data-apps-filter="company"]');
  expect(officeShown("welink")).toBe(true); expect(officeShown("weclaw")).toBe(true);
  expect(host.querySelector('[data-apps-filter="connected"]')!.getAttribute("aria-pressed")).toBe("false");
});

it("searches individual CLI cards and includes explicit connections in Connected", async () => {
  fixture.state.instances = [{ instanceId: "grok", driverKind: "grokAgent", displayName: "Grok", cliConnected: true,
    snapshot: { state: "available", version: "1.0.30" }, models: { default: "", options: [] } } as InstanceInfo];
  await draw();
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  await search("Grok");expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(1);
  expect(host.querySelector('[data-app-tile="cli-grok"]')?.textContent).toContain("Grok Build");
  expect(host.querySelector('[data-app-tile="cli-cursor-desktop"]')).toBeNull();
  expect(host.querySelector('[data-app-tile="cli-cursor"]')).toBeNull();
  await search("");await click('[data-apps-filter="connected"]');
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(1);
  expect(host.querySelector('[data-app-tile="cli-grok"]')).not.toBeNull();
});

it("keeps the removed AgentMail app out of search", async () => {
  await draw(); await search("AgentMail");
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(0);
  expect(host.querySelector('[data-hosted-app="agentmail"]')).toBeNull();
  expect(nativeShown("email")).toBe(false); expect(host.querySelector('[data-native-card="postiz"]')).toBeNull();
});

it("merges Grok CLI sources, keeps their settings separate, and disconnects the product", async () => {
  const source = (instanceId: string, driverKind: string, cli: string, directory: string, version: string) => ({
    instanceId, driverKind, displayName: "Grok Build", cli, cliConnected: true, snapshot: { state: "available", version },
    nativeConfig: { directory, directoryExists: true, state: "detected" }, models: { default: CLI_DEFAULT_MODEL, options: [{ id: CLI_DEFAULT_MODEL, label: "Follow CLI" }] },
  }) as InstanceInfo;
  fixture.state.instances = [source("grok", "grokAgent", "C:/fixture/grok.exe", "C:/fixture/.grok", "1.0.30"),
    source("cursor", "cursorAgent", "C:/fixture/cursor-agent.exe", "C:/fixture/.cursor", "2026.12.01")];
  await draw();
  expect(host.querySelector('[data-app-tile="cli-cursor"]')).toBeNull();
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  await search("cursor-agent"); expect(host.querySelector('[data-app-tile="cli-grok"]')).not.toBeNull();
  await click('[data-app-tile="cli-grok"]');
  const select = host.querySelector<HTMLSelectElement>("[data-grok-cli-source]")!;
  expect(select.value).toBe("grok");
  expect(host.querySelector('[data-app-detail]')!.textContent).toContain("C:/fixture/.grok");
  await act(async () => { select.value = "cursor"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.querySelector('[data-native-cli-setup="cursorAgent"]')).not.toBeNull();
  expect(host.querySelector('[data-app-detail]')!.textContent).toContain("C:/fixture/.cursor");
  expect(api).not.toHaveBeenCalled();
  await click("[data-cli-connect]");
  expect(api).not.toHaveBeenCalled();
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(vi.mocked(api).mock.calls.filter(([path]) => String(path).startsWith("/api/instances/"))).toEqual([
    ["/api/instances/grok", { method: "PATCH", body: JSON.stringify({ cliConnected: false }) }],
    ["/api/instances/cursor", { method: "PATCH", body: JSON.stringify({ cliConnected: false }) }],
  ]);
});

it("does not bring a removed app back through search, and clearing search restores native apps", async () => {
  await draw(); await search("Whop");
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(0);
  expect(host.textContent).toContain(t("connectors.noAppsFound"));
  await search(""); expect(nativeShown("email")).toBe(true);
});

it("counts connected direct MCP and native apps, and Connected filters disconnected cards", async () => {
  fixture.connected.whop = true; fixture.email = true;
  await draw();
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  await click('[data-apps-filter="connected"]');
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(0);
  expect(nativeShown("email")).toBe(true); expect(host.querySelector('[data-native-card="x"]')).toBeNull(); expect(host.querySelector('[data-native-card="postiz"]')).toBeNull();
  expect(host.querySelector("[data-mcp-servers]")).toBeNull();
});

it("shows the connected empty state independently of any Composio configuration", async () => {
  await draw(); await click('[data-apps-filter="connected"]');
  expect(host.querySelector('[role="status"]')!.textContent).toContain(connectedInventoryCopy("ready").title);
  expect(api).not.toHaveBeenCalled();
});

it("keeps search within the connected inventory and restores it on clear", async () => {
  fixture.connected.gmail = true;
  await draw(); await click('[data-apps-filter="connected"]'); await search("GitHub");
  expect(host.querySelector("[data-hosted-app]")).toBeNull();
  expect(host.textContent).toContain(t("connectors.noAppsFound"));
  await search("");
  expect(host.querySelector("[data-hosted-app=gmail]")).not.toBeNull();
  expect(host.querySelector("[data-hosted-app=github]")).toBeNull();
});

it("filters only local AI applications and keeps search inside that category", async () => {
  await draw();await click('[data-apps-filter="local-ai"]');
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true, surface: "local-ai" });
  fixture.state = { ...fixture.state, pluginsSurface: "local-ai" };await draw();
  expect(host.querySelector('[data-apps-filter="local-ai"]')!.getAttribute("aria-pressed")).toBe("true");
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(7);
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(0);
  expect(nativeShown("email")).toBe(false);expect(host.querySelector("[data-mcp-servers]")).toBeNull();
  await search("Grok");expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(1);
  await search("Whop");expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(0);
  expect(host.querySelector('[data-apps-section="apps-local-ai-title"] [role="status"]')?.textContent).toContain(t("connectors.noAppsFound"));
  await search("");await click('[data-apps-filter="local-ai"]');
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true, surface: "apps" });
  fixture.state = { ...fixture.state, pluginsSurface: "apps" };await draw();
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(HOSTED_MCP_APPS.length);
  expect(nativeShown("email")).toBe(true);
});

it("matches descriptions and restores the search, category and focus from MCP", async () => {
  await draw();
  await click("[data-apps-more]");
  await click("[data-apps-filter=food]");
  await search(t("hub.luckin"));
  expect(host.querySelector("[data-hosted-app=luckin]")).not.toBeNull();
  expect(host.querySelector("[data-hosted-app=mcd]")).toBeNull();
  await click("[data-apps-filter=mcp]");
  fixture.state = { ...fixture.state, pluginsSurface: "mcp" }; await draw();
  expect(document.activeElement).toBe(host.querySelector("[data-mcp-back]"));
  await click("[data-mcp-back]");
  fixture.state = { ...fixture.state, pluginsSurface: "apps" }; await draw();
  expect(host.querySelector("input")!.value).toBe(t("hub.luckin"));
  expect(host.querySelector("[data-apps-filter=food]")!.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(host.querySelector("[data-apps-filter=mcp]"));
});

it("keeps the MCP filter on the shared store surface", async () => {
  await draw(); await click('[data-apps-filter="mcp"]');
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
  fixture.state = { ...fixture.state, pluginsSurface: "mcp" }; await draw();
  expect(host.querySelector("[data-mcp-back]")).not.toBeNull();
  expect(host.querySelector("#plugins-title")?.textContent).toBe(t("mcp.title"));
  expect(host.querySelector("[data-apps-grid]")).toBeNull(); expect(host.querySelector("[data-mcp-servers]")).not.toBeNull();
  await click("[data-mcp-back]");
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true, surface: "apps" });
  fixture.state = { ...fixture.state, pluginsSurface: "apps" };await draw();
  expect(host.querySelector("[data-mcp-servers]")).toBeNull();
});

it("refreshes the retained connection components without requesting the removed backend", async () => {
  await draw();
  await click(`button[aria-label="${t("connectors.refreshTitle")}"]`);
  expect(fixture.refresh).toContain(1); expect(api).not.toHaveBeenCalled();
  expect(fixture.refreshInstances).toHaveBeenCalledOnce();
});

it("closes by Escape and preserves the existing close action", async () => {
  await draw();
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })); });
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: false });
});

it.each([
  ["trae-cn", "traeAgent", "traecli", "trae-cn-desktop"],
  ["qoder-cn", "qoderCnAgent", "qodercn", "qoder-cn-desktop"],
])("keeps the connected %s CLI behind one product with independent Desktop detail", async (instanceId, driverKind, command, desktop) => {
  fixture.state.instances = [{ instanceId, driverKind, displayName: instanceId, cliConnected: true,
    snapshot: { state: "available", version: "1.0.0" }, models: { default: CLI_DEFAULT_MODEL, options: [] } } as InstanceInfo];
  await draw();
  await click('[data-apps-filter="connected"]');
  await search(command);
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  expect(host.querySelector(`[data-app-tile="cli-${instanceId}"]`)).toBeNull();
  await click(`[data-app-tile="${desktop}"]`);
  expect(host.querySelector("[data-product-source]")).toBeNull();
  expect(host.querySelector("[data-app-detail]")?.textContent).toContain(t("hub.ways", { count: 2 }));
  expect(way(desktop).querySelector("summary")?.textContent).toContain(t("hub.sourceDesktop"));
  expect(way(instanceId).querySelector("summary")?.textContent).toContain(t("hub.sourceCli"));
  expect(way(instanceId).querySelector("[data-native-cli-setup]")).not.toBeNull();
  expect(host.querySelector("[data-native-cli-capabilities]")?.textContent).toContain(t("nativeCli.details.capability.acp"));
  await act(async () => { way(desktop).open = false; });
  expect(way(instanceId).open).toBe(true);
  await act(async () => { way(desktop).open = true; way(instanceId).open = false; });
  expect(way(desktop).open).toBe(true);
  expect(api).not.toHaveBeenCalled();
});

const upgrade = (version: string) => ({
  configured: true, installed: { version, enabled: true, revoked: false },
  available: { version: "1.2.3", changes: "Fixture", bytes: 100 },
});

it("counts updates once per visible product and updates only the selected connector", async () => {
  fixture.packages = { codex: upgrade("1.0.1"), "codex-desktop": upgrade("1.1.0"), github: upgrade("1.0.0"), welink: upgrade("1.0.0") };
  await draw();
  const filter = '[data-apps-filter="updates"]';
  expect(host.querySelector(filter)?.textContent).toContain("2");
  await click(filter);
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(1);
  expect(officeShown("welink")).toBe(false);
  expect(nativeShown("email")).toBe(false);
  await search("Codex");
  expect(host.querySelectorAll("[data-hosted-app]")).toHaveLength(0);
  await click('[data-app-tile="cli-codex"]');
  expect(host.querySelector("select[data-product-source]")).toBeNull();
  await click("[data-connector-manager]");
  expect([...host.querySelectorAll('.cd-menu [data-connector-note]')].map(el => el.textContent))
    .toEqual([t("package.versionNote", { version: "1.1.0" }) + " → v1.2.3", t("package.versionNote", { version: "1.0.1" }) + " → v1.2.3"]);
  const desktopUpdate = '[data-connection-id="codex-desktop"] [data-package-update]';
  expect(host.querySelectorAll("[data-package-update]")).toHaveLength(2);
  expect(fixture.packageCalls).toEqual([]);
  fixture.newPermissions = true;
  await click(desktopUpdate);
  expect(fixture.packageCalls).toEqual(["codex-desktop:prepare"]);
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-labelledby="connector-download-title"] button')!.click(); });
  expect(fixture.packageCalls).toEqual(["codex-desktop:prepare", "codex-desktop:cancel"]);
  fixture.newPermissions = false;
  await click("[data-connector-manager]");
  await click(desktopUpdate);
  expect(document.querySelector("#connector-download-title")).toBeNull();
  expect(fixture.packageCalls.slice(-2)).toEqual(["codex-desktop:prepare", "codex-desktop:install"]);
  if (!host.querySelector(".cd-menu")) await click("[data-connector-manager]");
  expect(host.querySelector(desktopUpdate)).toBeNull();
  expect(host.querySelector('[data-connection-id="codex-desktop"] [data-connector-note]')?.textContent).toBe(t("package.versionNote", { version: "1.2.3" }));
  expect(host.querySelector('[data-connection-id="codex"] [data-package-update]')).not.toBeNull();
  await click("[data-apps-back]");
  expect(host.querySelector(filter)?.getAttribute("aria-pressed")).toBe("true");
  expect(host.querySelector("input")!.value).toBe("Codex");
});

it("keeps WorkBuddy Code searchable independently and routes only authorized CLI sessions", async () => {
  fixture.workbuddy = true;
  fixture.state.instances = [{ instanceId: "workbuddy-code", driverKind: "workbuddyCodeAgent", displayName: "WorkBuddy Code",
    cliConnected: true, snapshot: { state: "available", version: "1.0.0" }, models: { default: CLI_DEFAULT_MODEL, options: [] } } as InstanceInfo];
  await draw();
  await click('[data-apps-filter="connected"]');
  expect(host.querySelector('[data-apps-filter="connected"]')?.textContent).toContain(t("apps.connectedCount", { count: 2 }));
  for (const query of ["CodeBuddy", "cbc", "WorkBuddy Code"]) {
    await search(query);
    expect(host.querySelector('[data-app-tile="workbuddy-desktop"]')?.closest(".hidden")).not.toBeNull();
    expect(host.querySelector('[data-app-tile="cli-workbuddy-code"]')?.textContent).toContain("WorkBuddy Code");
  }
  expect(fixture.sessions).toEqual([]);
  await click('[data-app-tile="cli-workbuddy-code"]');
  expect(fixture.sessions[0]?.path).toBe("/api/local-ai/sessions?application=workbuddy-code");
  expect(host.querySelector("[data-native-session-row=t1]")?.textContent).toContain("Native workspace");
  expect(host.querySelector("[data-local-ai-new-session]")).toBeNull();
  await click("[data-session-bind=t1]");
  expect(fixture.sessions.at(-2)?.body).toEqual({ application: "workbuddy-code", action: "bind", threadId: "t1", botId: "dev", confirmed: true });
  expect(fixture.sessions.at(-1)?.path).toBe("/api/local-ai/sessions?application=workbuddy-code&botId=dev");
  expect(host.querySelector("[data-session-continue=t1]")?.textContent).toContain("Engineering");
  await click("[data-session-more=t1]");
  expect(host.querySelector("[data-session-menu=t1]")?.textContent).not.toContain(t("localAi.sessions.fork"));
  await click("[data-session-unbind=t1]");
  expect(fixture.sessions.at(-2)?.body).toMatchObject({ action: "unbind", botId: "dev", threadId: "t1", confirmed: true });
  expect(host.querySelector("[data-session-bind=t1]")).not.toBeNull();
});

it("isolates WorkBuddy desktop permissions from WorkBuddy Code updates", async () => {
  fixture.workbuddy = true;
  fixture.packages = { "workbuddy-code": upgrade("1.0.2") };
  await draw();
  await click('[data-apps-filter="updates"]');
  expect(host.querySelector('[data-app-tile="workbuddy-desktop"]')?.closest(".hidden")).not.toBeNull();
  await click('[data-app-tile="cli-workbuddy-code"]');
  expect(host.querySelector("[data-package-update]")).not.toBeNull();
  expect(host.querySelector("[data-app-detail] [data-connection-kind]")).toBeNull();
  expect(fixture.sessions).toEqual([]);
  await click("[data-apps-back]");
  await click('[data-apps-filter="all"]');
  await click('[data-app-tile="workbuddy-desktop"]');
  expect(host.querySelector("[data-package-update]")).toBeNull();
  expect(way("workbuddy-code")).toBeNull();
  expect(way("workbuddy-desktop").querySelector("summary")?.textContent).toContain(t("hub.partial"));
  expect(way("workbuddy-desktop").querySelectorAll("[data-connection-kind]")).toHaveLength(3);
  expect(host.querySelector('[data-connection-block-kind="local-ai-checkin"]')?.textContent).toContain("100");
  expect(host.querySelector("[data-local-ai-sessions-desk]")).toBeNull();
  expect(fixture.sessions).toEqual([]);
  await click('[data-app-detail] [data-app-action]');
  expect(document.querySelectorAll("[data-manage-feature]")).toHaveLength(3);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-labelledby="workbuddy-manager"] button')!.click());
  await click("[data-enable-chats]");
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(t("hub.controlReads"));
  await act(async () => document.querySelector<HTMLButtonElement>('[role="alertdialog"] button')!.click());
  expect(fixture.packageCalls).toEqual([]);
  expect(api).not.toHaveBeenCalled();
});

it("offers one batch per product and only prepares eligible sources before consent", async () => {
  fixture.workbuddy = true;
  const candidate = { configured: true, available: upgrade("1.0.0").available };
  fixture.packages = {
    codex: upgrade("1.0.0"), "codex-desktop": upgrade("1.1.0"),
    "workbuddy-desktop": candidate, "workbuddy-code": candidate, gmail: candidate,
    github: { ...candidate, removed: true }, email: { ...upgrade("1.0.0"), offline: true },
    tmeet: { ...candidate, installed: { version: "1.0.0", enabled: false, revoked: false } },
    "codeai-desktop": { ...candidate, installed: { version: "1.0.0", enabled: true, revoked: true } },
  };
  await draw();
  expect(host.querySelector("[data-batch-upgrade]")?.textContent).toContain(t("package.batch", { count: 2 }));
  await click("[data-batch-upgrade]");
  expect(fixture.packageCalls.sort()).toEqual(["codex-desktop:prepare", "codex:prepare", "workbuddy-desktop:prepare"]);
  expect(document.querySelectorAll("[data-upgrade-id]")).toHaveLength(3);
  await act(async () => document.querySelector<HTMLButtonElement>("[data-upgrade-confirm]")!.click());
  expect(fixture.packageCalls.filter(call => call.endsWith(":install"))).toHaveLength(3);
  expect(document.activeElement?.closest("[data-upgrade-dialog]")).toBeTruthy();
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  expect(document.querySelector("[data-upgrade-dialog]")).toBeNull();
  expect(fixture.dispatch).not.toHaveBeenCalledWith({ type: "togglePlugins", open: false });
});

it("only migrates the connected WorkBuddy source, keeping the check-in-only grant", async () => {
  fixture.workbuddy = true;
  const candidate = { configured: true, available: upgrade("1.0.0").available };
  fixture.packages = { "workbuddy-code": candidate, "workbuddy-desktop": candidate };
  await draw();
  await click('[data-apps-filter="updates"]');
  await click('[data-app-tile="workbuddy-desktop"]');
  const note = (id: string) => way(id).querySelector("[data-connector-note]")?.textContent;
  expect(note("workbuddy-desktop")).toBe(t("package.stateNote", { state: t("package.legacy") }) + " → v1.2.3");
  expect(way("workbuddy-code")).toBeNull();
  expect(host.querySelectorAll("[data-package-update]")).toHaveLength(1);
  await click('[data-app-detail] [data-package-update]');
  expect(fixture.packageCalls).toEqual(["workbuddy-desktop:prepare"]);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-labelledby="connector-download-title"] .ui-button-primary')!.click());
  expect(fixture.packageCalls).toEqual(["workbuddy-desktop:prepare", "workbuddy-desktop:install"]);
  expect(way("workbuddy-desktop").querySelector("summary")?.textContent).toContain(t("hub.partial"));
  expect(note("workbuddy-desktop")).toBe(t("package.versionNote", { version: "1.2.3" }));
  expect(host.querySelector("[data-package-update]")).toBeNull();
});

it("drops a stale IM migration when the detail read reports a disconnected account", async () => {
  fixture.weixin = true;
  fixture.packages = { weixin: { configured: true, available: upgrade("1.0.0").available } };
  await draw();
  await click('[data-apps-filter="updates"]');
  fixture.weixin = false;
  await click('[data-app-tile="weixin"]');
  expect(host.querySelector("[data-package-update]")).toBeNull();
  expect(host.querySelector("[data-im-channel=weixin] [data-connector-note]")?.textContent).toContain(t("package.notInstalled"));
  expect(fixture.packageCalls).toEqual([]);
});

it("includes managed products in existing filters and groups unknown categories separately", async () => {
  const source = { key: "public:demo:web", type: "web", connected: true, allowed: true, update: true,
    enabled: true, version: "1.0.0", available: "1.0.1", digest: "a".repeat(64) };
  fixture.dynamic = [{ id: "public:demo", name: "Fixture lab", category: "laboratory", description: "Testing source",
    connected: true, update: true, sources: [source] }];
  await draw();
  expect(host.querySelector('[data-apps-filter="connected"]')?.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  await click('[data-apps-filter="updates"]');
  await search("testing source");
  await click('[data-apps-section="apps-category-other-title"] button');
  expect(host.querySelector('[data-app-detail="dynamic"]')?.textContent).toContain("Fixture lab");
  expect(host.querySelector("[data-package]")).toBeNull();
  expect(fixture.packageCalls).toEqual([]);
});

it("counts a dual connection once and disconnects only the selected engine", async () => {
  fixture.state.instances = ["claude", "claude-desktop"].map(instanceId => ({
    instanceId, driverKind: "claudeAgent", displayName: instanceId, cliConnected: true,
    snapshot: { state: "available", version: "2.1.0" }, models: { default: CLI_DEFAULT_MODEL, options: [] },
  } as InstanceInfo));
  await draw();
  await click('[data-apps-filter="connected"]');
  expect(host.querySelector('[data-apps-filter="connected"]')!.textContent).toContain(t("apps.connectedCount", { count: 1 }));
  await search("Claude Code Desktop");
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(1);
  await click('[data-app-tile="cli-claude"]');
  expect(host.querySelector("#plugins-title")?.textContent).toBe("Claude Code");
  expect(host.querySelectorAll('[data-app-detail-section="status"] [data-connection-block]')).toHaveLength(2);
  expect(api).not.toHaveBeenCalled();
  await click('[data-connection-id="claude-desktop"] [data-cli-connect]');
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(api).toHaveBeenCalledExactlyOnceWith("/api/instances/claude-desktop", { method: "PATCH", body: JSON.stringify({ cliConnected: false }) });
});

it("finds desktop-capable applications without duplicating their cards", async () => {
  await draw(); await search("Desktop");
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(4);
  for (const kind of ["codex", "claudeAgent", "grokAgent", "deepseekAgent"]) expect(host.querySelectorAll(`[data-native-cli="${kind}"]`)).toHaveLength(1);
  fixture.state = { ...fixture.state, pluginsSurface: "local-ai" }; await draw();
  expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(4);
  await search("Claude Code");expect(host.querySelectorAll("[data-native-cli]")).toHaveLength(1);
  expect(host.querySelector('[data-native-cli="claudeAgent"]')).not.toBeNull();
});

it("opens the hosted GitHub detail from highlights without connecting", async () => {
  Object.assign(fixture.state, { pluginsDetail: "github" });
  await draw();
  expect(host.querySelector('[data-app-detail="hosted"] [data-hosted-app="github"]')).not.toBeNull();
  expect(host.querySelector("#plugins-title")?.textContent).toContain("GitHub");
  expect(api).not.toHaveBeenCalled();
  await click("[data-apps-back]");
  expect(host.querySelector<HTMLElement>("[data-apps-list]")!.hidden).toBe(false);
});

it.each(["codex", "codex-desktop"])("opens %s from highlights without starting a connection", async pluginsDetail => {
  Object.assign(fixture.state, { pluginsSurface: "local-ai", pluginsDetail });
  fixture.state.instances = [{ instanceId: pluginsDetail, driverKind: "codex", displayName: pluginsDetail === "codex" ? "Codex CLI" : "Codex Desktop", cliConnected: false,
    snapshot: { state: "available", version: "0.173.0" }, nativeConfig: { directory: "C:/fixture/.codex", directoryExists: true, state: "detected" },
    models: { default: CLI_DEFAULT_MODEL, options: [{ id: CLI_DEFAULT_MODEL, label: "Follow CLI" }] } } as InstanceInfo];
  await draw();
  expect(host.querySelector("[data-native-cli-setup]")?.getAttribute("data-native-cli-setup")).toBe(pluginsDetail);
  expect(host.querySelector("#plugins-title")?.textContent).toBe("Codex");
  expect(host.querySelectorAll('.cd-tabs [role="tab"]')).toHaveLength(2);
  expect(api).not.toHaveBeenCalled();
  await click("[data-apps-back]");
  expect(host.querySelector<HTMLElement>("[data-apps-list]")!.hidden).toBe(false);
});

it("keeps the catalog compact and opens native setup in a separate page without connecting", async () => {
  fixture.state.instances = [{ instanceId: "codex-desktop", driverKind: "codex", displayName: "Codex Desktop", cliConnected: false,
    snapshot: { state: "available", version: "0.173.0" }, nativeConfig: { directory: "C:/fixture/.codex", directoryExists: true, state: "detected" },
    models: { default: CLI_DEFAULT_MODEL, options: [{ id: CLI_DEFAULT_MODEL, label: "Follow CLI" }] } } as InstanceInfo];
  await draw();
  const tile = host.querySelector<HTMLElement>('[data-app-tile="cli-codex"]')!;
  expect(tile.tagName).toBe("BUTTON");
  expect(tile.textContent).toContain(t("hub.desktop"));
  expect(tile.textContent).not.toContain("0.173.0");
  expect(host.querySelector("[data-cli-details]")).toBeNull();
  expect(host.querySelector("[data-native-cli-capabilities]")).toBeNull();
  tile.focus(); await act(async () => tile.click());
  expect(host.querySelector<HTMLElement>("[data-apps-list]")!.hidden).toBe(true);
  const detail = host.querySelector('[data-app-detail="native"]')!;
  expect(detail.textContent).toContain("0.173.0");
  expect(detail.querySelector('[data-native-cli-setup="codex-desktop"]')).not.toBeNull();
  const capabilities = detail.querySelector('[data-app-detail-section="capabilities"]')!;
  expect(capabilities.querySelectorAll(".cd-capability .cd-state")).toHaveLength(3);
  expect(detail.querySelector("[data-native-cli-capabilities]")?.textContent).toContain(t("appDetails.tasks"));
  expect(detail.querySelector(".cd-settings summary")?.textContent).toBe(t("connectionDetail.settings"));
  expect(detail.querySelector(".cd-setting [title='C:/fixture/.codex']")?.closest("button")).toBeNull();
  for (const part of t("nativeCli.details.capability.codex").split(" · ")) expect(detail.textContent).toContain(part);
  expect(detail.querySelector('[data-app-detail-section="tips"]')!.textContent).toContain(t("nativeCli.details.desktopConnection"));
  expect(host.querySelector("[data-apps-back]")).toBe(document.activeElement);
  expect(api).not.toHaveBeenCalled();
  await click("[data-apps-back]");
  expect(host.querySelector("[data-app-detail]")).toBeNull();
  expect(document.activeElement).toBe(tile);
});

it("returns by Escape before closing, retaining the catalog search, category and scroll position", async () => {
  await draw(); await click('[data-apps-filter="all"]'); await search("Codex");
  const list = host.querySelector<HTMLElement>("[data-apps-list]")!; list.scrollTop = 180;
  const tile = host.querySelector<HTMLButtonElement>('[data-app-tile="cli-codex"]')!;
  tile.focus(); await act(async () => tile.click());
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })); });
  expect(host.querySelector("[data-app-detail]")).toBeNull();
  expect(host.querySelector<HTMLInputElement>('input[aria-label]')!.value).toBe("Codex");
  expect(host.querySelector('[data-apps-filter="all"]')!.getAttribute("aria-pressed")).toBe("true");
  expect(list.scrollTop).toBe(180);
  expect(document.activeElement).toBe(tile);
  expect(fixture.dispatch).not.toHaveBeenCalledWith({ type: "togglePlugins", open: false });
  await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })); });
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: false });
});

it.each(["en", "zh"])("describes live and background controls on the CLI pages in %s only", async language => {
  await act(async () => { await loadLocale(language); });
  try {
    await draw();
    for (const [app, capability, limit] of [
      ["codex", "nativeCli.details.capability.codexCli", "nativeCli.details.limit.codexCli"],
      ["claude", "nativeCli.details.capability.claudeCli", "nativeCli.details.limit.claudeCli"],
    ] as const) {
      await click(`[data-app-tile="cli-${app}"]`);
      const detail = host.querySelector("[data-app-detail]")!;
      expect(detail.textContent).toContain(t(capability));
      expect(detail.textContent).toContain(t(limit));
      await click(app === "codex" ? ".cd-tabs button:first-child" : '[data-app-detail-section="tips"] button');
      expect(detail.textContent).toContain(t("nativeCli.details.desktopConnection"));
      await click("[data-apps-back]");
    }
  } finally { await act(async () => { setLocale("en"); }); }
});

it("keeps native connection errors in the detail page and sends mutations only from its action", async () => {
  fixture.state.instances = [{ instanceId: "codex-desktop", driverKind: "codex", displayName: "Codex Desktop", cliConnected: false,
    snapshot: { state: "available", version: "0.173.0", authenticated: true }, nativeConfig: { directory: "C:/fixture/.codex", directoryExists: true, state: "detected" },
    models: { default: CLI_DEFAULT_MODEL, options: [] } } as InstanceInfo];
  vi.mocked(api).mockRejectedValueOnce(new Error("Synthetic connection refused"));
  await draw(); await click('[data-app-tile="cli-codex"]');
  expect(api).not.toHaveBeenCalled();
  await click("[data-connector-manager]");
  await click('[data-app-detail] [data-connection-id="codex-desktop"] [data-cli-connect]');
  expect(api).not.toHaveBeenCalled();
  await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] footer .ui-button-primary')!.click());
  expect(api).toHaveBeenCalledExactlyOnceWith("/api/instances/codex-desktop", { method: "PATCH", body: JSON.stringify({ cliConnected: true }), signal: expect.any(AbortSignal) });
  expect(document.querySelector('[role="dialog"] [role="alert"]')!.textContent).toBe("Synthetic connection refused");
  expect(host.querySelector("[data-apps-back]")).not.toBeNull();
});

it("returns focus to search when the original catalog row is hidden", async () => {
  await draw();
  const tile = host.querySelector<HTMLButtonElement>('[data-app-tile="cli-codex"]')!;
  tile.focus(); await act(async () => tile.click());
  tile.classList.add("hidden");
  await click("[data-apps-back]");
  expect(document.activeElement).toBe(host.querySelector('header input'));
});

it("restores focus to the current Apps entry if responsive navigation replaced the opener", async () => {
  const original = document.body.appendChild(document.createElement("button")); original.dataset.sidebarNav = "apps"; original.focus();
  await draw(); original.remove();
  const replacement = document.body.appendChild(document.createElement("button")); replacement.dataset.sidebarNav = "apps";
  vi.spyOn(replacement, "getClientRects").mockReturnValue([new DOMRect(0, 0, 30, 30)] as unknown as DOMRectList);
  try {
    await act(async () => root.render(null));
    expect(document.activeElement).toBe(replacement);
  } finally { replacement.remove(); }
});
