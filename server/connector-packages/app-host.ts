import { presentApps } from "./app-presentation.ts";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  evaluateCapabilityAvailability,
  isolatedBrowserProfileKey,
  resolveAccountPermission,
  type BotCapabilityGrant,
  type CapabilityAvailability,
  type CapabilityDeclaration,
  type DependencyCheckResult,
} from "../../shared/app-capabilities.ts";
import { writeFileAtomic } from "../atomic.ts";
import {
  appEntry,
  packageCapabilities,
  readPair,
  unpack,
  type DynamicPackage,
  type Pair,
} from "./app-catalog.ts";
import {
  assertNoDuplicateInstalledAppSkill,
  assertPendingConfirmationTarget,
  buildInspectedApps,
  buildPolicyDigests,
  computeGrantSnapshot,
  defaultDependencyCheck,
  grantKey,
  hasRealWebAccount,
  isInstanceAccessibleToBot,
  loadAndMigrateAppHostState,
  reconcileConnectorUpgrade,
  resolveBPlusInstance,
  resolveLegacyAuthorizeInstance,
  v4StorageSchema,
  type ActiveApp,
  type AppBot,
  type AppHostOptions,
  type CreateInstanceOptions,
  type DependencyChecker,
  type InspectedApp,
  type InspectedCapability,
  type InspectedConnector,
  type InstalledItem,
  type LegacyGrant,
  type SetBotCapabilitiesOptions,
  type StoredInstance,
  type UpgradeReconcileResult,
  type V4StorageState,
} from "./app-host-state.ts";
import { CatalogRefresh } from "./catalog-refresh.ts";
import { CatalogWatermarkStore, type CatalogSchemaVersion } from "./catalog-watermark.ts";
import { MissingCatalog, readAsset, readLegacyCatalogWithVersion, readPackageAsset } from "./download.ts";
import { unifiedSource } from "./source.ts";
import { compareVersions, maxCatalogBytes, verifyCatalog, type PublicSource } from "./format.ts";
import {
  authorizedMcpTools,
  authorizedWebActions,
  sharedBrowserProfileKeyForAccount,
  type WebAction,
} from "./legacy-capabilities.ts";
import { readOpenX, type OpenXSnapshot } from "./openx.ts";
import { permittedPackage } from "./app-origin.ts";
import { loginMatchesHost, loginUsableBy } from "../../shared/logins.ts";
import { ConnectorFailure, connectorProblem } from "./problem.ts";

type Action = "enable" | "disable" | "disconnect" | "uninstall" | "authorize";
export type {
  ActiveApp,
  AppBot,
  AppHostOptions,
  CreateInstanceOptions,
  DependencyChecker,
  InspectedApp,
  InspectedCapability,
  InspectedConnector,
  SetBotCapabilitiesOptions,
};

export class AppHost {
  readonly source: PublicSource;
  readonly kind: "enterprise" | "public";
  private readonly path: string;
  private readonly watermarks: CatalogWatermarkStore;
  onChange?: () => void;
  private readonly lookupLogin: AppHostOptions["lookupLogin"];
  readonly enhancedWeb: () => boolean;
  private readonly checkDependency: DependencyChecker;
  private state?: V4StorageState;
  private catalog?: ReturnType<typeof readPair>;
  private snapshot?: OpenXSnapshot;
  private plans = new Map<string, { token: string; expires: number; sha: string; digest?: string }>();
  private readonly checks = new CatalogRefresh();
  private problem?: ReturnType<typeof connectorProblem>;

  constructor(dir: string, source: PublicSource, options?: AppHostOptions) {
    this.lookupLogin = options?.lookupLogin;
    this.enhancedWeb = options?.enhancedWeb ?? (() => process.env.AI_BOT_OPEN_WEB === "1");
    this.source = source;
    this.kind = source.kind ?? "public";
    this.path = join(dir, this.kind + "-apps.json");
    this.watermarks = new CatalogWatermarkStore(dir, this.kind);
    this.checkDependency = options?.checkDependency ?? defaultDependencyCheck;
    mkdirSync(dir, { recursive: true });
    const loaded = loadAndMigrateAppHostState(this.path, source);
    if (loaded) {
      this.state = loaded.state;
      this.catalog = loaded.catalog;
    }
  }

  getCatalogVersion(): CatalogSchemaVersion {
    return this.state?.catalogVersion ?? this.watermarks.highestVersion();
  }

  private save(state: V4StorageState) {
    v4StorageSchema.parse(state);
    writeFileAtomic(this.path, JSON.stringify(state), { mode: 0o600 });
    this.state = state;
    this.onChange?.();
  }

