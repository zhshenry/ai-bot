import { execFileSync } from "node:child_process";
import { createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { writeFileAtomic } from "../../server/atomic.ts";
import { readPair, unpack } from "../../server/connector-packages/app-catalog.ts";
import {
  compareVersions,
  packagePath,
  sha256,
  signedCatalog,
  verifyCatalog,
  verifyPackage,
  type PublicSource,
} from "../../server/connector-packages/format.ts";
import {
  findRemoteDominanceConflict,
  inspectRemoteCatalogSet,
  recordHigherVersion,
  verifyRemoteCatalogSet,
  type RemoteInspection,
  type RemoteVerifyOptions,
} from "./connector-catalog-remote.ts";
import { signCatalog } from "./connector-package.ts";

export const DEFAULT_RENEWAL_POLICY = {
  ttlDays: 30,
  renewAfterDays: 20,
  alertBeforeExpiryDays: 7,
} as const;

export type RenewalPhase = "pending-precheck" | "pending-publish" | "pending-readback" | "completed";

export interface RenewalDeliveryState {
  phase: RenewalPhase;
  source: "public" | "enterprise";
  keyId: string;
  sequence: number;
  previousSequence: number;
  issuedAt: number;
  expiresAt: number;
  catalogs: Record<string, string>;
  packagesVerified: number;
  requiresPublish?: boolean;
  requiresRemoteVerification?: boolean;
  expectedPrePublishRemoteSequence?: number;
  allowInitialPublish?: boolean;
  revoked?: string[];
  versionsByConnector?: Record<string, string>;
  attempts: number;
  lastError?: string;
  updatedAt: string;
}

export interface RenewalAlert {
  severity: "warning" | "error";
  source: "public" | "enterprise";
  reason: string;
  daysRemaining?: number;
  error?: string;
  timestamp: string;
}

export interface RenewalConfig {
  source: "public" | "enterprise";
  keyId: string;
  directory: string;
  key: KeyObject;
  /** Public preserves connectors-v2.json alongside connectors.json (seq - 1). */
  dualPublicCatalog?: boolean;
  /** Explicitly required catalog filenames that must all be present and valid before renewing. */
  expectedCatalogs?: readonly string[];
  ttlDays?: number;
  renewAfterDays?: number;
  minimumSequence?: number;
  alertBeforeExpiryDays?: number;
  now?: number;
  force?: boolean;
  /** Optional hook for verifying remote external packages (e.g. OpenX Release URLs) when local copies are absent. */
  readExternalPackage?: (id: string, version: string, url?: string) => Buffer | undefined;
  /** Injectable writer for fault-injection testing of transactional rollback. */
  writeCatalogFile?: (targetPath: string, content: string) => void;
}

export interface RenewalReport {
  status: "skipped-fresh" | "renewed";
  source: "public" | "enterprise";
  alert: boolean;
  daysRemaining: number;
  previousSequence: number;
  nextSequence: number;
  issuedAt: number;
  expiresAt: number;
  catalogsVerified: string[];
  packagesVerified: number;
  recoveredFromInterruptedRun?: boolean;
}

export interface RunRenewalConfig extends RenewalConfig {
  /** Persisted delivery state file path (kept outside published branch/dist artifacts in production). */
  stateFile?: string;
  /** When true (default), verifyRemote also detects expired or stale remote catalogs even if local is fresh. */
  checkRemoteWhenFresh?: boolean;
  /** Must be explicitly enabled for first-time deployment to an empty remote (all 404). */
  allowInitialPublish?: boolean;
  /** Explicit opt-out for offline/local publish scripts without verifyRemote; online publish requires verifyRemote by default. */
  allowUnverifiedPublish?: boolean;
  publish?: (staged: ReadonlyMap<string, string>, report: RenewalReport) => Promise<void>;
  verifyRemote?: RemoteVerifyOptions;
  onAlert?: (alert: RenewalAlert) => void | Promise<void>;
}

export interface RunRenewalResult extends Omit<RenewalReport, "status"> {
  status: "skipped-fresh" | "renewed" | "resumed-publish" | "resumed-readback";
  phase: RenewalPhase;
  remoteVerified: boolean;
  alerts: RenewalAlert[];
}

const DAY_MS = 86_400_000;
const JOURNAL_NAME = ".renew-journal.json";
const DEFAULT_STATE_NAME = ".renew-state.json";

interface RenewalJournal {
  backups: Record<string, string>;
}

interface VerifiedLocalBatch {
  trust: PublicSource;
  now: number;
  ttlDays: number;
  recoveredFromInterruptedRun: boolean;
  hasV2: boolean;
  primaryLegacy: ReturnType<typeof verifyCatalog>;
  v1Legacy?: ReturnType<typeof verifyCatalog>;
  v3Pair?: ReturnType<typeof readPair>;
  v4Pair?: ReturnType<typeof readPair>;
  activeNames: string[];
  staged: Map<string, string>;
  revoked: string[];
  versionsByConnector: Record<string, string>;
  packagesVerified: number;
  shouldRenew: boolean;
  freshReport: RenewalReport;
}

function seal(value: object, key: KeyObject): string {
  const body = JSON.stringify(value);
  const signature = sign(null, Buffer.from(body), key).toString("base64");
  return JSON.stringify({ body, signature });
}

function recoverInterruptedJournal(dir: string): boolean {
  const journalPath = join(dir, JOURNAL_NAME);
  if (!existsSync(journalPath)) return false;
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as RenewalJournal;
  for (const [name, original] of Object.entries(journal.backups ?? {})) {
    writeFileAtomic(join(dir, name), original);
  }
  unlinkSync(journalPath);
  return true;
}

function verifyDiskCatalogSet(dir: string, names: readonly string[], trust: PublicSource, now: number) {
  if (names.includes("connectors.json")) {
    verifyCatalog(JSON.parse(readFileSync(join(dir, "connectors.json"), "utf8")), trust);
  }
  if (names.includes("connectors-v2.json")) {
    verifyCatalog(JSON.parse(readFileSync(join(dir, "connectors-v2.json"), "utf8")), trust);
  }
  if (names.includes("applications.json") || names.includes("connectors-v3.json")) {
    readPair({
      apps: readFileSync(join(dir, "applications.json"), "utf8"),
      catalog: readFileSync(join(dir, "connectors-v3.json"), "utf8"),
    }, trust, now);
  }
  if (names.includes("applications-v4.json") || names.includes("connectors-v4.json")) {
    readPair({
      apps: readFileSync(join(dir, "applications-v4.json"), "utf8"),
      catalog: readFileSync(join(dir, "connectors-v4.json"), "utf8"),
    }, trust, now);
  }
}

function loadVerifiedLocalBatch(config: RenewalConfig): VerifiedLocalBatch {
  const ttlDays = config.ttlDays ?? DEFAULT_RENEWAL_POLICY.ttlDays;
  const renewAfterDays = config.renewAfterDays ?? DEFAULT_RENEWAL_POLICY.renewAfterDays;
  const alertBeforeExpiryDays = config.alertBeforeExpiryDays ?? DEFAULT_RENEWAL_POLICY.alertBeforeExpiryDays;
  const now = config.now ?? Date.now();
  const dual = config.dualPublicCatalog ?? config.source === "public";
  const dir = config.directory;

  const recoveredFromInterruptedRun = recoverInterruptedJournal(dir);
  const trust: PublicSource = {
    kind: config.source,
    keyId: config.keyId,
    key: createPublicKey(config.key),
    base: config.source === "enterprise" ? "file:///local/" : "https://renew.local/",
    platform: "win32-x64",
    hostVersion: "99999999.0.0",
  };

  if (config.expectedCatalogs) {
    for (const expected of config.expectedCatalogs) {
      if (!existsSync(join(dir, expected))) throw new Error(`Expected catalog file missing: ${expected}`);
    }
  }

  const v1Path = join(dir, "connectors.json");
  const v2Path = join(dir, "connectors-v2.json");
  const hasV1 = existsSync(v1Path);
  const hasV2File = existsSync(v2Path);
  const hasV2 = dual && hasV2File;
  if (!hasV1) throw new Error(`Primary catalog missing: ${v1Path}`);
  if (dual && hasV2File !== hasV1) throw new Error("Incomplete public V1/V2 catalog pair");

  const hasAppsV3 = existsSync(join(dir, "applications.json"));
  const hasCatV3 = existsSync(join(dir, "connectors-v3.json"));
  if (hasAppsV3 !== hasCatV3) {
    throw new Error("Incomplete V3 catalog pair: applications.json and connectors-v3.json must both exist");
  }
  const hasV3 = hasAppsV3 && hasCatV3;

  const hasAppsV4 = existsSync(join(dir, "applications-v4.json"));
  const hasCatV4 = existsSync(join(dir, "connectors-v4.json"));
  if (hasAppsV4 !== hasCatV4) {
    throw new Error("Incomplete V4 catalog pair: applications-v4.json and connectors-v4.json must both exist");
  }
  const hasV4 = hasAppsV4 && hasCatV4;

  const primaryLegacyPath = hasV2 ? v2Path : v1Path;
  const primaryLegacy = verifyCatalog(JSON.parse(readFileSync(primaryLegacyPath, "utf8")), trust);
  const v1Legacy = hasV2 ? verifyCatalog(JSON.parse(readFileSync(v1Path, "utf8")), trust) : undefined;
  const v3Pair = hasV3
    ? readPair({ apps: readFileSync(join(dir, "applications.json"), "utf8"), catalog: readFileSync(join(dir, "connectors-v3.json"), "utf8") }, trust, now)
    : undefined;
  const v4Pair = hasV4
    ? readPair({ apps: readFileSync(join(dir, "applications-v4.json"), "utf8"), catalog: readFileSync(join(dir, "connectors-v4.json"), "utf8") }, trust, now)
    : undefined;

  const sameRevoked = (a: readonly string[], b: readonly string[]) => {
    const sa = [...new Set(a)].sort();
    const sb = [...new Set(b)].sort();
    return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
  };
  const batchSeq = primaryLegacy.sequence;
  if (v1Legacy) {
    if (v1Legacy.sequence !== batchSeq - 1 || v1Legacy.source !== primaryLegacy.source || v1Legacy.keyId !== primaryLegacy.keyId
      || v1Legacy.issuedAt !== primaryLegacy.issuedAt || v1Legacy.expiresAt !== primaryLegacy.expiresAt
      || !sameRevoked(v1Legacy.revoked, primaryLegacy.revoked)) {
      throw new Error(`Mixed catalog batch: connectors.json (seq ${v1Legacy.sequence}) does not match connectors-v2.json (seq ${batchSeq})`);
    }
    const primaryById = new Map(primaryLegacy.entries.map(e => [e.manifest.id, e]));
    for (const item of v1Legacy.entries) {
      const match = primaryById.get(item.manifest.id);
      if (!match || match.manifest.version !== item.manifest.version || match.sha256 !== item.sha256 || match.signature !== item.signature) {
        throw new Error(`Mixed catalog batch: artifact mismatch between V1 and V2 for ${item.manifest.id}`);
      }
    }
  }
  for (const [label, pair] of [["V3", v3Pair], ["V4", v4Pair]] as const) {
    if (!pair) continue;
    if (pair.sequence !== batchSeq || pair.source !== primaryLegacy.source || pair.keyId !== primaryLegacy.keyId
      || pair.issuedAt !== primaryLegacy.issuedAt || pair.expiresAt !== primaryLegacy.expiresAt
      || !sameRevoked(pair.revoked, primaryLegacy.revoked)) {
      throw new Error(`Mixed catalog batch: ${label} (seq ${pair.sequence}) does not match primary catalog (seq ${batchSeq})`);
    }
    for (const item of primaryLegacy.entries) {
      const entry = pair.entries.get(item.manifest.id);
      if (!entry || entry.format !== "legacy" || entry.version !== item.manifest.version
        || entry.minHost !== item.manifest.minHost || entry.bytes !== item.bytes
        || entry.sha256 !== item.sha256 || entry.signature !== item.signature) {
        throw new Error(`Mixed catalog batch: legacy artifact mismatch in ${label} for ${item.manifest.id}`);
      }
    }
  }
  if (v3Pair && v4Pair) {
    for (const [id, v3Entry] of v3Pair.entries) {
      const v4Entry = v4Pair.entries.get(id);
      if (!v4Entry || v3Entry.format !== "dynamic" || v4Entry.format !== "dynamic") continue;
      const cmp = compareVersions(v4Entry.version, v3Entry.version);
      if (cmp < 0 || (cmp === 0 && v4Entry.sha256 !== v3Entry.sha256)) {
        throw new Error(`Mixed catalog batch: V4 ${id}@${v4Entry.version} is older or conflicts with V3 ${id}@${v3Entry.version}`);
      }
    }
  }

  const activeNames = [
    "connectors.json",
    ...(hasV2 ? ["connectors-v2.json"] : []),
    ...(hasV3 ? ["applications.json", "connectors-v3.json"] : []),
    ...(hasV4 ? ["applications-v4.json", "connectors-v4.json"] : []),
  ];

  const verifiedPackages = new Set<string>();
  const versionsByConnector: Record<string, string> = {};
  for (const legacyCat of [primaryLegacy, ...(v1Legacy ? [v1Legacy] : [])]) {
    for (const item of [...legacyCat.entries, ...legacyCat.versions ?? []]) {
      recordHigherVersion(versionsByConnector, item.manifest.id, item.manifest.version);
      const rel = packagePath(item);
      if (verifiedPackages.has(rel)) continue;
      const diskPath = join(dir, rel);
      const bytes = existsSync(diskPath)
        ? readFileSync(diskPath)
        : config.readExternalPackage?.(item.manifest.id, item.manifest.version);
      if (!bytes) throw new Error(`Missing legacy connector package asset: ${rel}`);
      verifyPackage(bytes, item, trust);
      verifiedPackages.add(rel);
    }
  }
  for (const pair of [v3Pair, v4Pair]) {
    if (!pair) continue;
    for (const entry of [...pair.entries.values(), ...pair.versions ?? []]) {
      recordHigherVersion(versionsByConnector, entry.id, entry.version);
      if (entry.format !== "dynamic") continue;
      const rel = `${entry.id}/${entry.id}-${entry.version}.aibot`;
      if (verifiedPackages.has(rel)) continue;
      const diskPath = join(dir, rel);
      const bytes = existsSync(diskPath)
        ? readFileSync(diskPath)
        : config.readExternalPackage?.(entry.id, entry.version, entry.url);
      if (!bytes) throw new Error(`Missing dynamic connector package asset: ${rel}`);
      unpack(bytes, entry, trust);
      verifiedPackages.add(rel);
    }
  }

  const earliestExpiry = Math.min(
    primaryLegacy.expiresAt,
    v1Legacy?.expiresAt ?? Infinity,
    v3Pair?.expiresAt ?? Infinity,
    v4Pair?.expiresAt ?? Infinity,
  );
  const daysRemaining = (earliestExpiry - now) / DAY_MS;
  const ageDays = (now - primaryLegacy.issuedAt) / DAY_MS;
  const alert = daysRemaining <= alertBeforeExpiryDays;
  const shouldRenew = config.force === true || ageDays >= renewAfterDays || daysRemaining <= ttlDays - renewAfterDays;

  const staged = loadStagedFromDisk(dir, activeNames);
  const revoked = [...new Set([
    ...primaryLegacy.revoked,
    ...(v1Legacy?.revoked ?? []),
    ...(v3Pair?.revoked ?? []),
    ...(v4Pair?.revoked ?? []),
  ])];

  return {
    trust,
    now,
    ttlDays,
    recoveredFromInterruptedRun,
    hasV2,
    primaryLegacy,
    v1Legacy,
    v3Pair,
    v4Pair,
    activeNames,
    staged,
    revoked,
    versionsByConnector,
    packagesVerified: verifiedPackages.size,
    shouldRenew,
    freshReport: {
      status: "skipped-fresh",
      source: config.source,
      alert,
      daysRemaining,
      previousSequence: primaryLegacy.sequence,
      nextSequence: primaryLegacy.sequence,
      issuedAt: primaryLegacy.issuedAt,
      expiresAt: primaryLegacy.expiresAt,
      catalogsVerified: activeNames,
      packagesVerified: verifiedPackages.size,
      ...(recoveredFromInterruptedRun ? { recoveredFromInterruptedRun: true } : {}),
    },
  };
}

function commitRenewedBatch(loaded: VerifiedLocalBatch, config: RenewalConfig): RenewalReport {
  const { trust, now, ttlDays, hasV2, primaryLegacy, v1Legacy, v3Pair, v4Pair, revoked, packagesVerified, recoveredFromInterruptedRun } = loaded;
  const dir = config.directory;
  const maxPrevSeq = Math.max(
    primaryLegacy.sequence,
    v1Legacy?.sequence ?? 0,
    v3Pair?.sequence ?? 0,
    v4Pair?.sequence ?? 0,
  );
  // Public dual catalogs increment by 2 so V1 (seq - 1) and V2 (seq) both stay strictly increasing.
  const nextSequence = Math.max(maxPrevSeq + (hasV2 ? 2 : 1), config.minimumSequence ?? 1);
  const issuedAt = now;
  const expiresAt = now + ttlDays * DAY_MS;

  const staged = new Map<string, string>();
  if (hasV2) {
    const nextV2 = signCatalog({
      source: config.source, keyId: config.keyId, sequence: nextSequence, issuedAt, expiresAt,
      entries: primaryLegacy.entries, versions: primaryLegacy.versions, retired: primaryLegacy.retired, revoked,
    }, config.key);
    verifyCatalog(nextV2, trust);
    staged.set("connectors-v2.json", JSON.stringify(nextV2));

    const nextV1 = signCatalog({
      source: config.source, keyId: config.keyId, sequence: nextSequence - 1, issuedAt, expiresAt,
      entries: v1Legacy!.entries, revoked,
    }, config.key);
    verifyCatalog(nextV1, trust);
    staged.set("connectors.json", JSON.stringify(nextV1));
  } else {
    const nextV1 = signCatalog({
      source: config.source, keyId: config.keyId, sequence: nextSequence, issuedAt, expiresAt,
      entries: primaryLegacy.entries, revoked,
    }, config.key);
    verifyCatalog(nextV1, trust);
    staged.set("connectors.json", JSON.stringify(nextV1));
  }

  if (v3Pair) {
    const common = { schema: 3 as const, source: config.source, keyId: config.keyId, sequence: nextSequence, issuedAt, expiresAt };
    const catText = seal({ ...common, entries: [...v3Pair.entries.values()], revoked }, config.key);
    const appsText = seal({ ...common, catalogSha256: sha256(Buffer.from(catText)), apps: v3Pair.apps }, config.key);
    readPair({ apps: appsText, catalog: catText }, trust, now);
    staged.set("connectors-v3.json", catText);
    staged.set("applications.json", appsText);
  }
  if (v4Pair) {
    const common = { schema: 4 as const, source: config.source, keyId: config.keyId, sequence: nextSequence, issuedAt, expiresAt };
    const catText = seal({ ...common, entries: [...v4Pair.entries.values()], versions: v4Pair.versions, revoked }, config.key);
    const appsText = seal({ ...common, catalogSha256: sha256(Buffer.from(catText)), apps: v4Pair.apps }, config.key);
    readPair({ apps: appsText, catalog: catText }, trust, now);
    staged.set("connectors-v4.json", catText);
    staged.set("applications-v4.json", appsText);
  }

  for (const [, text] of staged) signedCatalog.parse(JSON.parse(text));

  mkdirSync(dir, { recursive: true });
  const backups: Record<string, string> = {};
  for (const name of staged.keys()) {
    const target = join(dir, name);
    if (existsSync(target)) backups[name] = readFileSync(target, "utf8");
  }
  const journalPath = join(dir, JOURNAL_NAME);
  writeFileAtomic(journalPath, JSON.stringify({ backups }));
  const write = config.writeCatalogFile ?? ((p: string, c: string) => writeFileAtomic(p, c));
  try {
    for (const [name, text] of staged) write(join(dir, name), text);
    verifyDiskCatalogSet(dir, [...staged.keys()], trust, now);
    unlinkSync(journalPath);
  } catch (error) {
    for (const [name, original] of Object.entries(backups)) writeFileAtomic(join(dir, name), original);
    try { unlinkSync(journalPath); } catch {}
    throw error;
  }

  return {
    status: "renewed",
    source: config.source,
    alert: false,
    daysRemaining: ttlDays,
    previousSequence: primaryLegacy.sequence,
    nextSequence,
    issuedAt,
    expiresAt,
    catalogsVerified: [...staged.keys()],
    packagesVerified,
    ...(recoveredFromInterruptedRun ? { recoveredFromInterruptedRun: true } : {}),
  };
}

/**
 * Unified configurable catalog auto-renewal tool for both public (GitHub, up to 6 catalogs)
 * and enterprise (OpenX, 5 catalogs) environments.
 */
export function renewCatalogDirectory(config: RenewalConfig): RenewalReport {
  const loaded = loadVerifiedLocalBatch(config);
  return loaded.shouldRenew ? commitRenewedBatch(loaded, config) : loaded.freshReport;
}

function saveDeliveryState(statePath: string, state: RenewalDeliveryState) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileAtomic(statePath, JSON.stringify(state, null, 2), { mode: 0o600 });
}

