import { NativeOfficeCard, NATIVE_OFFICE_APPS } from "./NativeOfficeCard";
import { CodeHubCard } from "./CodeHub";
import type { NativeOfficeApp } from "../../shared/native-office";
import { LegacyConnectionsContext } from "./LegacyConnections";
import { useBatchUpgrade, type UpgradeTarget } from "./BatchUpgrade";
import { CatalogCounts, CatalogFilters } from "./AppCatalogToolbar";
import { appCaption, CatalogIssues, CatalogQuotaAlerts, CatalogUpdates } from "./AppCatalogRow";
import { LocalAiAppSlots } from "./LocalAiAppSlots";
import { LocalAiConnectedSessions } from "./LocalAiConnectedSessions";
import { LocalAiQuotaPopover } from "./LocalAiQuotaPopover";
import { checkinSummary, useLocalAiQuotaOverview, type DesktopActivity, type LocalAiProductDescriptor, type ReportDesktopActivity } from "@/lib/local-ai-apps";
import type { LocalAiQuickGlanceItem } from "../../shared/local-ai-apps";
import {
  clearPendingPluginsIntent,
  getPendingPluginsIntent,
  syncConnectorUpdatesFromPanel,
  usePendingPluginsIntent,
  type ConnectorUpdateDetailTarget,
} from "@/lib/connector-updates";
import { availableUpdate, ProductSources, ProductWays, useCatalogVersions } from "./ProductSources";
import { useDynamicApps, DynamicAppCard, DynamicAppDetail, type DynamicApp } from "./DynamicApps";
import { mcpHealth } from "./McpServerList";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, RefreshCw, X } from "lucide-react";
import type { Bot, InstanceInfo } from "@/state/store";
import { useStoreActions, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { glassPopupFrameStyle } from "@/lib/glass-popup";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { isConnectorToolGrantShape } from "@/lib/connector-grants";
import { connectedInventoryCopy, type ConnectorStatus } from "@/lib/connector-status";
import { McpServersPanel } from "./McpServersPanel";
import { ConnectorPackage } from "./ConnectorPackage";
import { HOSTED_MCP_APPS, hostedMcpApp, ownMcpServer, type HostedApp, type HostedConnections } from "@/lib/hosted-mcp-apps";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import { matchesCatalogSearch } from "../../shared/app-suggestions";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import type { ImChannelId } from "../../shared/im-channels";
import { IM_CHANNELS, IM_KEYWORDS, ImChannelCard, ImChannelRow, useChannelStates } from "./ImChannelCard";
import { EmailCard } from "./EmailCard";
import { SavedKeysReset } from "./SavedKeysReset";
import { botAppScope } from "@/lib/bot-app-access";
import { AppGrantPrompt, botsForApps, useAppGrants } from "./AppGrantPrompt";
import { AppsSection } from "./AppsSection";
import { NativeCliAppCard, NativeCliCapabilities, NativeCliProductIcon, nativeCliTips } from "./NativeCliAppCard";
import { DesktopAppCapabilities, DesktopAppCard, DesktopAppIcon, desktopAppTips } from "./DesktopAppCard";
import { ConnectionHeader, ConnectionList, ConnectionTips } from "./DesktopConnections";
import { CodexConnectionDetail } from "./CodexConnectionDetail";
import { AppDetailAfterStatus, AppDetailSection } from "./AppDetailSection";
import { DESKTOP_APPS, type DesktopAppId } from "../../shared/desktop-apps";
import { nativeCliName } from "@/lib/native-cli-name";
import { nativeProducts } from "@/lib/native-products";
import { nativeApp, type NativeAppDefinition } from "../../shared/native-cli";
import { isEnterpriseConnectorId } from "../../shared/connector-packages";
import type { ConnectorSetup } from "@/lib/app-catalog-cache";
export { ServiceIcon, type ToolkitCard } from "./ServiceIcon";
export { preloadConnectedApps, type ConnectorInventory } from "@/lib/connected-apps";
export type { CatalogPagination, ConnectorSetup } from "@/lib/app-catalog-cache";
export const USED_BY_AVATAR_SIZE = 16;

const NO_SERVICES: Record<string, ConnectorStatus> = {};

export function disconnectAccountConfirmation(
  service: string,
  account: { id: string; alias?: string },
) {
  const identity = account.alias ? `“${account.alias}” (${account.id})` : `“${account.id}”`;
  return t("connectors.disconnectConfirm", { identity, service });
}

export function botsWithLimitedServiceTools(bots: Bot[], instances: InstanceInfo[], slug: string): Bot[] {
  return bots.filter((bot) => {
    if (bot.hidden || (bot.connectorScopes && !Object.hasOwn(bot.connectorScopes.apps, slug))) return false;
    if (!instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)
      ?.capabilities?.emailMcp) return false;
    const record: unknown = bot.connectorTools;
    if (!record || typeof record !== "object" || Array.isArray(record)) return false;
    const grant = (record as Record<string, unknown>)[slug];
    if (grant === undefined) return true;
    return !isConnectorToolGrantShape(grant) || grant.tools !== "*";
  });
}

/** Matches search within the selected category, or connections not yet known to be disconnected. */
export function hostedShown(app: HostedApp, search: string, filter: AppsFilter, connected: HostedConnections | null, attention = false, update = false): boolean {
  const matches = !search || `${app.label} ${appCaption(app.id)} ${app.keywords} ${t(app.description)}`.toLowerCase().includes(search.toLowerCase().trim());
  return matches && (filter === "all" || filter === app.category || (filter === "connected" && connected?.[app.id] === true) || (filter === "attention" && attention) || (filter === "updates" && update));
}