  private apply(data: Pair, catalogVersion: 3 | 4, snapshot?: OpenXSnapshot) {
    const next = readPair(data, this.source);
    if (next.schema !== catalogVersion) throw new ConnectorFailure("catalog", "Catalog schema mismatch");
    if (!this.watermarks.allowsVersion(catalogVersion)) {
      throw new ConnectorFailure("catalogRollback", `Catalog downgrade refused: ${catalogVersion}`);
    }
    if (!this.watermarks.allowsRevokedSet(next.revoked)) {
      throw new ConnectorFailure("catalogRollback", "Catalog revocation rollback");
    }
    const prev = this.catalog;
    if (prev?.versions && !next.versions) throw new ConnectorFailure("catalogRollback", "Multi-version app catalog missing");
    if (next.expiresAt <= Date.now() || (prev && (next.sequence < prev.sequence
      || prev.revoked.some(hash => !next.revoked.includes(hash))
      || (next.sequence === prev.sequence && catalogVersion === prev.schema && data.apps !== this.state?.pair.apps)))) {
      throw Error("Stale catalog");
    }
    const history = new Map(this.state?.history.map(entry => [entry.id, entry]));
    for (const entry of next.entries.values()) {
      const old = history.get(entry.id);
      if (old && next.versions && next.revoked.includes(old.sha256) && compareVersions(entry.version, old.version) < 0) continue;
      if (old && (compareVersions(entry.version, old.version) < 0 || (entry.version === old.version && entry.sha256 !== old.sha256))) {
        throw Error("Immutable version");
      }
      history.set(entry.id, entry);
    }

    const instances = { ...this.state?.instances };
    const defaultInstanceByConnector = { ...this.state?.defaultInstanceByConnector };
    const grants = { ...this.state?.grants };
    const parent = (cat: typeof prev, id: string) => cat?.apps.find(app => app.connectors.some(link => link.id === id))?.id;

    const installed = (this.state?.installed ?? []).map(record => {
      const id = record.entry.id;
      const revokedOrMoved = next.revoked.includes(record.entry.sha256)
        || this.watermarks.isRevoked(record.entry.sha256)
        || !next.entries.has(id)
        || (prev !== undefined && parent(prev, id) !== parent(next, id));
      if (!revokedOrMoved) return record;
      for (const [k, g] of Object.entries(grants)) {
        if (g.connectorId === id) delete grants[k];
      }
      return { ...record, enabled: false };
    });

    snapshot?.commit();
    this.watermarks.record(catalogVersion, next.revoked);
    this.save({
      storageVersion: 2,
      catalogVersion,
      pair: data,
      installed,
      history: [...history.values()],
      instances,
      defaultInstanceByConnector,
      grants,
    });
    this.catalog = next;
    this.snapshot = snapshot;
  }

  async refresh(force = false) {
    return this.checks.run(this.source.mode === "openx", force, async signal => {
      if (this.source.mode) {
        const snapshot = await readOpenX(this.source, dirname(this.path), signal);
        this.apply(snapshot.pair, snapshot.catalogVersion, snapshot);
        this.problem = undefined;
        return;
      }

      const readOpt = async (file: string, source = this.source): Promise<string | undefined> => {
        try {
          return (await readAsset(source, file, 262144, signal)).toString("utf8");
        } catch (error) {
          if (error instanceof MissingCatalog) return undefined;
          throw error;
        }
      };

      const highest = this.watermarks.highestVersion();
      const current = unifiedSource(this.source);
      if (current !== this.source && this.source.unified) {
        const [apps, catalog] = await Promise.all([readOpt("applications-v4.json", current), readOpt("connectors-v4.json", current)]);
        if (apps !== undefined || catalog !== undefined || this.catalog?.versions) {
          if (!apps || !catalog || !readPair({ apps, catalog }, this.source).versions)
            throw new ConnectorFailure("catalog", "Incomplete unified catalog pair");
          this.apply({ apps, catalog }, 4);
          this.problem = undefined;
          return;
        }
      }
      const [appsV4, catalogV4] = await Promise.all([readOpt("applications-v4.json"), readOpt("connectors-v4.json")]);
      if (appsV4 !== undefined && catalogV4 !== undefined) {
        this.apply({ apps: appsV4, catalog: catalogV4 }, 4);
        this.problem = undefined;
        return;
      }
      if (appsV4 !== undefined || catalogV4 !== undefined) {
        throw new ConnectorFailure("catalog", "Incomplete V4 catalog pair");
      }
      if (highest >= 4) {
        throw new ConnectorFailure("catalogRollback", "V4 catalog missing after V4 was accepted");
      }

      const [appsV3, catalogV3] = await Promise.all([readOpt("applications.json"), readOpt("connectors-v3.json")]);
      if (appsV3 !== undefined && catalogV3 !== undefined) {
        this.apply({ apps: appsV3, catalog: catalogV3 }, 3);
        this.problem = undefined;
        return;
      }
      if (appsV3 !== undefined || catalogV3 !== undefined) {
        throw new ConnectorFailure("catalog", "Incomplete V3 catalog pair");
      }
      if (highest >= 3) {
        throw new ConnectorFailure("catalogRollback", "V3 catalog missing after V3 was accepted");
      }

      // First-run public transition: when neither V4 nor V3 is published yet, smoothly accept public V2 (never downgrade V2->V1).
      if (this.kind === "public") {
        const fetched = await readLegacyCatalogWithVersion(this.source, maxCatalogBytes * 2, signal, highest);
        const verified = verifyCatalog(JSON.parse(fetched.bytes.toString("utf8")), this.source);
        if (!this.watermarks.allowsVersion(fetched.catalogVersion) || !this.watermarks.allowsRevokedSet(verified.revoked)) {
          throw new ConnectorFailure("catalogRollback", "Public catalog downgrade refused");
        }
        this.watermarks.record(fetched.catalogVersion, verified.revoked);
        this.problem = undefined;
        return;
      }
      throw new ConnectorFailure("catalog", "Application catalog unavailable");
    }).catch(error => {
      if (this.source.mode) this.problem = connectorProblem(error) ?? "catalog";
      throw error;
    });
  }

