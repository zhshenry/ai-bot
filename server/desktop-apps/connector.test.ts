import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { buildConnector } from "../../scripts/release/connector-package.ts";
import { publicConnectorIds, type PublicConnectorId } from "../../shared/connector-packages.ts";
import { NATIVE_APPS } from "../../shared/native-cli.ts";
import { connectorCapabilities } from "../connector-capabilities.ts";
import { profile, verifyPackage } from "../connector-packages/format.ts";
import { switchConnector } from "../connector-packages/runtime.ts";
import type { InstanceConfigMap, SendTurnInput } from "../contracts.ts";
import { createNativeCliApps } from "../native-cli-apps.ts";
import { nativeAppVersion } from "../native-apps.ts";
import { codeAIList } from "./codeai-history.ts";
import { makeFakeDriver } from "../testing/fake-driver.ts";
import { localConnectorAllows, localConnectorGuard } from "./connector.ts";
import { discoverDesktopApp } from "./discovery.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const ids = publicConnectorIds.filter(id => profile(id).runtime === "local-app");
afterEach(() => { for (const id of ids) switchConnector(id, undefined); });

function install(id: PublicConnectorId, tools = profile(id).tools, adapter?: string) {
  const { bytes, item } = buildConnector({
    "manifest.json": { id, source: "public", version: "1.0.0", minHost: "0.2.4", api: 1, platform: "win32-x64",
      runtime: "local-app", entry: "connector.json", dependencies: [id], tools },
    "connector.json": { service: id, source: id.endsWith("-desktop") ? "desktop" : "cli", versionFields: ["version", "appVersion"] },
    "adapter.js": adapter,
  }, "Fixture", privateKey);
  const files = verifyPackage(bytes, item, { key: publicKey, base: "https://example.invalid/", keyId: "test", hostVersion: "0.2.4", platform: "win32-x64" });
  switchConnector(id, { instance: item.sha256, tools: item.manifest.tools, config: files["connector.json"], adapter: files["adapter.js"] });
}

const desktopPrograms: Record<string, string> = {
  "claude-desktop": "C:/Claude/claude-code/1.0.0/claude.exe",
  "codex-desktop": "C:/OpenAI/Codex/bin/codex.exe",
  "cursor-desktop": "C:/anysphere.cursor-agent-worker/agent-cli/.local/share/cursor-agent/versions/v1/index.js",
  "deepseek-desktop": "C:/DSH/resources/runtime/cli/bin/dsh.cmd",
};
it.each(NATIVE_APPS)("maps only the verified $instanceId probe and never supplies the executable to the adapter", app => {
  const id = ids.find(value => value === (app.instanceId === "cursor" ? "grok" : app.instanceId))!;
  const probe = () => nativeAppVersion(app.driverKind, desktopPrograms[app.instanceId] ?? app.command, "fixture v2.3.4");
  expect(probe()).toBe("fixture v2.3.4");
  install(id, ["discover"], '(op, input) => op === "cliVersion" && JSON.stringify(input) === JSON.stringify({ tokens: ["v2.3.4"] }) ? input.tokens[0].slice(1) : null');
  expect(probe()).toBe("2.3.4");
  install(id, ["discover"], '() => "9.9.9"');
  expect(probe).toThrow("Invalid CLI version");
  switchConnector(id, null);
  expect(probe()).toBe("fixture v2.3.4");
});

it("lets a CodeAI adapter reorder public title fields without access to the session or project", () => {
  const list = () => codeAIList([{ id: "one", name: "display", summary: "summary", projectPath: "private" }], { offset: 0, limit: 1 });
  expect(list().sessions[0].title).toBe("summary");
  install("codeai-desktop", ["discover", "session"], '(op, input) => op === "titleFields" && input === null ? ["name"] : []');
  expect(list().sessions[0]).toMatchObject({ title: "display", sessionId: "one", projectPath: "private" });
  install("codeai-desktop", ["discover", "session"], '() => ["projectPath"]');
  expect(list).toThrow();
});

