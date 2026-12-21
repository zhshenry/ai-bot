import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { sources, stageApps } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { readSource } from "../../scripts/release/connector-publish.ts";
import { legacyPublicConnectorIds, publicConnectorIds } from "../../shared/connector-packages.ts";
import { readPair } from "./app-catalog.ts";
import { AppHost } from "./app-host.ts";
import { verifyCatalog, verifyPackage, packagePath } from "./format.ts";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "app-catalog-"));
  const { privateKey: key, publicKey } = generateKeyPairSync("ed25519");
  const output = join(root, "dist");
  const source = { key: publicKey, keyId: "test", platform: "win32-x64", hostVersion: "0.3.0-rc.2", base: "https://test.example/" };
  const read = (file: string) => readFileSync(join(output, file), "utf8");
  const pair = () => ({ apps: read("applications.json"), catalog: read("connectors-v3.json") });
  const clean = () => rmSync(root, { recursive: true, force: true });
  return { root, key, output, source, read, pair, clean };
}

it("packages the same adapter expression from module and legacy sources", context => {
  const { root, clean } = fixture();
  context.onTestFinished(clean);
  const { folders } = sources();
  const id = "email";
  const original = folders.get(id)!;
  writeFileSync(join(root, "package.json"), readFileSync(join(original, "package.json")));
  const expression = "(_, input) => input.limit";
  writeFileSync(join(root, "adapter.js"), expression);
  const legacy = readSource(root, id);
  writeFileSync(join(root, "adapter.js"), "export default " + expression + "\r\n");
  expect(readSource(root, id)).toEqual(legacy);
  expect(legacy.files["adapter.js"]).toBe(expression);
});

it("publishes 23 products and keeps the 27 and 30 package client catalogs closed", context => {
  const { root, key, output, source, read, pair, clean } = fixture();
  context.onTestFinished(clean);
  const { folders, apps } = sources();
  expect(apps).toHaveLength(23);
  expect([...folders.keys()].sort()).toEqual([...publicConnectorIds].sort());
  const packages = publicConnectorIds.map(id => readSource(folders.get(id)!, id));
  const next = stageCatalog({ output, key, keyId: source.keyId, packages, dualPublicCatalog: true });
  stageApps(output, key, next);
  for (const [name, ids] of [["connectors.json", legacyPublicConnectorIds], ["connectors-v2.json", publicConnectorIds]] as const) {
    const catalog = verifyCatalog(JSON.parse(read(name)), source);
    expect(catalog.entries.map(item => item.manifest.id)).toEqual(ids);
    for (const item of catalog.entries) verifyPackage(readFileSync(join(output, packagePath(item))), item, source);
  }
  const first = pair();
  const v3 = readPair(first, source);
  expect(v3.entries.size).toBe(30);
  expect(v3.apps.find(app => app.name === "WorkBuddy")?.connectors.map(link => link.id).sort()).toEqual(["workbuddy-code", "workbuddy-desktop"]);
  expect(() => readPair(first, { ...source, kind: "enterprise" })).toThrow();
  expect(() => readPair({ ...first, catalog: first.catalog + " " }, source)).toThrow();
  expect(new AppHost(root, source).list()).toEqual([]);
  const renewed = stageCatalog({ output, key, keyId: source.keyId, packages: [], dualPublicCatalog: true });
  stageApps(output, key, renewed);
  expect(() => readPair({ ...first, apps: pair().apps }, source)).toThrow();
  expect(readPair(pair(), source).sequence).toBeGreaterThan(v3.sequence);
});

it("delivers new signed apps independently, preserving version and consent boundaries across reloads", async context => {
  const { root, key, output, source, pair, clean } = fixture();
  context.onTestFinished(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); clean(); });
  const appRoot = join(root, "apps");
  const dir = join(appRoot, "reports", "connectors", "mcp");
  mkdirSync(dir, { recursive: true });
  const id = "reports-v1";
  writeFileSync(join(appRoot, "reports", "app.json"), JSON.stringify({ id: "reports", name: "Reports", description: "Test",
    category: "company", connectors: [{ type: "mcp", id }] }));
  const build = (version: string, revoke?: string[]) => {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ id, version, minHost: "0.3.0", changes: "New",
      type: "mcp", config: { url: "https://reports.example/mcp", tools: [{ name: "list", description: "List" }] } }));
    const next = stageCatalog({ output, key, keyId: source.keyId, packages: [], dualPublicCatalog: true, revoke });
    stageApps(output, key, next, appRoot);
    return readPair(pair(), source).entries.get(id);
  };
  vi.stubEnv("AI_BOT_PUBLIC_APP_ORIGINS", "https://reports.example");
  const first = build("1.0.0")!;
  const initial = pair();
  const requests: string[] = [];
  let rollback = false;
  let tamper = false;
  vi.stubGlobal("fetch", async (url: URL) => {
    const file = url.pathname.slice(1);
    requests.push(file);
    return new Response(rollback ? file === "applications.json" ? initial.apps : initial.catalog
      : tamper && file.endsWith(".aibot") ? "wrong" : readFileSync(join(output, file)));
  });
  vi.stubEnv("NO_PROXY", "*");
  let host = new AppHost(root, source);
  const bot = { id: "bot", profile: "" };
  const signal = AbortSignal.timeout(5000);
  await host.refresh();
  const plan = host.prepare(id);
  expect(requests).toEqual(["applications.json", "connectors-v3.json"]);
  expect(host.list()[0].connected).toBe(false);
  await host.install(id, plan.token, signal);
  await expect(host.install(id, plan.token, signal)).rejects.toThrow();
  expect(host.active(bot)).toEqual([]);
  host.manage(id, first.sha256, "authorize", bot);
  host = new AppHost(root, source);
  expect(host.active({ ...bot, id: "other" })).toEqual([]);
  const old = host.active(bot)[0];
  expect(old.valid()).toBe(true);
  const renewal = stageCatalog({ output, key, keyId: source.keyId, packages: [], dualPublicCatalog: true });
  stageApps(output, key, renewal, appRoot, []);
  expect(readPair(pair(), source).entries.get(id)?.sha256).toEqual(first.sha256);
  const second = build("1.0.1")!;
  await host.refresh(true);
  expect(host.list()[0].update).toBe(true);
  tamper = true;
  await expect(host.install(id, host.prepare(id).token, signal)).rejects.toThrow();
  expect(old.valid()).toBe(true);
  tamper = false;
  await host.install(id, host.prepare(id).token, signal);
  expect(old.valid()).toBe(false);
  expect(host.active(bot)).toEqual([]);
  expect(() => host.manage(id, first.sha256, "authorize", bot)).toThrow();
  host.manage(id, second.sha256, "authorize", bot);
  const current = host.active(bot)[0];
  rollback = true;
  await expect(host.refresh(true)).rejects.toThrow();
  expect(current.valid()).toBe(true);
  rollback = false;
  build("1.0.1", [second.sha256]);
  await host.refresh(true);
  expect(current.valid()).toBe(false);
  expect(new AppHost(root, source).active(bot)).toEqual([]);
  expect(host.list()[0].sources[0]).toMatchObject({ revoked: true, connected: false });
  expect(() => host.manage(id, second.sha256, "enable")).toThrow();
  host.manage(id, second.sha256, "uninstall");
  expect(host.list()).toEqual([]);
});
