// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InstanceInfo } from "@/state/store";
import { setLocale, t } from "@/lib/i18n";
import { CLI_DEFAULT_MODEL, NATIVE_APPS } from "../../shared/native-cli";

const fx = vi.hoisted(() => ({ instances: [] as InstanceInfo[], api: vi.fn(), refresh: vi.fn(), readModels: vi.fn(), openFolder: vi.fn(), terminal: vi.fn() }));
vi.mock("@/state/store", () => ({ api: (path: string, init: RequestInit) => fx.api(path, init) }));
vi.mock("@/state/api", () => ({ api: async () => ({ supported: false }) }));
vi.mock("@/state/store-select", () => ({
  useStoreActions: () => ({ refreshInstances: fx.refresh, refreshModels: fx.readModels }),
  useStoreSelector: (select: (state: { instances: InstanceInfo[] }) => unknown) => select({ instances: fx.instances }),
}));
vi.mock("./ProviderIcons", () => ({ InstanceProviderMark: () => null }));
vi.mock("./EngineLibrary", () => ({ RefreshEngines: () => null }));
const { NativeCliAppCard } = await import("./NativeCliAppCard");

let host: HTMLDivElement, root: Root;
const instance = (overrides: Partial<InstanceInfo> = {}): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", cliDefault: "claude",
  snapshot: { state: "available", version: "2.1.220" },
  nativeConfig: { directory: "C:\\fixture\\.claude", directoryExists: true, state: "detected", defaultModel: "company/model" },
  models: { default: CLI_DEFAULT_MODEL, options: [{ id: CLI_DEFAULT_MODEL, label: "Follow CLI" }, { id: "company/model", label: "Company model" }, { id: "other/model", label: "Other model" }] },
  ...overrides,
} as InstanceInfo);
const cli = () => host.querySelector<HTMLElement>('[data-native-cli]')!;
const button = (text: string) => [...cli().querySelectorAll("button")].find((node) => node.textContent === text)!;
const draw = async (onHost = false) => { await act(async () => root.render(createElement(NativeCliAppCard, { definition: NATIVE_APPS.find((entry) => entry.instanceId === fx.instances[0].instanceId)!, instance: fx.instances[0], onHost }))); };
const expand = async () => {};

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  fx.instances = [instance()];
  fx.api.mockReset().mockResolvedValue({});
  fx.refresh.mockReset().mockResolvedValue(undefined);
  fx.readModels.mockReset().mockImplementation(async (id: string) => { await fx.api(`/api/instances/${id}/refresh-models`, { method: "POST" });await fx.refresh(); });
  fx.openFolder.mockReset().mockResolvedValue("opened");
  fx.terminal.mockReset().mockResolvedValue(true);
  Object.assign(window, { ogb: { openFolder: fx.openFolder, openInstallTerminal: fx.terminal } });
  host = document.createElement("div");document.body.append(host);root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount());host.remove();vi.unstubAllGlobals(); });

it("distinguishes an existing config directory from a missing executable", async () => {
  fx.instances = [instance({ snapshot: { state: "unavailable", reason: "not found" } })];
  await draw();
  expect(cli().textContent).toContain(t("nativeCli.notFound"));
  expect(cli().textContent).toContain(t("nativeCli.folderExists"));
  await expand();
  expect(button(t("nativeCli.openConfig")).disabled).toBe(false);
  expect(button(t("nativeCli.readModels")).disabled).toBe(true);
  expect(button(t("nativeCli.terminal")).disabled).toBe(true);
  expect(cli().textContent).toContain(t("nativeCli.folderWithoutCli"));
  expect(cli().querySelector("[data-native-models]")).toBeNull();
  await act(async () => button(t("nativeCli.openConfig")).click());
  expect(fx.openFolder).toHaveBeenCalledWith("C:\\fixture\\.claude");
  expect(fx.terminal).not.toHaveBeenCalled();
});