it.each(["workbuddy-desktop", "qoder-cn-desktop"] as const)("maps %s version folder names without accepting invented paths", id => {
  const root = mkdtempSync(join(tmpdir(), "connector-discovery-"));
  const work = id === "workbuddy-desktop";
  const folder = join(root, "Programs", work ? "WorkBuddy" : "Qoder CN", work ? "versions" : ".qoder-versions", "v1.2.3");
  const discover = () => discoverDesktopApp(id, { LOCALAPPDATA: root, USERPROFILE: root }, "win32").installations;
  try {
    mkdirSync(join(folder, "resources"), { recursive: true });
    for (const name of ["resources/app.asar", work ? "WorkBuddy-app.exe" : "Qoder CN.exe"]) writeFileSync(join(folder, name), "");
    expect(discover()).toEqual([]);
    install(id, ["discover"], '(op, names) => op === "versionFolders" ? names.map(name => name.slice(1)) : []');
    expect(discover()).toMatchObject([{ version: "1.2.3", versionSource: "directory" }]);
    install(id, ["discover"], '() => ["../1.2.3"]');
    expect(discover).toThrow("Invalid directory version");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it.each(ids)("applies the signed %s permissions across replacement, pause and reactivation", id => {
  const pending = localConnectorGuard(id, "session");
  expect(pending()).toBe(true);
  install(id);
  expect(pending()).toBe(false);
  expect(localConnectorAllows(id, "session")).toBe(true);
  expect(localConnectorAllows(id, "checkin")).toBe(["qoder-cn-desktop", "trae-cn-desktop", "workbuddy-desktop"].includes(id));
  install(id, ["discover"]);
  expect(localConnectorAllows(id, "session")).toBe(false);
  expect(localConnectorAllows(id, "checkin")).toBe(false);
  expect(localConnectorAllows(id, "discover")).toBe(true);
  switchConnector(id, null);
  expect(localConnectorAllows(id, "discover")).toBe(false);
  expect(localConnectorAllows(id, "session")).toBe(false);
  install(id);
  expect(localConnectorAllows(id, "session")).toBe(true);
});

it("keeps legacy Grok aliases on the CLI connector, retains the configured executable and isolates Desktop", async () => {
  const configs: InstanceConfigMap = {};
  for (const { instanceId, driverKind } of NATIVE_APPS) configs[instanceId] = { driver: driverKind, cliConnected: true, config: { cli: "fixture-" + instanceId } };
  const original = structuredClone(configs);
  const fake = makeFakeDriver({ kind: "claudeAgent" });
  const apps = createNativeCliApps(() => configs, () => fake.driver);
  const listed = () => apps.list().map(value => value.id);
  const expected = NATIVE_APPS.map(app => app.instanceId);
  expect(listed()).toEqual(expected);
  switchConnector("grok", null);
  expect(listed()).toEqual(expected.filter(id => id !== "grok" && id !== "cursor"));
  install("grok");
  install("claude", ["discover"]);
  expect(listed()).toEqual(expected.filter(id => id !== "claude"));
  await expect(apps.run("claude", "No launch", {} as SendTurnInput, new AbortController().signal, async () => ({ behavior: "allow" }))).rejects.toThrow("not connected");
  expect(fake.created.size).toBe(0);
  install("claude");
  expect(listed()).toEqual(expected);
  expect(configs).toEqual(original);
});

it("reports check-in separately from session permissions while respecting bot scope", () => {
  const servers = { workbuddy: { command: "node", args: ["harness-mcp-proxy.js", "workbuddy", "00000000-0000-4000-8000-000000000001"] } };
  const state = () => connectorCapabilities({ servers, directUser: true, bot: {} }).connections[0].operations.map(operation => operation.state);
  install("workbuddy-desktop", ["discover", "session"]);
  expect(state()).toEqual(["connection-disabled", "connection-disabled"]);
  install("workbuddy-desktop");
  expect(state()).toEqual(["available", "available"]);
  expect(connectorCapabilities({ servers, directUser: true, bot: { mcpServers: [] } }).connections).toEqual([]);
});

it("updates desktop product metadata mapping without bypassing product or host checks", () => {
  const id = "officeace-desktop", root = mkdtempSync(join(tmpdir(), "connector-office-"));
  const base = join(root, "Programs", "OfficeAce");
  const discover = () => discoverDesktopApp(id, { USERPROFILE: root, LOCALAPPDATA: root }, "win32").installations;
  try {
    mkdirSync(join(base, "resources"), { recursive: true });
    for (const name of ["resources/app.asar", "OfficeAce.exe"]) writeFileSync(join(base, name), "");
    const product = (name: string) => writeFileSync(join(base, ".office-claw-release.json"), JSON.stringify({ name, appVersion: "1.2.3" }));
    product("OfficeAce");
    install(id);
    expect(discover()).toEqual([]);
    writeFileSync(join(base, "OfficeAceServiceHost.exe"), "");
    switchConnector(id, undefined);
    expect(discover()).toEqual([]);
    install(id);
    expect(discover()).toMatchObject([{ version: "1.2.3", versionSource: "product" }]);
    install(id, ["discover"], '(op, fields) => op === "productVersion" ? fields[0].value : null');
    expect(discover()).toMatchObject([{ version: "1.2.3", versionSource: "product" }]);
    product("other");
    expect(discover()).toEqual([]);
    product("OfficeAce");
    switchConnector(id, null);
    expect(discover()).toEqual([]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it("lets TRAE prefer the application version over the underlying editor", () => {
  const id = "trae-cn-desktop", root = mkdtempSync(join(tmpdir(), "connector-trae-"));
  const base = join(root, "Programs", "Trae CN"), app = join(base, "resources", "app");
  const discover = () => discoverDesktopApp(id, { USERPROFILE: root, LOCALAPPDATA: root }, "win32").installations;
  try {
    mkdirSync(app, { recursive: true });
    writeFileSync(join(base, "Trae CN.exe"), "");
    writeFileSync(join(app, "package.json"), "{}");
    writeFileSync(join(app, "product.json"), JSON.stringify({ version: "1.2.3", appVersion: "v4.5.6", extra: "private" }));
    install(id, ["discover"], '(op, fields) => fields.find(entry => entry.key === "appVersion").value.slice(1)');
    expect(discover()).toMatchObject([{ version: "4.5.6", versionSource: "product" }]);
    install(id, ["discover"], '() => "9.9.9"');
    expect(discover()[0]).not.toHaveProperty("version");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