function loadDeliveryState(statePath: string): RenewalDeliveryState | undefined {
  if (!existsSync(statePath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8")) as Partial<RenewalDeliveryState>;
    if (!parsed || typeof parsed !== "object" || !parsed.phase || !parsed.catalogs) return undefined;
    return parsed as RenewalDeliveryState;
  } catch {
    return undefined;
  }
}

function loadStagedFromDisk(dir: string, names: readonly string[]): Map<string, string> {
  const staged = new Map<string, string>();
  for (const name of names) staged.set(name, readFileSync(join(dir, name), "utf8"));
  return staged;
}

function snapshotFromStaged(staged: ReadonlyMap<string, string>, trust: PublicSource, now: number) {
  const revoked = new Set<string>();
  const versionsByConnector: Record<string, string> = {};
  if (staged.has("connectors-v2.json")) {
    const cat = verifyCatalog(JSON.parse(staged.get("connectors-v2.json")!), trust);
    for (const r of cat.revoked) revoked.add(r);
    for (const e of cat.entries) recordHigherVersion(versionsByConnector, e.manifest.id, e.manifest.version);
  } else if (staged.has("connectors.json")) {
    const cat = verifyCatalog(JSON.parse(staged.get("connectors.json")!), trust);
    for (const r of cat.revoked) revoked.add(r);
    for (const e of cat.entries) recordHigherVersion(versionsByConnector, e.manifest.id, e.manifest.version);
  }
  if (staged.has("applications.json") && staged.has("connectors-v3.json")) {
    const pair = readPair({ apps: staged.get("applications.json")!, catalog: staged.get("connectors-v3.json")! }, trust, now);
    for (const r of pair.revoked) revoked.add(r);
    for (const e of pair.entries.values()) recordHigherVersion(versionsByConnector, e.id, e.version);
  }
  if (staged.has("applications-v4.json") && staged.has("connectors-v4.json")) {
    const pair = readPair({ apps: staged.get("applications-v4.json")!, catalog: staged.get("connectors-v4.json")! }, trust, now);
    for (const r of pair.revoked) revoked.add(r);
    for (const e of pair.entries.values()) recordHigherVersion(versionsByConnector, e.id, e.version);
  }
  return { revoked: [...revoked], versionsByConnector };
}

/**
 * Creates a non-shell publisher callback backed by an environment-specific executable or Node script
 * (used by scheduled GitHub Actions or intranet cron jobs via `--publish-script`).
 */
export function createScriptPublisher(scriptPath: string, runner = process.execPath): NonNullable<RunRenewalConfig["publish"]> {
  const resolved = resolve(scriptPath);
  return async (staged, report) => {
    const isJs = /\.(?:[cm]?js|ts)$/.test(resolved);
    const cmd = isJs ? runner : resolved;
    const args = isJs ? [resolved] : [];
    execFileSync(cmd, args, {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...process.env,
        AIBOT_RENEW_SOURCE: report.source,
        AIBOT_RENEW_SEQUENCE: String(report.nextSequence),
        AIBOT_RENEW_FILES: [...staged.keys()].join(","),
      },
    });
  };
}

