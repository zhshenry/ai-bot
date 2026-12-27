import { useEffect, useSyncExternalStore } from "react";
import { api, ApiError } from "@/state/api";
import type { InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { HOSTED_MCP_APPS, hostedConnections } from "@/lib/hosted-mcp-apps";
import { nativeProducts } from "@/lib/native-products";
import type { McpServerListing } from "@/components/mcp-draft";
import { availableUpdate } from "@/components/ConnectorPackage";
import { getBatchUpgradeStatus, subscribeBatchUpgrade } from "@/components/BatchUpgrade";
import { DESKTOP_APPS, type DesktopAppId } from "../../shared/desktop-apps";
import type { ImChannelId } from "../../shared/im-channels";
import { isEnterpriseConnectorId, isPublicConnectorId, type ConnectorPackageStatus } from "../../shared/connector-packages";
import { isCodeAIServer } from "../../shared/codeai";
import { DESKTOP_PEERS, isDesktopPeerServer } from "../../shared/desktop-peer";
import { NATIVE_OFFICE_APPS, nativeOfficeApp, type NativeOfficeApp } from "../../shared/native-office";
import { isWorkBuddyServer } from "../../shared/workbuddy";

const IM_CHANNELS: readonly ImChannelId[] = ["feishu", "weixin", "qq"];

export type ConnectorUpdateDetailTarget =
  | { kind: "hosted"; id: string }
  | { kind: "native"; id: string }
  | { kind: "desktop-app"; id: DesktopAppId }
  | { kind: "office"; id: NativeOfficeApp }
  | { kind: "email"; id: "email" }
  | { kind: "codehub"; id: "codehub" }
  | { kind: "messaging"; id: ImChannelId }
  | { kind: "dynamic"; id: string };

export interface ConnectorUpdatePreviewItem {
  id: string;
  product: string;
  name: string;
  current?: string;
  version: string;
  changes?: string;
  inUse?: boolean;
  addedPermissions?: boolean;
  reauthorize?: boolean;
  addedCapabilities?: readonly string[];
  sourceCount: number;
  detailTarget: ConnectorUpdateDetailTarget;
}

export interface ConnectorUpdatesSnapshot {
  count: number;
  items: readonly ConnectorUpdatePreviewItem[];
  offline: boolean;
  offlineSource?: "public" | "enterprise";
  checking: boolean;
  supported: boolean;
  checkedAt: number | null;
}

export interface DynamicAppUpdateInput {
  id: string;
  name: string;
  sources: readonly {
    key: string;
    revoked?: boolean;
    enabled?: boolean;
    update: boolean;
    version?: string;
    available?: string;
    connected: boolean;
    bot?: string;
    reauthorize?: boolean;
    addedCapabilities?: readonly string[];
  }[];
}

export interface SummarizeConnectorUpdatesInput {
  versions: Record<string, ConnectorPackageStatus>;
  packages: { public: boolean; enterprise: boolean };
  connections: ReadonlySet<string>;
  instances: readonly InstanceInfo[];
  dynamicApps?: readonly DynamicAppUpdateInput[];
  messaging?: boolean;
  fetchFailed?: boolean;
  failedSources?: ReadonlySet<"public" | "enterprise">;
}

export interface PendingPluginsIntent {
  nonce: number;
  filter?: "updates" | "all";
  detailTarget?: ConnectorUpdateDetailTarget;
  openBatchUpgrade?: boolean;
}

const INITIAL_SNAPSHOT: ConnectorUpdatesSnapshot = {
  count: 0,
  items: [],
  offline: false,
  checking: false,
  supported: false,
  checkedAt: null,
};

const AUTO_REFRESH_MIN_MS = 60_000;
const VISIBILITY_REFRESH_MS = 5 * 60_000;
const OFFLINE_RETRY_DELAYS_MS = [65_000, 195_000, 445_000] as const;

let snapshot: ConnectorUpdatesSnapshot = INITIAL_SNAPSHOT;
const snapshotListeners = new Set<() => void>();

let pendingIntent: PendingPluginsIntent | null = null;
let intentNonce = 0;
const intentListeners = new Set<() => void>();

let inFlight: Promise<ConnectorUpdatesSnapshot> | null = null;
let lastMonitorContext: { instances: readonly InstanceInfo[]; messaging: boolean } = { instances: [], messaging: false };
let lastBatchRunning = false;

function sameDetailTarget(a: ConnectorUpdateDetailTarget, b: ConnectorUpdateDetailTarget): boolean {
  return a.kind === b.kind && a.id === b.id;
}

function samePreviewItem(a: ConnectorUpdatePreviewItem, b: ConnectorUpdatePreviewItem): boolean {
  return a.id === b.id
    && a.product === b.product
    && a.name === b.name
    && a.current === b.current
    && a.version === b.version
    && a.changes === b.changes
    && a.inUse === b.inUse
    && a.addedPermissions === b.addedPermissions
    && a.reauthorize === b.reauthorize
    && JSON.stringify(a.addedCapabilities) === JSON.stringify(b.addedCapabilities)
    && a.sourceCount === b.sourceCount
    && sameDetailTarget(a.detailTarget, b.detailTarget);
}

function sameContent(a: ConnectorUpdatesSnapshot, b: ConnectorUpdatesSnapshot): boolean {
  return a.count === b.count
    && a.offline === b.offline
    && a.offlineSource === b.offlineSource
    && a.checking === b.checking
    && a.supported === b.supported
    && a.items.length === b.items.length
    && a.items.every((item, index) => samePreviewItem(item, b.items[index]!));
}

function emitSnapshot(next: ConnectorUpdatesSnapshot): void {
  if (sameContent(snapshot, next)) {
    if (snapshot.checkedAt === null && next.checkedAt !== null) {
      snapshot = { ...snapshot, checkedAt: next.checkedAt };
    }
    return;
  }
  snapshot = next;
  for (const listener of snapshotListeners) listener();
}

function emitIntent(): void {
  for (const listener of intentListeners) listener();
}

export function firstChangeLine(changes?: string): string | undefined {
  if (!changes) return undefined;
  for (const raw of changes.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*•]\s+/, "").trim();
    if (line) return line;
  }
  return undefined;
}

