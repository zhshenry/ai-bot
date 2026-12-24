// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/state/api";
import { connectorProblems, publicConnectorIds, type ConnectorPackageStatus, type ConnectorPlan } from "../../shared/connector-packages";
import { setLocale, t } from "@/lib/i18n";
import { ConnectorActions, ConnectorPackage, ConnectorStatus, useConnectorPackage } from "./ConnectorPackage";
import { LegacyConnectionsContext } from "./LegacyConnections";
import { useCatalogVersions } from "./ProductSources";
import { HostedConnector } from "./HostedConnector";
import { HOSTED_MCP_APPS } from "@/lib/hosted-mcp-apps";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", async importOriginal => ({ ...await importOriginal<typeof import("@/state/api")>(), api: fixture.api }));

const plan: ConnectorPlan = {
  token: "test-confirm", source: "https://example.invalid/", version: "1.0.1",
  changes: "Added search", bytes: 1200, permissions: ["read", "search_repositories"], addedPermissions: ["search_repositories"],
  dependencies: [{ name: "Meeting CLI", version: "1.1.5", source: "Existing", bytes: 37000, reused: true }],
};
const installed = { version: "1.0.1", enabled: true, revoked: false };
let root: Root;
let host: HTMLDivElement;
let state: ConnectorPackageStatus;
let actions: string[];
let existing = false;
const login = vi.fn();
const github = HOSTED_MCP_APPS.find(app => app.id === "github")!;
const server = { name: "github-2", enabled: true, type: "http" as const, url: github.url, headerKeys: ["Authorization"], connectorRevision: "selected" };
function Card() {
  const connector = useConnectorPackage();
  return createElement("div", {},
    createElement(ConnectorActions, {}, createElement("button", { type: "button", onClick: () => connector.connect(login, existing) }, "Connect")),
    createElement(ConnectorStatus));
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (text: string) => [...document.querySelectorAll("button")].find(el => el.textContent?.trim() === text)!;
const click = async (target: HTMLButtonElement) => { await act(async () => { target.focus(); target.click(); }); };
const open = async (id = "github", enabled = true) => {
  await act(async () => root.render(createElement(ConnectorPackage, { id, name: id, enabled, children: createElement(Card) })));
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  existing = false;
  login.mockReset();
  state = { configured: true };
  actions = [];
  fixture.api.mockReset().mockImplementation(async (_path: string, init?: RequestInit) => {
    if (!init?.body) return state;
    const { action, token } = JSON.parse(String(init.body));
    actions.push(action);
    if (action === "prepare") return plan;
    if (action === "install" && token === plan.token) return state = { configured: true, installed };
    if (action === "cancel" && token === plan.token) return state;
    throw new Error("Unexpected request");
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it.each(publicConnectorIds)("requires confirmation before downloading or connecting %s", async id => {
  await open(id);
  expect(fixture.api.mock.calls.map(([path]) => path)).toEqual(["/api/connector-packages/" + id + "/local", "/api/connector-packages/" + id]);
  expect(host.querySelector("[data-package] button")).toBeNull();
  expect(host.querySelector("[data-package-update]")).toBeNull();
  expect(actions).toEqual([]);
  const trigger = button("Connect");
  await click(trigger);
  expect(actions).toEqual(["prepare"]);
  expect(login).not.toHaveBeenCalled();
  expect(dialog()?.textContent).toContain("https://example.invalid/");
  expect(dialog()?.textContent).toContain("Meeting CLI 1.1.5");
  expect(dialog()?.textContent).toContain(t("package.reuse"));
  expect(document.activeElement).toBe(button("Cancel"));
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  expect(document.activeElement).toBe(trigger);
  expect(dialog()).toBeNull();
  expect(login).not.toHaveBeenCalled();
  await click(trigger);
  await click(button(t("package.confirm")));
  expect(actions).toEqual(["prepare", "cancel", "prepare", "install"]);
  expect(login).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("v1.0.1");
  await click(trigger);
  expect(login).toHaveBeenCalledTimes(2);
  expect(actions).toHaveLength(4);
});

it.each(["welink", "weclaw", "codehub", "custom"])("keeps %s outside public package discovery", async id => {
  await open(id);
  await click(button("Connect"));
  expect(fixture.api).not.toHaveBeenCalled();
  expect(login).toHaveBeenCalledOnce();
});

it("preserves existing connections without adopting them or asking for downloads", async () => {
  existing = true;
  await open();
  await click(button("Connect"));
  expect(login).toHaveBeenCalledOnce();
  expect(actions).toEqual([]);
});

const offer = { version: plan.version, changes: plan.changes, bytes: plan.bytes };
async function openLegacy(id = "codeai-desktop", connected = true) {
  await act(async () => root.render(createElement(LegacyConnectionsContext.Provider, { value: new Set(connected ? [id] : []) },
    createElement(ConnectorPackage, { id, name: id, enabled: true, enterpriseEnabled: true, children: createElement(Card) }))));
}
const menu = () => click(host.querySelector<HTMLButtonElement>('[data-package-actions] button[aria-haspopup="menu"]')!);

it("cancels a migration approval if the original source disconnects", async () => {
  state.available = offer;
  await openLegacy();
  await click(button(t("package.upgrade")));
  expect(actions).toEqual(["prepare"]);
  await openLegacy("codeai-desktop", false);
  expect(dialog()).toBeNull();
  expect(actions).toEqual(["prepare", "cancel"]);
  expect(host.querySelector("[data-package-update]")).toBeNull();
});

it.each(["codeai-desktop", "welink"])("offers a confirmed standalone upgrade without disconnecting or reauthorizing %s", async id => {
  await openLegacy(id);
  expect(host.textContent).toContain(t("package.legacy"));
  expect(host.textContent).not.toContain(t("package.notInstalled"));
  expect(host.querySelector("[data-package-update]")).toBeNull();
  let finish!: (status: ConnectorPackageStatus) => void;
  await menu();
  fixture.api.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await click(button(t("package.refresh")));
  expect(host.textContent).toContain(t("common.checking"));
  await act(async () => finish({ configured: true, available: offer }));
  expect(host.textContent).toContain(t("package.available", { version: plan.version }));
  expect(actions).toEqual([]);
  await menu();
  await click(button(t("package.upgradeMenu")));
  expect(JSON.parse(fixture.api.mock.calls.at(-1)![1].body)).toEqual({ action: "prepare", expectedVersion: null });
  expect(dialog()?.textContent).toContain(t("package.upgradeTitle", { name: id }));
  expect(dialog()?.textContent).toContain(t("package.legacy") + " → v" + plan.version);
  expect(actions).toEqual(["prepare"]);
  await click(button(t("common.cancel")));
  expect(host.textContent).toContain(t("package.legacy"));
  await click(button(t("package.upgrade")));
  await click(button(t("package.confirm")));
  expect(actions).toEqual(["prepare", "cancel", "prepare", "install"]);
  expect(login).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain(t("package.legacy"));
  expect(host.textContent).not.toContain(t("package.available", { version: plan.version }));
  expect(host.textContent).toContain(t("package.installed"));
});

it("does not migrate removed, disabled or revoked connectors and never adopts a new connection", async () => {
  for (const entry of [{ removed: true }, { installed: { ...installed, enabled: false } }, { installed: { ...installed, revoked: true } }]) {
    state = { configured: true, ...entry, available: { ...offer, version: "2.0.0" } };
    await openLegacy();
    await menu();
    fixture.api.mockResolvedValueOnce(state);
    await click(button(t("package.refresh")));
    expect(host.textContent).not.toContain(t("package.legacy"));
    expect(host.querySelector("[data-package-update]")).toBeNull();
  }
  state = { configured: true, available: offer };
  await open("codeai-desktop");
  await menu();
  fixture.api.mockResolvedValueOnce(state);
  await click(button(t("package.refresh")));
  expect(host.textContent).toContain(t("package.readyToInstall", { version: plan.version }));
  expect(host.querySelector("[data-package-update]")).toBeNull();
  expect(actions).toEqual([]);
});

it("reports a failed manual check, no compatible offer, and an up-to-date result separately", async () => {
  state.installed = installed;
  await open();
  for (const [next, key] of [[undefined, "package.problem.signature"], [state, "package.noVersion"],
    [{ ...state, available: offer }, "package.latest"]] as const) {
    await menu();
    if (next) fixture.api.mockResolvedValueOnce(next);
    else fixture.api.mockRejectedValueOnce(new ApiError("internal.invalid", 409, { problem: "signature" }));
    await click(button(t("package.refresh")));
    expect(host.textContent).toContain(t(key));
    expect(host.textContent).not.toContain("internal.invalid");
    expect(host.textContent).toContain("v1.0.1");
  }
});

it("shows public updates before enterprise discovery completes and forces a new fetch only on manual refresh", async () => {
  let finish!: (value: unknown) => void;
  fixture.api.mockImplementation(async (url: string) => {
    if (url.endsWith("source=enterprise")) return new Promise(resolve => { finish = resolve; });
    return { packages: { github: { configured: true, available: offer } } };
  });
  function List({ refresh, force }: { refresh: number; force: number }) {
    const { versions } = useCatalogVersions(true, refresh, true, force);
    return Object.keys(versions).join(",");
  }
  const draw = (refresh: number, force: number) => act(async () => root.render(createElement(List, { refresh, force })));
  await draw(0, 0);
  expect(host.textContent).toBe("github");
  await act(async () => finish({ packages: { welink: { configured: true, available: offer } } }));
  expect(host.textContent).toBe("github,welink");
  await draw(1, 1);
  expect(fixture.api.mock.calls.slice(-2).map(([url]) => url)).toEqual(["public", "enterprise"]
    .map(source => "/api/connector-packages?includeAvailable=1&source=" + source + "&refresh=1"));
  await draw(2, 1);
  expect(fixture.api.mock.calls.slice(-2).some(([url]) => url.includes("refresh=1"))).toBe(false);
});

it("does not request packages from a host without a source", async () => {
  await open("github", false);
  await click(button("Connect"));
  expect(fixture.api).not.toHaveBeenCalled();
  expect(login).toHaveBeenCalledOnce();
});

it("cannot reopen a disabled connector through Connect", async () => {
  state.installed = { ...installed, enabled: false };
  await open();
  await click(button("Connect"));
  expect(login).not.toHaveBeenCalled();
  expect(actions).toEqual([]);
  expect(host.textContent).toContain(t("package.enableFirst"));
});

it("rechecks missing dependencies and cancels a running download without launching login", async () => {
  state.installed = installed;
  state.missingDependency = true;
  await open("tmeet");
  await click(button("Connect"));
  fixture.api.mockImplementationOnce(async (_path, init) => new Promise((_, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("Canceled")));
  }));
  await click(button(t("package.confirm")));
  expect(dialog()?.querySelector("progress")).toBeTruthy();
  await click(button(t("common.cancel")));
  expect(actions).toEqual(["prepare", "cancel"]);
  expect(dialog()).toBeNull();
  expect(login).not.toHaveBeenCalled();
});

it("requires a fresh confirmation after failure and shows the change in access on update", async () => {
  state.installed = { ...installed, version: "1.0.0" };
  state.available = { version: plan.version, changes: plan.changes, bytes: plan.bytes };
  await open();
  await click(button(t("package.updateShort")));
  expect(dialog()?.textContent).toContain(t("package.newPermissions"));
  await act(async () => dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  fixture.api.mockRejectedValueOnce(new Error("offline"));
  await click(button(t("package.confirm")));
  expect(host.textContent).toContain("v1.0.0");
  await click(button(t("connectors.action.retry")));
  expect(actions.filter(action => action === "prepare")).toHaveLength(2);
  expect(dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  await click(button(t("package.confirm")));
  expect(host.textContent).toContain("v1.0.1");
  expect(login).not.toHaveBeenCalled();
});

it.each([false, true])("enables extra capabilities only on explicit opt-in (%s)", async accepted => {
  state.installed = { ...installed, version: "1.0.0" };
  state.available = { version: plan.version, changes: plan.changes, bytes: plan.bytes };
  await open();
  await click(button(t("package.updateShort")));
  const checkbox = dialog()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(checkbox.checked).toBe(false);
  if (accepted) await act(async () => checkbox.click());
  await click(button(t("package.confirm")));
  expect(JSON.parse(fixture.api.mock.calls.at(-1)![1].body)).toEqual({
    action: "install", token: plan.token, ...(accepted && { approveAdded: true }),
  });
});

it("renders local state and connects while the catalog is pending, then offers an optional update", async () => {
  let finish!: (result: ConnectorPackageStatus) => void;
  state.installed = { ...installed, version: "1.0.0" };
  fixture.api.mockResolvedValueOnce(state).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await open();
  const row = host.querySelector("[data-package]")!;
  expect(row.textContent).toContain("v1.0.0");
  expect(host.querySelector("[data-package-update]")).toBeNull();
  await click(button("Connect"));
  expect(login).toHaveBeenCalledOnce();
  await act(async () => finish({ ...state, available: { version: plan.version, bytes: plan.bytes, changes: "" } }));
  expect(host.querySelector("[data-package]")).toBe(row);
  expect(row.textContent).toContain("v1.0.0 → v1.0.1");
  const update = host.querySelector<HTMLButtonElement>("[data-package-actions] [data-package-update]")!;
  expect(update.getAttribute("aria-label")).toBe(t("package.update", { version: plan.version }));
  expect(actions).toEqual([]);
  await click(update);
  await click(button(t("common.cancel")));
  expect(actions).toEqual(["prepare", "cancel"]);
  expect(login).toHaveBeenCalledOnce();
});

it("ignores a late catalog response after installation", async () => {
  let finish!: (result: ConnectorPackageStatus) => void;
  fixture.api.mockResolvedValueOnce(state).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await open();
  await click(button("Connect"));
  await click(button(t("package.confirm")));
  await act(async () => finish({ configured: true, offline: true }));
  expect(host.textContent).toContain("v1.0.1");
  expect(host.textContent).not.toContain(t("package.offline"));
  expect(login).toHaveBeenCalledOnce();
});

it("labels the last verified offline version without offering to update", async () => {
  state = { configured: true, installed, offline: true, problem: "gateway", cachedVersion: "1.2.3" };
  await open();
  expect(host.textContent).toContain(t("package.problem.gateway"));
  expect(host.textContent).toContain(t("package.cachedVersion", { version: "1.2.3" }));
  expect(host.querySelector("[data-package-update]")).toBeNull();
});

it("keeps management in the header and can refresh an offline source", async () => {
  state = { configured: true, installed, offline: true };
  await open();
  expect(host.textContent).toContain(t("package.offline"));
  await click(host.querySelector<HTMLButtonElement>('[data-package-actions] button[aria-haspopup="menu"]')!);
  for (const key of ["package.refresh", "package.disable", "package.reinstall", "package.uninstall"] as const) {
    expect(document.querySelector('[role="menu"]')?.textContent).toContain(t(key));
  }
  fixture.api.mockResolvedValueOnce({ configured: true, installed });
  await click(button(t("package.refresh")));
  expect(JSON.parse(fixture.api.mock.calls.at(-1)![1].body)).toEqual({ action: "refresh" });
  expect(host.textContent).not.toContain(t("package.offline"));
  expect(host.textContent).toContain("v1.0.1");
});

it("offers a confirmed reinstall for a removed connector without reconnecting the saved account", async () => {
  state.removed = true;
  existing = true;
  await open();
  await click(host.querySelector<HTMLButtonElement>('[data-package-actions] button[aria-haspopup="menu"]')!);
  await click(button(t("package.reinstall")));
  expect(actions).toEqual(["prepare"]);
  await click(button(t("package.confirm")));
  expect(login).not.toHaveBeenCalled();
  expect(host.textContent).toContain("v1.0.1");
});

it.each(connectorProblems)("shows %s for background checks and preparation, clearing it after a successful retry", async problem => {
  state = { configured: true, offline: true, problem };
  await open();
  const message = t(`package.problem.${problem}`);
  expect(host.textContent).toContain(message);
  expect(host.textContent).not.toContain(t("package.offline"));
  fixture.api.mockRejectedValueOnce(new ApiError("private.proxy.invalid", 409, { problem }));
  await click(button("Connect"));
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(message);
  expect(document.body.textContent).not.toContain("private.proxy.invalid");
  await click(button(t("connectors.action.retry")));
  expect(document.body.textContent).not.toContain(message);
  expect(actions).toEqual(["prepare"]);
  await click(button(t("common.cancel")));
  expect(login).not.toHaveBeenCalled();
});

it.each(["signature", "private.proxy.invalid"])("keeps the installed version on an update failure (%s)", async problem => {
  state.installed = { ...installed, version: "1.0.0" };
  state.available = { version: plan.version, changes: "", bytes: 128 };
  await open();
  await click(button(t("package.updateShort")));
  fixture.api.mockRejectedValueOnce(new ApiError("private.proxy.invalid", 409, { problem }));
  await click(button(t("package.confirm")));
  expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(t(problem === "signature" ? "package.problem.signature" : "package.failed"));
  expect(document.body.textContent).not.toContain("private.proxy.invalid");
  expect(host.textContent).toContain("v1.0.0");
  expect(login).not.toHaveBeenCalled();
});

it("blocks a fast connection while source discovery is unresolved", async () => {
  let resolve!: (value: ConnectorPackageStatus) => void;
  fixture.api.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await act(async () => root.render(createElement(ConnectorPackage, { id: "github", name: "GitHub", children: createElement(Card) })));
  await click(button("Connect"));
  expect(login).not.toHaveBeenCalled();
  expect(actions).toEqual([]);
  await act(async () => resolve(state));
  expect(actions).toEqual(["prepare"]);
  await click(button("Cancel"));
  expect(login).not.toHaveBeenCalled();
});

it("explicitly links one selected server with no credentials and never suggests a Bot-owned connection", async () => {
  const saved = vi.fn();
  const render = async (overrides = {}) => act(async () => root.render(createElement(HostedConnector, { app: github, server: { ...server, ...overrides }, saved, disabled: false })));
  await render({ bot: "my-bot" });
  expect(host.textContent).toBe("");
  await render({ connectorId: "github" });
  expect(host.textContent).toBe("");
  await render();
  await click(button(t("package.link")));
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("github-2");
  await click(button("Cancel"));
  expect(fixture.api).not.toHaveBeenCalled();
  await click(button(t("package.link")));
  fixture.api.mockResolvedValueOnce({ servers: [{ ...server, connectorId: "github" }] });
  await click(button(t("package.linkConfirm")));
  expect(fixture.api).toHaveBeenCalledWith("/api/mcp/servers/github-2/connector", {
    method: "POST", body: JSON.stringify({ connectorId: "github", connectorRevision: "selected" }),
  });
  expect(saved).toHaveBeenCalledOnce();
});
