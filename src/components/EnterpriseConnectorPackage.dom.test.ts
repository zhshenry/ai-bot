// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enterpriseConnectorIds, type EnterpriseConnectorId } from "../../shared/connector-packages";
import { setLocale, t } from "@/lib/i18n";
import { CodeHubCard } from "./CodeHub";
import { NativeOfficeCard } from "./NativeOfficeCard";
import { ConnectorPackage } from "./ConnectorPackage";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api, ApiError: Error }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: () => [] }));

const site = "fixture.example.invalid";
let host: HTMLDivElement, root: Root;
let actions: string[];
const button = (text: string) => [...document.querySelectorAll("button")].find(el => el.textContent?.trim() === text)!;
const click = async (target: HTMLButtonElement) => { await act(async () => { target.click(); }); };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("zh");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  actions = [];
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function open(id: EnterpriseConnectorId, enterpriseEnabled: boolean | undefined, existing = false) {
  const codehub = id === "codehub";
  const props = { refreshKey: 0, onConnection: vi.fn() };
  const children = codehub ? createElement(CodeHubCard, props) : createElement(NativeOfficeCard, { ...props, id, page: true });
  api.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (path.startsWith("/api/connector-packages/")) {
      if (!["/api/connector-packages/" + id, "/api/connector-packages/" + id + "/local"].includes(path)) throw new Error("Cross-source request");
      if (body.action) actions.push(body.action);
      if (body.action === "prepare") return { token: "one", source: "https://private.example.invalid/", version: "1.0.0",
        changes: "", permissions: ["read"], addedPermissions: [], bytes: 1024, dependencies: [] };
      if (body.action === "install" && body.token === "one") return { configured: true, installed: { version: "1.0.0", enabled: true, revoked: false } };
      return { configured: true };
    }
    if (init?.method === "POST") actions.push(codehub ? body.action : path.split("/").at(-1));
    return { id, supported: true, configured: existing, connected: false, revision: "original",
      auth: existing ? { state: "needs-login" } : undefined, choices: [],
      sites: [{ site, connected: false, account: existing ? "fixture" : undefined, grants: [], projects: [] }] };
  });
  await act(async () => root.render(createElement(ConnectorPackage, { id, name: id,
    enabled: enterpriseEnabled === undefined ? undefined : !enterpriseEnabled, enterpriseEnabled, children })));
  if (codehub) await click(button(t("codehub.manage")));
}

it.each(enterpriseConnectorIds)("waits for enterprise discovery before allowing %s to connect", async id => {
  await open(id, undefined);
  const connect = button(t("connectors.action.connect"));
  expect(connect.disabled).toBe(true);
  await click(host.querySelector<HTMLButtonElement>("[data-connector-manager]")!);
  expect(host.querySelector(`.cd-menu [data-package="${id}"]`)).toBeTruthy();
  await click(connect);
  expect(actions).toEqual([]);
  expect(api.mock.calls.some(([path]) => path.includes("connector-packages"))).toBe(false);
});

it("keeps CodeHub credentials and site selection out of the package request on first sign-in", async () => {
  await open("codehub", true);
  const input = host.querySelector<HTMLInputElement>("[data-codehub-login] input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "account-fixture");
  await act(async () => { input.dispatchEvent(new Event("input", { bubbles: true })); });
  await click(button(t("codehub.signIn")));
  expect(actions).toEqual(["prepare"]);
  expect(JSON.parse(api.mock.calls.at(-1)![1].body)).toEqual({ action: "prepare" });
  await click(button(t("package.confirm")));
  expect(actions).toEqual(["prepare", "install", "login"]);
  expect(JSON.parse(api.mock.calls.at(-2)![1].body)).toEqual({ action: "install", token: "one" });
  expect(JSON.parse(api.mock.calls.at(-1)![1].body)).toMatchObject({ site, username: "account-fixture", action: "login" });
});

it.each(enterpriseConnectorIds)("confirms only %s before first connection, keeping CLI installation separate", async id => {
  await open(id, true);
  expect(host.querySelector("[data-package] button")).toBeNull();
  expect(host.querySelector("[data-app-detail-section=status] .cd-setting button[aria-haspopup=menu]")).toBeTruthy();
  expect(button(t("connectors.action.connect")).closest("[data-connection-block]")).toBeNull();
  await click(button(t("connectors.action.connect")));
  expect(actions).toEqual(["prepare"]);
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain(t("package.enterprise"));
  expect(dialog.textContent).toContain(t("package.separateCli"));
  expect(dialog.textContent).not.toContain("private.example.invalid");
  await act(async () => { dialog.querySelector<HTMLButtonElement>("footer button")!.click(); });
  expect(actions).toEqual(["prepare", "cancel"]);
  await click(button(t("connectors.action.connect")));
  await click(button(t("package.confirm")));
  expect(actions).toEqual(["prepare", "cancel", "prepare", "install", "connect"]);
  expect(api.mock.calls.filter(([path]) => path.startsWith("/api/connector-packages/")).every(([path]) => path === "/api/connector-packages/" + id || path === "/api/connector-packages/" + id + "/local")).toBe(true);
});

it.each(enterpriseConnectorIds)("preserves %s login without installing a package for an existing account", async id => {
  await open(id, true, true);
  await click(button(t(id === "codehub" ? "codehub.signInAgain" : "nativeOffice.reauthorize")));
  expect(actions).toEqual(["login"]);
});

it.each(enterpriseConnectorIds)("does not look up %s on a public-only deployment", async id => {
  await open(id, false);
  await click(button(t("connectors.action.connect")));
  expect(actions).toEqual(["connect"]);
  expect(api.mock.calls.some(([path]) => path.includes("connector-packages"))).toBe(false);
});