  private usable(id: string) {
    const current = this.catalog;
    const entry = current?.entries.get(id);
    if (!current || current.expiresAt <= Date.now() || current.sequence < (this.source.minimumSequence ?? 0) || !entry || entry.format !== "dynamic"
      || ((entry.platform || entry.url) && (entry.platform ?? "win32-x64") !== this.source.platform)
      || compareVersions(this.source.hostVersion.replace(/-rc\.\d+$/, ""), entry.minHost) < 0) return;
    if (this.watermarks.isRevoked(entry.sha256)) return;
    const prior = this.state?.history.find(item => item.id === id);
    if (prior && prior.sha256 !== entry.sha256 && compareVersions(entry.version, prior.version) <= 0) return;
    return entry;
  }

  private allowed(pkg: DynamicPackage) {
    if (pkg.type === "web" && pkg.config.network && !this.enhancedWeb()) return false;
    return pkg.type === "skill" || permittedPackage(pkg, this.source);
  }

  private account(inst: StoredInstance, pkg: DynamicPackage, botId?: string): StoredInstance | undefined {
    if (!inst.vaultCredentialId || !this.lookupLogin) return inst;
    const login = this.lookupLogin(inst.vaultCredentialId);
    if (!login || pkg.type === "skill" || !loginMatchesHost(login, new URL(pkg.config.url).hostname)
      || login.username !== inst.accountIdentity || (botId && !loginUsableBy(login, botId))) return undefined;
    return login.readOnly ? { ...inst, readOnly: true } : inst;
  }

  private instanceOwnedBy(inst: StoredInstance, bot: Pick<AppBot, "id" | "restricted">): boolean {
    return isInstanceAccessibleToBot(inst, bot);
  }

  private evaluateCap(
    current: InstalledItem,
    pkg: DynamicPackage,
    cap: CapabilityDeclaration,
    bot: AppBot,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  ): CapabilityAvailability {
    const grant = this.getBotGrant(bot.id, current.entry.id);
    const rawInst = grant ? this.state?.instances[grant.instanceId] : undefined;
    const inst = rawInst && isInstanceAccessibleToBot(rawInst, bot) ? this.account(rawInst, pkg, bot.id) : undefined;
    const webAccountMissing = pkg.type === "web" && (!hasRealWebAccount(inst) || !!(pkg.config.network && inst?.legacyProfile));
    const checker = checkDependency ?? ((dep: string) => this.checkDependency(dep, { bot, connectorId: current.entry.id, pkg }));
    const base = evaluateCapabilityAvailability({
      installState: "installed",
      enabled: current.enabled,
      revoked: false,
      connectionState: webAccountMissing ? "logged-out" : current.connectionState,
      capability: cap,
      connectorDependencies: pkg.type === "web" ? ["browser"] : [],
      instance: inst,
      grant,
      botRestricted: bot.restricted,
      checkDependency: checker,
    });
    if (!this.usable(current.entry.id)) {
      return { ...base, available: false, reason: "Connector package is not usable on this host" };
    }
    if (!this.allowed(pkg)) {
      return { ...base, available: false, reason: "Connector origin is not allowed" };
    }
    return base;
  }

  inspectApps(bot: AppBot, checkDependency?: (dep: string) => DependencyCheckResult | undefined): InspectedApp[] {
    return buildInspectedApps({
      source: this.kind,
      state: this.state,
      catalogApps: this.catalog?.apps ?? [],
      bot,
      loadPkg: item => this.load(item),
      isAllowed: pkg => this.allowed(pkg),
      isUsable: id => Boolean(this.usable(id)),
      evalCap: (item, pkg, cap) => this.evaluateCap(item, pkg, cap, bot, checkDependency),
    });
  }

  checkRuntimeDependency(
    dep: string,
    context: { bot: AppBot; connectorId: string; pkg: DynamicPackage },
    override?: (dep: string) => DependencyCheckResult | undefined,
  ): DependencyCheckResult | undefined {
    return override ? override(dep) : this.checkDependency(dep, context);
  }

  private get(id: string): InstalledItem | undefined {
    return this.state?.installed.find(item => item.entry.id === id);
  }

  private load(record: InstalledItem): DynamicPackage | undefined {
    const pkg = unpack(Buffer.from(record.data, "base64"), record.entry, this.source);
    const link = this.catalog?.apps.flatMap(app => app.connectors).find(link => link.id === pkg.id);
    if (link?.type !== pkg.type || this.catalog?.revoked.includes(record.entry.sha256) || this.watermarks.isRevoked(record.entry.sha256)) return;
    return pkg;
  }

  private previews = new Map<string, DynamicPackage>();

  list(bots: AppBot[] = []) {
    return presentApps({
      kind: this.kind, state: this.state, catalog: this.catalog, problem: this.problem,
      online: !this.source.mode || (!!this.snapshot && !this.problem),
      get: id => this.get(id), load: record => this.load(record),
      usable: id => this.usable(id), allowed: pkg => this.allowed(pkg),
      candidate: sha => this.previews.get(sha),
      account: (inst, pkg, bot) => this.account(inst, pkg, bot),
    }, bots);
  }

