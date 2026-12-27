import { createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname, isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createNetworkEnvironment } from "../../electron/network-environment.mjs";
import { enterpriseConnectorIds, isEnterpriseConnectorId, publicConnectorIds, type ConnectorPackageStatus, type ConnectorPlan, type ConnectorId } from "../../shared/connector-packages.ts";
import { installTmeetDependency, tmeetDependency } from "../native-office/tmeet-connection.ts";
import { ConnectorFailure, connectorProblem } from "./problem.ts";
import { readOpenX } from "./openx.ts";
import { CatalogWatermarkStore } from "./catalog-watermark.ts";
import { readLegacyCatalogWithVersion } from "./download.ts";
import { CatalogRefresh } from "./catalog-refresh.ts";
import { maxCatalogBytes, verifyCatalog, type PublicSource } from "./format.ts";
import { activeConnector, switchConnector } from "./runtime.ts";
import { connectorInUse } from "./activity.ts";
import { previouslyManaged, PublicConnectorStore } from "./store.ts";
import { builtInEnterprise, configuredConnectorSource, enterpriseConfigPath, enterprisePreset, publicConnectorSource } from "./source.ts";

export function publicSource(version: string, value = configuredConnectorSource()): PublicSource | undefined {
  if (!value) return;
  const source = parseSource(version, JSON.parse(value), "public");
  if (source.base === publicConnectorSource.base && source.keyId === publicConnectorSource.keyId) source.unified = true;
  return source;
}

export function enterpriseSource(version: string, file = enterpriseConfigPath(), preset = enterprisePreset()): PublicSource | undefined {
  if (process.env.AI_BOT_ENTERPRISE_DISABLED === "1") return;
  if (!file) {
    if (!preset) return;
    const { minimumSequence, ...config } = preset;
    if (!Number.isSafeInteger(minimumSequence) || minimumSequence < 1 || config.mode !== "openx") throw Error("Invalid enterprise preset");
    return { ...parseSource(version, config, "enterprise"), minimumSequence };
  }
  let reason = "invalid path";
  try {
    if (!isAbsolute(file) || /^[\\/]{2}/.test(file) || (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(file)))
      throw new Error("Enterprise configuration must be local and absolute");
    reason = "unreadable";
    const raw = readFileSync(file, "utf8");
    reason = "invalid JSON";
    const config = JSON.parse(raw.replace(/^\uFEFF/, ""));
    reason = "invalid source or public key";
    if (config.base === "./dist/") config.base = pathToFileURL(resolve(dirname(file), "dist") + "/").href;
    const source = parseSource(version, config, "enterprise");
    const anchor = builtInEnterprise;
    if (anchor && process.env.AI_BOT_DESKTOP_PARENT === "1") {
      if ((!source.mode && !source.base.startsWith("file:")) || source.keyId !== anchor.keyId ||
        !source.key.equals(createPublicKey(anchor.publicKey))) throw Error("Untrusted enterprise override");
      if (source.mode) source.minimumSequence = anchor.minimumSequence;
    }
    return source;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") reason = "missing";
    console.warn("Enterprise connector configuration: " + reason);
    throw error;
  }
}

