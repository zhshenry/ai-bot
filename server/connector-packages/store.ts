import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../atomic.ts";
import { isEnterpriseConnectorId, type ConnectorId } from "../../shared/connector-packages.ts";
import { readOpenX, type OpenXSnapshot } from "./openx.ts";
import { readLegacyCatalogWithVersion, readPackageAsset } from "./download.ts";
import { unifiedSource } from "./source.ts";
import { validateAdapter } from "./adapter.ts";
import { codexMapping } from "../codex-adapter.ts";
import { sessionMapping } from "../native-session-mapping.ts";
import { ConnectorFailure } from "./problem.ts";
import {
  checkCompatibility, compareVersions, compatibleRelease, maxCatalogBytes, maxPackageBytes, packagePath, sha256,
  signedCatalog, verifyCatalog, verifyPackage, type GithubRead, type PublicSource, type SignedCatalog,
} from "./format.ts";

const stored = z.strictObject({
  latest: signedCatalog,
  lastOffer: signedCatalog.optional(),
  lastOfferHash: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  removed: z.boolean().optional(),
  checkinEpoch: z.uuid().optional(),
  approved: z.array(z.string()).optional(),
  installed: z.strictObject({
    receipt: signedCatalog,
    bytes: z.string().max(2 * maxPackageBytes),
    enabled: z.boolean(),
    instance: z.uuid(),
  }).optional(),
});
type State = z.infer<typeof stored>;

function stateFile(directory: string, id: ConnectorId) {
  return join(directory, id === "github" ? "public-connectors.json" : id + ".json");
}

export function previouslyManaged(directory: string, id: ConnectorId) {
  const path = stateFile(directory, id);
  if (!existsSync(path)) return false;
  try {
    const saved = stored.parse(JSON.parse(readFileSync(path, "utf8")));
    return !!saved.installed || !!saved.removed;
  } catch { return true; }
}

function currentOffer(signed: SignedCatalog, source: PublicSource) {
  const result = verifyCatalog(signed, source);
  const now = Date.now();
  if (result.issuedAt > now || result.expiresAt <= now) throw new Error("Connector catalog is not current");
  return result;
}

export class PublicConnectorStore {
  readonly file: string;
  private readonly source: PublicSource;
  readonly id: ConnectorId;
  private pending?: { token: string; body: string; instance?: string; reuse: boolean };
  private snapshot?: OpenXSnapshot;
  private download?: AbortController;

  constructor(directory: string, source: PublicSource, id: ConnectorId = "github") {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (isEnterpriseConnectorId(id) !== (source.kind === "enterprise")) throw new Error("Incorrect connector source");
    this.id = id;
    this.file = stateFile(directory, id);
    this.source = { ...source };
  }

  private find(list: ReturnType<typeof verifyCatalog>, hash?: string) {
    if (list.versions) {
      const all = [...list.entries, ...list.versions];
      if (hash) return all.find(e => e.manifest.id === this.id && e.sha256 === hash);
      return compatibleRelease(all, this.id, this.source.hostVersion, e => e.manifest);
    }
    return list.entries.find(entry => entry.manifest.id === this.id);
  }

  removed() { return this.read()?.removed === true; }

  cachedVersion() {
    try {
      const state = this.read();
      if (!state || !this.source.mode) return;
      const meta = currentOffer(state.latest, this.source);
      const head = JSON.parse(readFileSync(join(dirname(this.file), "enterprise-openx.json"), "utf8"));
      if (head.sequence !== meta.sequence || meta.sequence < (this.source.minimumSequence ?? 0)
        || head.legacyHash !== sha256(Buffer.from(state.latest.body))) return;
      const entry = this.find(meta);
      if (!entry || meta.revoked.includes(entry.sha256)) return;
      checkCompatibility(entry, this.source);
      return entry.manifest.version;
    } catch { return; }
  }