it("does not connect on detection, and explicitly saves connection and disconnection", async () => {
  await draw();
  expect(fx.api).not.toHaveBeenCalled();
  expect(cli().getAttribute("data-cli-connected")).toBe("false");
  await act(async () => cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!.click());
  expect(fx.api).toHaveBeenLastCalledWith("/api/instances/claude", { method: "PATCH", body: JSON.stringify({ cliConnected: true }) });
  expect(fx.readModels).not.toHaveBeenCalled();expect(fx.terminal).not.toHaveBeenCalled();
  fx.instances = [instance({ cliConnected: true })];await draw();
  expect(cli().querySelector("[data-cli-connect]")?.textContent).toBe(t("connectors.disconnect"));
  await act(async () => cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!.click());
  expect(fx.api).toHaveBeenCalledTimes(1);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(fx.api).toHaveBeenLastCalledWith("/api/instances/claude", { method: "PATCH", body: JSON.stringify({ cliConnected: false }) });
});

it("keeps a failed connection disconnected, opens setup and allows retry", async () => {
  fx.api.mockRejectedValueOnce(new Error("CLI unavailable"));
  await draw();
  await act(async () => cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!.click());
  expect(cli().getAttribute("data-cli-connected")).toBe("false");
  expect(cli().querySelector('[role="alert"]')?.textContent).toBe("CLI unavailable");
  expect(cli().querySelector("[data-native-cli-setup]")).not.toBeNull();
  expect(cli().querySelector("[data-cli-connect]")?.textContent).toBe(t("connectors.action.connect"));
  await act(async () => cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!.click());
  expect(fx.api).toHaveBeenCalledTimes(2);
  expect(cli().querySelector('[role="alert"]')).toBeNull();
});

it("prevents duplicate connection submissions while pending", async () => {
  let finish!: (value: unknown) => void;
  fx.api.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  await draw();
  await act(async () => cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!.click());
  const connect = cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!;
  expect(connect.disabled).toBe(true);expect(connect.getAttribute("aria-busy")).toBe("true");
  await act(async () => connect.click());expect(fx.api).toHaveBeenCalledOnce();
  await act(async () => finish({}));expect(connect.disabled).toBe(false);
});

it("shows real model names, ids and the CLI default without counting Follow CLI as a model", async () => {
  await draw();await expand();
  expect(cli().querySelector<HTMLDetailsElement>("[data-connection-block]")?.open).toBe(true);
  expect(cli().querySelector("[data-native-cli-setup]")).not.toBeNull();
  expect(cli().querySelectorAll("[data-native-model]")).toHaveLength(2);
  expect(cli().querySelector("[data-native-model-count]")?.textContent).toBe("2 models");
  const model = cli().querySelector('[data-native-model="company/model"]')!;
  expect(model.textContent).toContain("Company model");
  expect(model.textContent).toContain("company/model");
  expect(model.textContent).toContain(t("nativeCli.defaultModel"));
  expect(cli().querySelector('[data-native-model="cli-default"]')).toBeNull();
  expect(button(t("connectors.action.connect"))).toBeDefined();
  expect(cli().querySelector("code")).toBeNull();
  expect(cli().textContent).not.toContain(t("nativeCli.connectionOnly"));
});

it("keeps the model list visible while refreshing, then displays the refreshed catalog", async () => {
  let resolve!: () => void;
  fx.api.mockImplementation(() => new Promise<void>((done) => { resolve = done; }));
  await draw();await expand();
  await act(async () => button(t("nativeCli.readModels")).click());
  expect(button(t("nativeCli.readModels")).getAttribute("aria-busy")).toBe("true");
  expect(cli().querySelectorAll("[data-native-model]")).toHaveLength(2);
  expect(fx.api).toHaveBeenCalledWith("/api/instances/claude/refresh-models", { method: "POST" });
  fx.refresh.mockImplementation(async () => { fx.instances = [instance({ models: { default: CLI_DEFAULT_MODEL, options: [{ id: CLI_DEFAULT_MODEL, label: "Follow CLI" }, { id: "fresh/model", label: "Fresh model" }] } })]; });
  await act(async () => resolve());
  await draw();
  expect(cli().querySelectorAll("[data-native-model]")).toHaveLength(1);
  expect(cli().querySelector('[data-native-model="fresh/model"]')).not.toBeNull();
  expect(cli().querySelector('[data-native-cli-setup] > [role="status"]')?.textContent).toBe(t("nativeCli.modelsRead"));
});

