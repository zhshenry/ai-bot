// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { nativeProducts } from "@/lib/native-products";
import type { InstanceInfo } from "@/state/store";
import { CLI_DEFAULT_MODEL } from "../../shared/native-cli";
import { CodexConnectionDetail } from "./CodexConnectionDetail";

const fixture = vi.hoisted(() => ({
  api: vi.fn(), refreshInstances: vi.fn(), packages: vi.fn(),
}));
vi.mock("@/state/store", () => ({ api: fixture.api }));
vi.mock("@/state/store-select", () => ({ useStoreActions: () => fixture }));
vi.mock("@/state/api", () => ({ api: fixture.packages }));
vi.mock("./ProviderIcons", () => ({ InstanceProviderMark: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const installed = { configured: true, installed: { version: "1.2.3", enabled: true, revoked: false } };
const plan = { token: "fixture", source: "Fixture", version: "1.2.3", permissions: ["read"], addedPermissions: [], dependencies: [], bytes: 120 };
let finishInstall: () => void;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  vi.clearAllMocks();
  const installing = new Promise(resolve => { finishInstall = () => resolve(installed); });
  fixture.packages.mockImplementation(async (path: string, init: RequestInit) => {
    if (init.body) {
      const { action } = JSON.parse(String(init.body));
      if (action === "prepare") return plan;
      if (action === "install") return installing;
      if (action === "cancel") return {};
    }
    return path.split("/")[3] === "codex" ? installed : { configured: true };
  });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

async function draw(local = false, unverified = local, taskModelNeedsReview = false) {
  const instances = ["codex", "codex-desktop"].map(instanceId => ({
    instanceId, driverKind: "codex", cliConnected: instanceId === "codex",
    snapshot: { state: "available", version: "0.173.0", authenticated: unverified ? undefined : true },
    nativeConfig: { state: "detected", taskModelNeedsReview },
    models: { default: CLI_DEFAULT_MODEL, options: [{ id: "allowed" }, { id: "blocked", orgBlocked: true }] },
  } as InstanceInfo));
  const product = nativeProducts(instances).find(item => item.id === "codex")!;
  await act(async () => root.render(createElement(CodexConnectionDetail, {
    product, initial: "codex", enabled: true, onHost: !local, onChange: vi.fn(), children: null,
  })));
}

async function click(selector: string) {
  await act(async () => document.querySelector<HTMLButtonElement>(selector)!.click());
}
async function manage(id: string) {
  await click("[data-connector-manager]");
  await click(`[data-connection-id="${id}"] [data-cli-connect]`);
}
const packageWrites = () => fixture.packages.mock.calls.filter(([, init]) => init.method === "POST")
  .map(([path, init]) => [path, JSON.parse(init.body)]);
const desktop = "/api/connector-packages/codex-desktop";
const confirm = '[role="dialog"] footer .ui-button-primary';
const cancel = '[role="dialog"] footer .ui-button-secondary';

it("requires host verification before installing from a remote client", async () => {
  await draw(false, true);
  await manage("codex-desktop");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("nativeCli.onHost"));
  expect(packageWrites()).toEqual([]);
  expect(fixture.api).not.toHaveBeenCalled();
});

it.each(["signed-out", "unknown"])("stops before installing when the selected program reports %s", async login => {
  fixture.api.mockImplementation(async path => path.endsWith("/native-status") ? { login, state: "available" } : { state: "absent" });
  await draw(true);
  await manage("codex-desktop");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(t("connectionDetail.device"));
  expect(fixture.api).toHaveBeenCalledWith("/api/instances/codex-desktop/native-status", expect.objectContaining({ method: "POST" }));
  expect(packageWrites()).toEqual([]);
  expect(fixture.api.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  fixture.api.mockReset();
});

it("connects only the requested desktop source after one confirmation and a successful installation", async () => {
  await draw();
  await manage("codex-desktop");
  expect(packageWrites()).toEqual([[desktop, { action: "prepare" }]]);
  expect(document.querySelector(confirm)?.textContent).toBe(t("connectionDetail.installConnect"));
  expect(fixture.api).not.toHaveBeenCalled();
  await click(confirm);
  expect(packageWrites()).toEqual([[desktop, { action: "prepare" }], [desktop, { action: "install", token: plan.token }]]);
  expect(fixture.api).not.toHaveBeenCalled();
  await act(async () => finishInstall());
  expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/codex-desktop", {
    method: "PATCH", body: JSON.stringify({ cliConnected: true }), signal: expect.any(AbortSignal),
  });
  expect(fixture.refreshInstances).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it.each(["review", "download"])("does not connect after cancelling during %s", async stage => {
  await draw();
  await manage("codex-desktop");
  if (stage === "download") await click(confirm);
  await click(cancel);
  await act(async () => finishInstall());
  expect(packageWrites()).toEqual([
    [desktop, { action: "prepare" }],
    ...(stage === "download" ? [[desktop, { action: "install", token: plan.token }]] : []),
    [desktop, { action: "cancel", token: plan.token }],
  ]);
  expect(fixture.api).not.toHaveBeenCalled();
  expect(fixture.refreshInstances).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("requires confirmation to disconnect the CLI and leaves both packages alone", async () => {
  await draw();
  await manage("codex");
  await click('[role="alertdialog"] button:first-of-type');
  expect(fixture.api).not.toHaveBeenCalled();
  await manage("codex");
  await click('[role="alertdialog"] button:last-of-type');
  expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/codex", {
    method: "PATCH", body: JSON.stringify({ cliConnected: false }), signal: expect.any(AbortSignal),
  });
  expect(packageWrites()).toEqual([]);
});

it("asks for model selection after configuration changes instead of displaying the CLI default", async () => {
  await draw(false, false, true);
  const select = host.querySelector<HTMLSelectElement>(".cd-model select")!;
  expect(select.selectedOptions[0].textContent).toBe(t("connectionDetail.reviewModel"));
  expect(select.selectedOptions[0].disabled).toBe(true);
  expect(fixture.api).not.toHaveBeenCalled();
});

it("moves focus with the tabs and limits task model changes to the connected CLI", async () => {
  await draw();
  const [desktopTab, cliTab] = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  const arrow = async (tab: HTMLButtonElement, key: string) => {
    await act(async () => { tab.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
  };
  await arrow(cliTab, "ArrowLeft");
  expect(document.activeElement).toBe(desktopTab);
  expect(desktopTab.getAttribute("aria-selected")).toBe("true");
  const model = `select[aria-label="${t("connectionDetail.model")}"]`;
  expect(host.querySelector(model)).toBeNull();
  await arrow(desktopTab, "ArrowRight");
  expect(document.activeElement).toBe(cliTab);
  expect(fixture.api).not.toHaveBeenCalled();
  const select = host.querySelector<HTMLSelectElement>(model)!;
  expect([...select.options].map(option => option.value)).toEqual([CLI_DEFAULT_MODEL, "allowed"]);
  await act(async () => { select.value = "allowed"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/codex", {
    method: "PATCH", body: JSON.stringify({ cliTaskModel: "allowed" }),
  });
});