export function summarizeConnectorUpdates(input: SummarizeConnectorUpdatesInput): {
  count: number;
  items: ConnectorUpdatePreviewItem[];
  offline: boolean;
  offlineSource?: "public" | "enterprise";
} {
  const { versions, packages, connections, instances, dynamicApps = [], messaging = false, fetchFailed = false } = input;
  const byProduct = new Map<string, ConnectorUpdatePreviewItem>();

  function include(
    id: string,
    name: string,
    connected: boolean,
    product: string,
    detailTarget: ConnectorUpdateDetailTarget,
  ) {
    if (!(isEnterpriseConnectorId(id) ? packages.enterprise : packages.public)) return;
    const status = versions[id];
    const version = availableUpdate(status, connected);
    if (!status || !version) return;
    const changes = firstChangeLine(status.available?.changes);
    const existing = byProduct.get(product);
    if (existing) {
      existing.sourceCount += 1;
      existing.inUse = Boolean(existing.inUse || status.inUse);
      if (!existing.changes && changes) existing.changes = changes;
      return;
    }
    byProduct.set(product, {
      id,
      product,
      name,
      current: status.installed?.version,
      version,
      changes,
      inUse: Boolean(status.inUse),
      sourceCount: 1,
      detailTarget,
    });
  }

  for (const app of HOSTED_MCP_APPS) {
    include(app.id, app.label, connections.has(app.id), app.id, { kind: "hosted", id: app.id });
  }
  if (messaging) {
    for (const id of IM_CHANNELS) {
      include(id, t(`imChannels.${id}`), connections.has(id), id, { kind: "messaging", id });
    }
  }
  for (const id of NATIVE_OFFICE_APPS) {
    include(id, t(`nativeOffice.${id}`), connections.has(id), id, { kind: "office", id });
  }
  include("email", t("email.title"), connections.has("email"), "email", { kind: "email", id: "email" });
  include("codehub", "CodeHub", connections.has("codehub"), "codehub", { kind: "codehub", id: "codehub" });
  for (const app of DESKTOP_APPS) {
    include(app.id, app.name, connections.has(app.id), app.id, { kind: "desktop-app", id: app.id });
  }
  for (const app of nativeProducts(instances)) {
    const product = app.external?.id ?? `cli-${app.id}`;
    for (const { definition, instance } of app.sources) {
      include(
        definition.instanceId,
        app.name,
        Boolean(instance?.cliConnected || connections.has(definition.instanceId)),
        product,
        { kind: "native", id: definition.instanceId },
      );
    }
  }
  for (const app of dynamicApps) {
    for (const source of app.sources) {
      if (!source.update || source.revoked || source.enabled === false || !source.version || !source.available) continue;
      const version = source.available;
      const reauthorize = source.reauthorize ?? Boolean(source.bot || source.connected);
      const existing = byProduct.get(app.id);
      if (existing) {
        existing.sourceCount += 1;
        existing.reauthorize = Boolean(existing.reauthorize || reauthorize);
        if (source.addedCapabilities?.length) existing.addedCapabilities = [...new Set([...(existing.addedCapabilities ?? []), ...source.addedCapabilities])];
        continue;
      }
      byProduct.set(app.id, {
        id: source.key,
        product: app.id,
        name: app.name,
        current: source.version,
        version,
        reauthorize, addedCapabilities: source.addedCapabilities,
        sourceCount: 1,
        detailTarget: { kind: "dynamic", id: app.id },
      });
    }
  }

  const items = [...byProduct.values()];
  const failed = new Set(input.failedSources);
  let publicReady = false;
  let enterpriseNetworkOnly = true;
  for (const [id, status] of Object.entries(versions)) {
    if (!status?.offline) {
      if (status?.configured && isPublicConnectorId(id)) publicReady = true;
      continue;
    }
    if (isEnterpriseConnectorId(id)) {
      failed.add("enterprise");
      if (status.problem && !["companyNetwork", "openxOffline", "dns", "timeout", "proxy", "gateway"].includes(status.problem)) {
        enterpriseNetworkOnly = false;
      }
    } else failed.add("public");
  }
  const offline = items.length === 0 && (fetchFailed || failed.size > 0);
  const result = { count: items.length, items, offline };
  if (!offline || fetchFailed || failed.size !== 1) return result;
  if (failed.has("public")) return { ...result, offlineSource: "public" };
  return publicReady && enterpriseNetworkOnly ? { ...result, offlineSource: "enterprise" } : result;
}

