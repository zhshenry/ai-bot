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
  api: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn(), packages: vi.fn(),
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

async function draw(local = false, unverified = local, taskModelNeedsReview = false, taskModel?: string) {
  const instances = ["codex", "codex-desktop"].map(instanceId => ({
    instanceId, driverKind: "codex", cliConnected: instanceId === "codex",
    snapshot: { state: "available", version: "0.173.0", authenticated: unverified ? undefined : true },
    nativeConfig: { state: "detected", taskModelNeedsReview, taskModel },
    models: { default: CLI_DEFAULT_MODEL, options: [{ id: "allowed" }, { id: "blocked", orgBlocked: true },
      { id: "outdated", needsCliUpdate: true }, { id: "custom::reference" }] },
  } as InstanceInfo));
  const product = nativeProducts(instances).find(item => item.id === "codex")!;
  await act(async () => root.render(createElement(CodexConnectionDetail, {
    sessionSources: [],
    product, initial: "codex", enabled: true, onHost: !local, onChange: vi.fn(),
    children: createElement("div", { "data-app-detail-section": "quota" }),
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

it("keeps the app header outside the scrollable content and starts each method at the top", async () => {
  await draw();
  const panel = () => host.querySelector<HTMLElement>('[role="tabpanel"]')!;
  const manager = host.querySelector("[data-connector-manager]")!;
  expect(panel().querySelector('[data-app-detail-section="capabilities"]')).not.toBeNull();
  expect(panel().querySelector(".cd-settings")).not.toBeNull();
  expect(panel().contains(manager)).toBe(false);
  expect(panel().querySelector('[role="tablist"]')).toBeNull();
  panel().scrollTop = 240;
  await click(".cd-tabs button:first-child");
  expect(host.querySelector("[data-connector-manager]")).toBe(manager);
  expect(panel().scrollTop).toBe(0);
});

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

it("shows one offline update notice only in connector management and clears it on retry", async () => {
  fixture.packages.mockImplementation(async (path: string, init: RequestInit) => {
    const local = path.startsWith(desktop) ? { configured: true } : installed;
    return init.method === "POST" ? local : { ...local, offline: true };
  });
  await draw();
  const message = t("connectionDetail.updateUnavailable");
  expect(host.textContent).not.toContain(t("package.offline"));
  expect(host.textContent).not.toContain(message);
  await click("[data-connector-manager]");
  expect(host.querySelector(".cd-menu [role=status]")?.textContent).toBe(message);
  expect(host.textContent?.split(message)).toHaveLength(2);
  expect(host.textContent).not.toContain(t("package.offline"));
  expect(host.querySelector("[data-package-update]")).toBeNull();
  expect(packageWrites()).toEqual([]);
  await click("[data-connector-manager]");
  await click(".cd-tabs button:first-child");
  expect(host.textContent).not.toContain(message);
  expect(host.textContent).not.toContain(t("package.offline"));
  await click("[data-connector-manager]");
  await click(`.cd-menu button[aria-label="${t("package.refresh")}"]`);
  expect(host.textContent).not.toContain(message);
  expect(packageWrites()).toEqual([[desktop, { action: "refresh" }], ["/api/connector-packages/codex", { action: "refresh" }]]);
});

it("keeps specific connector warnings visible in the detail view", async () => {
  fixture.packages.mockResolvedValue({ ...installed, offline: true, problem: "signature" });
  await draw();
  expect(host.textContent).toContain(t("package.problem.signature"));
  await click("[data-connector-manager]");
  expect(host.textContent).not.toContain(t("connectionDetail.updateUnavailable"));
});

it("shows the optional plugin and its actions in one non-expanding capability row", async () => {
  const check = Promise.withResolvers<{ state: string }>();
  const install = Promise.withResolvers<{ state: string }>();
  fixture.api.mockReturnValueOnce(check.promise).mockReturnValueOnce(install.promise)
    .mockResolvedValueOnce({ state: "enabled" }).mockResolvedValueOnce({ state: "absent" });
  await draw(true, false);
  const card = host.querySelector(".cd-enhancements")!;
  const row = card.querySelector(".cd-capability")!;
  expect(card.querySelector("details, summary, [aria-expanded]")).toBeNull();
  expect(row.closest('[data-app-detail-section="capabilities"]')).toBeNull();
  expect(row.querySelector(".cd-icon svg")).not.toBeNull();
  expect(row.querySelector("strong")?.textContent).toBe(t("nativeCli.activity.title"));
  expect(row.textContent).toContain(t("nativeCli.activity.description"));
  expect(row.textContent).toContain(t("common.checking"));
  await act(async () => check.resolve({ state: "absent" }));
  const status = (state: string) => row.querySelector(`.cd-state[data-state="${state}"]`)?.textContent;
  expect(status("off")).toBe(t("appDetails.pluginOff"));
  expect(fixture.api).toHaveBeenCalledTimes(1);
  expect([...row.querySelectorAll("button")].map(item => item.textContent)).toEqual([
    t("nativeCli.activity.refresh"), t("nativeCli.activity.install"),
  ]);
  const primary = row.querySelector(".cd-primary")!;
  expect(primary.textContent).toBe(t("nativeCli.activity.install"));
  expect(primary.getAttribute("title")).toContain(t("nativeCli.activity.absent"));
  expect(primary.getAttribute("title")).toContain(t("nativeCli.activity.privacy"));
  const action = async (label: string) => {
    const button = [...row.querySelectorAll("button")].find(item => item.textContent === label)!;
    await act(async () => button.click());
  };
  await action(t("nativeCli.activity.install"));
  expect(card.querySelector('[aria-busy="true"]')).not.toBeNull();
  expect(row.querySelectorAll("button:disabled")).toHaveLength(2);
  expect(primary.getAttribute("title")).toContain(t("nativeCli.activity.privacy"));
  await act(async () => install.resolve({ state: "needsTrust" }));
  expect(status("attention")).toBe(t("desktopDetail.attention"));
  expect(row.textContent).toContain(t("nativeCli.activity.needsTrust"));
  expect(row.querySelector(".cd-primary")).toBeNull();
  expect([...row.querySelectorAll("button")].map(item => item.textContent)).toEqual([
    t("nativeCli.activity.refresh"), t("nativeCli.activity.remove"),
  ]);
  expect(row.querySelector("button.cd-action:last-of-type")?.textContent).toBe(t("nativeCli.activity.remove"));
  await action(t("nativeCli.activity.refresh"));
  expect(status("ready")).toBe(t("appDetails.pluginOn"));
  expect(row.textContent).not.toContain(t("nativeCli.activity.needsTrust"));
  expect(row.querySelector("button.cd-action:last-of-type")?.textContent).toBe(t("nativeCli.activity.remove"));
  await action(t("nativeCli.activity.remove"));
  expect(status("off")).toBe(t("appDetails.pluginOff"));
  expect(row.querySelector(".cd-primary")?.textContent).toBe(t("nativeCli.activity.install"));
  await click(".cd-tabs button:first-child");
  expect(host.querySelector(".cd-enhancements")).toBeNull();
});

it("shows trust instructions in place of the plugin description without expanding", async () => {
  fixture.api.mockResolvedValueOnce({ state: "needsTrust" });
  await draw(true, false);
  const card = host.querySelector(".cd-enhancements")!;
  expect(card.querySelector("details, summary, [aria-expanded]")).toBeNull();
  expect(card.querySelector(".cd-capability")?.textContent).toContain(t("nativeCli.activity.needsTrust"));
  expect(card.textContent).not.toContain(t("nativeCli.activity.description"));
  expect(fixture.api).toHaveBeenCalledTimes(1);
});

it("orders Codex sections and keeps model reading, errors and model details in the model card", async () => {
  fixture.api.mockResolvedValue({ state: "absent" });
  await draw(true, false, false, "allowed");
  const sections = host.querySelectorAll('[data-app-detail-section="capabilities"], [data-native-cli-setup] > section, [data-app-detail-section="quota"]');
  expect([...sections].map(el => el.getAttribute("data-app-detail-section") ?? el.tagName)).toEqual(["capabilities", "SECTION", "SECTION", "quota", "SECTION"]);
  expect(sections[1].querySelector("h4")?.textContent).toBe(t("connectionDetail.model"));
  expect(sections[2].querySelector("h4")?.textContent).toBe(t("connectionDetail.extras"));
  const settings = sections[4];
  expect(settings.matches(".cd-settings:not(.cd-card)")).toBe(true);
  expect(settings.querySelector(":scope > h4")?.textContent).toBe(t("connectionDetail.settings"));
  expect(settings.querySelector(":scope > summary, h4 svg, h4 button, h4[aria-expanded]")).toBeNull();
  expect(settings.querySelector(":scope > h4 + .cd-card > .cd-setting")).not.toBeNull();
  for (const section of [sections[1], sections[2]]) {
    expect(section.querySelector("h4 + .cd-card .cd-capability > .cd-icon svg")).not.toBeNull();
  }
  expect(host.querySelector('[data-app-detail-section="tips"], .cd-settings [data-native-models]')).toBeNull();
  expect(host.querySelector(".cd-model select")?.getAttribute("aria-description")).toBe(t("connectionDetail.modelScope"));
  expect(host.querySelector("[data-native-models]")).toBeNull();
  expect(host.querySelector(".cd-model [aria-expanded]")).toBeNull();
  expect(host.querySelector('.cd-model option[value="blocked"]:disabled')?.textContent).toContain(t("nativeCli.modelBlocked"));
  fixture.refreshModels.mockRejectedValueOnce(new Error("Unable to read"));
  await click(".cd-model > button");
  expect(host.querySelector(".cd-model [role=alert]")?.textContent).toBe("Unable to read");
  expect(host.querySelector<HTMLSelectElement>(".cd-model select")?.value).toBe("allowed");
  await click(".cd-model > button");
  expect(fixture.refreshModels).toHaveBeenLastCalledWith("codex");
  expect(host.querySelector(".cd-model [role=alert]")).toBeNull();
  expect(host.querySelector(".cd-model [role=status]")?.textContent).toBe(t("nativeCli.modelsRead"));
  await click(".cd-settings .cd-setting .cd-action");
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain(t("nativeCli.modelsRead"));
  await click(cancel);
  expect(host.textContent?.split(t("nativeCli.modelsRead"))).toHaveLength(2);
  expect(host.querySelector(".cd-model [role=status]")?.textContent).toBe(t("nativeCli.modelsRead"));
  await click(".cd-tabs button:first-child");
  expect(host.querySelector(".cd-model select, .cd-model [role=status]")).toBeNull();
  expect(host.querySelector(".cd-model")?.closest("section")?.querySelector("h4")?.textContent).toBe(t("connectionDetail.model"));
  const list = host.querySelector('.cd-model [popover="auto"]')!;
  expect(host.querySelector(".cd-model [popovertarget]")?.getAttribute("popovertarget")).toBe(list.id);
  expect(host.querySelector(".cd-model")?.textContent).toContain(t("nativeCli.followDesktop"));
  expect(list.querySelector("[data-native-models]")?.textContent).toContain(t("nativeCli.modelBlocked"));
  await click(".cd-model > button");
  expect(fixture.refreshModels).toHaveBeenLastCalledWith("codex-desktop");
  fixture.api.mockReset();
});

it("dismisses only successful model refresh notices and leaves failures visible", async () => {
  await draw();
  vi.useFakeTimers();
  try {
    await click(".cd-model > button");
    expect(host.querySelector(".cd-model [role=status]")?.textContent).toBe(t("nativeCli.modelsRead"));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(host.querySelector(".cd-model [role=status]")).toBeNull();
    fixture.refreshModels.mockRejectedValueOnce(new Error("Unable to read"));
    await click(".cd-model > button");
    await act(async () => vi.advanceTimersByTime(3000));
    expect(host.querySelector(".cd-model [role=alert]")?.textContent).toBe("Unable to read");
  } finally { vi.useRealTimers(); }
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
  expect([...select.options].filter(option => !option.disabled).map(option => option.value)).toEqual([CLI_DEFAULT_MODEL, "allowed"]);
  for (const value of ["blocked", "outdated", "custom::reference"]) {
    await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fixture.api).not.toHaveBeenCalled();
  }
  await act(async () => { select.value = "allowed"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(fixture.api).toHaveBeenCalledExactlyOnceWith("/api/instances/codex", {
    method: "PATCH", body: JSON.stringify({ cliTaskModel: "allowed" }),
  });
});