it("keeps the previous models and allows retry after a refresh error", async () => {
  fx.api.mockRejectedValueOnce(new Error("Model catalog unavailable"));
  await draw();await expand();
  await act(async () => button(t("nativeCli.readModels")).click());
  expect(cli().querySelector('[role="alert"]')?.textContent).toBe("Model catalog unavailable");
  expect(cli().querySelectorAll("[data-native-model]")).toHaveLength(2);
  expect(button(t("nativeCli.readModels")).disabled).toBe(false);
  expect(cli().querySelector('[data-native-cli-setup] > [role="status"]')).toBeNull();
  await act(async () => button(t("nativeCli.readModels")).click());
  expect(fx.api).toHaveBeenCalledTimes(2);
});

it("shows an empty state instead of inventing models", async () => {
  fx.instances = [instance({ models: { default: CLI_DEFAULT_MODEL, options: [{ id: CLI_DEFAULT_MODEL, label: "Follow CLI" }] } })];
  await draw();await expand();
  expect(cli().querySelector("[data-native-models-empty]")?.textContent).toBe(t("nativeCli.noModels"));
  expect(cli().querySelector("[data-native-model-count]")?.textContent).toBe("0 models");
});

it("does not run model discovery or setup through a wrong executable", async () => {
  fx.instances = [instance({ snapshot: { state: "unavailable", version: "1.2.3", notEngineCli: true } })];
  await draw();await expand();
  expect(button(t("nativeCli.readModels")).disabled).toBe(true);
  expect(button(t("nativeCli.terminal")).disabled).toBe(true);
  expect(button(t("nativeCli.setPath")).disabled).toBe(false);
});

it("does not open local folders or terminals for a remote host", async () => {
  await draw(true);await expand();
  expect(button(t("nativeCli.openConfig")).disabled).toBe(true);
  expect(button(t("nativeCli.terminal")).disabled).toBe(true);
  expect(button(t("nativeCli.readModels")).disabled).toBe(false);
  expect(cli().textContent).toContain(t("nativeCli.onHost"));
});

it("keeps path editing on demand and can cancel it without changing configuration", async () => {
  await draw();await expand();
  expect(cli().querySelector("form")).toBeNull();
  await act(async () => button(t("nativeCli.changePath")).click());
  const field = cli().querySelector("input")!;
  expect(field.getAttribute("aria-label")).toBe(t("nativeCli.pathLabel", { name: "Claude" }));
  expect(button(t("nativeCli.changePath")).getAttribute("aria-expanded")).toBe("true");
  await act(async () => button(t("common.cancel")).click());
  expect(cli().querySelector("form")).toBeNull();
  expect(fx.api).not.toHaveBeenCalled();
});

it("marks the resolved CLI model without counting its alias separately", async () => {
  fx.instances = [instance({ nativeConfig: { directory: "C:\\fixture\\.claude", directoryExists: true, state: "detected", defaultModel: "sonnet", resolvedDefaultModel: "company/model" } })];
  await draw();await expand();
  expect(cli().querySelector('[data-native-model="company/model"]')?.textContent).toContain(t("nativeCli.defaultModel"));
  expect(cli().textContent).toContain(`${t("model.followCli")} → company/model`);
  expect(cli().querySelector('[data-native-model="sonnet"]')).toBeNull();
});