  offer() {
    const state = this.read();
    if (!state) return;
    const item = this.find(currentOffer(state.latest, this.source));
    const prior = state.lastOffer && this.find(verifyCatalog(state.lastOffer, this.source), state.lastOfferHash);
    if (item && prior && item.sha256 !== prior.sha256 && compareVersions(item.manifest.version, prior.manifest.version) <= 0) return;
    if (item) checkCompatibility(item, this.source);
    return item;
  }

  private read(): State | undefined {
    try {
      return stored.parse(JSON.parse(readFileSync(this.file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }

  private save(state: State) {
    writeFileAtomic(this.file, JSON.stringify(state), { mode: 0o600 });
    this.pending = undefined;
  }

  async refresh(signal: AbortSignal) {
    if (this.source.mode) {
      const snapshot = await readOpenX(this.source, dirname(this.file), signal);
      const save = this.stageCatalog(snapshot.legacy, snapshot);
      signal.throwIfAborted();
      snapshot.commit();
      save();
      return;
    }
    const { bytes: raw } = await readLegacyCatalogWithVersion(this.source, maxCatalogBytes * 2, signal);
    signal.throwIfAborted();
    this.acceptCatalog(JSON.parse(raw.toString("utf8")));
  }

  acceptCatalog(input: unknown) {
    this.stageCatalog(input)();
  }

  stageCatalog(input: unknown, snapshot?: OpenXSnapshot) {
    const latest = signedCatalog.parse(input);
    if (this.source.mode && (!snapshot || snapshot.legacy.body !== latest.body)) throw Error("Missing OpenX catalog");
    const accept = () => {
      if (this.snapshot?.digest !== snapshot?.digest) this.pending = undefined;
      this.snapshot = snapshot;
    };
    const next = currentOffer(latest, this.source);
    const old = this.read();
    const unchanged = old?.latest.body === latest.body;
    if (old && !unchanged) {
      const previous = verifyCatalog(old.latest, this.source);
      if (previous.versions && !next.versions) throw new ConnectorFailure("catalogRollback", "Multi-version catalog missing");
      if (next.sequence <= previous.sequence || previous.revoked.some(hash => !next.revoked.includes(hash))) {
        throw new Error("Connector catalog rollback");
      }
    }
    const before = old?.lastOffer && this.find(verifyCatalog(old.lastOffer, this.source), old.lastOfferHash);
    let after = this.find(next);
    if (unchanged && (!next.versions || !after || before?.sha256 === after.sha256)) return accept;
    if (before && after) {
      const order = compareVersions(after.manifest.version, before.manifest.version);
      if (order < 0 && next.versions && next.revoked.includes(before.sha256)) after = undefined;
      else if (order < 0 || (!order && after.sha256 !== before.sha256)) throw new Error("Connector version conflict");
    }
    return () => { this.save({ ...old, latest, lastOffer: after ? latest : old?.lastOffer,
      lastOfferHash: after?.sha256 ?? old?.lastOfferHash }); accept(); };
  }

  private inspect(state: State) {
    const installed = state.installed;
    if (!installed) return;
    const installedBytes = Buffer.from(installed.bytes, "base64");
    const item = this.find(verifyCatalog(installed.receipt, this.source), sha256(installedBytes));
    if (!item) throw new Error("Missing installation receipt");
    const revoked = verifyCatalog(state.latest, this.source).revoked.includes(item.sha256);
    const files = revoked ? undefined : verifyPackage(installedBytes, item, this.source);
    const tools = item.manifest.tools.filter(tool => !state.approved || state.approved.includes(tool));
    return { instance: installed.instance, version: item.manifest.version, tools, checkinEpoch: state.checkinEpoch,
      enabled: installed.enabled, revoked, config: files?.["connector.json"], adapter: files?.["adapter.js"], sha256: item.sha256 };
  }

  status() {
    const state = this.read();
    return state && this.inspect(state);
  }

  prepare(repairDependency = false, expectedVersion?: string | null) {
    if (this.download) throw new Error("Installation in progress");
    const state = this.read();
    const item = state && this.offer();
    if (!state || !item) throw new Error("No public connector available");
    checkCompatibility(item, this.source);
    const previous = this.inspect(state);
    if (expectedVersion !== undefined && (state.removed || (previous?.version ?? null) !== expectedVersion
      || previous && (!previous.enabled || previous.revoked || previous.version === item.manifest.version))) {
      throw new Error("Connector changed before confirmation");
    }
    const token = randomUUID();
    const reuse = repairDependency && previous?.sha256 === item.sha256 && !previous.revoked;
    this.pending = { token, body: state.latest.body, instance: previous?.instance, reuse };
    return { token, source: this.source.base.startsWith("file:") ? "offline" : this.source.base, ...item, bytes: reuse ? 0 : item.bytes, installedVersion: previous?.version,
      addedTools: item.manifest.tools.filter(name => !(state.approved ?? previous?.tools)?.includes(name)) };
  }

  cancel() {
    this.pending = undefined;
    this.download?.abort();
  }

  async install(token: string, signal: AbortSignal, progress?: (received: number) => void,
    ensureDependency?: (signal: AbortSignal) => Promise<void>, approveAdded = false, inUse?: () => boolean) {
    const plan = this.pending;
    const snapshot = this.snapshot;
    if (this.source.mode && !snapshot) throw Error("Refresh OpenX first");
    if (this.download || !plan || token !== plan.token) throw new Error("Installation confirmation required");
    const download = new AbortController();
    const combined = AbortSignal.any([signal, download.signal]);
    const recheck = () => {
      combined.throwIfAborted();
      snapshot?.current();
      if (inUse?.()) throw new ConnectorFailure("inUse", "Connector is busy");
      const state = this.read();
      if (this.pending !== plan || !state || (snapshot && snapshot.legacy.body !== state.latest.body) || state.latest.body !== plan.body || state.installed?.instance !== plan.instance) {
        throw new Error("Installation details changed");
      }
      return state;
    };
    this.download = download;
    try {
      const state = recheck();
      const catalog = currentOffer(state.latest, this.source);
      const item = this.offer();
      if (!item) throw new Error("Connector no longer offered");
      const bytes = plan.reuse && state.installed
        ? Buffer.from(state.installed.bytes, "base64")
        : await readPackageAsset(catalog.versions ? unifiedSource(this.source) : this.source, packagePath(item), snapshot?.entries.get(this.id)?.url, item.bytes, combined, progress);
      recheck();
      currentOffer(state.latest, this.source);
      const adapter = verifyPackage(bytes, item, this.source)["adapter.js"];
      if (adapter) validateAdapter(adapter);
      if (adapter && (this.id === "codex" || this.id === "codex-desktop")) codexMapping(adapter);
      else if (adapter && item.manifest.runtime === "local-app") sessionMapping(adapter);
      if (ensureDependency) await ensureDependency(combined);
      recheck();
      currentOffer(state.latest, this.source);
      const previous = state.approved ?? this.inspect(state)?.tools;
      const approved = item.manifest.tools.filter(tool => !previous || approveAdded || previous.includes(tool));
      if (state.removed && ["workbuddy-desktop", "trae-cn-desktop", "qoder-cn-desktop"].includes(this.id)) state.checkinEpoch = randomUUID();
      this.save({ ...state, approved, lastOffer: state.latest, lastOfferHash: item.sha256, removed: false,
        installed: { receipt: state.latest, bytes: bytes.toString("base64"),
        enabled: state.installed?.enabled ?? true, instance: randomUUID() } });
    } finally {
      this.download = undefined;
      this.pending = undefined;
    }
  }

  setEnabled(enabled: boolean) {
    const state = this.read();
    if (!state?.installed) throw new Error("Connector is not installed");
    if (enabled && this.inspect(state)?.revoked) throw new Error("Connector revoked");
    this.save({ ...state, installed: { ...state.installed, enabled, instance: randomUUID() } });
  }

  uninstall() {
    this.cancel();
    const state = this.read();
    if (state?.installed) this.save({ ...state, installed: undefined, removed: true });
  }

  allows(instance: string, tool: GithubRead) {
    const current = this.status();
    return this.id === "github" && current?.instance === instance && current.enabled && !current.revoked && current.tools.includes(tool);
  }
}