export function connectorSetupNotice(state: {
  configured: boolean;
  stale: boolean;
  setup: ConnectorSetup | undefined;
  remoteClient: boolean;
}): { key: LocaleKey; tone: "info" | "warning" } | null {
  if (state.configured || state.stale) return null;
  if (state.setup === "needs-setup") {
    return { key: state.remoteClient ? "connectors.setupNeededRemote" : "connectors.setupNeeded", tone: "info" };
  }
  return { key: "connectors.notConfigured", tone: "warning" };
}

type AppCategory = "company" | "messaging" | "meetings" | "travel" | "food" | "email" | "developer-tools" | "other";
const officeCategory = (id: NativeOfficeApp): AppCategory => id === "tmeet" ? "meetings" : "company";
export type AppsFilter = "all" | "connected" | "attention" | "updates" | "mcp" | "local-ai" | AppCategory;

const APP_CATEGORIES: readonly { id: AppCategory | "local-ai"; label: LocaleKey }[] = [
  { id: "messaging", label: "imChannels.title" },
  { id: "email", label: "apps.filter.email" },
  { id: "local-ai", label: "piAgent.cliApps" },
  { id: "developer-tools", label: "apps.category.developerTools" },
  { id: "company", label: "apps.filter.company" },
  { id: "meetings", label: "apps.filter.meetings" },
  { id: "travel", label: "apps.filter.travel" },
  { id: "food", label: "apps.filter.food" },
];

export const APPS_PREVIEW_COUNT = 48;

type AppDetail = { kind: "native"; definition: NativeAppDefinition } | { kind: "hosted"; app: HostedApp }
  | { kind: "dynamic"; app: DynamicApp }
  | { kind: "messaging"; id: ImChannelId }
  | { kind: "codehub" }
  | { kind: "office"; id: NativeOfficeApp } | { kind: "desktop-app"; id: DesktopAppId } | { kind: "email" } | { kind: "mcp"; server: McpServerListing };

const appDetailName = (detail: AppDetail) => detail.kind === "native" ? nativeCliName(detail.definition.name)
  : detail.kind === "dynamic" ? detail.app.name
  : detail.kind === "hosted" ? detail.app.label : detail.kind === "office" ? t(`nativeOffice.${detail.id}`)
  : detail.kind === "desktop-app" ? DESKTOP_APPS.find(app => app.id === detail.id)!.name
  : detail.kind === "messaging" ? t(`imChannels.${detail.id}`)
  : detail.kind === "codehub" ? "CodeHub" : detail.kind === "email" ? t("email.title") : detail.server.name;

function resolveDetailTarget(target: ConnectorUpdateDetailTarget, dynamicApps: readonly DynamicApp[] = []): AppDetail | null {
  switch (target.kind) {
    case "hosted": {
      const app = HOSTED_MCP_APPS.find(item => item.id === target.id);
      return app ? { kind: "hosted", app } : null;
    }
    case "native": {
      const definition = nativeApp(target.id);
      return definition ? { kind: "native", definition } : null;
    }
    case "desktop-app":
      return DESKTOP_APPS.some(item => item.id === target.id) ? { kind: "desktop-app", id: target.id } : null;
    case "office":
      return NATIVE_OFFICE_APPS.includes(target.id) ? { kind: "office", id: target.id } : null;
    case "email":
      return { kind: "email" };
    case "codehub":
      return { kind: "codehub" };
    case "messaging":
      return IM_CHANNELS.includes(target.id) ? { kind: "messaging", id: target.id } : null;
    case "dynamic": {
      const app = dynamicApps.find(item => item.id === target.id);
      return app ? { kind: "dynamic", app } : null;
    }
  }
}



export function botsUsingService(bots: Bot[], instances: InstanceInfo[], slug: string): Bot[] {
  return botsForApps(bots, instances).filter((bot) => botAppScope(bot, slug) !== null);
}