it("keeps unverified references collapsed, read-only and separate from configured counts", async () => {
  setLocale("zh");
  const configured = instance({ nativeConfig: { directory: "C:\\fixture\\.claude", directoryExists: true, state: "detected", defaultModel: "sonnet", resolvedDefaultModel: "company/model" } });
  configured.models.referenceOptions = Array.from({ length: 10 }, (_, n) => ({ id: `reference-${n}`, label: `Reference ${n}` }));
  fx.instances = [configured];
  await draw();await expand();
  expect(cli().querySelector("[data-native-model-count]")?.textContent).toBe("2 个");
  expect(cli().textContent).toContain("跟随 CLI → company/model");
  const references = cli().querySelector<HTMLDetailsElement>("[data-connection-row]:has([data-native-model-references]) > details")!;
  const disclosure = references.querySelector("summary")!;
  expect(disclosure.textContent).toContain("参考目录");
  expect(disclosure.textContent).toContain("10 个");
  expect(disclosure.textContent).toContain("尚未验证当前连接是否支持");
  expect(references.open).toBe(false);
  await act(async () => { references.open = true; });
  expect(references.open).toBe(true);
  expect(cli().querySelectorAll("[data-native-model-reference]")).toHaveLength(10);
  expect(cli().querySelectorAll("[data-native-model]")).toHaveLength(2);
  expect(cli().querySelector("[data-native-model-references] button")).toBeNull();
  expect(cli().querySelector("[data-native-model-count]")?.textContent).toBe("2 个");
  await act(async () => { references.open = false; });
  expect(references.open).toBe(false);
  expect(fx.readModels).not.toHaveBeenCalled();
  expect(fx.api).not.toHaveBeenCalled();
});

const DESKTOP_CODEX = "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1120.6357.0_x64__fixture\\app\\resources\\codex.exe";
const STANDALONE_CODEX = "C:\\Tools\\Codex\\codex.exe";
const codex = (overrides: Partial<InstanceInfo> = {}) => instance({
  instanceId: "codex", driverKind: "codex", displayName: "Codex", cliDefault: "codex", cliCandidates: [STANDALONE_CODEX, DESKTOP_CODEX], ...overrides,
});

it.each(["codex", "codex-desktop"])("shows native hook trust for %s without silently installing or trusting", async instanceId => {
  fx.instances = [codex({ instanceId, cliConnected: true })];
  const route = `/api/instances/${instanceId}/status-plugin`;
  fx.api.mockResolvedValueOnce({ state: "absent" }).mockResolvedValueOnce({ state: "needsTrust" })
    .mockResolvedValueOnce({ state: "enabled" }).mockResolvedValueOnce({ state: "absent" });
  await draw();
  expect(fx.api.mock.calls.some(([, init]) => init?.method)).toBe(false);
  await expand();
  expect(fx.api).toHaveBeenCalledWith(route, expect.objectContaining({ signal: expect.anything() }));
  expect(cli().textContent).toContain(t("nativeCli.activity.privacy"));
  await act(async () => button(t("nativeCli.activity.install")).click());
  expect(fx.api).toHaveBeenLastCalledWith(route, { method: "POST", body: JSON.stringify({ action: "install" }) });
  expect(cli().textContent).toContain(t("nativeCli.activity.needsTrust"));
  await act(async () => button(t("nativeCli.activity.refresh")).click());
  expect(cli().textContent).toContain(t("nativeCli.activity.enabled"));
  await act(async () => button(t("nativeCli.activity.remove")).click());
  expect(fx.api).toHaveBeenLastCalledWith(route, { method: "POST", body: JSON.stringify({ action: "remove" }) });
  expect(button(t("nativeCli.activity.install"))).toBeTruthy();
});

it.each(["codex", "codex-desktop"])("keeps one settings group and the correct source when refreshing connected %s", async instanceId => {
  const desktop = instanceId === "codex-desktop";
  fx.api.mockResolvedValue({ state: "enabled" });
  for (let i = 0; i < 5; i++) {
    fx.instances = [codex({ instanceId, cliConnected: true })];
    await draw();
    expect(cli().querySelectorAll("[data-native-cli-setup]")).toHaveLength(1);
    expect(cli().querySelectorAll("[data-native-model-count]")).toHaveLength(1);
    expect(cli().textContent).toContain(t("nativeCli.activity.title"));
  }
  expect(cli().textContent).toContain(t(desktop ? "nativeCli.desktopDetected" : "nativeCli.detectedState"));
  expect(cli().textContent).toContain(t(desktop ? "nativeCli.desktopSignIn" : "nativeCli.signInTerminal"));
  expect(cli().textContent).toContain(t(desktop ? "nativeCli.followDesktop" : "model.followCli"));
  expect(cli().textContent).toContain(t(desktop ? "nativeCli.desktopDefault" : "nativeCli.defaultModel"));
});