function inferServerConnections(servers: readonly McpServerListing[]): Set<string> {
  const connected = new Set<string>();
  const hosted = hostedConnections(servers);
  for (const [id, on] of Object.entries(hosted)) {
    if (on) connected.add(id);
  }
  for (const server of servers) {
    if (server.enabled === false) continue;
    if (server.connectorId) connected.add(server.connectorId);
    const office = nativeOfficeApp(server as { command?: unknown; args?: unknown });
    if (office) connected.add(office);
    if (isWorkBuddyServer(server)) connected.add("workbuddy-desktop");
    if (isCodeAIServer(server)) connected.add("codeai-desktop");
    const peer = DESKTOP_PEERS.find(id => isDesktopPeerServer(server, id));
    if (peer) connected.add(peer);
    if (server.name === "codehub" || server.name.startsWith("codehub-")) connected.add("codehub");
  }
  return connected;
}

function isAuthOrMissingError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404 || error.status === 503);
}

export async function refreshConnectorUpdates(options?: {
  force?: boolean;
  instances?: readonly InstanceInfo[];
  messaging?: boolean;
}): Promise<ConnectorUpdatesSnapshot> {
  const force = Boolean(options?.force);
  const instances = options?.instances ?? lastMonitorContext.instances;
  const messaging = options?.messaging ?? lastMonitorContext.messaging;
  if (typeof window !== "undefined" && window.ogb?.remoteClient?.active === true) {
    emitSnapshot({ ...INITIAL_SNAPSHOT, checkedAt: Date.now() });
    return snapshot;
  }
  if (!force && inFlight) return inFlight;
  if (!force && snapshot.checkedAt !== null && Date.now() - snapshot.checkedAt < AUTO_REFRESH_MIN_MS && !snapshot.offline) {
    return snapshot;
  }

  emitSnapshot({ ...snapshot, checking: true });
  let run!: Promise<ConnectorUpdatesSnapshot>;
  run = (async (): Promise<ConnectorUpdatesSnapshot> => {
    try {
      const mcp = await api<{
        servers?: McpServerListing[];
        connectorPackages?: boolean;
        enterpriseConnectorPackages?: boolean;
      }>("/api/mcp/servers", { background: !force, timeoutMs: 15_000 });
      const packages = {
        public: mcp?.connectorPackages === true,
        enterprise: mcp?.enterpriseConnectorPackages === true,
      };
      const servers = Array.isArray(mcp?.servers) ? mcp.servers : [];
      const connections = inferServerConnections(servers);
      const emailInventory = await preloadConnectedApps(false, !force).catch(() => null);
      if (emailInventory?.services.email?.connected) connections.add("email");

      let fetchFailed = false;
      const failedSources = new Set<"public" | "enterprise">();
      const versions: Record<string, ConnectorPackageStatus> = {};
      const fetches: Promise<void>[] = [];

      const readPackages = (source: "public" | "enterprise") =>
        api<{ packages?: Record<string, ConnectorPackageStatus> }>(
          `/api/connector-packages?includeAvailable=1&source=${source}${force ? "&refresh=1" : ""}`,
          { background: !force, timeoutMs: 45_000 },
        ).then(result => {
          if (result?.packages) Object.assign(versions, result.packages);
        }).catch(error => {
          if (isAuthOrMissingError(error)) return;
          if (error instanceof ApiError) fetchFailed = true;
          else failedSources.add(source);
        });

      if (packages.public) fetches.push(readPackages("public"));
      if (packages.enterprise) fetches.push(readPackages("enterprise"));

      let dynamicApps: DynamicAppUpdateInput[] = [];
      let dynamicSupported = false;
      fetches.push(
        api<{ apps?: DynamicAppUpdateInput[] }>("/api/managed-apps", {
          background: !force,
          timeoutMs: 45_000,
          ...(force ? { method: "POST", body: JSON.stringify({ action: "refresh", manual: true }) } : {}),
        }).then(result => {
          if (Array.isArray(result?.apps)) {
            dynamicApps = result.apps;
            dynamicSupported = result.apps.length > 0;
          }
        }).catch(() => {}),
      );

      await Promise.all(fetches);
      const supported = packages.public || packages.enterprise || dynamicSupported;
      if (!supported) {
        emitSnapshot({ count: 0, items: [], offline: false, checking: false, supported: false, checkedAt: Date.now() });
        return snapshot;
      }
      const summary = summarizeConnectorUpdates({
        versions,
        packages,
        connections,
        instances,
        dynamicApps,
        messaging,
        fetchFailed,
        failedSources,
      });
      emitSnapshot({
        ...summary,
        checking: false,
        supported: true,
        checkedAt: Date.now(),
      });
      return snapshot;
    } catch (error) {
      if (isAuthOrMissingError(error)) {
        emitSnapshot({ count: 0, items: [], offline: false, checking: false, supported: false, checkedAt: Date.now() });
        return snapshot;
      }
      emitSnapshot({
        count: 0,
        items: [],
        offline: snapshot.supported,
        checking: false,
        supported: snapshot.supported,
        checkedAt: Date.now(),
      });
      return snapshot;
    } finally {
      if (inFlight === run) inFlight = null;
    }
  })();
  inFlight = run;
  return run;
}

