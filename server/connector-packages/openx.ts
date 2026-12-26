import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { writeFileAtomic } from "../atomic.ts";
import { readPair } from "./app-catalog.ts";
import { CatalogWatermarkStore } from "./catalog-watermark.ts";
import { MissingCatalog, readAsset } from "./download.ts";
import { ConnectorFailure, connectorProblem } from "./problem.ts";
import { compareVersions, maxCatalogBytes, sha256, signedCatalog, verifyCatalog, type PublicSource } from "./format.ts";

export type OpenXSnapshot = Awaited<ReturnType<typeof readOpenX>>;

export async function readOpenX(source: PublicSource, directory: string, signal: AbortSignal) {
  if (source.kind !== "enterprise" || source.mode !== "openx" || new URL(source.base).origin !== "https://openx.huawei.com")
    throw Error("Invalid Pages source");
  const watermarks = new CatalogWatermarkStore(directory, "enterprise");
  const highest = watermarks.highestVersion();

  const read = async (name: string, allowMissing = false): Promise<string | undefined> => {
    try {
      const bytes = await readAsset(source, name, 2 * maxCatalogBytes, signal);
      const text = bytes.toString("utf8");
      if (/^\s*</.test(text)) throw new ConnectorFailure("gateway", "OpenX returned HTML");
      if (!Buffer.from(text).equals(bytes)) throw new ConnectorFailure("catalog", "Invalid UTF-8");
      return text;
    } catch (error) {
      if (allowMissing && error instanceof MissingCatalog) return undefined;
      if (error instanceof MissingCatalog) throw new ConnectorFailure("openxHttp", "OpenX HTTP 404");
      if (connectorProblem(error)) throw error;
      const code = ((error as { cause?: { code?: string }; code?: string })?.cause ?? (error as { code?: string }))?.code;
      if (code === "ENOTFOUND" || code === "EAI_AGAIN") throw new ConnectorFailure("dns", "OpenX DNS lookup failed");
      throw new ConnectorFailure("openxOffline", "OpenX request failed");
    }
  };

  // Probe V4 pair alongside legacy connectors.json (3 requests on V4 servers).
  const [raw, appsV4, catalogV4] = await Promise.all([
    read("connectors.json"),
    read("applications-v4.json", true),
    read("connectors-v4.json", true),
  ]);
  signal.throwIfAborted();

  let apps: string;
  let catalog: string;
  let catalogVersion: 3 | 4;

  if (appsV4 !== undefined && catalogV4 !== undefined) {
    apps = appsV4;
    catalog = catalogV4;
    catalogVersion = 4;
  } else if (appsV4 !== undefined || catalogV4 !== undefined) {
    // Only one of the two V4 files exists (partial deployment): reject without downgrading.
    throw new ConnectorFailure("catalog", "Incomplete OpenX V4 catalog pair");
  } else {
    // Both V4 files returned 404: refuse downgrade once V4 has ever been accepted!
    if (highest >= 4) {
      throw new ConnectorFailure("catalogRollback", "OpenX V4 catalog missing after V4 was accepted");
    }
    const [appsV3, catalogV3] = await Promise.all([read("applications.json"), read("connectors-v3.json")]);
    signal.throwIfAborted();
    apps = appsV3!;
    catalog = catalogV3!;
    catalogVersion = 3;
  }

  try {
    return snapshot(source, directory, raw!, apps, catalog, catalogVersion, watermarks);
  } catch (error) {
    if (connectorProblem(error)) throw error;
    throw new ConnectorFailure("catalog", "Invalid OpenX catalog");
  }
}

function snapshot(
  source: PublicSource,
  directory: string,
  raw: string,
  apps: string,
  catalog: string,
  catalogVersion: 3 | 4,
  watermarks: CatalogWatermarkStore,
) {
  const legacy = signedCatalog.parse(JSON.parse(raw));
  const meta = verifyCatalog(legacy, source);
  if (meta.sequence < (source.minimumSequence ?? 0)) throw new ConnectorFailure("catalogRollback", "OpenX catalog rollback");
  const pair = { apps, catalog };
  const next = readPair(pair, source);
  if (next.schema !== catalogVersion) throw new ConnectorFailure("catalog", "OpenX catalog schema mismatch");
  if (!watermarks.allowsVersion(catalogVersion)) throw new ConnectorFailure("catalogRollback", "OpenX catalog version downgrade");
  const { sequence, revoked, expiresAt, issuedAt } = next;
  if (issuedAt > Date.now() || expiresAt <= Date.now()) throw new ConnectorFailure("catalogExpired", "Expired or future OpenX catalog");
  if (!watermarks.allowsRevokedSet(revoked)) throw new ConnectorFailure("catalogRollback", "OpenX revocation rollback");
  if (sequence !== meta.sequence || issuedAt !== meta.issuedAt
    || expiresAt !== meta.expiresAt || !isDeepStrictEqual(revoked, meta.revoked)
    || meta.entries.length !== [...next.entries.values()].filter(entry => entry.format === "legacy").length)
    throw Error("OpenX catalog mismatch");
  for (const { manifest, ...fields } of meta.entries) {
    const entry = next.entries.get(manifest.id);
    if (!entry || entry.format !== "legacy" || entry.version !== manifest.version || entry.minHost !== manifest.minHost
      || Object.entries(fields).some(([field, value]) => entry[field as keyof typeof entry] !== value))
      throw Error("OpenX package mismatch");
  }
  const legacyHash = sha256(Buffer.from(legacy.body));
  const file = join(directory, "enterprise-openx.json");
  const digest = sha256(Buffer.from(JSON.stringify([legacy.body, apps, catalog])));
  const previous = () => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const current = () => {
    const old = previous();
    if (expiresAt <= Date.now() || !old || old.sequence !== sequence || old.digest !== digest) throw Error("Stale Pages snapshot");
  };
  // Both installation paths must reject a delayed response from an older Pages deployment.
  function commit() {
    const old = previous();
    if (old && (sequence < old.sequence || old.revoked.some((hash: string) => !revoked.includes(hash))
      || (typeof old.catalogVersion === "number" && catalogVersion < old.catalogVersion)))
      throw new ConnectorFailure("catalogRollback", "OpenX catalog rollback");
    if (old?.sequence === sequence) {
      const oldVersion = typeof old.catalogVersion === "number" ? old.catalogVersion : 3;
      if (oldVersion === catalogVersion) {
        current();
        if (old.legacyHash) {
          watermarks.record(catalogVersion, revoked);
          return;
        }
      } else if (old.legacyHash && old.legacyHash !== legacyHash) {
        throw Error("Stale Pages snapshot");
      }
    }
    const history = new Map<string, { version: string; sha256: string }>(old?.history);
    for (const { id, version, sha256: hash } of next.entries.values()) {
      const before = history.get(id);
      if (before && (compareVersions(version, before.version) < 0 || (version === before.version && hash !== before.sha256)))
        throw Error("OpenX version conflict");
      history.set(id, { version, sha256: hash });
    }
    if (history.size > 1024 || expiresAt <= Date.now()) throw Error("Invalid OpenX snapshot");
    mkdirSync(directory, { recursive: true });
    writeFileAtomic(file, JSON.stringify({
      sequence, digest, revoked, catalogVersion, history: [...history], legacyHash,
    }), { mode: 0o600 });
    watermarks.record(catalogVersion, revoked);
  }
  return { legacy, pair, catalogVersion, entries: next.entries, current, commit, digest };
}