  async preview(id: string, signal: AbortSignal) {
    const entry = this.usable(id);
    if (!entry || (this.source.mode && (this.problem || !this.snapshot))) throw Error("Unavailable");
    const sha = entry.sha256;
    const cached = this.previews.get(sha);
    if (cached) return cached;
    const bytes = await readPackageAsset(this.catalog?.versions ? unifiedSource(this.source) : this.source, id + "/" + id + "-" + entry.version + ".aibot", entry.url, entry.bytes, signal);
    signal.throwIfAborted();
    this.snapshot?.current();
    if (sha !== this.usable(id)?.sha256) throw Error("Changed during preview");
    const pkg = unpack(bytes, entry, this.source);
    if (this.previews.size >= 128) this.previews.clear();
    this.previews.set(sha, pkg);
    return pkg;
  }

  prepare(id: string) {
    if (this.source.mode && (this.problem || !this.snapshot)) throw Error("Online catalog required");
    const entry = this.usable(id);
    if (!entry) throw Error("Unavailable");
    const token = randomUUID();
    this.plans.set(id, { token, digest: this.snapshot?.digest, sha: entry.sha256, expires: Date.now() + 120000 });
    return { token, version: entry.version, changes: entry.changes, bytes: entry.bytes };
  }

  async install(id: string, token: string, signal: AbortSignal, inUse = () => false): Promise<UpgradeReconcileResult[]> {
    const plan = this.plans.get(id);
    if (this.source.mode && plan?.token === token) await this.refresh(true);
    const entry = this.usable(id);
    if (!plan || plan.token !== token || plan.expires < Date.now() || !entry || plan.digest !== this.snapshot?.digest || plan.sha !== entry.sha256) {
      throw Error("Stale plan");
    }
    this.plans.delete(id);
    const old = this.get(id);
    this.snapshot?.current();
    const bytes = await readPackageAsset(this.catalog?.versions ? unifiedSource(this.source) : this.source, id + "/" + id + "-" + entry.version + ".aibot", entry.url, entry.bytes, signal);
    this.snapshot?.current();
    signal.throwIfAborted();
    const app = this.catalog?.apps.find(app => app.connectors.some(link => link.id === id));
    const pkg = unpack(bytes, entry, this.source);
    if (!app || plan.digest !== this.snapshot?.digest || inUse() || this.get(id) !== old || this.usable(id)?.sha256 !== entry.sha256
      || !app.connectors.some(link => link.id === id && link.type === pkg.type)) {
      throw Error("Changed during download");
    }
    if (!this.state) throw Error("Missing catalog");
    assertNoDuplicateInstalledAppSkill(this.state.installed, app.id, pkg, item => this.load(item));
    const nextRecord: InstalledItem = {
      appId: app.id,
      name: app.name,
      type: pkg.type,
      entry,
      data: bytes.toString("base64"),
      enabled: old?.enabled ?? true,
      connectionState: old?.connectionState ?? "connected",
    };
    const nextState: V4StorageState = {
      ...this.state,
      installed: [...this.state.installed.filter(item => item.entry.id !== id), nextRecord],
      instances: { ...this.state.instances },
      defaultInstanceByConnector: { ...this.state.defaultInstanceByConnector },
      grants: Object.fromEntries(Object.entries(this.state.grants).map(([k, v]) => [k, {
        ...v,
        capabilities: { ...v.capabilities },
        knownCapabilityIds: [...v.knownCapabilityIds],
        capabilityPolicyDigests: { ...v.capabilityPolicyDigests },
      }])),
    };
    const reconciled = old ? reconcileConnectorUpgrade(nextState, id, pkg, this.kind) : [];
    this.plans.delete(id);
    this.save(nextState);
    return reconciled;
  }

  /** In-place repair installation for the same verified version; preserves valid long-term grants. */
  async repair(id: string, token: string, signal: AbortSignal, inUse = () => false): Promise<UpgradeReconcileResult[]> {
    const old = this.get(id);
    if (!old) throw Error("Not installed");
    return this.install(id, token, signal, inUse);
  }