export function syncConnectorUpdatesFromPanel(input: SummarizeConnectorUpdatesInput & { ready: boolean }): void {
  if (!input.ready) return;
  const supported = input.packages.public || input.packages.enterprise || Boolean(input.dynamicApps?.length);
  const summary = summarizeConnectorUpdates(input);
  emitSnapshot({
    ...summary,
    checking: false,
    supported,
    checkedAt: Date.now(),
  });
}

export function getConnectorUpdatesSnapshot(): ConnectorUpdatesSnapshot {
  return snapshot;
}

export function subscribeConnectorUpdates(listener: () => void): () => void {
  snapshotListeners.add(listener);
  return () => { snapshotListeners.delete(listener); };
}

export function useConnectorUpdates(): ConnectorUpdatesSnapshot {
  return useSyncExternalStore(subscribeConnectorUpdates, getConnectorUpdatesSnapshot, getConnectorUpdatesSnapshot);
}

export function useConnectorUpdatesMonitor(options: {
  enabled: boolean;
  instances: readonly InstanceInfo[];
  messaging: boolean;
}): void {
  const { enabled, instances, messaging } = options;
  const { offline } = useConnectorUpdates();
  lastMonitorContext = { instances, messaging };

  useEffect(() => {
    if (!enabled) return;
    void refreshConnectorUpdates({ instances, messaging });
  }, [enabled, instances, messaging]);

  useEffect(() => {
    if (!enabled) return;
    const onOnline = () => {
      void refreshConnectorUpdates({ force: snapshot.offline, instances: lastMonitorContext.instances, messaging: lastMonitorContext.messaging });
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (snapshot.checkedAt === null || Date.now() - snapshot.checkedAt >= VISIBILITY_REFRESH_MS) {
        void refreshConnectorUpdates({ instances: lastMonitorContext.instances, messaging: lastMonitorContext.messaging });
      }
    };
    window.addEventListener?.("online", onOnline);
    document.addEventListener?.("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener?.("online", onOnline);
      document.removeEventListener?.("visibilitychange", onVisibility);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !offline) return;
    const timers = OFFLINE_RETRY_DELAYS_MS.map(delay => window.setTimeout(() => {
      void refreshConnectorUpdates({ instances: lastMonitorContext.instances, messaging: lastMonitorContext.messaging });
    }, delay));
    return () => { timers.forEach(timer => window.clearTimeout(timer)); };
  }, [enabled, offline]);
}

