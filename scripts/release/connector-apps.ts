import { createPublicKey, sign, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { z } from "zod";
import { writeFileAtomic } from "../../server/atomic.ts";
import { appDefinition, dynamicPackage, readPair, unpack, type AppEntry } from "../../server/connector-packages/app-catalog.ts";
import { catalog, compareVersions, sha256 } from "../../server/connector-packages/format.ts";
import { isConnectorId, isPublicConnectorId } from "../../shared/connector-packages.ts";

export const applicationRoot = join(import.meta.dirname, "../../connector-sources/apps");

export function sources(root = applicationRoot) {
  const folders = new Map<string, string>();
  const apps = readdirSync(root).sort().map(folder => {
    const app = appDefinition.parse(JSON.parse(readFileSync(join(root, folder, "app.json"), "utf8")));
    if (folder !== app.id || new Set(app.connectors.map(c => c.type)).size !== app.connectors.length)
      throw Error("Application folder or connector type mismatch");
    for (const link of app.connectors) {
      if (folders.has(link.id) || (isConnectorId(link.id) && !isPublicConnectorId(link.id))) throw Error("Invalid public connector");
      folders.set(link.id, join(root, folder, "connectors", link.type));
    }
    return app;
  });
  return { apps, folders };
}

export function stageApps(output: string, key: KeyObject, legacy: z.infer<typeof catalog>, root = applicationRoot, selected?: readonly string[]) {
  if (legacy.source !== "public") throw Error("Public source required");
  const { apps, folders } = sources(root);
  const trust = { base: "", keyId: legacy.keyId, key: createPublicKey(key), hostVersion: "0.3.0", platform: "win32-x64" };
  const files = ["applications.json", "connectors-v3.json"];
  const [appFile, catalogFile] = files.map(file => join(output, file));
  const old = existsSync(appFile) || existsSync(catalogFile) ? readPair({
    apps: readFileSync(appFile, "utf8"), catalog: readFileSync(catalogFile, "utf8"),
  }, trust) : undefined;
  if (old && old.sequence >= legacy.sequence) throw Error("Catalog sequence must increase");
  const entries: AppEntry[] = legacy.entries.map(({ manifest: { id, version, minHost }, ...rest }) =>
    ({ id, version, minHost, ...rest, format: "legacy" }));
  const signature = (data: Buffer) => sign(null, data, key).toString("base64");
  const builds = new Map<string, Buffer>();
  for (const app of apps) for (const link of app.connectors) {
    if (isPublicConnectorId(link.id)) continue;
    if (selected && !selected.includes(link.id)) {
      const previous = old?.entries.get(link.id);
      if (previous && !legacy.revoked.includes(previous.sha256)) {
        const file = join(output, link.id, link.id + "-" + previous.version + ".aibot");
        const pkg = unpack(readFileSync(file), previous, trust);
        if (pkg.type !== link.type) throw Error("Changed application type");
        entries.push(previous);
      }
      continue;
    }
    const { minHost, changes, ...raw } = JSON.parse(readFileSync(join(folders.get(link.id)!, "package.json"), "utf8"));
    const pkg = dynamicPackage.parse(raw);
    if (!process.env.AI_BOT_PUBLIC_APP_ORIGINS?.split(",").map(value => value.trim()).includes(new URL(pkg.config.url).origin))
      throw Error("Review the public service origin before signing");
    if (pkg.id !== link.id || pkg.type !== link.type) throw Error("Mismatched application");
    const bytes = gzipSync(Buffer.from(JSON.stringify(pkg)));
    const sha = sha256(bytes);
    if (legacy.revoked.includes(sha)) continue;
    const item: AppEntry = { id: link.id, version: pkg.version, minHost, changes, bytes: bytes.length, sha256: sha,
      signature: signature(bytes), format: "dynamic" };
    const previous = old?.entries.get(link.id);
    if (previous && compareVersions(pkg.version, previous.version) <= 0 && sha !== previous.sha256) throw Error("Immutable application version");
    unpack(bytes, item, trust);
    entries.push(item);
    const path = link.id + "/" + link.id + "-" + pkg.version + ".aibot";
    if (existsSync(join(output, path)) && sha256(readFileSync(join(output, path))) !== sha) throw Error("Asset already exists");
    builds.set(path, bytes);
  }
  const signed = (value: object) => {
    const body = JSON.stringify(value);
    return JSON.stringify({ body, signature: signature(Buffer.from(body)) });
  };
  const { sequence, source, keyId, issuedAt, expiresAt, revoked } = legacy;
  const common = { schema: 3, sequence, source, keyId, issuedAt, expiresAt };
  const data = signed({ ...common, entries, revoked });
  const available = apps.map(app => ({ ...app, connectors: app.connectors.filter(link => entries.some(e => e.id === link.id)) }))
    .filter(app => app.connectors.length);
  if (old) for (const [id, entry] of old.entries) {
    if (entry.format === "dynamic" && !revoked.includes(entry.sha256) && !entries.some(item => item.id === id))
      throw Error("Revoke retired packages explicitly");
  }
  const index = signed({ ...common, catalogSha256: sha256(Buffer.from(data)), apps: available });
  readPair({ apps: index, catalog: data }, trust);
  for (const [path, bytes] of builds) {
    const target = join(output, path);
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target)) writeFileSync(target, bytes, { flag: "wx" });
  }
  writeFileAtomic(catalogFile, data);
  writeFileAtomic(appFile, index);
  return [...files, ...builds.keys()];
}