  createInstance(connectorId: string, options: CreateInstanceOptions): StoredInstance {
    if (!this.state) throw Error("Missing catalog");
    const current = this.get(connectorId);
    if (!current) throw Error("Connector not installed");
    const trimmed = options.accountIdentity.trim();
    const isWeb = current.type === "web";
    if (isWeb && (!trimmed || trimmed === "default")) {
      throw Error("Web connector instance requires an explicit non-empty accountIdentity");
    }
    const accountIdentity = trimmed || "default";
    const instanceId = randomUUID();
    if (isWeb && !options.shared && !options.ownerBotId) {
      throw Error("Isolated web instance requires ownerBotId");
    }
    const browserProfileId = isWeb
      ? (options.shared
          ? sharedBrowserProfileKeyForAccount(connectorId, accountIdentity)
          : isolatedBrowserProfileKey(options.ownerBotId!, connectorId, instanceId))
      : undefined;

    const inst: StoredInstance = {
      instanceId,
      connectorId,
      source: this.kind,
      accountIdentity,
      accountLabel: options.accountLabel?.trim() || accountIdentity,
      ...(options.vaultCredentialId ? { vaultCredentialId: options.vaultCredentialId } : {}),
      ...(options.readOnly !== undefined ? { readOnly: options.readOnly } : {}),
      ...(options.accountPermissions ? { accountPermissions: { ...options.accountPermissions } } : {}),
      ...(browserProfileId ? { browserProfileId } : {}),
      ...(options.ownerBotId && !options.shared ? { ownerBotId: options.ownerBotId } : {}),
      ...(options.legacyProfile ? { legacyProfile: options.legacyProfile } : {}),
      allowSharedPersonalBots: options.shared === true,
      authorizationRevision: randomUUID(),
      connectionEpoch: 1,
      status: "valid",
      createdAt: Date.now(),
    };
    const pkg = this.load(current);
    if (!pkg || !this.account(inst, pkg, options.ownerBotId)) throw Error("Invalid account binding");
    const nextState: V4StorageState = {
      ...this.state,
      instances: { ...this.state.instances, [instanceId]: inst },
      defaultInstanceByConnector: {
        ...this.state.defaultInstanceByConnector,
        ...(this.state.defaultInstanceByConnector[connectorId] ? {} : { [connectorId]: instanceId }),
      },
    };
    this.save(nextState);
    return inst;
  }

  listInstances(connectorId?: string): StoredInstance[] {
    const all = Object.values(this.state?.instances ?? {});
    return connectorId ? all.filter(i => i.connectorId === connectorId) : all;
  }

  /** Updates default instance for future first-time authorizations; never drifts existing locked Bot grants. */
  setDefaultInstance(connectorId: string, instanceId: string): void {
    if (!this.state) throw Error("Missing catalog");
    const inst = this.state.instances[instanceId];
    if (!inst || inst.status !== "valid" || inst.connectorId !== connectorId) throw Error("Unknown instance");
    this.save({
      ...this.state,
      defaultInstanceByConnector: { ...this.state.defaultInstanceByConnector, [connectorId]: instanceId },
    });
  }

  setInstanceStatus(instanceId: string, status: "valid" | "expired"): void {
    if (!this.state) throw Error("Missing catalog");
    const inst = this.state.instances[instanceId];
    if (!inst) throw Error("Unknown instance");
    const nextEpoch = status === "expired" ? inst.connectionEpoch + 1 : inst.connectionEpoch;
    this.save({
      ...this.state,
      instances: { ...this.state.instances, [instanceId]: { ...inst, status, connectionEpoch: nextEpoch } },
    });
  }

  getBotGrant(botId: string, connectorId: string): BotCapabilityGrant | undefined {
    return this.state?.grants[grantKey(botId, connectorId)];
  }

  pendingNewCapabilities(botId: string, connectorId: string): CapabilityDeclaration[] {
    const current = this.get(connectorId);
    const grant = this.getBotGrant(botId, connectorId);
    if (!current || !grant) return [];
    const pkg = this.load(current);
    if (!pkg) return [];
    return packageCapabilities(pkg).filter(cap => !grant.knownCapabilityIds.includes(cap.id) && !grant.capabilities[cap.id]);
  }

  /** Single-connector scoped account/instance rebind with live validity and ownership guards. */
  switchBotInstance(connectorId: string, botId: string, nextInstanceId: string, botRestricted = false): BotCapabilityGrant {
    if (!this.state) throw Error("Missing catalog");
    const current = this.get(connectorId);
    const pkg = current && this.load(current);
    const existing = this.state.grants[grantKey(botId, connectorId)];
    const nextInst = this.state.instances[nextInstanceId];
    if (!current || !pkg || !existing || !nextInst || nextInst.connectorId !== connectorId) throw Error("Invalid switch target");
    if (!this.instanceOwnedBy(nextInst, { id: botId, restricted: botRestricted })) {
      throw Error("Target instance is not accessible to this Bot");
    }
    if (nextInst.status !== "valid" || nextInst.instanceId === existing.instanceId) {
      throw Error("Target instance is expired or unchanged");
    }
    const scoped = this.account(nextInst, pkg, botId);
    if (!scoped) throw Error("Invalid account binding");
    const nextCaps = { ...existing.capabilities };
    for (const cap of packageCapabilities(pkg)) {
      if (resolveAccountPermission(scoped, cap) === "denied") nextCaps[cap.id] = false;
    }
    const updated: BotCapabilityGrant = {
      ...existing,
      instanceId: nextInstanceId,
      grantInstance: randomUUID(),
      capabilities: nextCaps,
    };
    this.save({
      ...this.state,
      grants: { ...this.state.grants, [grantKey(botId, connectorId)]: updated },
    });
    return updated;
  }

