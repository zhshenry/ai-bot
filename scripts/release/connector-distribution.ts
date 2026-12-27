import { createPublicKey, sign, type KeyObject } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { legacyPublicConnectorIds } from "../../shared/connector-packages.ts";
import { readPair, unpack, type AppEntry } from "../../server/connector-packages/app-catalog.ts";
import {
  compatibleRelease, compareVersions, packagePath, sha256, verifyCatalog, verifyPackage, type PackageEntry,
} from "../../server/connector-packages/format.ts";
import { publicCatalogChannel, unifiedChannel } from "../../server/connector-packages/source.ts";
import { signCatalog } from "./connector-package.ts";
import { renewCatalogDirectory } from "./connector-catalog-renew.ts";

type Catalog = ReturnType<typeof verifyCatalog>;
const nativeFiles = ["connectors.json", "connectors-v2.json"];
const pairs = [["applications.json", "connectors-v3.json"], ["applications-v4.json", "connectors-v4.json"]];
const asset = (entry: AppEntry) => `${entry.id}/${entry.id}-${entry.version}.aibot`;

function copyAsset(from: string, to: string, path: string, digest: string) {
  const dest = join(to, path);
  mkdirSync(dirname(dest), { recursive: true });
  if (!existsSync(dest)) copyFileSync(join(from, path), dest);
  if (sha256(readFileSync(dest)) !== digest) throw Error("Immutable distribution asset changed: " + path);
}

export function seedDistribution(dist: string, output: string, key: KeyObject, keyId: string) {
  const current = join(output, unifiedChannel);
  const trust = { key: createPublicKey(key), keyId, hostVersion: "99999999.0.0", platform: "win32-x64", base: "" };
  const history = new Map<string, PackageEntry>();
  const dynamic = new Map<string, { id: string; version: string; minHost: string; sha256: string }>();
  const revoked = new Set<string>();
  let sequence = 0;
  mkdirSync(current, { recursive: true });
  const load = (channel: string) => {
    const from = join(dist, channel);
    const names = channel ? [...nativeFiles, ...pairs.flat()] : nativeFiles;
    if (!channel && !names.some(name => existsSync(join(from, name)))) return;
    if (channel && !existsSync(from)) return;
    if (names.some(name => !existsSync(join(from, name)))) throw Error("Incomplete public channel: " + channel);
    const read = (name: string) => readFileSync(join(from, name), "utf8");
    const catalog = verifyCatalog(JSON.parse(read(nativeFiles[1])), trust);
    const oldest = verifyCatalog(JSON.parse(read(nativeFiles[0])), trust);
    if (oldest.sequence + 1 !== catalog.sequence || oldest.revoked.some(hash => !catalog.revoked.includes(hash))
      || oldest.entries.some(item => !catalog.entries.some(next => item.sha256 === next.sha256)))
      throw Error("Mismatched public compatibility catalogs");
    if (channel === unifiedChannel && !catalog.versions) throw Error("Missing public version history");
    sequence = Math.max(sequence, catalog.sequence);
    for (const hash of catalog.revoked) revoked.add(hash);
    for (const item of [...catalog.entries, ...catalog.versions ?? []]) {
      const path = packagePath(item);
      verifyPackage(readFileSync(join(from, path)), item, trust);
      copyAsset(from, current, path, item.sha256);
      history.set(path, item);
    }
    if (channel) for (const [apps, packages] of pairs) {
      const pair = readPair({ apps: read(apps), catalog: read(packages) }, trust);
      if (pair.sequence !== catalog.sequence || pair.revoked.some(hash => !catalog.revoked.includes(hash)))
        throw Error("Mismatched public application catalogs");
      for (const entry of [...pair.entries.values(), ...pair.versions ?? []]) {
        if (entry.format !== "dynamic") continue;
        const { id, version, minHost, sha256 } = entry;
        dynamic.set(sha256, { id, version, minHost, sha256 });
        const path = asset(entry);
        unpack(readFileSync(join(from, path)), entry, trust);
        copyAsset(from, current, path, entry.sha256);
      }
    }
    for (const name of names) copyFileSync(join(from, name), join(current, name));
    return catalog;
  };
  const root = load("");
  const compat = load(publicCatalogChannel);
  const canonical = load(unifiedChannel);
  if (canonical && (!compat || !root)) throw Error("Missing public compatibility channel");
  return { current, trust, root, compat, canonical, sequence, history: [...history.values()], dynamic: [...dynamic.values()], revoked,
    initialUpgrade: !!root && !compat && !canonical };
}

export function stagePublicRenewal(options: { dist: string; output: string; key: KeyObject; keyId: string; now?: number }) {
  const { dist, output, key, keyId, now } = options;
  const seed = seedDistribution(dist, output, key, keyId);
  const { current, canonical, root, compat } = seed;
  if (!canonical || !root || !compat) throw Error("Publish a unified distribution before automatic renewal");
  if ([...seed.revoked].some(hash => !canonical.revoked.includes(hash))) throw Error("Revocations not synchronized");
  const earlierExpiry = Math.min(root.expiresAt, compat.expiresAt);
  const report = renewCatalogDirectory({ source: "public", key, keyId, directory: current, now,
    minimumSequence: seed.sequence + 6, force: earlierExpiry - (now ?? Date.now()) <= 10 * 86400000 });
  if (report.status === "skipped-fresh") return { catalog: canonical, files: [] };
  const catalog = verifyCatalog(JSON.parse(readFileSync(join(current, "connectors-v2.json"), "utf8")), seed.trust);
  const files = projectDistribution(output, catalog, key, seed, report.catalogsVerified);
  return { catalog, files: files.filter(file => file.endsWith(".json")) };
}

