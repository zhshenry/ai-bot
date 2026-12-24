import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { writeFileAtomic } from "../atomic.ts";
import { readPair } from "./app-catalog.ts";
import { readAsset } from "./download.ts";
import { ConnectorFailure, connectorProblem } from "./problem.ts";
import { compareVersions, maxCatalogBytes, sha256, signedCatalog, verifyCatalog, type PublicSource } from "./format.ts";

export type OpenXSnapshot = Awaited<ReturnType<typeof readOpenX>>;

export async function readOpenX(source: PublicSource, directory: string, signal: AbortSignal) {
  if (source.kind !== "enterprise" || source.mode !== "openx" || new URL(source.base).origin !== "https://openx.huawei.com")
    throw Error("Invalid Pages source");
  const read = async (name: string) => {
    const bytes = await readAsset(source, name, 2 * maxCatalogBytes, signal).catch(error => {
      if (connectorProblem(error)) throw error;
      const code = (error?.cause ?? error)?.code;
      if (code === "ENOTFOUND" || code === "EAI_AGAIN") throw new ConnectorFailure("dns", "OpenX DNS lookup failed");
      throw new ConnectorFailure("openxOffline", "OpenX request failed");
    });
    const text = bytes.toString("utf8");
    if (/^\s*</.test(text)) throw new ConnectorFailure("gateway", "OpenX returned HTML");
    if (!Buffer.from(text).equals(bytes)) throw new ConnectorFailure("catalog", "Invalid UTF-8");
    return text;
  };
  const [raw, apps, catalog] = await Promise.all(["connectors.json", "applications.json", "connectors-v3.json"].map(read));
  signal.throwIfAborted();
  try {
    return snapshot(source, directory, raw, apps, catalog);
  } catch (error) {
    if (connectorProblem(error)) throw error;
    throw new ConnectorFailure("catalog", "Invalid OpenX catalog");
  }
}

function snapshot(source: PublicSource, directory: string, raw: string, apps: string, catalog: string) {
  const legacy = signedCatalog.parse(JSON.parse(raw));
  const meta = verifyCatalog(legacy, source);
  if (meta.sequence < (source.minimumSequence ?? 0)) throw new ConnectorFailure("catalogRollback", "OpenX catalog rollback");
  const pair = { apps, catalog };
  const next = readPair(pair, source);
  const { sequence, revoked, expiresAt, issuedAt } = next;
  if (issuedAt > Date.now() || expiresAt <= Date.now()) throw new ConnectorFailure("catalogExpired", "Expired or future OpenX catalog");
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
    if (old && (sequence < old.sequence || old.revoked.some((hash: string) => !revoked.includes(hash))))
      throw new ConnectorFailure("catalogRollback", "OpenX catalog rollback");
    if (old?.sequence === sequence) {
      current();
      if (old.legacyHash) return;
    }
    const history = new Map<string, { version: string; sha256: string }>(old?.history);
    for (const { id, version, sha256 } of next.entries.values()) {
      const before = history.get(id);
      if (before && (compareVersions(version, before.version) < 0 || (version === before.version && sha256 !== before.sha256)))
        throw Error("OpenX version conflict");
      history.set(id, { version, sha256 });
    }
    if (history.size > 1024 || expiresAt <= Date.now()) throw Error("Invalid OpenX snapshot");
    writeFileAtomic(file, JSON.stringify({ sequence, digest, revoked, history: [...history], legacyHash: sha256(Buffer.from(legacy.body)) }), { mode: 0o600 });
  }
  return { legacy, pair, entries: next.entries, current, commit, digest };
}
