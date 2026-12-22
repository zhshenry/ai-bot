import { createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createNetworkEnvironment } from "../../electron/network-environment.mjs";
import { enterpriseConnectorIds, isEnterpriseConnectorId, publicConnectorIds, type ConnectorPackageStatus, type ConnectorPlan, type ConnectorId } from "../../shared/connector-packages.ts";
import { installTmeetDependency, tmeetDependency } from "../native-office/tmeet-connection.ts";
import { ConnectorFailure, connectorProblem } from "./problem.ts";
import { readAsset } from "./download.ts";
import { maxCatalogBytes, type PublicSource } from "./format.ts";
import { activeConnector, switchConnector } from "./runtime.ts";
import { connectorInUse } from "./activity.ts";
import { PublicConnectorStore } from "./store.ts";
import { configuredConnectorSource, enterpriseConfigPath, publicConnectorSource } from "./source.ts";

export function publicSource(version: string, value = configuredConnectorSource()): PublicSource | undefined {
  if (value) return parseSource(version, JSON.parse(value), "public");
}

export function enterpriseSource(version: string, file = enterpriseConfigPath()): PublicSource | undefined {
  if (!file) return;
  if (/^[\\/]{2}/.test(file)) throw new Error("Enterprise configuration must be local");
  const config = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  if (config.base === "./dist/") config.base = pathToFileURL(resolve(dirname(file), "dist") + "/").href;
  return parseSource(version, config, "enterprise");
}

function parseSource(version: string, value: unknown, kind: "public" | "enterprise"): PublicSource {
  const spec = z.strictObject({ base: z.url(), keyId: z.string().min(1), publicKey: z.string().startsWith("-----BEGIN PUBLIC KEY-----") }).parse(value);
  const base = new URL(spec.base);
  const local = kind === "enterprise" && base.protocol === "file:" && !base.host && !base.pathname.startsWith("//");
  if ((!local && base.protocol !== "https:") || base.username || base.password || base.search || base.hash || !base.pathname.endsWith("/")) throw new Error("Invalid connector source");
  const key = createPublicKey(spec.publicKey);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Invalid public key");
  if (kind === "enterprise" && (key.equals(createPublicKey(publicConnectorSource.publicKey))
    || spec.keyId === publicConnectorSource.keyId || base.hostname === new URL(publicConnectorSource.base).hostname))
    throw new Error("Enterprise source must be independent");
  const network = kind === "enterprise" && !local ? createNetworkEnvironment({ companyOnly: true }) : undefined;
  return { kind, company: network && (async () => (await network.read(true)).company), key, keyId: spec.keyId, base: base.href, hostVersion: version, platform: process.platform + "-" + process.arch };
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
  private refreshTask?: Promise<void>;
  private checked = 0;
  private failure?: ConnectorFailure;

  constructor(options: Options) {
    this.options = options;
    for (const id of options.source.kind === "enterprise" ? enterpriseConnectorIds : publicConnectorIds) {
      this.stores.set(id, new PublicConnectorStore(join(options.dataDir, "connector-packages"), options.source, id));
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
      next = item?.config && item.enabled && !item.revoked
        ? { config: item.config, instance: item.instance, tools: item.tools, adapter: item.adapter,
          ...((id === "welink" || id === "weclaw") && { stateFile: store.file, sha256: item.sha256 }) }
        : item || store.removed() ? null : undefined;
    } catch {
      next = null;
    }
    if (previous === next || (previous && previous.instance === next?.instance)) return;
    switchConnector(id, next);
    this.options.changed(id);
  }

  async refresh(force = false) {
    if (this.refreshTask) return this.refreshTask;
    if (!force && Date.now() - this.checked < 60000) return;
    const { source } = this.options;
    this.refreshTask = (async () => {
      const bytes = await readAsset(source, "connectors.json", maxCatalogBytes * 2, AbortSignal.timeout(30000));
      const signed = JSON.parse(bytes.toString("utf8"));
      const writes = Array.from(this.stores, ([id, store]) => [id, store.stageCatalog(signed)] as const);
      for (const [id, save] of writes) {
        save();
        this.activate(id);
      }
      this.failure = undefined;
    })().catch(error => {
      this.failure = new ConnectorFailure(connectorProblem(error), "Connector catalog unavailable");
    }).finally(() => {
      this.checked = Date.now();
      this.refreshTask = undefined;
    });
    return this.refreshTask;
  }

  async status(id: ConnectorId): Promise<ConnectorPackageStatus> {
    const store = this.store(id);
    const item = store.status();
    const offer = this.failure ? undefined : this.available(id);
    const progress = this.transfers.get(id)?.progress;
    return {
      configured: true, offline: !!this.failure, problem: this.failure?.problem, removed: store.removed(),
      ...(this.inUse(id) && { inUse: true }),
      ...(progress && { progress }),
      ...(item && { installed: { version: item.version, enabled: item.enabled, revoked: item.revoked } }),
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