  /** Fine-grained B+ per-capability grant update for one (Bot, connector) pair. */
  setBotCapabilities(
    connectorId: string,
    digest: string,
    bot: AppBot,
    options: SetBotCapabilitiesOptions,
  ): BotCapabilityGrant {
    if (!this.state) throw Error("Missing catalog");
    const current = this.get(connectorId);
    if (!current || current.entry.sha256 !== digest) throw Error("Stale version");
    const pkg = this.load(current);
    if (!pkg || !current.enabled || !this.allowed(pkg) || !this.usable(connectorId)) throw Error("Invalid grant");

    const { caps, capDigests, connDigest } = buildPolicyDigests(this.kind, pkg);
    const existing = this.state.grants[grantKey(bot.id, connectorId)];
    const restricted = Boolean(options.restricted ?? bot.restricted);
    assertPendingConfirmationTarget({
      state: this.state,
      connectorId,
      bot: { id: bot.id, restricted },
      caps,
      desired: options.capabilities,
      existing,
      confirmNew: options.confirmNew === true,
      confirmedCapabilityIds: options.confirmedCapabilityIds,
      confirmedInstanceId: options.instanceId,
    });
    const { instanceId, instances: nextInstances, defaults: nextDefaults } = resolveBPlusInstance({
      state: this.state,
      kind: this.kind,
      connectorId,
      pkgType: pkg.type,
      bot: { id: bot.id, profile: bot.profile, restricted },
      existing,
      requestedInstanceId: options.instanceId,
      confirmAccountSwitch: options.confirmAccountSwitch,
    });
    const inst = this.account(nextInstances[instanceId]!, pkg, bot.id);
    if (!inst) throw Error("Invalid account binding");

    const { capabilities: nextCaps, knownCapabilityIds, revokedAny } = computeGrantSnapshot({
      caps,
      desired: options.capabilities,
      existing,
      inst,
      restricted,
      confirmNew: options.confirmNew === true,
      confirmedCapabilityIds: options.confirmedCapabilityIds,
      confirmedInstanceId: options.instanceId,
    });
    const anyGranted = Object.values(nextCaps).some(Boolean);

    const updated: BotCapabilityGrant = {
      grantInstance: !existing || revokedAny || existing.instanceId !== instanceId ? randomUUID() : existing.grantInstance,
      botId: bot.id,
      connectorId,
      instanceId,
      capabilities: nextCaps,
      knownCapabilityIds,
      capabilityPolicyDigests: capDigests,
      connectorPolicyDigest: connDigest,
      suspended: false,
      grantedAt: Date.now(),
    };
    this.save({
      ...this.state,
      installed: anyGranted && current.connectionState === "disconnected"
        ? this.state.installed.map(item => (item.entry.id === connectorId ? { ...item, connectionState: "connected" } : item))
        : this.state.installed,
      instances: nextInstances,
      defaultInstanceByConnector: nextDefaults,
      grants: { ...this.state.grants, [grantKey(bot.id, connectorId)]: updated },
    });
    return updated;
  }

  evaluateCapability(
    connectorId: string,
    capabilityId: string,
    bot: AppBot,
    checkDependency?: (dep: string) => DependencyCheckResult | undefined,
  ): CapabilityAvailability {
    const current = this.get(connectorId);
    const pkg = current && this.load(current);
    const cap = pkg ? packageCapabilities(pkg).find(c => c.id === capabilityId) : undefined;
    if (!current || !pkg || !cap) {
      return {
        installed: Boolean(current && !this.catalog?.revoked.includes(current.entry.sha256)),
        enabled: Boolean(current?.enabled),
        connected: false,
        accountPermission: "denied",
        authorized: false,
        dependenciesReady: false,
        available: false,
        reason: !current ? "Connector not installed" : !pkg ? "Connector version revoked" : `Unknown capability ${capabilityId}`,
      };
    }
    return this.evaluateCap(current, pkg, cap, bot, checkDependency);
  }

