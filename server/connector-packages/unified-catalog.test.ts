import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { sources } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { stagePublicRenewal } from "../../scripts/release/connector-distribution.ts";
import { readSource, stagePublicDistribution } from "../../scripts/release/connector-publish.ts";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { AppHost } from "./app-host.ts";
import { readPair } from "./app-catalog.ts";
import { packagePath, verifyCatalog } from "./format.ts";
import { publicCatalogChannel, publicConnectorSource, unifiedChannel } from "./source.ts";
import { PublicConnectorStore } from "./store.ts";

const signal = AbortSignal.timeout(120000);
const { publicKey, privateKey: key } = generateKeyPairSync("ed25519");
const { keyId, base } = publicConnectorSource;
const source = { keyId, key: publicKey, unified: true, base, hostVersion: "0.4.0-rc.2", platform: "win32-x64" };
const roots: string[] = [];
const temporary = () => {
  const root = mkdtempSync(join(tmpdir(), "unified-public-"));
  roots.push(root);
  return root;
};
const read = (dir: string, name = "connectors-v2.json") => JSON.parse(readFileSync(join(dir, name), "utf8"));
const fixture = (revoke: string[] = []) => {
  const dist = temporary(), output = temporary();
  const pkg = readSource(sources().folders.get("workbuddy-desktop")!, "workbuddy-desktop");
  Object.assign(pkg.files["manifest.json"], { version: "1.0.0", minHost: "0.3.0" });
  stageCatalog({ output: dist, key, keyId, packages: [pkg], dualPublicCatalog: true, revoke });
  stagePublicDistribution({ dist, output, key, keyId });
  const current = join(output, unifiedChannel);
  return { output, current, signed: read(current), meta: verifyCatalog(read(current), source) };
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("pins installed bytes across host upgrades and requires confirmation for the next compatible version", async () => {
  const { output, current, signed, meta } = fixture();
  const dir = temporary();
  const id = "workbuddy-desktop";
  const previous = { ...source, hostVersion: "0.3.0-rc.6" };
  const old = new PublicConnectorStore(dir, previous, id);
  const requested: string[] = [];
  vi.stubEnv("NO_PROXY", "*");
  vi.stubGlobal("fetch", async (input: URL) => {
    const file = new URL(input).pathname.split("/dist/")[1];
    requested.push(file);
    return new Response(new Uint8Array(readFileSync(join(output, file))));
  });
  await old.refresh(signal);
  expect(old.offer()?.manifest.version).toBe("1.0.0");
  await old.install(old.prepare().token, signal);
  expect(requested).toEqual(["current/connectors-v2.json", "current/" + packagePath(meta.versions![0])]);
  const store = new PublicConnectorStore(dir, source, id);
  expect(store.status()?.version).toBe("1.0.0");
  expect(store.offer()?.manifest.version).toBe("1.2.0");
  expect(requested).toHaveLength(2);
  await store.install(store.prepare().token, signal);
  expect(store.status()?.version).toBe("1.2.0");
  const pair = { apps: readFileSync(join(current, "applications-v4.json"), "utf8"),
    catalog: readFileSync(join(current, "connectors-v4.json"), "utf8") };
  expect(readPair(pair, previous).entries.get(id)?.version).toBe("1.0.0");
  expect(readPair(pair, source).entries.get(id)?.version).toBe("1.2.0");
  expect(() => store.acceptCatalog({ ...signed, body: signed.body.replace("1.0.0", "2.0.0") })).toThrow();
  expect(() => store.acceptCatalog(signCatalog({ ...meta, sequence: meta.sequence + 1, versions: undefined }, key))).toThrow();
  expect(() => signCatalog({ ...meta, versions: [...meta.versions!, ...meta.versions!] }, key)).toThrow();
  expect(() => signCatalog({ ...meta, revoked: [meta.versions![0].sha256] }, key)).toThrow();
  expect(store.status()?.version).toBe("1.2.0");
  const pkg = readSource(sources().folders.get(id)!, id);
  Object.assign(pkg.files["manifest.json"], { version: "1.3.0", minHost: "0.5.0" });
  const future = buildConnector(pkg.files, pkg.changes, key);
  const revoked = meta.entries.find(item => item.manifest.id === id)!.sha256;
  store.acceptCatalog(signCatalog({ ...meta, entries: [future.item], sequence: meta.sequence + 1, revoked: [revoked] }, key));
  const restarted = new PublicConnectorStore(dir, source, id);
  expect(restarted.status()).toMatchObject({ revoked: true, config: undefined });
  expect(restarted.offer()).toBeUndefined();
  expect(() => restarted.prepare()).toThrow();
});

it("carries revocations across a full publication and a 14-file renewal without rebuilding packages", () => {
  const { output, meta } = fixture(["a".repeat(64)]);
  const id = "workbuddy-desktop";
  const latest = meta.entries.find(e => e.manifest.id === id)!;
  expect(latest.manifest.version).toBe("1.2.0");
  expect(meta.revoked).toEqual(["a".repeat(64)]);
  expect(stagePublicRenewal({ dist: output, output: temporary(), key, keyId }).files).toEqual([]);
  const next = temporary();
  const now = meta.issuedAt + 21 * 86400000;
  const result = stagePublicRenewal({ dist: output, output: next, key, keyId, now });
  expect(result.files).toHaveLength(14);
  expect(result.files.every(file => file.endsWith(".json"))).toBe(true);
  expect(result.catalog).toMatchObject({ revoked: meta.revoked, versions: meta.versions, entries: meta.entries });
  expect(result.catalog.sequence).toBeGreaterThan(meta.sequence);
  expect(verifyCatalog(read(next), source).entries.find(e => e.manifest.id === id)?.manifest.version).toBe("1.0.0");
  expect(verifyCatalog(read(join(next, publicCatalogChannel)), source).entries).toEqual(meta.entries);
  expect(readFileSync(join(next, unifiedChannel, packagePath(latest))).equals(readFileSync(join(output, unifiedChannel, packagePath(latest))))).toBe(true);
});

it("retains the signed version floor after withdrawing a head, including through renewal", () => {
  const { output, meta } = fixture();
  const id = "workbuddy-desktop";
  const latest = meta.entries.find(e => e.manifest.id === id)!;
  const dist = temporary();
  const revoked = stagePublicDistribution({ dist: output, output: dist, key, keyId, selected: [], revoke: [latest.sha256] });
  expect(revoked.catalog.retired).toEqual([expect.objectContaining({ id, version: "1.2.0", sha256: latest.sha256 })]);
  expect(verifyCatalog(read(dist), source).entries.find(e => e.manifest.id === id)?.manifest.version).toBe("1.0.0");
  expect(verifyCatalog(read(join(dist, publicCatalogChannel)), source).entries.some(e => e.manifest.id === id)).toBe(false);
  expect(() => stagePublicDistribution({ dist, output: temporary(), key, keyId, selected: [id] })).toThrow(/immutable/);
  const renewed = stagePublicRenewal({ dist, output: temporary(), key, keyId, now: revoked.catalog.issuedAt + 21 * 86400000 });
  expect(renewed.catalog.retired).toEqual(revoked.catalog.retired);
});

it("accepts only first-use 404 compatibility, rechecks both signed views and refuses downgrade after restart", async () => {
  const { output, signed } = fixture();
  const dir = temporary();
  let mode = "absent";
  const paths: string[] = [];
  vi.stubEnv("NO_PROXY", "*");
  vi.stubGlobal("fetch", async (target: URL) => {
    const path = new URL(target).pathname.split("/dist/")[1];
    paths.push(path);
    if (path.startsWith("current/")) {
      if (mode === "absent") return new Response("", { status: 404 });
      if (mode === "invalid") return Response.json({ ...signed, body: signed.body + " " });
      if (mode === "partial" && path.endsWith("applications-v4.json")) return new Response("", { status: 404 });
      if (mode === "unavailable") return new Response("", { status: 503 });
    }
    return new Response(new Uint8Array(readFileSync(join(output, path))));
  });
  const store = new PublicConnectorStore(dir, source, "workbuddy-desktop");
  const host = new AppHost(dir, source);
  await store.refresh(signal);
  await host.refresh(true);
  expect(paths).toContain(publicCatalogChannel + "/connectors-v2.json");
  paths.length = 0;
  for (mode of ["invalid", "unavailable"]) await expect(store.refresh(signal)).rejects.toThrow();
  mode = "partial";
  await expect(host.refresh(true)).rejects.toThrow();
  expect(paths.every(path => path.startsWith("current/"))).toBe(true);
  mode = "online";
  await store.refresh(signal);
  await host.refresh(true);
  mode = "absent";
  await expect(new PublicConnectorStore(dir, source, "workbuddy-desktop").refresh(signal)).rejects.toThrow();
  await expect(new AppHost(dir, source).refresh(true)).rejects.toThrow();
});
