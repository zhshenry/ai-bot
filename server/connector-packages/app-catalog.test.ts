import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { sources, stageApps } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { publicCatalogChannel, publicConnectorSource, unifiedChannel } from "./source.ts";
import { renewCatalogDirectory } from "../../scripts/release/connector-catalog-renew.ts";
import { readSource, stagePublicDistribution } from "../../scripts/release/connector-publish.ts";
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

it("publishes 24 products and keeps the 27 and 30 package client catalogs closed", context => {
  const { root, key, output, source, read, pair, clean } = fixture();
  context.onTestFinished(clean);
  const { folders, apps } = sources();
  expect(apps).toHaveLength(24);
  expect([...folders.keys()].sort()).toEqual([...publicConnectorIds].sort());
  const packages = publicConnectorIds.map(id => readSource(folders.get(id)!, id));
  const next = stageCatalog({ output, key, keyId: source.keyId, packages, dualPublicCatalog: true });
  stageApps(output, key, next);
  for (const [name, ids] of [["connectors.json", legacyPublicConnectorIds], ["connectors-v2.json", publicConnectorIds]] as const) {
    const catalog = verifyCatalog(JSON.parse(read(name)), source);
    expect(catalog.entries.map(item => item.manifest.id)).toEqual(ids);
    for (const item of catalog.entries) {
      const bytes = readFileSync(join(output, packagePath(item)));
      if (item.manifest.runtime === "local-app") {
        const codex = item.manifest.id === "codex" || item.manifest.id === "codex-desktop";
        expect(item.manifest).toMatchObject({ version: codex ? "1.2.0" : "1.1.0", minHost: "0.4.0", api: 1 });
        expect(() => verifyPackage(bytes, item, source)).toThrow("Incompatible connector");
        verifyPackage(bytes, item, { ...source, hostVersion: "0.4.0-rc.1" });
      } else verifyPackage(bytes, item, source);
    }
  }
  const first = pair();
  const v3 = readPair(first, source);
  expect(v3.entries.size).toBe(30);
  expect(v3.apps.find(app => app.name === "WorkBuddy")?.connectors.map(link => link.id).sort()).toEqual(["workbuddy-desktop"]);
  expect(v3.apps.find(app => app.name === "WorkBuddy Code")?.connectors.map(link => link.id)).toEqual(["workbuddy-code"]);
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
    if (rollback) {
      if (file === "applications-v4.json" || file === "connectors-v4.json") return new Response("Not Found", { status: 404 });
      return new Response(file === "applications.json" ? initial.apps : initial.catalog);
    }
    const target = join(output, file);
    if (!existsSync(target)) return new Response("Not Found", { status: 404 });
    return new Response(tamper && file.endsWith(".aibot") ? "wrong" : readFileSync(target));
  });
  vi.stubEnv("NO_PROXY", "*");
  let host = new AppHost(root, source);
  const bot = { id: "bot", profile: "" };
  const signal = AbortSignal.timeout(5000);
  await host.refresh();
  const plan = host.prepare(id);
  expect(requests).toEqual(["applications-v4.json", "connectors-v4.json", "applications.json", "connectors-v3.json"]);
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
  // Old in-flight handle bound to v1.0.0 digest becomes invalid, while compatible patch preserves long-term grant on v1.0.1!
  expect(old.valid()).toBe(false);
  expect(host.active(bot)).toHaveLength(1);
  expect(host.active(bot)[0].pkg.version).toBe("1.0.1");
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

it("keeps all older public installs available while 0.4 independently renews six signed catalogs", context => {
  const { root, output, source, key, clean } = fixture();
  context.onTestFinished(clean);
  const { folders } = sources();
  const packages = publicConnectorIds.map(id => {
    const pkg = readSource(folders.get(id)!, id);
    const manifest = pkg.files["manifest.json"];
    manifest.version = "1.0.0";
    manifest.minHost = "0.3.0";
    return pkg;
  });
  const initial = stageCatalog({ output, key, keyId: source.keyId, packages, dualPublicCatalog: true });
  expect(() => stagePublicDistribution({ dist: output, output: join(root, "partial"), key, keyId: source.keyId, selected: ["codex"] })).toThrow(/Incomplete initial/);
  const staging = join(root, "candidate");
  const result = stagePublicDistribution({ dist: output, output: staging, key, keyId: source.keyId });
  const channel = join(staging, publicCatalogChannel);
  expect(publicConnectorSource.base.endsWith("/dist/" + publicCatalogChannel + "/")).toBe(true);
  const parse = (directory: string) => verifyCatalog(JSON.parse(readFileSync(join(directory, "connectors-v2.json"), "utf8")), source);
  const old = parse(staging);
  const current = parse(channel);
  expect(old.entries).toEqual(initial.entries);
  expect(current.entries.filter(e => e.manifest.minHost === "0.4.0")).toHaveLength(18);
  expect(current.sequence).toBeGreaterThan(old.sequence);
  for (const entry of old.entries) {
    verifyPackage(readFileSync(join(staging, packagePath(entry))), entry, source);
    const replacement = current.entries.find(e => e.manifest.id === entry.manifest.id)!;
    expect(replacement.manifest.tools).toEqual(entry.manifest.tools);
    verifyPackage(readFileSync(join(channel, packagePath(replacement))), replacement, { ...source, hostVersion: "0.4.0-rc.1" });
  }
  const indexes = result.files.filter(path => path.endsWith(".json"));
  expect(indexes.filter(path => !path.startsWith(unifiedChannel + "/"))).toHaveLength(8);
  expect(indexes.filter(path => path.startsWith(unifiedChannel + "/"))).toHaveLength(6);
  const unified = join(staging, unifiedChannel);
  const releases = parse(unified);
  expect(releases.versions).toHaveLength(18);
  expect(releases.entries).toEqual(current.entries);
  expect(releases.sequence).toBeGreaterThan(current.sequence);
  const renew = (directory: string) => renewCatalogDirectory({ directory, key, keyId: source.keyId, source: "public", force: true });
  expect(renew(staging).catalogsVerified).toHaveLength(2);
  expect(renew(channel).catalogsVerified).toHaveLength(6);
  expect(renew(unified).catalogsVerified).toHaveLength(6);
  expect(parse(unified).versions).toEqual(releases.versions);
  expect(parse(channel).sequence).toBeGreaterThan(parse(staging).sequence);
  const revoked = current.entries.find(e => e.manifest.id === "codex")!.sha256;
  const again = join(root, "revoked");
  stagePublicDistribution({ dist: staging, output: again, key, keyId: source.keyId, revoke: [revoked] });
  for (const directory of [again, join(again, publicCatalogChannel)]) expect(parse(directory).revoked).toContain(revoked);
  expect(parse(again).entries.some(e => e.manifest.id === "codex")).toBe(true);
  expect(parse(join(again, publicCatalogChannel)).entries.some(e => e.manifest.id === "codex")).toBe(false);
  expect(parse(join(again, unifiedChannel)).revoked).toContain(revoked);
});