  manage(
    id: string,
    digest: string,
    action: Action,
    bot?: AppBot,
    account = "",
    write?: boolean,
    confirmNew: boolean | readonly string[] = false,
    expectedInstanceId?: string,
  ) {
    if (!this.state) throw Error("Missing catalog");
    const current = this.get(id);
    if (!current || current.entry.sha256 !== digest) throw Error("Stale version");

    if (action === "uninstall") {
      const nextInstances = { ...this.state.instances };
      const nextGrants = { ...this.state.grants };
      for (const [k, g] of Object.entries(nextGrants)) {
        if (g.connectorId === id) delete nextGrants[k];
      }
      for (const [iid, inst] of Object.entries(nextInstances)) {
        if (inst.connectorId === id) {
          nextInstances[iid] = { ...inst, connectionEpoch: inst.connectionEpoch + 1, authorizationRevision: randomUUID() };
        }
      }
      this.plans.delete(id);
      this.save({
        ...this.state,
        installed: this.state.installed.filter(item => item.entry.id !== id),
        instances: nextInstances,
        grants: nextGrants,
      });
      return;
    }

    if (action === "enable") {
      if (!this.load(current) || !this.usable(id)) throw Error("Unavailable");
      const nextGrants = { ...this.state.grants };
      for (const [k, g] of Object.entries(nextGrants)) {
        if (g.connectorId === id) nextGrants[k] = { ...g, suspended: false };
      }
      this.save({
        ...this.state,
        installed: this.state.installed.map(item => (item.entry.id === id ? { ...item, enabled: true } : item)),
        grants: nextGrants,
      });
      return;
    }

    if (action === "disable") {
      const nextInstances = { ...this.state.instances };
      const nextGrants = { ...this.state.grants };
      for (const [iid, inst] of Object.entries(nextInstances)) {
        if (inst.connectorId === id) {
          // Bump connectionEpoch so handles/approvals from before disable never revive on re-enable,
          // while preserving authorizationRevision for long-term grant continuity.
          nextInstances[iid] = { ...inst, connectionEpoch: inst.connectionEpoch + 1 };
        }
      }
      for (const [k, g] of Object.entries(nextGrants)) {
        if (g.connectorId === id) nextGrants[k] = { ...g, suspended: true };
      }
      this.save({
        ...this.state,
        installed: this.state.installed.map(item => (item.entry.id === id ? { ...item, enabled: false } : item)),
        instances: nextInstances,
        grants: nextGrants,
      });
      return;
    }

    if (action === "disconnect") {
      const nextInstances = { ...this.state.instances };
      const nextGrants = { ...this.state.grants };
      for (const [k, g] of Object.entries(nextGrants)) {
        if (g.connectorId === id && (!bot || g.botId === bot.id)) {
          delete nextGrants[k];
          const inst = nextInstances[g.instanceId];
          if (inst) {
            nextInstances[g.instanceId] = {
              ...inst,
              connectionEpoch: inst.connectionEpoch + 1,
              authorizationRevision: randomUUID(),
            };
          }
        }
      }
      this.save({
        ...this.state,
        installed: this.state.installed.map(item => (item.entry.id === id && !bot ? { ...item, connectionState: "disconnected" } : item)),
        instances: nextInstances,
        grants: nextGrants,
      });
      return;
    }

    const pkg = this.load(current);
    const trimmedAccount = account.trim();
    const existingGrant = bot ? this.state.grants[grantKey(bot.id, id)] : undefined;
    const boundInst = existingGrant ? this.state.instances[existingGrant.instanceId] : undefined;
    const confirmedList = Array.isArray(confirmNew) ? new Set(confirmNew) : undefined;
    const isConfirming = confirmedList !== undefined || confirmNew === true;
    const reusingBoundWeb = Boolean(
      pkg?.type === "web" && expectedInstanceId && existingGrant?.instanceId === expectedInstanceId
      && hasRealWebAccount(boundInst) && boundInst?.status === "valid",
    );
    if (action !== "authorize" || !bot || !current.enabled || !pkg || !this.allowed(pkg) || !this.usable(id)
      || (pkg.type === "web" && ((!trimmedAccount && !reusingBoundWeb) || !bot.profile))
      || (write === true && (pkg.type !== "web" || !pkg.config.submit))) {
      throw Error("Invalid grant");
    }
    if (expectedInstanceId !== undefined && (!existingGrant || existingGrant.instanceId !== expectedInstanceId)) {
      throw Error("Confirmation target instance does not match current bound account");
    }

    const { caps, capDigests, connDigest } = buildPolicyDigests(this.kind, pkg);
    if (isConfirming) {
      // Capability confirmation never acts as re-login or recreates a disconnected grant.
      const preDesired: Record<string, boolean> = {};
      for (const cap of caps) {
        preDesired[cap.id] = confirmedList ? confirmedList.has(cap.id) : (cap.operation === "read" ? true : write === true);
      }
      assertPendingConfirmationTarget({
        state: this.state,
        connectorId: id,
        bot,
        caps,
        desired: preDesired,
        existing: existingGrant,
        confirmNew: confirmNew === true,
        confirmedCapabilityIds: Array.isArray(confirmNew) ? confirmNew : undefined,
        confirmedInstanceId: expectedInstanceId,
      });
    }

    const { instanceId, instances: nextInstances, defaults: nextDefaults } = resolveLegacyAuthorizeInstance({
      state: this.state,
      kind: this.kind,
      connectorId: id,
      isWeb: pkg.type === "web",
      bot,
      account: trimmedAccount || (reusingBoundWeb ? boundInst!.accountIdentity : ""),
      existingGrant,
    });
    if (expectedInstanceId !== undefined && instanceId !== expectedInstanceId) {
      throw Error("Confirmation target instance does not match current bound account");
    }

    const inst = nextInstances[instanceId]!;
    const existingKnown = existingGrant ? new Set(existingGrant.knownCapabilityIds) : undefined;
    const sameInstance = Boolean(existingGrant && existingGrant.instanceId === instanceId);
    const desired: Record<string, boolean> = {};
    for (const cap of caps) {
      if (!existingGrant || !sameInstance) {
        desired[cap.id] = cap.operation === "read" ? true : write === true;
        continue;
      }
      if (existingKnown!.has(cap.id)) {
        // Confirmation only modifies explicitly confirmed pending capabilities; never let legacy write toggle overwrite existing grants or denials.
        desired[cap.id] = !isConfirming && pkg.type === "web" && cap.operation !== "read" && write !== undefined
          ? write === true
          : existingGrant.capabilities[cap.id] === true;
      } else if (confirmedList) {
        desired[cap.id] = confirmedList.has(cap.id);
      } else {
        desired[cap.id] = cap.operation === "read" ? true : write === true;
      }
    }
    // Share the exact same capability-diff & explicit-confirmation enforcement as B+ setBotCapabilities.
    const accountInstance = this.account(inst, pkg, bot.id);
    if (!accountInstance) throw Error("Invalid account binding");
    const { capabilities, knownCapabilityIds } = computeGrantSnapshot({
      caps,
      desired,
      existing: existingGrant,
      inst: accountInstance,
      restricted: Boolean(bot.restricted),
      confirmNew: confirmNew === true,
      confirmedCapabilityIds: Array.isArray(confirmNew) ? confirmNew : undefined,
      confirmedInstanceId: expectedInstanceId,
    });
    const nextGrant: BotCapabilityGrant = {
      grantInstance: randomUUID(),
      botId: bot.id,
      connectorId: id,
      instanceId,
      capabilities,
      knownCapabilityIds,
      capabilityPolicyDigests: capDigests,
      connectorPolicyDigest: connDigest,
      suspended: false,
      grantedAt: Date.now(),
    };

    this.save({
      ...this.state,
      installed: this.state.installed.map(item => (item.entry.id === id ? { ...item, connectionState: "connected" } : item)),
      instances: nextInstances,
      defaultInstanceByConnector: nextDefaults,
      grants: { ...this.state.grants, [grantKey(bot.id, id)]: nextGrant },
    });
  }

