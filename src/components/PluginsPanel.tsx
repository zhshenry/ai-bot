import { NativeOfficeCard, NATIVE_OFFICE_APPS } from "./NativeOfficeCard";
import { CodeHubCard } from "./CodeHub";
import type { NativeOfficeApp } from "../../shared/native-office";
import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bot as BotIcon, ChevronLeft, ChevronRight, RefreshCw, Search, Server, X } from "lucide-react";
import type { Bot, InstanceInfo } from "@/state/store";
import { useStoreActions, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { glassPopupFrameStyle } from "@/lib/glass-popup";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { isConnectorToolGrantShape } from "@/lib/connector-grants";
import { connectedInventoryCopy, type ConnectorStatus } from "@/lib/connector-status";
import { McpServersPanel } from "./McpServersPanel";
import { HOSTED_MCP_APPS, mcpServerConnected, ownMcpServer, type HostedApp, type HostedConnections } from "@/lib/hosted-mcp-apps";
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
import { NativeCliAppCard } from "./NativeCliAppCard";
import { DesktopAppCard } from "./DesktopAppCard";
import { DESKTOP_APPS, type DesktopAppId } from "../../shared/desktop-apps";
import { nativeCliName } from "@/lib/native-cli-name";
import { grokCliSources, preferredGrokCli } from "@/lib/grok-cli-app";
import { NATIVE_APPS, nativeApp, type NativeAppDefinition } from "../../shared/native-cli";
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
export function hostedShown(app: HostedApp, search: string, filter: AppsFilter, connected: HostedConnections | null): boolean {
  const matches = !search || `${app.label} ${app.keywords} ${t(app.description)}`.toLowerCase().includes(search.toLowerCase().trim());
  return matches && (filter === "all" || filter === app.category || (filter === "connected" && connected?.[app.id] !== false));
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

type AppCategory = "company" | "messaging" | "travel" | "food" | "email" | "developer-tools";
export type AppsFilter = "all" | "connected" | "mcp" | "local-ai" | AppCategory;

const APP_CATEGORIES: readonly { id: AppCategory; label: LocaleKey }[] = [
  { id: "company", label: "apps.filter.company" },
  { id: "messaging", label: "imChannels.title" },
  { id: "travel", label: "apps.filter.travel" },
  { id: "food", label: "apps.filter.food" },
  { id: "email", label: "apps.filter.email" },
  { id: "developer-tools", label: "apps.category.developerTools" },
];

export const APPS_PREVIEW_COUNT = 48;

type AppDetail = { kind: "native"; definition: NativeAppDefinition } | { kind: "hosted"; app: HostedApp }
  | { kind: "messaging"; id: ImChannelId }
  | { kind: "codehub" }
  | { kind: "office"; id: NativeOfficeApp } | { kind: "desktop-app"; id: DesktopAppId } | { kind: "email" } | { kind: "mcp"; server: McpServerListing };

const appDetailName = (detail: AppDetail) => detail.kind === "native" ? nativeCliName(detail.definition.name)
  : detail.kind === "hosted" ? detail.app.label : detail.kind === "office" ? t(`nativeOffice.${detail.id}`)
  : detail.kind === "desktop-app" ? DESKTOP_APPS.find(app => app.id === detail.id)!.name
  : detail.kind === "messaging" ? t(`imChannels.${detail.id}`)
  : detail.kind === "codehub" ? "CodeHub" : detail.kind === "email" ? t("email.title") : detail.server.name;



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
  const [detail, setDetail] = useState<AppDetail | null>(() => {
    const definition = initialDetail && nativeApp(initialDetail);
    return definition ? { kind: "native", definition } : null;
  });
  const currentDetail = useRef(detail); currentDetail.current = detail;
  const [typed, setSearch] = useState("");
  const search = useDeferredValue(typed).trim().toLowerCase();
  const [appsFilter, setAppsFilter] = useState<AppsFilter>("all");
  const [hostedConnected, setHostedConnected] = useState<HostedConnections | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerListing[]>([]);
  const [cardsRefresh, setCardsRefresh] = useState(0);
  const [officeConnected, setOfficeConnected] = useState<Partial<Record<NativeOfficeApp, boolean>>>({});
  const [codeHubConnected, setCodeHubConnected] = useState<boolean | null>(null);
  const [emailConnected, setEmailConnected] = useState<boolean | null>(null);
  const [workbuddyConnected, setWorkbuddyConnected] = useState<boolean | null>(null);
  const [codeaiConnected, setCodeaiConnected] = useState<boolean | null>(null);
  const [peerConnected, setPeerConnected] = useState<Record<string, boolean>>({});
  const desktopConnection = (id: string) => id === "workbuddy-desktop" ? setWorkbuddyConnected : id === "codeai-desktop" ? setCodeaiConnected : (connected: boolean) => setPeerConnected(previous => previous[id] === connected ? previous : { ...previous, [id]: connected });
  const team = useStoreSelector(state => Boolean(state.config?.team));
  const messaging = useOwnerOrAdmin() === true && !team && window.ogb?.remoteClient?.active !== true;
  const categories = APP_CATEGORIES.filter(({ id }) => id !== "messaging" || messaging);
  const channelStates = useChannelStates(messaging && !detail && surface !== "mcp", cardsRefresh);
  const channels = messaging ? IM_CHANNELS : [];
  const requested = surface === "apps" ? appsFilter : surface;
  const filter: AppsFilter = requested === "messaging" && !messaging ? "all" : requested;
  const listing = search && filter === "connected" ? "all" : filter;
  const shownHosted = new Set(HOSTED_MCP_APPS.filter((app) => hostedShown(app, search, listing, hostedConnected)).map((app) => app.id));
  const shown = (words: string, connected: boolean | null, category: AppCategory | "local-ai") => (!search || words.toLowerCase().includes(search))
    && (listing === "all" || listing === category || listing === "connected" && connected !== false);
  const shownChannels = channels.filter(id => shown(`${IM_KEYWORDS[id]} ${t("imChannels.title")} 消息渠道 messaging channels`, channelStates[id] === "connected", "messaging"));
  const showEmail = shown(`email mail imap smtp mailbox ${t("email.title")} ${t("email.description")}`, emailConnected, "email");
  const shownOffice = NATIVE_OFFICE_APPS.filter(id => shown(`${id} ${t(`nativeOffice.${id}`)} ${t(`nativeOffice.${id}Description`)}`, officeConnected[id] ?? null, "company"));
  const showCodeHub = shown("CodeHub MR Issue 代码仓 合并请求 merge request repository", codeHubConnected, "company");
  const grokSources = grokCliSources(instances);
  const cliApps = NATIVE_APPS.filter(definition => definition.instanceId !== "cursor").map((definition) => ({ definition,
    instance: definition.instanceId === "grok" ? preferredGrokCli(grokSources)
      : instances.find((instance) => instance.instanceId === definition.instanceId && instance.driverKind === definition.driverKind),
    words: `${definition.name} ${nativeCliName(definition.name)} ${definition.command} ${definition.instanceId === "grok" ? "cursor-agent agent" : ""} ${t(definition.source === "cli" ? "nativeCli.cliGroup" : "nativeCli.desktopGroup")} ${t("piAgent.cliApps")}`,
  }));
  const shownClis = cliApps.filter(({ words, instance }) => filter === "local-ai"
    ? !search || words.toLowerCase().includes(search)
    : shown(words, instance?.cliConnected === true, "local-ai"));
  const shownDesktopApps = DESKTOP_APPS.filter(app => shown(`${app.name} ${app.keywords} ${t("desktopApps.group")} ${t("piAgent.cliApps")}`, app.id === "workbuddy-desktop" ? workbuddyConnected : app.id === "codeai-desktop" ? codeaiConnected : peerConnected[app.id] ?? null, "local-ai"));
  const ownServers = mcpServers.filter(ownMcpServer);
  const ownServerShown = (server: McpServerListing) => matchesCatalogSearch(`${server.name} ${isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ")}`, search);
  const connectedCount = HOSTED_MCP_APPS.filter((app) => hostedConnected?.[app.id] === true).length + ownServers.filter(mcpServerConnected).length
    + Number(codeHubConnected === true) + channels.filter(id => channelStates[id] === "connected").length
    + NATIVE_OFFICE_APPS.filter(id => officeConnected[id] === true).length + Number(emailConnected === true) + Number(workbuddyConnected === true) + Number(codeaiConnected === true) + Object.values(peerConnected).filter(Boolean).length + cliApps.filter(({ instance }) => instance?.cliConnected === true).length;
  const hasOtherCards = shownHosted.size > 0 || showEmail || showCodeHub || shownOffice.length > 0 || shownChannels.length > 0
    || filter === "connected" && ownServers.some((server) => mcpServerConnected(server) && ownServerShown(server));
  const hasCards = hasOtherCards || shownClis.length > 0 || shownDesktopApps.length > 0;
  const inventoryReady = hostedConnected !== null && emailConnected !== null;
  const empty = connectedInventoryCopy(inventoryReady ? "ready" : "loading");
  const appGrants = useAppGrants({ status: NO_SERVICES, emailConnected, inventoryReady: emailConnected !== null });
  const close = () => dispatch({ type: "togglePlugins", open: false });
  const openDetail = (next: AppDetail) => {
    listPosition.current = listRef.current?.scrollTop ?? 0;
    detailTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDetail(next);
  };
  const backToList = () => {
    const sites = dialogRef.current?.querySelector<HTMLButtonElement>("[data-codehub-back]");
    if (sites) { sites.click(); return; }
    setDetail(null); setCardsRefresh(value => value + 1);
  };
  const back = useRef(backToList); back.current = backToList;
  useLayoutEffect(() => {
    if (detail) backButtonRef.current?.focus({ preventScroll: true });
    else if (detailTrigger.current) {
      if (listRef.current) listRef.current.scrollTop = listPosition.current;
      if (detailTrigger.current.isConnected && !detailTrigger.current.closest("[hidden], [inert], .hidden")) detailTrigger.current.focus({ preventScroll: true });
      else dialogRef.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    }
  }, [detail]);
  const chooseFilter = (next: AppsFilter) => {
    setAppsFilter(next === "mcp" || next === "local-ai" ? "all" : next);
    dispatch({ type: "togglePlugins", open: true, surface: next === "mcp" || next === "local-ai" ? next : "apps" });
  };

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((element) => element.getClientRects().length > 0);
    const controls = focusable();
    (controls.find((element) => element.matches("input")) ?? controls[0] ?? dialog)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (currentDetail.current) { back.current(); return; }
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

  const localAiSection = (shownClis.length > 0 || shownDesktopApps.length > 0 || filter === "local-ai") && <section data-apps-section="apps-local-ai-title" aria-labelledby="apps-local-ai-title" className="flex min-w-0 flex-col gap-5">
    <h2 id="apps-local-ai-title" className="px-2 text-[14px] font-semibold text-ink">{t("piAgent.cliApps")}</h2>
    {(["cli", "desktop"] as const).map((source) => {
      const apps = shownClis.filter(({ definition }) => definition.source === source);
      return (apps.length > 0 || source === "desktop" && shownDesktopApps.length > 0) && <div key={source} data-native-app-group={source}>
        <AppsSection id={`apps-native-${source}-title`} title={t(source === "cli" ? "nativeCli.cliGroup" : "desktopApps.group")}>
          {apps.map(({ definition, instance }) => <NativeCliAppCard key={definition.instanceId} definition={definition} instance={instance}
            sources={definition.instanceId === "grok" ? grokSources : undefined} onOpen={() => openDetail({ kind: "native", definition })} />)}
          {source === "desktop" && shownDesktopApps.map(app => <DesktopAppCard key={app.id} id={app.id} refreshKey={cardsRefresh} onConnection={desktopConnection(app.id)} onOpen={() => openDetail({ kind: "desktop-app", id: app.id })} />)}
        </AppsSection>
      </div>;
    })}
    {shownClis.length === 0 && shownDesktopApps.length === 0 && <div className="flex min-h-40 flex-col items-center justify-center text-center" role="status">
      <div className="text-[14px] font-medium text-ink">{t("connectors.noAppsFound")}</div>
      <div className="mt-1 text-[13px] text-ink-secondary">{t("connectors.tryDifferentSearch")}</div>
    </div>}
  </section>;
  const pill = "inline-flex h-7 shrink-0 items-center justify-center gap-2 rounded-full px-3 text-[13px] font-medium leading-5 transition-colors";
  const pillTone = (selected: boolean) => selected ? "bg-ink text-app" : "bg-control/70 text-ink-secondary hover:bg-raised-hover hover:text-ink";
  return (
    <div className="glass-popup-frame" style={glassPopupFrameStyle()} onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div aria-hidden="true" className="glass-scrim pointer-events-none absolute inset-0" />
      <div ref={dialogRef} data-tour="apps-panel" role="dialog" data-look="dialog" aria-modal="true" aria-labelledby="plugins-title" tabIndex={-1}
        className="glass-surface apps-surface glass-popup animate-pop-in relative flex max-w-[780px] flex-col overflow-hidden rounded-2xl">
        {detail ? <header className="flex items-center justify-between px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
          <button ref={backButtonRef} type="button" data-apps-back onClick={backToList} aria-label={t("apps.back")}
            className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><ChevronLeft size={18} className="rtl:-scale-x-100" /></button>
          <h2 id="plugins-title" className="sr-only">{appDetailName(detail)}</h2>
          <button type="button" data-tour="apps-close" onClick={close} aria-label={t("connectors.closeAria")}
            className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><X size={18} /></button>
        </header> : <header className="flex flex-col gap-4 px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
          <div className="flex items-center justify-between gap-3">
            <h2 id="plugins-title" className="min-w-0 truncate text-[20px] font-semibold leading-7 tracking-[-0.01em] text-ink">{t("apps.title")}</h2>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" data-apps-filter="connected" aria-pressed={filter === "connected"}
                onClick={() => chooseFilter(filter === "connected" ? "all" : "connected")}
                className={cn("inline-flex h-8 items-center gap-2 rounded-full ps-1.5 pe-2 text-[13px] font-medium leading-5 transition-colors",
                  filter === "connected" ? "bg-raised text-ink" : "text-ink-secondary hover:bg-raised/60 hover:text-ink")}>
                <span className="whitespace-nowrap">{connectedCount > 0 ? t("apps.connectedCount", { count: connectedCount }) : t("apps.filter.connected")}</span>
                <ChevronRight size={14} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
              </button>
              <button type="button" onClick={() => { setCardsRefresh((value) => value + 1);void refreshInstances(); }}
                className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"
                title={t("connectors.refreshTitle")} aria-label={t("connectors.refreshTitle")}><RefreshCw size={16} /></button>
              <button type="button" data-tour="apps-close" onClick={close} aria-label={t("connectors.closeAria")}
                className="flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink"><X size={18} /></button>
            </div>
          </div>
          <label className="flex h-8 min-w-0 shrink-0 items-center gap-2 rounded-full border border-hairline/60 bg-composer px-3 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent-border">
            <Search size={15} className="shrink-0 text-ink-tertiary" />
            <input value={typed} onChange={(event) => setSearch(event.target.value)} placeholder={t("connectors.searchPlaceholder")}
              aria-label={t("connectors.searchPlaceholder")} className="min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-tertiary focus:outline-none" />
          </label>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("apps.categoriesAria")}>
            <button type="button" data-apps-filter="all" aria-pressed={filter === "all"} onClick={() => chooseFilter("all")} className={cn(pill, pillTone(filter === "all"))}>{t("apps.filter.all")}</button>
            {categories.map(({ id, label }) => <button key={id} type="button" data-apps-category={id} data-apps-filter={id}
              aria-pressed={filter === id} onClick={() => chooseFilter(id)} className={cn(pill, pillTone(filter === id))}>{t(label)}</button>)}
            <button type="button" data-apps-filter="local-ai" aria-pressed={filter === "local-ai"} onClick={() => chooseFilter(filter === "local-ai" ? "all" : "local-ai")} className={cn(pill, pillTone(filter === "local-ai"))}>
              <BotIcon size={14} aria-hidden="true" />{t("piAgent.cliApps")}
            </button>
            <button type="button" data-apps-filter="mcp" aria-pressed={filter === "mcp"} onClick={() => chooseFilter(filter === "mcp" ? "all" : "mcp")} className={cn(pill, pillTone(filter === "mcp"))}>
              <Server size={14} aria-hidden="true" />{t("apps.filter.mcp")}
            </button>
          </div>
        </header>}
        <div ref={listRef} data-apps-list hidden={detail !== null} inert={detail !== null} className="min-h-0 flex-1 overflow-y-auto px-5 pb-7 sm:px-7">
          <SavedKeysReset notice />
          {filter !== "mcp" && <div data-apps-grid className="@container flex flex-col gap-7 pt-1">
            <div className="contents">
              <McpServersPanel hostedCards={{ shown: (id) => shownHosted.has(id), onConnections: setHostedConnected, onServers: setMcpServers,
                onOpen: app => openDetail({ kind: "hosted", app }), onOpenServer: server => openDetail({ kind: "mcp", server }),
                ...(filter === "connected" ? { ownServers: { shown: ownServerShown, manage: () => chooseFilter("mcp") } } : {}),
                renderCatalog: (cards, ownCards, error) => <>{error}{categories.map(({ id, label }) => {
                  const group = cards.filter(card => card.app.category === id);
                  const visible = group.some(card => shownHosted.has(card.app.id)) || id === "company" && (showCodeHub || shownOffice.length > 0) || id === "email" && showEmail
                    || id === "messaging" && shownChannels.length > 0;
                  return <div key={id} className={visible ? "contents" : "hidden"}>
                    <AppsSection id={`apps-category-${id}-title`} title={t(label)}>
                      {group.map(card => card.element)}
                      {id === "company" && NATIVE_OFFICE_APPS.map(app => <div key={app} className={shownOffice.includes(app) ? "contents" : "hidden"}><NativeOfficeCard id={app} refreshKey={cardsRefresh} onOpen={() => openDetail({ kind: "office", id: app })} onConnection={(app, connected) => setOfficeConnected(current => current[app] === connected ? current : { ...current, [app]: connected })} /></div>)}
                      {id === "company" && <div className={showCodeHub ? "contents" : "hidden"}><CodeHubCard refreshKey={cardsRefresh} onConnection={setCodeHubConnected} onOpen={() => openDetail({ kind: "codehub" })} /></div>}
                      {id === "messaging" && shownChannels.map(channel => <ImChannelRow key={channel} channel={channel} state={channelStates[channel]} onOpen={() => openDetail({ kind: "messaging", id: channel })} />)}
                      {id === "email" && <div data-native-card="email" className={showEmail ? "contents" : "hidden"}><EmailCard refreshKey={cardsRefresh} onConnection={setEmailConnected} onOpen={() => openDetail({ kind: "email" })} /></div>}
                    </AppsSection>
                  </div>;
                })}{localAiSection}{ownCards.length > 0 && <AppsSection id="apps-custom-mcp-title" title={t("apps.filter.mcp")}>{ownCards}</AppsSection>}</>,
              }} refreshKey={cardsRefresh} />
              {filter !== "local-ai" && !hasCards && <div className="flex min-h-40 flex-col items-center justify-center text-center" role="status">
                <div className="text-[14px] font-medium text-ink">{listing === "connected" ? empty.title : t("connectors.noAppsFound")}</div>
                <div className="mt-1 text-[13px] text-ink-secondary">{listing === "connected" ? empty.description : t("connectors.tryDifferentSearch")}</div>
              </div>}
            </div>
          </div>}
          {filter === "mcp" && <div className="pt-1">
            <McpServersPanel embedded refreshKey={cardsRefresh} />
          </div>}
        </div>
        {detail && <div data-app-detail={detail.kind} className="min-h-0 flex-1 overflow-y-auto px-5 pb-7 pt-3 sm:px-7">
          {detail.kind === "native" && <NativeCliAppCard key={detail.definition.instanceId} definition={detail.definition} page
            instance={detail.definition.instanceId === "grok" ? preferredGrokCli(grokSources)
              : instances.find(instance => instance.instanceId === detail.definition.instanceId && instance.driverKind === detail.definition.driverKind)}
            sources={detail.definition.instanceId === "grok" ? grokSources : undefined} onHost={window.ogb?.remoteClient?.active === true} />}
          {detail.kind === "office" && <NativeOfficeCard key={detail.id} id={detail.id} page refreshKey={cardsRefresh} onConnection={(id, connected) => setOfficeConnected(current => current[id] === connected ? current : { ...current, [id]: connected })} />}
          {detail.kind === "codehub" && <CodeHubCard refreshKey={cardsRefresh} onConnection={setCodeHubConnected} />}
          {detail.kind === "desktop-app" && <DesktopAppCard key={detail.id} id={detail.id} refreshKey={cardsRefresh} onConnection={desktopConnection(detail.id)} />}
          {detail.kind === "messaging" && messaging && <ImChannelCard key={detail.id} channel={detail.id} />}
          {detail.kind === "email" && <EmailCard page onConnection={setEmailConnected} />}
          {detail.kind === "hosted" && <McpServersPanel hostedCards={{ page: true, shown: id => id === detail.app.id, onConnections: setHostedConnected, onServers: setMcpServers }} />}
          {detail.kind === "mcp" && <McpServersPanel hostedCards={{ page: true, shown: () => false, onConnections: setHostedConnected,
            ownServers: { shown: server => server.name === detail.server.name, manage: () => { backToList(); chooseFilter("mcp"); } } }} />}
        </div>}
        {appGrants.changing && <AppGrantPrompt key={appGrants.changing} app={appGrants.changing === "email" ? t("email.title") : appGrants.changing}
          slug={appGrants.changing} bots={appGrants.bots} onDone={appGrants.done} onDismiss={appGrants.dismiss} />}
      </div>
    </div>
  );
}