function envelope(data: object, key: KeyObject) {
  const body = JSON.stringify(data);
  return JSON.stringify({ body, signature: sign(null, Buffer.from(body), key).toString("base64") });
}

export function projectDistribution(output: string, catalog: Catalog, key: KeyObject,
  seed: ReturnType<typeof seedDistribution>, files: string[]) {
  const paths = new Set(files.map(name => unifiedChannel + "/" + name));
  const { current, trust } = seed;
  const all = [...catalog.entries, ...catalog.versions ?? []];
  const views = [
    { channel: "", hostVersion: "0.3.0", previous: seed.root, sequence: catalog.sequence - 4 },
    { channel: publicCatalogChannel, hostVersion: "0.4.0", previous: seed.compat, sequence: catalog.sequence - 2 },
  ];
  for (const { channel, hostVersion, previous, sequence } of views) {
    const target = join(output, channel);
    mkdirSync(target, { recursive: true });
    const write = (name: string, content: string) => {
      writeFileSync(join(target, name), content);
      paths.add(channel ? channel + "/" + name : name);
    };
    const entries = new Map<string, PackageEntry>();
    const belowRetired = (id: string, version: string) => catalog.retired?.some(item => item.id === id
      && compareVersions(hostVersion, item.minHost) >= 0 && compareVersions(version, item.version) <= 0);
    for (const item of previous?.entries ?? []) {
      if (!catalog.revoked.includes(item.sha256) && !belowRetired(item.manifest.id, item.manifest.version)) entries.set(item.manifest.id, item);
    }
    for (const head of catalog.entries) {
      const id = head.manifest.id;
      const best = compatibleRelease(all, id, hostVersion, item => item.manifest);
      const old = previous?.entries.find(item => item.manifest.id === id);
      if (best && !belowRetired(id, best.manifest.version)
        && (!old || best.sha256 === old.sha256 || compareVersions(best.manifest.version, old.manifest.version) > 0)) entries.set(id, best);
    }
    for (const item of entries.values()) {
      const path = packagePath(item);
      copyAsset(current, target, path, item.sha256);
      verifyPackage(readFileSync(join(target, path)), item, { ...trust, hostVersion });
      paths.add(channel ? channel + "/" + path : path);
    }
    const { source, keyId, issuedAt, expiresAt, revoked } = catalog;
    const common = { source, keyId, issuedAt, expiresAt, sequence };
    const primary = [...entries.values()];
    const oldest = primary.filter(e => legacyPublicConnectorIds.some(id => id === e.manifest.id));
    write(nativeFiles[1], JSON.stringify(signCatalog({ ...common, entries: primary, revoked }, key)));
    write(nativeFiles[0], JSON.stringify(signCatalog({ ...common, entries: oldest, revoked, sequence: sequence - 1 }, key)));
    if (!channel) continue;
    for (const [appsFile, catalogFile] of pairs) {
      const pair = readPair({ apps: readFileSync(join(current, appsFile), "utf8"),
        catalog: readFileSync(join(current, catalogFile), "utf8") }, { ...trust, hostVersion }, issuedAt);
      const selected: AppEntry[] = [];
      for (const item of [...pair.entries.values(), ...pair.versions ?? []]) {
        if (item.format === "dynamic") paths.add(unifiedChannel + "/" + asset(item));
      }
      for (const item of pair.entries.values()) {
        if (item.format === "legacy") {
          const legacy = entries.get(item.id);
          if (!legacy) continue;
          const { manifest, ...rest } = legacy;
          selected.push({ ...rest, id: item.id, version: manifest.version, minHost: manifest.minHost, format: "legacy" });
        } else if (compareVersions(hostVersion, item.minHost) >= 0 && !belowRetired(item.id, item.version)) {
          const path = asset(item);
          copyAsset(current, target, path, item.sha256);
          unpack(readFileSync(join(target, path)), item, { ...trust, hostVersion });
          paths.add(channel + "/" + path);
          selected.push(item);
        }
      }
      const ids = new Set(selected.map(item => item.id));
      const apps = pair.apps.map(app => ({ ...app, connectors: app.connectors.filter(c => ids.has(c.id)) }))
        .filter(app => app.connectors.length);
      const header = { ...common, schema: pair.schema };
      const data = envelope({ ...header, entries: selected, revoked }, key);
      const index = envelope({ ...header, catalogSha256: sha256(Buffer.from(data)), apps }, key);
      readPair({ apps: index, catalog: data }, trust, issuedAt);
      write(catalogFile, data);
      write(appsFile, index);
    }
  }
  return [...paths];
}