function parseSource(version: string, value: unknown, kind: "public" | "enterprise"): PublicSource {
  const spec = z.strictObject({ mode: z.literal("openx").optional(), base: z.url(), keyId: z.string().min(1), publicKey: z.string().startsWith("-----BEGIN PUBLIC KEY-----") }).parse(value);
  const base = new URL(spec.base);
  if (spec.mode && (kind !== "enterprise" || base.origin !== "https://openx.huawei.com" || /[?#@]/.test(spec.base)))
    throw new Error("Invalid OpenX Pages source");
  const local = kind === "enterprise" && base.protocol === "file:" && !base.host && !base.pathname.startsWith("//");
  if ((!local && base.protocol !== "https:") || base.username || base.password || base.search || base.hash || !base.pathname.endsWith("/")) throw new Error("Invalid connector source");
  const key = createPublicKey(spec.publicKey);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Invalid public key");
  if (kind === "enterprise" && (key.equals(createPublicKey(publicConnectorSource.publicKey))
    || spec.keyId === publicConnectorSource.keyId || base.hostname === new URL(publicConnectorSource.base).hostname))
    throw new Error("Enterprise source must be independent");
  const network = kind === "enterprise" && !local && !spec.mode ? createNetworkEnvironment({ companyOnly: true }) : undefined;
  return { kind, mode: spec.mode, company: network && (async () => (await network.read(true)).company), key, keyId: spec.keyId, base: base.href, hostVersion: version, platform: process.platform + "-" + process.arch };
}

// A new signing identity can reuse a sequence number but must never inherit earlier receipts.
export function connectorDirectory(dataDir: string, keyId: string) {
  const root = keyId === builtInEnterprise.keyId ? join(dataDir, builtInEnterprise.keyId) : dataDir;
  return join(root, "connector-packages");
}

type Transfer = { plan: ConnectorPlan; progress?: { received: number; total: number } };
type Options = {
  dataDir: string;
  source: PublicSource;
  changed: (id: ConnectorId) => void;
  channelBusy?: (id: ConnectorId) => boolean;
};

export class ConnectorHost {
  private readonly options: Options;
  private readonly stores = new Map<ConnectorId, PublicConnectorStore>();
  private readonly transfers = new Map<ConnectorId, Transfer>();
  private readonly checks = new CatalogRefresh();
  private failure?: ConnectorFailure;

  constructor(options: Options) {
    this.options = options;
    for (const id of options.source.kind === "enterprise" ? enterpriseConnectorIds : publicConnectorIds) {
      this.stores.set(id, new PublicConnectorStore(connectorDirectory(options.dataDir, options.source.keyId), options.source, id));
      this.activate(id);
    }
  }

  private store(id: ConnectorId) {
    return this.stores.get(id)!;
  }

  private inUse(id: ConnectorId) {
    return connectorInUse(id) || !!this.options.channelBusy?.(id);
  }

  private activate(id: ConnectorId) {
    const store = this.store(id);
    const previous = activeConnector(id);
    let next;
    try {
      const item = store.status();
      const retired = !item && this.options.source.keyId === builtInEnterprise.keyId &&
        previouslyManaged(join(this.options.dataDir, "connector-packages"), id);
      next = item?.config && item.enabled && !item.revoked
        ? { config: item.config, instance: item.instance, tools: item.tools, adapter: item.adapter, version: item.version,
          ...(item.checkinEpoch && { checkinEpoch: item.checkinEpoch }),
          ...((id === "welink" || id === "weclaw") && { stateFile: store.file, sha256: item.sha256 }) }
        : item || retired || store.removed() ? null : undefined;
    } catch {
      next = null;
    }
    if (previous === next || (previous && previous.instance === next?.instance)) return;
    switchConnector(id, next);
    this.options.changed(id);
  }

  async refresh(force = false) {
    const { source } = this.options;
    const dir = connectorDirectory(this.options.dataDir, source.keyId);
    const kind = source.kind ?? "public";
    const watermarks = new CatalogWatermarkStore(dir, kind);
    return this.checks.run(source.mode === "openx", force, async signal => {
      const snapshot = source.mode ? await readOpenX(source, dir, signal) : undefined;
      let signed;
      let publicVersion: 1 | 2 | undefined;
      if (snapshot) {
        signed = snapshot.legacy;
      } else {
        const fetched = await readLegacyCatalogWithVersion(source, maxCatalogBytes * 2, signal, watermarks.highestVersion());
        signed = JSON.parse(fetched.bytes.toString());
        publicVersion = fetched.catalogVersion;
      }
      const verifiedMeta = verifyCatalog(signed, source);
      if (!snapshot && !watermarks.allowsRevokedSet(verifiedMeta.revoked)) {
        throw new ConnectorFailure("catalogRollback", "Catalog revocation rollback");
      }
      const writes = Array.from(this.stores, ([id, store]) => [id, store.stageCatalog(signed, snapshot)] as const);
      snapshot?.commit();
      if (!snapshot && publicVersion !== undefined && publicVersion >= watermarks.highestVersion()) {
        watermarks.record(publicVersion, verifiedMeta.revoked);
      }
      for (const [id, save] of writes) {
        save();
        this.activate(id);
      }
      this.failure = undefined;
    }).catch(error => {
      this.failure = new ConnectorFailure(connectorProblem(error), "Connector catalog unavailable");
    });
  }

  async status(id: ConnectorId): Promise<ConnectorPackageStatus> {
    const store = this.store(id);
    const item = store.status();
    const offer = this.failure ? undefined : this.available(id);
    const cachedVersion = this.failure && this.options.source.mode && item && !item.revoked && store.cachedVersion();
    const progress = this.transfers.get(id)?.progress;
    return {
      configured: true, offline: !!this.failure, problem: this.failure?.problem, removed: store.removed(),
      ...(this.inUse(id) && { inUse: true }),
      ...(progress && { progress }),
      ...(item && { installed: { version: item.version, enabled: item.enabled, revoked: item.revoked } }),
      ...(cachedVersion && { cachedVersion }),
      ...(offer && { available: { version: offer.manifest.version, changes: offer.changes, bytes: offer.bytes } }),
      ...(id === "tmeet" && !progress && { missingDependency: !(await tmeetDependency(this.options.dataDir)).installed }),
    };
  }

  private available(id: ConnectorId) {
    try { return this.store(id).offer(); } catch { return; }
  }

  async prepare(id: ConnectorId, expectedVersion?: string | null): Promise<ConnectorPlan> {
    await this.refresh(!!this.failure);
    if (this.failure) throw this.failure;
    const dependency = id === "tmeet" ? await tmeetDependency(this.options.dataDir) : undefined;
    if (expectedVersion === undefined && this.inUse(id)) throw new ConnectorFailure("inUse", "Connector is busy");
    const item = this.store(id).prepare(dependency?.installed === false, expectedVersion);
    const plan: ConnectorPlan = {
      token: item.token, source: isEnterpriseConnectorId(id) ? "enterprise" : item.source, version: item.manifest.version,
      bytes: item.bytes + (dependency?.bytes ?? 0), changes: item.changes,
      permissions: item.manifest.tools, addedPermissions: item.addedTools,
      dependencies: dependency ? [{ name: "tmeet", version: dependency.version, bytes: dependency.bytes,
        source: dependency.source, reused: dependency.installed }] : [],
    };
    this.transfers.set(id, { plan });
    return plan;
  }

  async install(id: ConnectorId, token: string, signal: AbortSignal, approveAdded = false) {
    const transfer = this.transfers.get(id);
    if (!transfer || transfer.plan.token !== token || transfer.progress) throw new Error("Confirmation required");
    const total = transfer.plan.bytes;
    const update = (received: number) => { transfer.progress = { total, received }; };
    update(0);
    try {
      await this.refresh(true);
      signal.throwIfAborted();
      if (this.failure) throw this.failure;
      const dependency = transfer.plan.dependencies[0];
      await this.store(id).install(token, signal, update, dependency ? async dependencySignal => {
        const current = await tmeetDependency(this.options.dataDir);
        if (current.installed) return;
        if (dependency.reused || current.version !== dependency.version || current.source !== dependency.source
          || current.bytes !== dependency.bytes) throw new Error("Dependency changed");
        await installTmeetDependency(this.options.dataDir, dependencySignal, bytes => update(total - current.bytes + bytes));
      } : undefined, approveAdded, () => this.inUse(id));
      this.activate(id);
    } finally {
      if (this.transfers.get(id) === transfer) this.transfers.delete(id);
    }
  }

  manage(id: ConnectorId, action: "cancel" | "enable" | "disable" | "uninstall", token?: string) {
    const store = this.store(id);
    if (action === "cancel") {
      if (!token || this.transfers.get(id)?.plan.token !== token) throw new Error("Stale confirmation");
      store.cancel();
    } else if (action === "uninstall") store.uninstall();
    else store.setEnabled(action === "enable");
    this.transfers.delete(id);
    this.activate(id);
  }
}