/**
 * End-to-end async renewal orchestrator:
 *   1. Inspect local original catalogs -> inspect & compare remote BEFORE signing.
 *   2. Refuse signing or publishing on conflict, remote ahead, missing revocations, newer remote versions, or all-404 (unless allowInitialPublish).
 *   3. Persist required publish / verifyRemote delivery constraints across retries.
 */
export async function runCatalogRenewal(config: RunRenewalConfig): Promise<RunRenewalResult> {
  const alerts: RenewalAlert[] = [];
  const emit = async (alert: RenewalAlert) => {
    alerts.push(alert);
    if (config.onAlert) await config.onAlert(alert);
  };
  const now = config.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const ttlDays = config.ttlDays ?? DEFAULT_RENEWAL_POLICY.ttlDays;
  const renewAfterDays = config.renewAfterDays ?? DEFAULT_RENEWAL_POLICY.renewAfterDays;
  const statePath = config.stateFile ?? join(config.directory, DEFAULT_STATE_NAME);

  const trust: PublicSource = {
    kind: config.source,
    keyId: config.keyId,
    key: createPublicKey(config.key),
    base: config.source === "enterprise" ? "file:///local/" : "https://renew.local/",
    platform: "win32-x64",
    hostVersion: "99999999.0.0",
  };

  const rejectRemoteProblem = async (
    inspection: RemoteInspection,
    allowInitial: boolean,
    localMeta?: { revoked: readonly string[]; versionsByConnector: Readonly<Record<string, string>> },
    expectedMaxRemoteSeq?: number,
  ): Promise<void> => {
    if (inspection.kind === "remote-ahead") {
      await emit({ severity: "error", source: config.source, reason: "remote-ahead-conflict", error: inspection.detail, timestamp: nowIso });
      throw new Error(inspection.detail);
    }
    if (inspection.kind === "same-sequence-conflict") {
      await emit({ severity: "error", source: config.source, reason: "remote-conflict", error: inspection.detail, timestamp: nowIso });
      throw new Error(inspection.detail);
    }
    if (inspection.kind === "remote-invalid-signature") {
      await emit({ severity: "error", source: config.source, reason: "remote-invalid-signature", error: inspection.detail, timestamp: nowIso });
      throw new Error(inspection.detail);
    }
    if (inspection.kind === "transient-error") {
      await emit({ severity: "error", source: config.source, reason: "remote-transient-error", error: inspection.detail, timestamp: nowIso });
      throw new Error(inspection.detail);
    }
    if (inspection.kind === "remote-empty") {
      if (!allowInitial) {
        await emit({ severity: "error", source: config.source, reason: "remote-empty-refused", error: inspection.detail, timestamp: nowIso });
        throw new Error(inspection.detail);
      }
      return;
    }
    if (expectedMaxRemoteSeq !== undefined && inspection.remote.maxSequence > expectedMaxRemoteSeq) {
      const detail = `Remote catalog sequence advanced concurrently (${inspection.remote.maxSequence} > ${expectedMaxRemoteSeq}); refusing to overwrite`;
      await emit({ severity: "error", source: config.source, reason: "remote-ahead-conflict", error: detail, timestamp: nowIso });
      throw new Error(detail);
    }
    if (localMeta) {
      const conflict = findRemoteDominanceConflict(localMeta, inspection.remote);
      if (conflict) {
        await emit({ severity: "error", source: config.source, reason: "remote-conflict", error: conflict, timestamp: nowIso });
        throw new Error(conflict);
      }
    }
  };

  const deliverAndVerify = async (
    staged: Map<string, string>,
    baseReport: RenewalReport,
    initialState: RenewalDeliveryState,
    resultStatus: RunRenewalResult["status"],
  ): Promise<RunRenewalResult> => {
    const state: RenewalDeliveryState = {
      ...initialState,
      // Latch online verification permanently once this batch runs with verifyRemote (survives 503 or crash).
      requiresRemoteVerification: initialState.requiresRemoteVerification === true || Boolean(config.verifyRemote),
    };
    saveDeliveryState(statePath, state);
    const localMeta = state.revoked && state.versionsByConnector
      ? { revoked: state.revoked, versionsByConnector: state.versionsByConnector }
      : snapshotFromStaged(staged, trust, now);
    const allowInitial = state.allowInitialPublish === true || config.allowInitialPublish === true;

    const completeVerified = (): RunRenewalResult => {
      state.phase = "completed";
      state.lastError = undefined;
      state.updatedAt = nowIso;
      saveDeliveryState(statePath, state);
      return { ...baseReport, status: resultStatus, phase: "completed", remoteVerified: true, alerts };
    };

    const failAndPersist = async (reason: string, error: unknown): Promise<never> => {
      const msg = error instanceof Error ? error.message : String(error);
      state.attempts += 1;
      state.lastError = msg;
      state.updatedAt = nowIso;
      saveDeliveryState(statePath, state);
      await emit({ severity: "error", source: config.source, reason, error: msg, timestamp: nowIso });
      throw error instanceof Error ? error : new Error(msg);
    };

    // Shared pre-publish check for BOTH pending-publish and pending-readback retries:
    // if remote already verifies identical bytes, complete immediately without re-publishing.
    const checkRemoteBeforePublish = async (): Promise<"already-synced" | "ready-to-publish"> => {
      if (!config.verifyRemote) return "ready-to-publish";
      const precheck = await inspectRemoteCatalogSet(staged, baseReport.nextSequence, config.verifyRemote, config);
      if (precheck.kind === "synced") return "already-synced";
      await rejectRemoteProblem(precheck, allowInitial, localMeta, state.expectedPrePublishRemoteSequence);
      return "ready-to-publish";
    };

    if (state.phase === "pending-publish") {
      if (state.requiresRemoteVerification && !config.verifyRemote) {
        return failAndPersist("remote-verifier-missing", "Persisted delivery requires verifyRemote (--verify-base) before publishing");
      }
      if (!config.publish) {
        if (config.verifyRemote && await checkRemoteBeforePublish() === "already-synced") return completeVerified();
        return failAndPersist("publisher-missing", "Pending publish requires publish hook or --publish-script");
      }
      // Every publish run (fresh OR resumed) must either verify remote or carry explicit offline export consent on THIS run.
      if (!config.verifyRemote && config.allowUnverifiedPublish !== true) {
        return failAndPersist(
          "remote-verifier-missing",
          "Online catalog publish requires verifyRemote (--verify-base); pass allowUnverifiedPublish for explicit offline export",
        );
      }
      if (await checkRemoteBeforePublish() === "already-synced") return completeVerified();
      try {
        await config.publish(staged, baseReport);
      } catch (error) {
        return failAndPersist("publish-failed", error);
      }
      state.phase = state.requiresRemoteVerification ? "pending-readback" : "completed";
      state.lastError = undefined;
      state.updatedAt = nowIso;
      saveDeliveryState(statePath, state);
    }

    if (state.phase === "pending-readback") {
      if (!config.verifyRemote) {
        return failAndPersist("remote-verifier-missing", "Pending remote readback requires verifyRemote or --verify-base");
      }
      try {
        await verifyRemoteCatalogSet(staged, baseReport.nextSequence, config.verifyRemote, config);
      } catch (firstError) {
        if (resultStatus === "resumed-readback" && config.publish) {
          if (await checkRemoteBeforePublish() === "already-synced") return completeVerified();
          try {
            await config.publish(staged, baseReport);
            await verifyRemoteCatalogSet(staged, baseReport.nextSequence, config.verifyRemote, config);
          } catch (retryError) {
            return failAndPersist("remote-readback-failed", retryError);
          }
        } else {
          return failAndPersist("remote-readback-failed", firstError);
        }
      }
      return completeVerified();
    }

    state.phase = "completed";
    state.updatedAt = nowIso;
    saveDeliveryState(statePath, state);
    return { ...baseReport, status: resultStatus, phase: "completed", remoteVerified: false, alerts };
  };

  // 1. Check for unfinished pending-precheck, pending-publish, or pending-readback state from an earlier run.
  const saved = loadDeliveryState(statePath);
  if (saved && saved.phase !== "completed" && saved.source === config.source && saved.keyId === config.keyId) {
    if (saved.requiresRemoteVerification && !config.verifyRemote) {
      saved.attempts += 1;
      saved.lastError = "Persisted renewal requires verifyRemote (--verify-base) before signing or publishing";
      saved.updatedAt = nowIso;
      saveDeliveryState(statePath, saved);
      await emit({ severity: "error", source: config.source, reason: "remote-verifier-missing", error: saved.lastError, timestamp: nowIso });
      throw new Error(saved.lastError);
    }
    if (saved.phase === "pending-publish" || saved.phase === "pending-readback") {
      const stillFresh = saved.expiresAt > now && (now - saved.issuedAt) / DAY_MS < renewAfterDays && (saved.expiresAt - now) / DAY_MS > ttlDays - renewAfterDays;
      const names = Object.keys(saved.catalogs);
      const intact = stillFresh && names.length > 0 && names.every(name => {
        const target = join(config.directory, name);
        return existsSync(target) && sha256(readFileSync(target)) === saved.catalogs[name];
      });
      if (intact) {
        verifyDiskCatalogSet(config.directory, names, trust, now);
        const staged = loadStagedFromDisk(config.directory, names);
        const resumeReport: RenewalReport = {
          status: "renewed",
          source: config.source,
          alert: false,
          daysRemaining: (saved.expiresAt - now) / DAY_MS,
          previousSequence: saved.previousSequence,
          nextSequence: saved.sequence,
          issuedAt: saved.issuedAt,
          expiresAt: saved.expiresAt,
          catalogsVerified: names,
          packagesVerified: saved.packagesVerified,
        };
        const resumeStatus = saved.phase === "pending-publish" ? "resumed-publish" : "resumed-readback";
        return deliverAndVerify(staged, resumeReport, saved, resumeStatus);
      }
    }
  }

  // Online automated publishing requires verifyRemote unless explicitly opting out; omit publish for pure local signing.
  if (config.publish && !config.verifyRemote && config.allowUnverifiedPublish !== true) {
    const detail = "Online catalog publish requires verifyRemote (--verify-base); omit publish for pure local signing or pass allowUnverifiedPublish";
    await emit({ severity: "error", source: config.source, reason: "remote-verifier-missing", error: detail, timestamp: nowIso });
    throw new Error(detail);
  }

  // 2. Load & verify original local catalogs BEFORE inspecting remote or signing anything.
  let loaded: VerifiedLocalBatch;
  try {
    loaded = loadVerifiedLocalBatch(config);
  } catch (error) {
    await emit({
      severity: "error",
      source: config.source,
      reason: "renewal-failed",
      error: error instanceof Error ? error.message : String(error),
      timestamp: nowIso,
    });
    throw error;
  }

  // 3. Persist remote verification requirement BEFORE the very first remote check so retry after 503 cannot drop verifyRemote.
  let preInspection: RemoteInspection | undefined;
  let preRemoteSeq: number | undefined;
  let precheckState: RenewalDeliveryState | undefined;
  if (config.verifyRemote && (loaded.shouldRenew || config.checkRemoteWhenFresh !== false)) {
    const preCatalogs: Record<string, string> = {};
    for (const [name, text] of loaded.staged) preCatalogs[name] = sha256(Buffer.from(text));
    precheckState = {
      phase: "pending-precheck",
      source: config.source,
      keyId: config.keyId,
      sequence: loaded.primaryLegacy.sequence,
      previousSequence: loaded.primaryLegacy.sequence,
      issuedAt: loaded.primaryLegacy.issuedAt,
      expiresAt: loaded.primaryLegacy.expiresAt,
      catalogs: preCatalogs,
      packagesVerified: loaded.packagesVerified,
      requiresPublish: Boolean(config.publish),
      requiresRemoteVerification: true,
      allowInitialPublish: config.allowInitialPublish === true,
      revoked: loaded.revoked,
      versionsByConnector: loaded.versionsByConnector,
      attempts: (saved?.phase === "pending-precheck" ? saved.attempts : 0) + 1,
      updatedAt: nowIso,
    };
    saveDeliveryState(statePath, precheckState);
    try {
      preInspection = await inspectRemoteCatalogSet(loaded.staged, loaded.primaryLegacy.sequence, config.verifyRemote, config);
      await rejectRemoteProblem(preInspection, config.allowInitialPublish === true, {
        revoked: loaded.revoked,
        versionsByConnector: loaded.versionsByConnector,
      });
    } catch (error) {
      precheckState.lastError = error instanceof Error ? error.message : String(error);
      precheckState.updatedAt = nowIso;
      saveDeliveryState(statePath, precheckState);
      throw error;
    }
    preRemoteSeq = preInspection.kind === "synced" || preInspection.kind === "remote-behind"
      ? preInspection.remote.maxSequence
      : 0;
  }

  // 4. Commit renewal only after pre-renewal remote checks succeed.
  let report: RenewalReport;
  try {
    report = loaded.shouldRenew ? commitRenewedBatch(loaded, config) : loaded.freshReport;
  } catch (error) {
    await emit({
      severity: "error",
      source: config.source,
      reason: "renewal-failed",
      error: error instanceof Error ? error.message : String(error),
      timestamp: nowIso,
    });
    throw error;
  }

  if (report.alert) {
    await emit({
      severity: "warning",
      source: config.source,
      reason: "expiry-threshold-reached",
      daysRemaining: report.daysRemaining,
      timestamp: nowIso,
    });
  }

  if (report.status === "renewed") {
    const staged = loadStagedFromDisk(config.directory, report.catalogsVerified);
    const catalogs: Record<string, string> = {};
    for (const [name, text] of staged) catalogs[name] = sha256(Buffer.from(text));
    const initialState: RenewalDeliveryState = {
      phase: config.publish ? "pending-publish" : config.verifyRemote ? "pending-readback" : "completed",
      source: config.source,
      keyId: config.keyId,
      sequence: report.nextSequence,
      previousSequence: report.previousSequence,
      issuedAt: report.issuedAt,
      expiresAt: report.expiresAt,
      catalogs,
      packagesVerified: report.packagesVerified,
      requiresPublish: Boolean(config.publish),
      requiresRemoteVerification: Boolean(config.verifyRemote),
      expectedPrePublishRemoteSequence: preRemoteSeq,
      allowInitialPublish: config.allowInitialPublish === true,
      revoked: loaded.revoked,
      versionsByConnector: loaded.versionsByConnector,
      attempts: 0,
      updatedAt: nowIso,
    };
    return deliverAndVerify(staged, report, initialState, "renewed");
  }

  // 5. Local is fresh: reuse pre-inspection result to heal only when remote is verified strictly behind (or allowed initial deploy).
  if (config.verifyRemote && config.checkRemoteWhenFresh !== false && preInspection) {
    if (preInspection.kind === "synced") {
      if (precheckState) {
        saveDeliveryState(statePath, { ...precheckState, phase: "completed", lastError: undefined, updatedAt: nowIso });
      }
      return { ...report, phase: "completed", remoteVerified: true, alerts };
    }
    const catalogs: Record<string, string> = {};
    for (const [name, text] of loaded.staged) catalogs[name] = sha256(Buffer.from(text));
    const healState: RenewalDeliveryState = {
      phase: config.publish ? "pending-publish" : "pending-readback",
      source: config.source,
      keyId: config.keyId,
      sequence: report.nextSequence,
      previousSequence: report.previousSequence,
      issuedAt: report.issuedAt,
      expiresAt: report.expiresAt,
      catalogs,
      packagesVerified: report.packagesVerified,
      requiresPublish: Boolean(config.publish),
      requiresRemoteVerification: true,
      expectedPrePublishRemoteSequence: preRemoteSeq,
      allowInitialPublish: config.allowInitialPublish === true,
      revoked: loaded.revoked,
      versionsByConnector: loaded.versionsByConnector,
      attempts: 0,
      updatedAt: nowIso,
    };
    return deliverAndVerify(loaded.staged, { ...report, status: "renewed" }, healState, config.publish ? "resumed-publish" : "resumed-readback");
  }

  return { ...report, phase: "completed", remoteVerified: false, alerts };
}