export function PluginsPanel() {
  const surface = useStoreSelector((state) => state.pluginsSurface);
  const instances = useStoreSelector((state) => state.instances);
  const { refreshInstances } = useStoreActions();
  const dispatch = useStoreDispatch();
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null), backButtonRef = useRef<HTMLButtonElement>(null);
  const listPosition = useRef(0), detailTrigger = useRef<HTMLElement | null>(null);
  const initialDetail = useStoreSelector(state => state.pluginsDetail);
  const pendingIntent = usePendingPluginsIntent();
  const [detail, setDetail] = useState<AppDetail | null>(() => {
    if (initialDetail === "github") {
      const app = HOSTED_MCP_APPS.find(item => item.id === initialDetail);
      return app ? { kind: "hosted", app } : null;
    }
    const definition = initialDetail && nativeApp(initialDetail);
    if (definition) return { kind: "native", definition };
    const intentTarget = getPendingPluginsIntent()?.detailTarget;
    return intentTarget ? resolveDetailTarget(intentTarget) : null;
  });
  const currentDetail = useRef(detail); currentDetail.current = detail;
  const [typed, setSearch] = useState("");
  const search = useDeferredValue(typed).trim().toLowerCase();
  const [appsFilter, setAppsFilter] = useState<AppsFilter>(() => getPendingPluginsIntent()?.filter ?? "all");
  const [hostedConnected, setHostedConnected] = useState<HostedConnections | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerListing[]>([]);
  const [packages, setPackages] = useState<{ public: boolean; enterprise: boolean; discovery?: boolean }>();
  const [startAdding, setStartAdding] = useState(false);
  const [managerBusy, setManagerBusy] = useState(false);
  const [issues, setIssues] = useState<Set<string>>(() => new Set());
  const reportIssue = useCallback((id: string, needsAttention: boolean) => {
    setIssues(current => {
      if (current.has(id) === needsAttention) return current;
      const next = new Set(current);
      if (needsAttention) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const [cardsRefresh, setCardsRefresh] = useState(0);
  const [checkinRefresh, setCheckinRefresh] = useState(0);
  const [forceCatalog, setForceCatalog] = useState(0);
  const dynamic = useDynamicApps(cardsRefresh, forceCatalog);
  const { versions, ready: versionsReady, record } = useCatalogVersions(packages?.public === true, cardsRefresh, packages?.enterprise, forceCatalog);
  const waitingForCatalog = packages?.discovery && versions.codehub?.offline;
  useEffect(() => {
    if (!packages?.discovery) return;
    const retry = () => setCardsRefresh(value => value + 1);
    const reconnect = () => {
      if (waitingForCatalog) setForceCatalog(value => value + 1);
      retry();
    };
    window.addEventListener("online", reconnect);
    const timers = waitingForCatalog ? [65000, 195000, 445000].map(delay => window.setTimeout(retry, delay)) : [];
    return () => {
      window.removeEventListener("online", reconnect);
      timers.forEach(timer => window.clearTimeout(timer));
    };
  }, [packages?.discovery, waitingForCatalog]);
  const [officeConnected, setOfficeConnected] = useState<Partial<Record<NativeOfficeApp, boolean>>>({});
  const [codeHubConnected, setCodeHubConnected] = useState<boolean | null>(null);
  const [emailConnected, setEmailConnected] = useState<boolean | null>(null);
  const [workbuddyConnected, setWorkbuddyConnected] = useState<boolean | null>(null);
  const [desktopActivity, setDesktopActivity] = useState<Record<string, DesktopActivity>>({});
  const reportActivity = useCallback<ReportDesktopActivity>((id, sessions, signin) => {
    setDesktopActivity(previous => ({ ...previous, [id]: { sessions, checkin: checkinSummary(signin) } }));
  }, []);
  const [codeaiConnected, setCodeaiConnected] = useState<boolean | null>(null);
  const [peerConnected, setPeerConnected] = useState<Record<string, boolean>>({});
  const desktopConnection = (id: string) => id === "workbuddy-desktop" ? setWorkbuddyConnected : id === "codeai-desktop" ? setCodeaiConnected : (connected: boolean) => setPeerConnected(previous => previous[id] === connected ? previous : { ...previous, [id]: connected });
  const team = useStoreSelector(state => Boolean(state.config?.team));
  const localOwner = useOwnerOrAdmin() === true && window.ogb?.remoteClient?.active !== true;
  const messaging = localOwner && !team;
  const categories = APP_CATEGORIES.filter(({ id }) => id !== "messaging" || messaging);
  const dynamicApps = dynamic.apps.map(app => ({
    app, category: APP_CATEGORIES.find(item => item.id === app.category)?.id ?? "other" as const,
  })).filter(({ category }) => category !== "messaging" || messaging);
  if (dynamicApps.some(({ category }) => category === "other")) categories.push({ id: "other", label: "hub.other" });
  const [channelStates, updateChannel] = useChannelStates(messaging && !detail && surface !== "mcp", cardsRefresh);
  const channels = messaging ? IM_CHANNELS : [];
  const requested = surface === "apps" ? appsFilter : surface;
  const filter: AppsFilter = requested === "messaging" && !messaging ? "all" : requested;
  const attention = new Set(issues);
  for (const id of channels) if (channelStates[id] === "failed") attention.add(id);
  for (const server of mcpServers) {
    const app = hostedMcpApp(server);
    if (app && !hostedConnected?.[app.id] && mcpHealth(server) === "attention") attention.add(app.id);
  }
  const cliApps = nativeProducts(instances);
  const desktopConnected = (id: DesktopAppId) => id === "workbuddy-desktop" ? workbuddyConnected : id === "codeai-desktop" ? codeaiConnected : peerConnected[id];
  const connections = new Set<string>();
  const targets: UpgradeTarget[] = [];
  const updates = new Set<string>();
  const pending = (id: string) => !!availableUpdate(versions[id], connections.has(id));
  function include(id: string, name: string, connected: boolean | null | undefined, product = id, hosted = false) {
    if (connected) connections.add(id);
    if (!(isEnterpriseConnectorId(id) ? packages?.enterprise : packages?.public)) return;
    const status = versions[id];
    const version = availableUpdate(status, !!connected);
    if (!status || !version) return;
    updates.add(product);
    targets.push({ id, product, name, version, current: status.installed?.version, hosted });
  }
  for (const app of HOSTED_MCP_APPS) include(app.id, app.label, hostedConnected?.[app.id], app.id, true);
  for (const id of channels) include(id, t(`imChannels.${id}`), channelStates[id] === "connected");
  for (const id of NATIVE_OFFICE_APPS) include(id, t(`nativeOffice.${id}`), officeConnected[id] && !issues.has(id));
  include("email", t("email.title"), emailConnected);
  include("codehub", "CodeHub", codeHubConnected);
  for (const app of DESKTOP_APPS) include(app.id, app.name, desktopConnected(app.id));
  for (const app of cliApps) {
    for (const { definition, instance } of app.sources)
      include(definition.instanceId, nativeCliName(definition.name), instance?.cliConnected, app.external?.id ?? "cli-" + app.id);
  }
  for (const { app } of dynamicApps) {
    for (const source of app.sources) {
      if (!source.update || source.revoked || source.enabled === false || !source.version || !source.digest || !source.available) continue;
      updates.add(app.id);
      targets.push({ id: source.key, product: app.id, name: app.name + " · " + t(source.type === "skill" ? "managed.skill" : source.type === "web" ? "managed.web" : "managed.mcp"),
        version: source.available, current: source.version, digest: source.digest, reauthorize: source.reauthorize ?? (!!source.bot || source.connected), addedCapabilities: source.addedCapabilities });
    }
  }
  const shownHosted = new Set(HOSTED_MCP_APPS.filter(app => hostedShown(app, search, filter, hostedConnected, attention.has(app.id), updates.has(app.id))).map(app => app.id));
  const shown = (id: string, words: string, connected: boolean | null, category: AppCategory | "local-ai") =>
    (!search || (words + " " + appCaption(id)).toLowerCase().includes(search))
    && (filter === "all" || filter === category || filter === "connected" && connected === true || filter === "attention" && attention.has(id) || filter === "updates" && updates.has(id));
  const shownDynamic = dynamicApps.filter(({ app, category }) => shown(app.id, app.name + " " + app.description, app.connected, category));
  const dynamicCards = (id: string) => shownDynamic.filter(item => item.category === id).map(({ app }) =>
    <DynamicAppCard key={app.id} app={app} onOpen={() => openDetail({ kind: "dynamic", app })} />);
  const shownChannels = channels.filter(id => shown(id, IM_KEYWORDS[id] + " " + t("imChannels.title") + " 消息渠道 messaging channels", channelStates[id] === "connected", "messaging"));
  const showEmail = shown("email", "email mail imap smtp mailbox " + t("email.title") + " " + t("email.description"), emailConnected, "email");
  const discovered = (id: string) => !isEnterpriseConnectorId(id) || connections.has(id)
    || !!packages && (!packages.discovery || !!versions[id]?.installed || !!versions[id]?.available);
  const shownOffice = NATIVE_OFFICE_APPS.filter(id => discovered(id) && shown(id, [id, t(`nativeOffice.${id}`), t(`nativeOffice.${id}Description`)].join(" "), !!officeConnected[id] && !issues.has(id), officeCategory(id)));
  const showCodeHub = discovered("codehub") && shown("codehub", "CodeHub MR Issue 代码仓 合并请求 merge request repository", codeHubConnected, "company");
  const pairedCli = (id: DesktopAppId) => cliApps.find(app => app.external?.id === id)?.preferred;
  const shownClis = cliApps.filter(({ id, name, sources, preferred, external }) => {
    if (external) return false;
    const words = [name, t("piAgent.cliApps"), id === "grok" ? "cursor-agent agent" : id === "workbuddy-code" ? "cbc codebuddy-code" : "",
      ...sources.flatMap(({ definition }) => [definition.name, nativeCliName(definition.name), definition.command, appCaption("cli-" + definition.instanceId),
        t(definition.source === "cli" ? "nativeCli.cliGroup" : "nativeCli.desktopGroup")])];
    return shown("cli-" + id, words.join(" "), preferred.instance?.cliConnected === true, "local-ai");
  }).sort((a, b) => b.sources.length - a.sources.length);
  const shownDesktopApps = DESKTOP_APPS.filter(app => {
    const cli = pairedCli(app.id);
    const keywords = cli ? [cli.definition.command, cli.definition.name, t("nativeCli.cliGroup")] : [];
    return shown(app.id, [app.name, app.keywords, t("desktopApps.group"), t("piAgent.cliApps"), ...keywords].join(" "),
      !!desktopConnected(app.id) || !!cli?.instance?.cliConnected, "local-ai");
  });
  const ownServers = mcpServers.filter(ownMcpServer);
  const attentionCount = attention.size + ownServers.filter(server => mcpHealth(server) === "attention").length;
  const ownServerShown = (server: McpServerListing) => filter === mcpHealth(server) && matchesCatalogSearch(`${server.name} ${isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ")}`, search);
  const connectedCount = HOSTED_MCP_APPS.filter((app) => hostedConnected?.[app.id] === true).length + ownServers.filter(server => mcpHealth(server) === "connected").length
    + Number(codeHubConnected === true) + channels.filter(id => channelStates[id] === "connected").length
    + NATIVE_OFFICE_APPS.filter(id => officeConnected[id] === true && !issues.has(id)).length + Number(emailConnected === true) + DESKTOP_APPS.filter(app => desktopConnected(app.id) || pairedCli(app.id)?.instance?.cliConnected).length
    + cliApps.filter(({ preferred, external }) => !external && preferred.instance?.cliConnected === true).length
    + dynamicApps.filter(({ app }) => app.connected).length;
  const hasOtherCards = shownHosted.size > 0 || showEmail || showCodeHub || shownOffice.length > 0 || shownChannels.length > 0
    || ownServers.some(ownServerShown);
  const hasCards = hasOtherCards || shownClis.length > 0 || shownDesktopApps.length > 0 || shownDynamic.length > 0;
  const inventoryReady = hostedConnected !== null && emailConnected !== null;
  const empty = connectedInventoryCopy(inventoryReady ? "ready" : "loading");
  const appGrants = useAppGrants({ status: NO_SERVICES, emailConnected, inventoryReady: emailConnected !== null });
  const close = () => dispatch({ type: "togglePlugins", open: false });
  const openDetail = (next: AppDetail) => {
    listPosition.current = listRef.current?.scrollTop ?? 0;
    detailTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDetail(next);
  };
  const returning = useRef(false);
  const inManager = filter === "mcp";
  const chooseFilter = (next: AppsFilter, add = false) => {
    if (next === "mcp") {
      if (!detail) listPosition.current = listRef.current?.scrollTop ?? 0;
      setStartAdding(add);
      setAppsFilter(filter);
    } else {
      setAppsFilter(next);
      if (listRef.current) listRef.current.scrollTop = 0;
    }
    dispatch({ type: "togglePlugins", open: true, surface: next === "mcp" || next === "local-ai" ? next : "apps" });
  };
  const backToList = () => {
    if (inManager) {
      returning.current = true;
      dispatch({ type: "togglePlugins", open: true, surface: appsFilter === "local-ai" ? "local-ai" : "apps" });
      return;
    }
    const sites = dialogRef.current?.querySelector<HTMLButtonElement>("[data-codehub-back]");
    if (sites) { sites.click(); return; }
    setDetail(null); setCardsRefresh(value => value + 1);
  };
  const back = useRef(backToList); back.current = backToList;
  useLayoutEffect(() => {
    if (inManager) {
      if (listRef.current) listRef.current.scrollTop = 0;
      backButtonRef.current?.focus({ preventScroll: true });
      return;
    }
    if (returning.current) {
      returning.current = false;
      if (listRef.current) listRef.current.scrollTop = listPosition.current;
      dialogRef.current?.querySelector<HTMLButtonElement>('[data-apps-filter="mcp"]')?.focus({ preventScroll: true });
      return;
    }
    if (detail) backButtonRef.current?.focus({ preventScroll: true });
    else if (detailTrigger.current) {
      if (listRef.current) listRef.current.scrollTop = listPosition.current;
      if (detailTrigger.current.isConnected && !detailTrigger.current.closest("[hidden], [inert], .hidden")) detailTrigger.current.focus({ preventScroll: true });
      else dialogRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    }
  }, [detail, inManager]);

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((element) => element.getClientRects().length > 0);
    const controls = focusable();
    (controls.find((element) => element.matches("input")) ?? controls[0] ?? dialog)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("[data-upgrade-dialog]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (currentDetail.current || dialog?.querySelector("[data-mcp-back]")) { back.current(); return; }
        dispatch({ type: "togglePlugins", open: false });
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); dialog.focus(); return; }
      const first = items[0]!, last = items.at(-1)!;
      if (!items.some((element) => element === document.activeElement)) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      const target = returnFocus?.isConnected && returnFocus !== document.body && returnFocus.getClientRects().length > 0 ? returnFocus
        : [...document.querySelectorAll<HTMLElement>('[data-sidebar-nav="apps"]')].find(node => node.getClientRects().length > 0 && !node.closest("[inert]"));
      target?.focus({ preventScroll: true });
    };
  }, [dispatch]);

  const packageId = !detail || detail.kind === "mcp" || detail.kind === "dynamic" ? ""
    : detail.kind === "native" ? detail.definition.instanceId === "cursor" ? "grok" : detail.definition.instanceId
    : detail.kind === "hosted" ? detail.app.id : detail.kind === "email" || detail.kind === "codehub" ? detail.kind : detail.id;
  const product = cliApps.find(app => app.external?.id === packageId || app.sources.some(source => source.definition.instanceId === packageId));
  const selected = product?.sources.find(source => source.definition.instanceId === packageId);
  const external = product?.external;
  const sourceGroup = product && (external || product.sources.length > 1) ? {
    product: product.name,
    sources: [
      ...external ? [{ id: external.id, name: external.name + " Desktop", desktop: true, connected: !!desktopConnected(external.id) }] : [],
      ...product.sources.map(({ definition, instance }) => ({
        id: definition.instanceId, name: nativeCliName(definition.name), desktop: definition.source === "desktop", connected: !!instance?.cliConnected,
      })),
    ],
  } : undefined;
  const connectorName = (id: string) => sourceGroup?.sources.find(row => row.id === id)?.name ?? appDetailName(detail!);
  const connectorId = (definition: NativeAppDefinition) => definition.instanceId === "cursor" ? "grok" : definition.instanceId;
  let filled = false;
  const takesPrimary = (connected: boolean) => { if (connected || filled) return false; filled = true; return true; };
  const dynamicLocal = dynamicCards("local-ai");
  const localVisible = shownClis.length > 0 || shownDesktopApps.length > 0 || dynamicLocal.length > 0 || filter === "local-ai";
  const localAiSection = <div key="local-ai" hidden={!localVisible} className="min-w-0 border-b border-hairline/60 pb-3">
    <AppsSection id="apps-local-ai-title" title={t("piAgent.cliApps")}>
      {DESKTOP_APPS.map(app => <div key={app.id} className={shownDesktopApps.includes(app) ? "contents" : "hidden"}><DesktopAppCard id={app.id} refreshKey={cardsRefresh + checkinRefresh} cliConnected={pairedCli(app.id)?.instance?.cliConnected} onConnection={desktopConnection(app.id)} onActivity={reportActivity} onOpen={() => {
        const cli = pairedCli(app.id);
        const preferCli = filter === "updates" ? !pending(app.id) : !desktopConnected(app.id) && (cli?.instance?.cliConnected || cli?.detected);
        openDetail(cli && preferCli
          ? { kind: "native", definition: cli.definition } : { kind: "desktop-app", id: app.id });
      }} /></div>)}
      {shownClis.map(app => <NativeCliAppCard key={app.id} product={app} definition={app.preferred.definition} instance={app.preferred.instance}
        onOpen={() => openDetail({ kind: "native", definition: (filter === "updates" && app.sources.find(item => pending(item.definition.instanceId)) || app.preferred).definition })} />)}
      {dynamicLocal}
      {localVisible && shownClis.length === 0 && shownDesktopApps.length === 0 && !dynamicLocal.length && <div className="col-span-full flex min-h-40 flex-col items-center justify-center text-center" role="status">
        <div className="text-[14px] font-medium text-ink">{t("connectors.noAppsFound")}</div>
        <button type="button" className="mt-2 text-[13px] text-accent-text" onClick={() => setSearch("")}>{t("hub.clear")}</button>
      </div>}
    </AppsSection>
  </div>;
  const batch = useBatchUpgrade(targets, record, () => setCardsRefresh(value => value + 1));
  const catalogReady = Boolean(dynamic.ready && packages && ((!packages.public && !packages.enterprise) || versionsReady));
  const connectionsKey = [...connections].sort().join(",");
  useEffect(() => {
    if (!catalogReady || !packages) return;
    syncConnectorUpdatesFromPanel({
      ready: true,
      versions,
      packages,
      connections,
      instances,
      dynamicApps: dynamic.apps,
      messaging,
    });
  }, [catalogReady, packages, versions, connectionsKey, instances, dynamic.apps, messaging]);
  const appliedFilterNonce = useRef(0);
  const appliedDetailNonce = useRef(0);
  const appliedBatchNonce = useRef(0);
  const batchOpenRef = useRef(batch.open);
  batchOpenRef.current = batch.open;
  useEffect(() => () => { clearPendingPluginsIntent(); }, []);
  useEffect(() => {
    if (!pendingIntent) return;
    if (appliedFilterNonce.current !== pendingIntent.nonce) {
      appliedFilterNonce.current = pendingIntent.nonce;
      if (pendingIntent.filter) setAppsFilter(pendingIntent.filter);
    }
    let detailPending = false;
    if (pendingIntent.detailTarget && appliedDetailNonce.current !== pendingIntent.nonce) {
      const resolved = resolveDetailTarget(pendingIntent.detailTarget, dynamic.apps);
      if (resolved) {
        appliedDetailNonce.current = pendingIntent.nonce;
        setDetail(resolved);
      } else if (pendingIntent.detailTarget.kind === "dynamic") {
        detailPending = true;
      } else {
        appliedDetailNonce.current = pendingIntent.nonce;
      }
    }
    let batchPending = false;
    if (pendingIntent.openBatchUpgrade && appliedBatchNonce.current !== pendingIntent.nonce) {
      if (batch.hasJob || (catalogReady && targets.length > 0)) {
        appliedBatchNonce.current = pendingIntent.nonce;
        batchOpenRef.current();
      } else if (!catalogReady) {
        batchPending = true;
      } else {
        appliedBatchNonce.current = pendingIntent.nonce;
      }
    }
    if (!detailPending && !batchPending) clearPendingPluginsIntent();
  }, [pendingIntent, dynamic.apps, catalogReady, targets.length, batch.hasJob]);
  const localAiProducts = useMemo<LocalAiProductDescriptor[]>(() => {
    const descriptors: LocalAiProductDescriptor[] = [];
    for (const app of cliApps) {
      if (app.external) continue;
      const connected = app.sources.some((source) => source.instance?.cliConnected === true);
      const version = app.preferred.instance?.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
      descriptors.push({
        productId: app.id,
        catalogId: `cli-${app.id}`,
        targetId: app.preferred.definition.instanceId,
        targetKind: "native",
        name: app.name,
        connected,
        version,
        sourceLabels: app.sources.map((source) => nativeCliName(source.definition.name)),
        instance: app.preferred.instance,
      });
    }
    for (const app of DESKTOP_APPS) {
      const cli = cliApps.find((candidate) => candidate.external?.id === app.id)?.preferred;
      const desktopOn = desktopConnected(app.id) === true;
      const cliOn = cli?.instance?.cliConnected === true;
      descriptors.push({
        productId: app.id,
        catalogId: app.id,
        targetId: app.id,
        targetKind: "desktop-app",
        name: app.name,
        connected: desktopOn || cliOn,
        checkin: desktopActivity[app.id]?.checkin,
        version: cli?.instance?.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0],
        sourceLabels: [
          ...(desktopOn ? [app.name] : []),
          ...(cliOn && cli ? [nativeCliName(cli.definition.name)] : []),
        ],
        instance: cli?.instance,
      });
    }
    return descriptors;
  }, [cliApps, workbuddyConnected, codeaiConnected, peerConnected, desktopActivity]);
  const quotaOverview = useLocalAiQuotaOverview(localAiProducts, cardsRefresh);
  const openQuotaTarget = useCallback((item: LocalAiQuickGlanceItem) => {
    if (item.targetKind === "desktop-app") {
      openDetail({ kind: "desktop-app", id: item.targetId as DesktopAppId });
      return;
    }
    const definition = nativeApp(item.targetId);
    if (definition) openDetail({ kind: "native", definition });
  }, []);
  const activeLocalProductId = !detail ? null
    : detail.kind === "desktop-app" ? detail.id
    : detail.kind === "native" ? (product?.external?.id ?? product?.id ?? detail.definition.instanceId)
    : null;
  const activeLocalSummary = activeLocalProductId ? quotaOverview.summaryFor(activeLocalProductId) : null;
  const activeLocalName = detail && (sourceGroup ? product!.name : appDetailName(detail));
  const sessionSources = sourceGroup?.sources.filter(source => source.connected && desktopActivity[source.id]?.sessions !== false)
    .sort((first, second) => Number(second.id === packageId) - Number(first.id === packageId))
    ?? (connections.has(packageId) && desktopActivity[packageId]?.sessions !== false ? [{ id: packageId, name: activeLocalName ?? packageId }] : []);
  const activeLocalSlots = activeLocalProductId && activeLocalName ? <>
    <LocalAiAppSlots
      appName={activeLocalName}
      summary={activeLocalSummary}
      summaryLoading={quotaOverview.loading}
      onRefreshSummary={activeLocalSummary?.kind === "subscription" ? quotaOverview.refresh : undefined}
    />
    {localOwner && <LocalAiConnectedSessions key={activeLocalProductId} appName={activeLocalName} sources={sessionSources}
      onContinue={id => { close(); dispatch({ type: "select", id }); }} />}
  </> : null;
  return (
    <div className="glass-popup-frame" style={glassPopupFrameStyle()} onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div aria-hidden="true" className="glass-scrim pointer-events-none absolute inset-0" />
      <div ref={dialogRef} data-tour="apps-panel" role="dialog" data-look="dialog" aria-modal="true" aria-labelledby="plugins-title" tabIndex={-1}
        className="glass-surface apps-surface glass-popup animate-pop-in relative flex max-w-[780px] flex-col overflow-hidden rounded-2xl">
        {detail ? <header className="flex items-center justify-between px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
          <button ref={backButtonRef} type="button" data-apps-back onClick={backToList} aria-label={t("apps.back")}
            className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><ChevronLeft size={18} className="rtl:-scale-x-100" /></button>
          <h2 id="plugins-title" className="sr-only">{sourceGroup ? product!.name : appDetailName(detail)}</h2>
          <button type="button" data-tour="apps-close" onClick={close} aria-label={t("connectors.closeAria")}
            className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><X size={18} /></button>
        </header> : <header className="flex flex-col gap-4 px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {inManager && <button type="button" data-mcp-back ref={backButtonRef} onClick={backToList} aria-label={t("apps.back")}
                className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><ChevronLeft size={18} className="rtl:-scale-x-100" /></button>}
              <h2 id="plugins-title" className="text-[20px] font-semibold leading-7 tracking-[-0.01em] text-ink">{t(inManager ? "mcp.title" : "apps.title")}</h2>
            </div>
            {!inManager && <div className="ms-auto flex flex-wrap items-center justify-end gap-1 max-sm:order-last max-sm:w-full max-sm:justify-start">
              <CatalogCounts filter={filter} choose={chooseFilter} connected={connectedCount} attention={attentionCount} updates={updates.size} />
              {quotaOverview.items.length > 0 && (
                <LocalAiQuotaPopover
                  items={quotaOverview.items}
                  loading={quotaOverview.loading}
                  onRefresh={() => {
                    if (quotaOverview.items.some(item => item.summary.kind === "checkin")) setCheckinRefresh(value => value + 1);
                    return quotaOverview.refresh();
                  }}
                  onOpenApp={openQuotaTarget}
                />
              )}
              {batch.button}
            </div>}
            <div className="flex items-center gap-1">
              <button type="button" disabled={inManager && managerBusy} onClick={() => { setForceCatalog(value => value + 1); setCardsRefresh((value) => value + 1); void refreshInstances(); }}
                className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"
                title={t("connectors.refreshTitle")} aria-label={t("connectors.refreshTitle")}><RefreshCw size={16} /></button>
              <button type="button" data-tour="apps-close" onClick={close} aria-label={t("connectors.closeAria")}
                className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><X size={18} /></button>
            </div>
          </div>
          {!inManager && <CatalogFilters filter={filter} choose={chooseFilter} categories={categories} typed={typed} setSearch={setSearch} />}
        </header>}
        <div ref={listRef} data-apps-list hidden={detail !== null} inert={detail !== null} className="min-h-0 flex-1 overflow-y-auto px-5 pb-7 sm:px-7">
          <SavedKeysReset notice />
          {filter !== "mcp" && <div data-apps-grid className="@container flex flex-col gap-4 pt-1">
            <CatalogQuotaAlerts.Provider value={quotaOverview.alerts}><CatalogUpdates.Provider value={updates}><CatalogIssues.Provider value={reportIssue}>
              <McpServersPanel hostedCards={{ shown: (id) => shownHosted.has(id), onConnections: setHostedConnected, onServers: setMcpServers, onPackages: setPackages,
                onOpen: app => openDetail({ kind: "hosted", app }), onOpenServer: server => openDetail({ kind: "mcp", server }),
                ...(filter === "connected" || filter === "attention" ? { ownServers: { shown: ownServerShown, manage: () => chooseFilter("mcp") } } : {}),
                renderCatalog: (cards, ownCards, error) => <>{error}{categories.map(({ id, label }) => {
                  if (id === "local-ai") return localAiSection;
                  const group = cards.filter(card => card.app.category === id);
                  const office = NATIVE_OFFICE_APPS.filter(app => officeCategory(app) === id);
                  const extra = dynamicCards(id);
                  const visible = extra.length > 0 || group.some(card => shownHosted.has(card.app.id)) || office.some(app => shownOffice.includes(app))
                    || id === "company" && showCodeHub || id === "email" && showEmail
                    || id === "messaging" && shownChannels.length > 0;
                  return <div key={id} className={visible ? "border-b border-hairline/60 pb-3" : "hidden"}>
                    <AppsSection id={`apps-category-${id}-title`} title={t(label)}>
                      {group.map(card => card.element)}
                      {extra}
                      {office.map(app => <div key={app} className={shownOffice.includes(app) ? "contents" : "hidden"}><NativeOfficeCard id={app} refreshKey={cardsRefresh} onOpen={() => openDetail({ kind: "office", id: app })} onConnection={(app, connected) => setOfficeConnected(current => current[app] === connected ? current : { ...current, [app]: connected })} /></div>)}
                      {id === "company" && <div className={showCodeHub ? "contents" : "hidden"}><CodeHubCard refreshKey={cardsRefresh} onConnection={setCodeHubConnected} onOpen={() => openDetail({ kind: "codehub" })} /></div>}
                      {id === "messaging" && shownChannels.map(channel => <ImChannelRow key={channel} channel={channel} state={channelStates[channel]} onOpen={() => openDetail({ kind: "messaging", id: channel })} />)}
                      {id === "email" && <div data-native-card="email" className={showEmail ? "contents" : "hidden"}><EmailCard refreshKey={cardsRefresh} onConnection={setEmailConnected} onOpen={() => openDetail({ kind: "email" })} /></div>}
                    </AppsSection>
                  </div>;
                })}{ownCards.length > 0 && <AppsSection id="apps-custom-mcp-title" title={t("apps.filter.mcp")}>{ownCards}</AppsSection>}</>,
              }} refreshKey={cardsRefresh} />
              {filter !== "local-ai" && !hasCards && <div className="flex min-h-40 flex-col items-center justify-center text-center" role="status">
                <div className="text-[14px] font-medium text-ink">{search ? t("connectors.noAppsFound") : filter === "connected" ? empty.title : filter === "attention" ? t("hub.noIssues") : filter === "updates" ? t("hub.noUpdates") : t("connectors.noAppsFound")}</div>
                {!search && filter === "connected" && <div className="mt-1 text-[13px] text-ink-secondary">{empty.description}</div>}
                <div className="mt-3 flex gap-4 text-[13px] text-accent-text">
                  <button type="button" onClick={() => { setSearch(""); chooseFilter("all"); }}>{t("hub.reset")}</button>
                  <button type="button" onClick={() => chooseFilter("mcp", true)}>{t("apps.mcp.add")}</button>
                </div>
              </div>}
            </CatalogIssues.Provider></CatalogUpdates.Provider></CatalogQuotaAlerts.Provider>
          </div>}
          {filter === "mcp" && <div className="pt-1">
            <McpServersPanel embedded onBusy={setManagerBusy} startAdding={startAdding} refreshKey={cardsRefresh} />
          </div>}
        </div>
        {detail && <div data-app-detail={detail.kind} className="min-h-0 flex-1 overflow-y-auto px-5 pb-7 pt-3 sm:px-7">
          <AppDetailAfterStatus.Provider value={activeLocalSlots}>
          <LegacyConnectionsContext.Provider value={connections}>
          <ProductSources.Provider value={sourceGroup}>
          {detail.kind === "native" && product?.id === "codex" ?
            <CodexConnectionDetail key={packageId} product={product} initial={packageId} enabled={packages?.public} onChange={record}
              onHost={window.ogb?.remoteClient?.active === true}>{activeLocalSlots}</CodexConnectionDetail>
          : sourceGroup && product ? <div data-app-tile={product.id} className="flex min-w-0 flex-col gap-5">
            <ConnectionHeader name={product.name} sub={<ProductWays sources={sourceGroup.sources} />}
              icon={external ? <DesktopAppIcon id={external.id} /> : <NativeCliProductIcon instance={product.preferred.instance} />} />
            <AppDetailSection kind="capabilities">
              {external && <DesktopAppCapabilities id={external.id} />}
              <NativeCliCapabilities definitions={product.sources.map(source => source.definition)} />
            </AppDetailSection>
            <AppDetailSection kind="status"><ConnectionList>
              {external && <ConnectorPackage key={external.id} id={external.id} name={connectorName(external.id)} enabled={packages?.public} enterpriseEnabled={packages?.enterprise} inlineStatus onChange={record}>
                <DesktopAppCard id={external.id} refreshKey={cardsRefresh} onConnection={desktopConnection(external.id)} onActivity={reportActivity} primary={takesPrimary(!!desktopConnected(external.id))} />
              </ConnectorPackage>}
              {product.sources.map(source => <ConnectorPackage key={source.definition.instanceId} id={connectorId(source.definition)} name={connectorName(source.definition.instanceId)}
                enabled={packages?.public} enterpriseEnabled={packages?.enterprise} inlineStatus onChange={record}>
                <NativeCliAppCard key={source.definition.instanceId} definition={source.definition} instance={source.instance} sources={source.legacy}
                  product={{ id: product.id, name: product.name }} onHost={window.ogb?.remoteClient?.active === true} primary={takesPrimary(!!source.instance?.cliConnected)} />
              </ConnectorPackage>)}
            </ConnectionList></AppDetailSection>
            <AppDetailSection kind="tips"><ConnectionTips items={[...external ? desktopAppTips(external.id) : [], ...new Set(product.sources.flatMap(source => nativeCliTips(source.definition)))]} /></AppDetailSection>
          </div> : <ConnectorPackage key={packageId} id={packageId} name={appDetailName(detail)} enabled={packages?.public} enterpriseEnabled={packages?.enterprise}
            inlineStatus onChange={record}>
          {detail.kind === "dynamic" && <DynamicAppDetail app={dynamic.apps.find(app => app.id === detail.app.id) ?? detail.app} refresh={dynamic.refresh} />}
          {detail.kind === "native" && <NativeCliAppCard key={detail.definition.instanceId} definition={detail.definition} instance={selected?.instance} sources={selected?.legacy}
            onHost={window.ogb?.remoteClient?.active === true} />}
          {detail.kind === "desktop-app" && <DesktopAppCard key={detail.id} id={detail.id} refreshKey={cardsRefresh} onConnection={desktopConnection(detail.id)} onActivity={reportActivity} />}
          {detail.kind === "office" && <NativeOfficeCard key={detail.id} id={detail.id} page refreshKey={cardsRefresh} onConnection={(id, connected) => setOfficeConnected(current => current[id] === connected ? current : { ...current, [id]: connected })} />}
          {detail.kind === "codehub" && <CodeHubCard refreshKey={cardsRefresh} onConnection={setCodeHubConnected} />}
          {detail.kind === "messaging" && messaging && <ImChannelCard key={detail.id} channel={detail.id} onState={updateChannel} />}
          {detail.kind === "email" && <EmailCard page onConnection={setEmailConnected} />}
          {detail.kind === "hosted" && <McpServersPanel hostedCards={{ page: true, shown: id => id === detail.app.id, onConnections: setHostedConnected, onServers: setMcpServers, onPackages: setPackages }} />}
          {detail.kind === "mcp" && <McpServersPanel hostedCards={{ page: true, shown: () => false, onConnections: setHostedConnected,
            ownServers: { shown: server => server.name === detail.server.name, manage: () => { backToList(); chooseFilter("mcp"); } } }} />}
          </ConnectorPackage>}
          </ProductSources.Provider>
          </LegacyConnectionsContext.Provider>
          </AppDetailAfterStatus.Provider>
        </div>}
        {batch.dialog}
        {appGrants.changing && <AppGrantPrompt key={appGrants.changing} app={appGrants.changing === "email" ? t("email.title") : appGrants.changing}
          slug={appGrants.changing} bots={appGrants.bots} onDone={appGrants.done} onDismiss={appGrants.dismiss} />}
      </div>
    </div>
  );
}