it("keeps Desktop programs out of the independent Codex CLI connection", async () => {
  fx.instances = [codex()]; await draw();
  expect(host.querySelectorAll('[data-native-cli="codex"]')).toHaveLength(1);
  expect(cli().textContent).toContain(t("nativeCli.codexCli")); await expand();
  await act(async () => button(t("nativeCli.changePath")).click());
  const options = [...cli().querySelectorAll("select option")].map((option) => option.textContent);
  expect(options).toContain(`${t("nativeCli.codexCli")} · ${STANDALONE_CODEX}`);
  expect(options).not.toContain(`${t("nativeCli.codexDesktop")} · ${DESKTOP_CODEX}`);
  expect(fx.api).not.toHaveBeenCalled();
});

it("validates and saves the chosen Desktop path without connecting it automatically", async () => {
  fx.instances = [codex({ instanceId: "codex-desktop" })]; fx.api.mockImplementation(async (path: string) => path === "/api/cli-test" ? { ok: true } : {});
  await draw(); await expand(); await act(async () => button(t("nativeCli.setProgramPath")).click());
  await act(async () => { const select = cli().querySelector("select")!; select.value = DESKTOP_CODEX; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(cli().querySelector<HTMLInputElement>("input")!.value).toBe(DESKTOP_CODEX);
  await act(async () => cli().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(fx.api).toHaveBeenCalledWith("/api/cli-test", { method: "POST", body: JSON.stringify({ cli: DESKTOP_CODEX, driver: "codex" }) });
  expect(fx.api).toHaveBeenCalledWith("/api/instances/codex-desktop", { method: "PATCH", body: JSON.stringify({ cli: DESKTOP_CODEX }) });
  expect(fx.api.mock.calls.some(([, init]) => init?.body?.includes('"cliConnected":true'))).toBe(false);
  expect(cli().querySelector("form")).toBeNull();
});

it("keeps the Desktop choice and error visible when a path save fails", async () => {
  fx.instances = [codex({ instanceId: "codex-desktop", cli: DESKTOP_CODEX })];
  fx.api.mockImplementation(async (path: string) => { if (path === "/api/cli-test") return { ok: true }; throw new Error("Path save failed"); });
  await draw(); await expand(); await act(async () => button(t("nativeCli.setProgramPath")).click());
  await act(async () => cli().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(cli().querySelector('[role="alert"]')?.textContent).toBe("Path save failed");
  expect(cli().querySelector<HTMLInputElement>("input")!.value).toBe(DESKTOP_CODEX);
  await act(async () => cli().querySelector("form")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  expect(cli().querySelector("form")).toBeNull(); expect(cli().textContent).toContain(t("nativeCli.codexDesktop"));
});

it("uses the detected Desktop executable when opening native setup", async () => {
  fx.instances = [codex({ instanceId: "codex-desktop", cliCandidates: [DESKTOP_CODEX], install: { platform: "win32" } as InstanceInfo["install"] })];
  await draw(); await expand(); await act(async () => button(t("nativeCli.terminal")).click());
  expect(fx.terminal).toHaveBeenCalledWith(`& '${DESKTOP_CODEX}'`);
});

const desktopApps = [
  { id: "cursor", kind: "cursorAgent", name: "Grok Build", command: "cursor-agent", path: "C:\\Roaming\\Cursor\\User\\globalStorage\\anysphere.cursor-agent-worker\\agent-cli\\.local\\share\\cursor-agent\\versions\\2026.11.22-build\\index.js" },
  { id: "claude", kind: "claudeAgent", name: "Claude", command: "claude", path: "C:\\Roaming\\Claude\\claude-code\\2.1.197\\claude.exe" },
  { id: "deepseek", kind: "deepseekAgent", name: "DSH", command: "dsh", path: "C:\\Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd" },
];

it.each([
  ["en", "Grok Build"],
  ["zh", "Grok Build"],
] as const)("localizes the Grok Build cards in %s while preserving their connection IDs", async (locale, name) => {
  setLocale(locale);
  for (const [id, suffix] of [["cursor", "CLI"], ["cursor-desktop", "Desktop"]]) {
    fx.instances = [instance({ instanceId: id, driverKind: "cursorAgent" })];
    await draw();
    const connect = cli().querySelector<HTMLButtonElement>("[data-cli-connect]")!;
    expect(connect.getAttribute("aria-label")).toContain(`${name} ${suffix}`);
    expect(cli().querySelector(`[title="${name} ${suffix}"]`)).not.toBeNull();
    await act(async () => connect.click());
    expect(fx.api).toHaveBeenLastCalledWith(`/api/instances/${id}`, { method: "PATCH", body: JSON.stringify({ cliConnected: true }) });
  }
});

it("opens the unified Grok Build Desktop executable without a Node wrapper", async () => {
  const path = "C:\\Roaming\\Grok Build\\User\\globalStorage\\anysphere.cursor-agent-worker\\agent-cli\\.local\\share\\grok-build\\versions\\2.0.1\\grok.exe";
  fx.instances = [instance({ instanceId: "cursor-desktop", driverKind: "cursorAgent", cliDefault: "cursor-agent", cliCandidates: [path], install: { platform: "win32" } as InstanceInfo["install"] })];
  await draw();await expand();await act(async () => button(t("nativeCli.terminal")).click());
  expect(fx.terminal).toHaveBeenCalledWith(`& '${path}' login`);
});

it.each(desktopApps)("selects and validates the $name Desktop engine on its own connection card", async (app) => {
  const cliPath = `C:\\Tools\\${app.command}.exe`;
  fx.instances = [instance({ instanceId: `${app.id}-desktop`, driverKind: app.kind, cliDefault: app.command, cliCandidates: [cliPath, app.path] })];
  fx.api.mockImplementation(async (path: string) => path === "/api/cli-test" ? { ok: true } : {});
  await draw();await expand();await act(async () => button(t("nativeCli.setProgramPath")).click());
  expect(host.querySelectorAll(`[data-native-cli="${app.kind}"]`)).toHaveLength(1);
  expect(cli().querySelector(`[data-native-runtime="${app.kind}"]`)?.textContent).toContain(app.path);
  const options = [...cli().querySelectorAll("select option")].map((option) => option.textContent);
  expect(options).toContain(`${t("nativeCli.desktopSource", { name: app.name })} · ${app.path}`);
  expect(options.some((option) => option?.includes(cliPath))).toBe(false);
  await act(async () => { const select = cli().querySelector("select")!;select.value = app.path;select.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => cli().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(fx.api).toHaveBeenCalledWith("/api/cli-test", { method: "POST", body: JSON.stringify({ cli: app.path, driver: app.kind }) });
  expect(fx.api).toHaveBeenCalledWith(`/api/instances/${app.id}-desktop`, { method: "PATCH", body: JSON.stringify({ cli: app.path }) });
  expect(fx.api.mock.calls.some(([, init]) => init?.body?.includes('"cliConnected":true'))).toBe(false);
});

it.each(desktopApps)("opens $name setup through the selected Desktop engine", async (app) => {
  fx.instances = [instance({ instanceId: `${app.id}-desktop`, driverKind: app.kind, cliDefault: app.command, cliCandidates: [app.path], install: { platform: "win32" } as InstanceInfo["install"] })];
  await draw();await expand();await act(async () => button(t("nativeCli.terminal")).click());
  const command = app.id === "cursor" ? `& '${app.path.replace(/index\.js$/, "node.exe")}' '${app.path}' login` : `& '${app.path}'`;
  expect(fx.terminal).toHaveBeenCalledWith(command);
  expect(cli().textContent).toContain(t("nativeCli.desktopSource", { name: app.name }));
});