if (process.argv[1]?.endsWith("connector-catalog-renew.ts") && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      dir: { type: "string" },
      key: { type: "string" },
      "key-id": { type: "string" },
      source: { type: "string" },
      "state-file": { type: "string" },
      "publish-script": { type: "string" },
      "verify-base": { type: "string" },
      "expect-catalog": { type: "string", multiple: true },
      "allow-initial-publish": { type: "boolean" },
      "allow-unverified-publish": { type: "boolean" },
      force: { type: "boolean" },
    },
  });
  const source = values.source === "enterprise" ? "enterprise" : values.source === "public" ? "public" : undefined;
  if (!values.dir || !values.key || !values["key-id"] || !source) {
    throw new Error("Use --source <public|enterprise> --dir <dist> --key <private.pem> --key-id <id> [--state-file <path>] [--publish-script <path>] [--verify-base <https://...>] [--allow-initial-publish] [--allow-unverified-publish] [--force]");
  }
  const result = await runCatalogRenewal({
    source,
    directory: resolve(values.dir),
    key: createPrivateKey(readFileSync(resolve(values.key))),
    keyId: values["key-id"],
    expectedCatalogs: values["expect-catalog"],
    ...(values["state-file"] ? { stateFile: resolve(values["state-file"]) } : {}),
    ...(values["publish-script"] ? { publish: createScriptPublisher(values["publish-script"]) } : {}),
    allowInitialPublish: values["allow-initial-publish"] === true,
    allowUnverifiedPublish: values["allow-unverified-publish"] === true,
    force: values.force === true,
    ...(values["verify-base"] ? { verifyRemote: { baseUrl: values["verify-base"] } } : {}),
    onAlert: alert => { console.error(JSON.stringify({ kind: "catalog-renewal-alert", ...alert })); },
  });
  console.log(JSON.stringify(result, null, 2));
}
