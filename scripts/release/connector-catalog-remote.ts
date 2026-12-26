import { createPublicKey, type KeyObject } from "node:crypto";
import { readPair } from "../../server/connector-packages/app-catalog.ts";
import {
  compareVersions,
  sha256,
  verifyCatalog,
  type PublicSource,
} from "../../server/connector-packages/format.ts";

export interface RemoteVerifyOptions {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
}

export interface RemoteCatalogSnapshot {
  maxSequence: number;
  revoked: string[];
  versionsByConnector: Record<string, string>;
}

export type RemoteInspection =
  | { kind: "synced"; remote: RemoteCatalogSnapshot }
  | { kind: "remote-empty"; detail: string }
  | { kind: "remote-behind"; detail: string; remote: RemoteCatalogSnapshot }
  | { kind: "remote-ahead"; detail: string; remote: RemoteCatalogSnapshot }
  | { kind: "same-sequence-conflict"; detail: string; remote: RemoteCatalogSnapshot }
  | { kind: "remote-invalid-signature"; detail: string }
  | { kind: "transient-error"; detail: string };

export function assertStrictUtf8NoBom(bytes: Buffer, label: string): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new Error(`Remote readback rejected UTF-8 BOM on ${label}`);
  }
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) {
    throw new Error(`Remote readback rejected non-canonical UTF-8 bytes on ${label}`);
  }
  return text;
}

export function recordHigherVersion(target: Record<string, string>, id: string, version: string) {
  const existing = target[id];
  if (!existing || compareVersions(version, existing) > 0) target[id] = version;
}

/**
 * Ensures local catalogs are a strict superset of remote revocations and never downgrade
 * any connector version currently published on remote.
 */
export function findRemoteDominanceConflict(
  local: { revoked: readonly string[]; versionsByConnector: Readonly<Record<string, string>> },
  remote: RemoteCatalogSnapshot,
): string | undefined {
  const localRevoked = new Set(local.revoked);
  for (const digest of remote.revoked) {
    if (!localRevoked.has(digest)) {
      return `Remote catalog contains revoked digest ${digest.slice(0, 12)} not present locally; refusing to overwrite`;
    }
  }
  for (const [id, remoteVer] of Object.entries(remote.versionsByConnector)) {
    const localVer = local.versionsByConnector[id];
    if (localVer && compareVersions(remoteVer, localVer) > 0) {
      return `Remote catalog has newer connector ${id}@${remoteVer} than local ${localVer}; refusing to overwrite`;
    }
  }
  return undefined;
}