  active(bot: AppBot, checkDependency?: (dep: string) => DependencyCheckResult | undefined): ActiveApp[] {
    if (!this.state) return [];
    return this.state.installed.flatMap(item => {
      if (!item.enabled || item.connectionState !== "connected") return [];
      const botGrant = this.state?.grants[grantKey(bot.id, item.entry.id)];
      if (!botGrant || botGrant.suspended) return [];
      const inst = this.state?.instances[botGrant.instanceId];
      if (!inst || inst.status !== "valid" || !this.instanceOwnedBy(inst, bot)) return [];
      const pkg = this.load(item);
      if (!pkg) return [];
      if (pkg.type === "web") {
        if (!bot.profile || !hasRealWebAccount(inst)) return [];
        if (inst.legacyProfile !== undefined && inst.legacyProfile !== bot.profile && inst.browserProfileId !== bot.profile) {
          return [];
        }
      }
      // Single source of truth: reuse full evaluateCapabilityAvailability (including Fail-Closed runtimeDependencies).
      const computeAvailable = (curItem: InstalledItem, curPkg: DynamicPackage) =>
        packageCapabilities(curPkg)
          .filter(cap => this.evaluateCap(curItem, curPkg, cap, bot, checkDependency).available)
          .map(cap => cap.id);

      const authorizedCapabilities = computeAvailable(item, pkg);
      if (pkg.type !== "skill" && authorizedCapabilities.length === 0) return [];

      const authSet = new Set(authorizedCapabilities);
      const mcpTools = pkg.type === "mcp" ? authorizedMcpTools(pkg, authSet) : [];
      const webActions = pkg.type === "web" ? authorizedWebActions(pkg, authSet) : [];
      if (pkg.type === "mcp" && mcpTools.length === 0) return [];
      if (pkg.type === "web" && webActions.length === 0) return [];

      const legacyGrant: LegacyGrant = {
        bot: bot.id,
        account: inst.accountIdentity === "default" ? "" : inst.accountIdentity,
        write: pkg.type === "web" ? webActions.includes("submit") : false,
        profile: inst.browserProfileId ?? inst.legacyProfile ?? "",
        instance: botGrant.grantInstance,
      };
      const installedDigest = item.entry.sha256;
      const grantSnapshotId = botGrant.grantInstance;
      const epochSnapshot = inst.connectionEpoch;
      const valid = () => {
        const cur = this.get(pkg.id);
        const curGrant = this.getBotGrant(bot.id, pkg.id);
        const curInst = curGrant ? this.state?.instances[curGrant.instanceId] : undefined;
        return cur?.entry.sha256 === installedDigest
          && cur.enabled
          && cur.connectionState === "connected"
          && !!curGrant
          && !curGrant.suspended
          && curGrant.grantInstance === grantSnapshotId
          && curGrant.instanceId === inst.instanceId
          && curInst?.status === "valid"
          && curInst.connectionEpoch === epochSnapshot
          && this.instanceOwnedBy(curInst, bot)
          && !!this.usable(pkg.id)
          && this.allowed(pkg)
          && !this.catalog?.revoked.includes(installedDigest)
          && !this.watermarks.isRevoked(installedDigest);
      };
      const canInvoke = (tool: string): boolean => {
        if (!valid()) return false;
        const cur = this.get(pkg.id);
        const curPkg = cur && this.load(cur);
        if (!cur || !curPkg || curPkg.type === "skill") return false;
        const liveAvail = new Set(computeAvailable(cur, curPkg));
        if (curPkg.type === "mcp") return authorizedMcpTools(curPkg, liveAvail).some(t => t.name === tool);
        return authorizedWebActions(curPkg, liveAvail).includes(tool as WebAction);
      };
      return valid()
        ? [{
            key: this.kind + ":" + pkg.id,
            pkg,
            packageSha256: installedDigest,
            grant: legacyGrant,
            botGrant,
            instance: inst,
            authorizedCapabilities,
            authorizedTools: mcpTools,
            authorizedWebActions: webActions,
            browserProfileId: inst.browserProfileId,
            canInvoke,
            valid,
          }]
        : [];
    });
  }
}

export { appEntry };
