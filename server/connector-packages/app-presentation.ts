import { resolveAccountPermission } from "../../shared/app-capabilities.ts";
import { packageCapabilities, type AppEntry, type DynamicPackage, type readPair } from "./app-catalog.ts";
import { reconcileConnectorUpgrade, type AppBot, type InstalledItem, type StoredInstance, type V4StorageState } from "./app-host-state.ts";
import type { ConnectorProblem } from "../../shared/connector-packages.ts";

export function updateImpact(source: "public" | "enterprise", state: V4StorageState, current: DynamicPackage, next: DynamicPackage) {
  const known = new Set(packageCapabilities(current).map(c => c.id));
  const addedCapabilities = packageCapabilities(next).filter(c => !known.has(c.id)).map(c => c.name);
  const diff = reconcileConnectorUpgrade(structuredClone(state), current.id, next, source);
  return { addedCapabilities, reauthorize: diff.some(item => item.needsReReview.length > 0) };
}

export function presentApps(view: {
  kind: "enterprise" | "public"; catalog?: ReturnType<typeof readPair>; state?: V4StorageState;
  online: boolean; problem?: ConnectorProblem;
  get(id: string): InstalledItem | undefined;
  load(record: InstalledItem): DynamicPackage | undefined;
  usable(id: string): AppEntry | undefined;
  allowed(pkg: DynamicPackage): boolean;
  candidate(sha: string): DynamicPackage | undefined;
  account(inst: StoredInstance, pkg: DynamicPackage, botId?: string): StoredInstance | undefined;
}, bots: AppBot[]) {
  const apps = (view.catalog?.apps ?? []).map(app => ({ ...app, connectors: [...app.connectors] }));
  for (const record of view.state?.installed ?? []) {
    if (view.catalog?.entries.has(record.entry.id)) continue;
    let app = apps.find(candidate => candidate.id === record.appId);
    if (!app) {
      app = { id: record.appId, name: record.name, description: "", category: "other", connectors: [] };
      apps.push(app);
    }
    app.connectors.push({ id: record.entry.id, type: record.type });
  }
  return apps.flatMap(app => {
    const sources = app.connectors.flatMap(link => {
      if (view.catalog?.entries.get(link.id)?.format === "legacy") return [];
      const current = view.get(link.id);
      const offer = view.usable(link.id);
      const online = view.online;
      if (!online && !current) return [];
      const pkg = current && view.load(current);
      const allowed = !!pkg && !!offer && view.allowed(pkg);
      const allGrants = current ? Object.values(view.state?.grants ?? {}).filter(g => g.connectorId === link.id) : [];
      const activeGrants = allGrants.filter(g => !g.suspended && Object.values(g.capabilities).some(Boolean));
      const primaryGrant = activeGrants[0];
      const primaryInst = primaryGrant ? view.state?.instances[primaryGrant.instanceId] : undefined;
      const caps = pkg ? packageCapabilities(pkg) : [];
      const botGrants = current && pkg
        ? allGrants.map(g => {
            const inst = view.state?.instances[g.instanceId];
            return {
              botId: g.botId,
              instanceId: g.instanceId,
              account: inst?.accountIdentity,
              status: inst?.status ?? ("missing" as const),
              suspended: g.suspended,
              capabilities: { ...g.capabilities }, grantInstance: g.grantInstance,
              pendingCapabilities: caps.filter(c => !g.knownCapabilityIds.includes(c.id) && !g.capabilities[c.id]).map(c => c.id),
            };
          })
        : [];
      const next = offer && current?.entry.sha256 !== offer.sha256 && view.candidate(offer.sha256);
      const impact = pkg && next && view.state ? updateImpact(view.kind, view.state, pkg, next) : undefined;
      const instances = pkg ? Object.values(view.state?.instances ?? {}).filter(i => i.connectorId === link.id).map(i => {
        const scoped = view.account(i, pkg);
        return {
          instanceId: i.instanceId, accountIdentity: i.accountIdentity, accountLabel: i.accountLabel,
          browserProfileId: i.browserProfileId, ownerBotId: i.ownerBotId, shared: i.allowSharedPersonalBots,
          status: scoped ? i.status : "expired", readOnly: !!scoped?.readOnly,
          unavailableBots: bots.filter(bot => !view.account(i, pkg, bot.id)).map(bot => bot.id),
          denied: caps.filter(c => resolveAccountPermission(scoped, c) === "denied").map(c => c.id),
        };
      }) : [];
      return [{
        ...impact, instances, defaultInstanceId: view.state?.defaultInstanceByConnector[link.id],
        key: view.kind + ":" + link.id,
        type: link.type,
        version: current?.entry.version,
        digest: current?.entry.sha256,
        revoked: !!current && !pkg,
        installState: (current ? "installed" : "uninstalled") as "installed" | "uninstalled",
        enabled: current?.enabled,
        connectionState: current?.connectionState ?? ("disconnected" as const),
        allowed,
        url: pkg && pkg.type !== "skill" ? pkg.config.url : undefined,
        description: pkg?.description,
        routingHint: pkg?.routingHint,
        capabilities: caps,
        write: pkg?.type === "web" && !!pkg.config.submit,
        tools: pkg?.type === "mcp" ? pkg.config.tools : undefined,
        available: online ? offer?.version : undefined,
        problem: view.problem,
        update: online && !!offer && !!current && current.entry.sha256 !== offer.sha256,
        connected: allowed && !!current?.enabled && current.connectionState === "connected" && activeGrants.length > 0,
        bot: primaryGrant?.botId,
        bots: activeGrants.map(g => g.botId),
        account: primaryInst?.accountIdentity,
        instanceId: primaryGrant?.instanceId,
        botGrants,
      }];
    });
    return sources.length
      ? [{
          id: view.kind + ":" + app.id,
          name: app.name,
          description: app.description,
          category: app.category,
          connected: sources.some(s => s.connected),
          update: sources.some(s => s.update),
          sources,
        }]
      : [];
  });
}
