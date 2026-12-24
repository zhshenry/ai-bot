import { createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { writeFileAtomic } from "../../server/atomic.ts";
import { compareVersions, packagePath, sha256, verifyCatalog, verifyPackage } from "../../server/connector-packages/format.ts";
import { legacyPublicConnectorIds } from "../../shared/connector-packages.ts";
import { buildConnector, signCatalog } from "./connector-package.ts";

export function stageCatalog(options: {
  output: string;
  source?: "public" | "enterprise";
  key: KeyObject;
  keyId: string;
  packages: { files: unknown; changes: string }[];
  revoke?: string[];
  dualPublicCatalog?: boolean;
  minimumSequence?: number;
}) {
  const { output, key, keyId } = options;
  const source = options.source ?? "public";
  const trust = { kind: source, base: "", keyId, key: createPublicKey(key), platform: "win32-x64", hostVersion: "99999999.0.0" };
  const builds = options.packages.map(({ files, changes }) => buildConnector(files, changes, key));
  const ids = builds.map(build => build.item.manifest.id);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate connector");
  mkdirSync(output, { recursive: true });
  if (options.dualPublicCatalog && source !== "public") throw new Error("Expected public source");
  const legacy = join(output, "connectors.json");
  const file = options.dualPublicCatalog ? join(output, "connectors-v2.json") : legacy;
  const lock = join(output, ".catalog.lock");
  const fd = openSync(lock, "wx", 0o600);
  try {
    const previous = existsSync(file) ? file : legacy;
    const current = existsSync(previous) ? verifyCatalog(JSON.parse(readFileSync(previous, "utf8")), trust) : undefined;
    const revoked = new Set([...(current?.revoked ?? []), ...options.revoke ?? []]);
    const entries = new Map(current?.entries.map(item => [item.manifest.id, item]));
    for (const build of builds) {
      const old = entries.get(build.item.manifest.id);
      if (old && compareVersions(old.manifest.version, build.item.manifest.version) >= 0 && old.sha256 !== build.item.sha256)
        throw new Error("Connector version is immutable");
      if (revoked.has(build.item.sha256)) throw new Error("Connector already revoked");
      entries.set(build.item.manifest.id, build.item);
    }
    for (const [id, item] of entries) if (revoked.has(item.sha256)) entries.delete(id);
    const issuedAt = Date.now();
    const sequence = Math.max((current?.sequence ?? 0) + (options.dualPublicCatalog ? 2 : 1), options.minimumSequence ?? 1);
    const signed = signCatalog({ source, keyId, sequence, issuedAt,
      expiresAt: issuedAt + 30 * 86400000, entries: [...entries.values()], revoked: [...revoked] }, key);
    const next = verifyCatalog(signed, trust);
    for (const build of builds) {
      const path = join(output, build.path);
      mkdirSync(dirname(path), { recursive: true });
      if (!existsSync(path)) writeFileSync(path, build.bytes, { flag: "wx" });
      else if (sha256(readFileSync(path)) !== build.item.sha256) throw new Error("Asset already exists with different bytes");
    }
    for (const item of next.entries) verifyPackage(readFileSync(join(output, packagePath(item))), item, trust);
    // Hosts with a closed set of connector IDs reject the entire catalog on any unknown ID.
    if (options.dualPublicCatalog) {
      const entries = next.entries.filter(item => legacyPublicConnectorIds.some(id => id === item.manifest.id));
      const compatible = signCatalog({ ...next, sequence: next.sequence - 1, entries }, key);
      verifyCatalog(compatible, trust);
      writeFileAtomic(legacy, JSON.stringify(compatible));
    }
    writeFileAtomic(file, JSON.stringify(signed));
    return next;
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

if (process.argv[1]?.endsWith("connector-catalog.ts") && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    output: { type: "string" }, key: { type: "string" }, "key-id": { type: "string" }, revoke: { type: "string", multiple: true },
  } });
  if (!values.key || !values.output || !values["key-id"] || (!positionals.length && !values.revoke?.length))
    throw new Error("Use --output <dir> --key <private.pem> --key-id <id> <package.json>... or --revoke <digest>");
  const next = stageCatalog({ output: values.output, key: createPrivateKey(readFileSync(values.key)), keyId: values["key-id"],
    packages: positionals.map(path => JSON.parse(readFileSync(path, "utf8"))), revoke: values.revoke });
  console.log("Staged catalog", next.sequence, "packages", next.entries.length);
}