subscribeBatchUpgrade(() => {
  const current = getBatchUpgradeStatus();
  const finished = lastBatchRunning && !current.running;
  lastBatchRunning = current.running;
  if (finished && snapshot.supported) {
    void refreshConnectorUpdates({ force: true, instances: lastMonitorContext.instances, messaging: lastMonitorContext.messaging });
  }
});

export function setPendingPluginsIntent(intent: Omit<PendingPluginsIntent, "nonce">): PendingPluginsIntent {
  pendingIntent = { ...intent, nonce: ++intentNonce };
  emitIntent();
  return pendingIntent;
}

export function clearPendingPluginsIntent(): void {
  if (!pendingIntent) return;
  pendingIntent = null;
  emitIntent();
}

export function getPendingPluginsIntent(): PendingPluginsIntent | null {
  return pendingIntent;
}

export function subscribePendingPluginsIntent(listener: () => void): () => void {
  intentListeners.add(listener);
  return () => { intentListeners.delete(listener); };
}

export function usePendingPluginsIntent(): PendingPluginsIntent | null {
  return useSyncExternalStore(subscribePendingPluginsIntent, getPendingPluginsIntent, getPendingPluginsIntent);
}

/** Test-only helper to restore module state cleanly between isolated unit/DOM tests. */
export function setConnectorUpdatesSnapshotForTest(next: Partial<ConnectorUpdatesSnapshot>): void {
  inFlight = null;
  snapshot = { ...INITIAL_SNAPSHOT, ...next };
  for (const listener of snapshotListeners) listener();
}

export function resetConnectorUpdatesForTest(): void {
  inFlight = null;
  snapshot = INITIAL_SNAPSHOT;
  pendingIntent = null;
  lastMonitorContext = { instances: [], messaging: false };
  lastBatchRunning = false;
  for (const listener of snapshotListeners) listener();
  for (const listener of intentListeners) listener();
}