export async function inspectRemoteCatalogSet(
  staged: ReadonlyMap<string, string>,
  localSequence: number,
  verifyRemote: RemoteVerifyOptions,
  config: { source: "public" | "enterprise"; keyId: string; key: KeyObject; now?: number },
): Promise<RemoteInspection> {
  const fetchFn = verifyRemote.fetch ?? globalThis.fetch;
  const base = new URL(verifyRemote.baseUrl);
  const trust: PublicSource = {
    kind: config.source,
    keyId: config.keyId,
    key: createPublicKey(config.key),
    base: config.source === "enterprise" ? "file:///local/" : base.href,
    platform: "win32-x64",
    hostVersion: "99999999.0.0",
  };

  const remoteBuffers = new Map<string, Buffer>();
  const missingNames: string[] = [];

  for (const name of staged.keys()) {
    let res: Response;
    try {
      res = await fetchFn(new URL(name, base), {
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      return { kind: "transient-error", detail: `Remote network error for ${name}: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (res.status >= 500 || res.status === 429) {
      return { kind: "transient-error", detail: `Remote transient HTTP ${res.status} for ${name}` };
    }
    if (res.status === 404) {
      missingNames.push(name);
      continue;
    }
    if (res.status !== 200) {
      return { kind: "remote-invalid-signature", detail: `Unexpected remote HTTP ${res.status} for ${name}` };
    }
    remoteBuffers.set(name, Buffer.from(await res.arrayBuffer()));
  }

  if (remoteBuffers.size === 0) {
    return {
      kind: "remote-empty",
      detail: "Remote returned HTTP 404 for all catalog files; pass allowInitialPublish (--allow-initial-publish) for initial deployment",
    };
  }

  const remoteTexts = new Map<string, string>();
  const remoteSequences: number[] = [];
  const remoteRevoked = new Set<string>();
  const versionsByConnector: Record<string, string> = {};
  const checkNow = config.now ?? Date.now();

  try {
    for (const [name, bytes] of remoteBuffers) {
      remoteTexts.set(name, assertStrictUtf8NoBom(bytes, name));
    }
    if (remoteTexts.has("connectors-v2.json")) {
      const cat = verifyCatalog(JSON.parse(remoteTexts.get("connectors-v2.json")!), trust);
      remoteSequences.push(cat.sequence);
      for (const r of cat.revoked) remoteRevoked.add(r);
      for (const e of cat.entries) recordHigherVersion(versionsByConnector, e.manifest.id, e.manifest.version);
    } else if (remoteTexts.has("connectors.json")) {
      const cat = verifyCatalog(JSON.parse(remoteTexts.get("connectors.json")!), trust);
      remoteSequences.push(cat.sequence);
      for (const r of cat.revoked) remoteRevoked.add(r);
      for (const e of cat.entries) recordHigherVersion(versionsByConnector, e.manifest.id, e.manifest.version);
    }
    if (remoteTexts.has("connectors.json") && remoteTexts.has("connectors-v2.json")) {
      const cat = verifyCatalog(JSON.parse(remoteTexts.get("connectors.json")!), trust);
      for (const r of cat.revoked) remoteRevoked.add(r);
      for (const e of cat.entries) recordHigherVersion(versionsByConnector, e.manifest.id, e.manifest.version);
    }
    if (remoteTexts.has("applications.json") && remoteTexts.has("connectors-v3.json")) {
      const pair = readPair({ apps: remoteTexts.get("applications.json")!, catalog: remoteTexts.get("connectors-v3.json")! }, trust, checkNow);
      remoteSequences.push(pair.sequence);
      for (const r of pair.revoked) remoteRevoked.add(r);
      for (const e of pair.entries.values()) recordHigherVersion(versionsByConnector, e.id, e.version);
    } else if (remoteTexts.has("applications.json") !== remoteTexts.has("connectors-v3.json")) {
      return { kind: "remote-invalid-signature", detail: "Remote V3 catalog pair is incomplete" };
    }
    if (remoteTexts.has("applications-v4.json") && remoteTexts.has("connectors-v4.json")) {
      const pair = readPair({ apps: remoteTexts.get("applications-v4.json")!, catalog: remoteTexts.get("connectors-v4.json")! }, trust, checkNow);
      remoteSequences.push(pair.sequence);
      for (const r of pair.revoked) remoteRevoked.add(r);
      for (const e of pair.entries.values()) recordHigherVersion(versionsByConnector, e.id, e.version);
    } else if (remoteTexts.has("applications-v4.json") !== remoteTexts.has("connectors-v4.json")) {
      return { kind: "remote-invalid-signature", detail: "Remote V4 catalog pair is incomplete" };
    }
  } catch (error) {
    return { kind: "remote-invalid-signature", detail: error instanceof Error ? error.message : String(error) };
  }

  const maxRemoteSeq = remoteSequences.length ? Math.max(...remoteSequences) : 0;
  const remote: RemoteCatalogSnapshot = {
    maxSequence: maxRemoteSeq,
    revoked: [...remoteRevoked],
    versionsByConnector,
  };

  if (maxRemoteSeq > localSequence) {
    return { kind: "remote-ahead", detail: `Remote catalog sequence (${maxRemoteSeq}) is newer than local (${localSequence}); refusing to overwrite`, remote };
  }

  if (missingNames.length > 0) {
    if (maxRemoteSeq < localSequence) {
      return { kind: "remote-behind", detail: `Remote missing ${missingNames.join(", ")} at sequence ${maxRemoteSeq} < ${localSequence}`, remote };
    }
    return { kind: "same-sequence-conflict", detail: `Remote at sequence ${maxRemoteSeq} is missing ${missingNames.join(", ")}`, remote };
  }

  let allExactMatch = true;
  let mismatchFile = "";
  for (const [name, expected] of staged) {
    const expectedBytes = Buffer.from(expected, "utf8");
    const actualBytes = remoteBuffers.get(name)!;
    if (!actualBytes.equals(expectedBytes) || sha256(actualBytes) !== sha256(expectedBytes)) {
      allExactMatch = false;
      mismatchFile = name;
      break;
    }
  }

  if (allExactMatch) return { kind: "synced", remote };
  if (maxRemoteSeq < localSequence) {
    return { kind: "remote-behind", detail: `Remote sequence ${maxRemoteSeq} lags local ${localSequence}`, remote };
  }
  return { kind: "same-sequence-conflict", detail: `Remote catalog ${mismatchFile} has same sequence (${localSequence}) with different bytes`, remote };
}

export async function verifyRemoteCatalogSet(
  staged: ReadonlyMap<string, string>,
  localSequence: number,
  verifyRemote: RemoteVerifyOptions,
  config: { source: "public" | "enterprise"; keyId: string; key: KeyObject; now?: number },
): Promise<void> {
  const inspection = await inspectRemoteCatalogSet(staged, localSequence, verifyRemote, config);
  if (inspection.kind !== "synced") {
    throw new Error(`Remote readback verification failed (${inspection.kind}): ${inspection.detail}`);
  }
}
