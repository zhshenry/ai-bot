import { NativeOfficeCard, NATIVE_OFFICE_APPS } from "./NativeOfficeCard";
import type { NativeOfficeApp } from "../../shared/native-office";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { Bot as BotIcon, ChevronRight, RefreshCw, Search, Server, X } from "lucide-react";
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
import { EmailCard } from "./EmailCard";
import { SavedKeysReset } from "./SavedKeysReset";
import { botAppScope } from "@/lib/bot-app-access";
import { AppGrantPrompt, botsForApps, useAppGrants } from "./AppGrantPrompt";
import { AppsSection } from "./AppsSection";
import { NativeCliAppCard } from "./NativeCliAppCard";
import { nativeCliName } from "@/lib/native-cli-name";
import { NATIVE_APPS } from "../../shared/native-cli";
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

type AppCategory = "company" | "travel" | "food" | "email" | "developer-tools";
export type AppsFilter = "all" | "connected" | "mcp" | "local-ai" | AppCategory;

const APP_CATEGORIES: readonly { id: AppCategory; label: LocaleKey }[] = [
  { id: "company", label: "apps.filter.company" },
  { id: "travel", label: "apps.filter.travel" },
  { id: "food", label: "apps.filter.food" },
  { id: "email", label: "apps.filter.email" },
  { id: "developer-tools", label: "apps.category.developerTools" },
];

export const APPS_PREVIEW_COUNT = 48;



export function botsUsingService(bots: Bot[], instances: InstanceInfo[], slug: string): Bot[] {
  return botsForApps(bots, instances).filter((bot) => botAppScope(bot, slug) !== null);
}

export function PluginsPanel() {
  const surface = useStoreSelector((state) => state.pluginsSurface);
  const instances = useStoreSelector((state) => state.instances);
  const { refreshInstances } = useStoreActions();
  const dispatch = useStoreDispatch();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [typed, setSearch] = useState("");
  const search = useDeferredValue(typed).trim().toLowerCase();
  const [appsFilter, setAppsFilter] = useState<AppsFilter>("all");
  const [hostedConnected, setHostedConnected] = useState<HostedConnections | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerListing[]>([]);
  const [cardsRefresh, setCardsRefresh] = useState(0);
  const [officeConnected, setOfficeConnected] = useState<Partial<Record<NativeOfficeApp, boolean>>>({});
  const [emailConnected, setEmailConnected] = useState<boolean | null>(null);
  const filter: AppsFilter = surface === "mcp" || surface === "local-ai" ? surface : appsFilter;
  const listing = search && filter === "connected" ? "all" : filter;
  const shownHosted = new Set(HOSTED_MCP_APPS.filter((app) => hostedShown(app, search, listing, hostedConnected)).map((app) => app.id));
  const shown = (words: string, connected: boolean | null, category: AppCategory | "local-ai") => (!search || words.toLowerCase().includes(search))
    && (listing === "all" || listing === category || listing === "connected" && connected !== false);
  const showEmail = shown(`email mail imap smtp mailbox ${t("email.title")} ${t("email.description")}`, emailConnected, "email");
  const shownOffice = NATIVE_OFFICE_APPS.filter(id => shown(`${id} ${t(`nativeOffice.${id}`)} ${t(`nativeOffice.${id}Description`)}`, officeConnected[id] ?? null, "company"));
  const cliApps = NATIVE_APPS.map((definition) => ({ definition,
    instance: instances.find((instance) => instance.instanceId === definition.instanceId && instance.driverKind === definition.driverKind),
    words: `${definition.name} ${nativeCliName(definition.name)} ${definition.command} ${t(definition.source === "cli" ? "nativeCli.cliGroup" : "nativeCli.desktopGroup")} ${t("piAgent.cliApps")}`,
  }));
  const shownClis = cliApps.filter(({ words, instance }) => filter === "local-ai"
    ? !search || words.toLowerCase().includes(search)
    : shown(words, instance?.cliConnected === true, "local-ai"));
  const ownServers = mcpServers.filter(ownMcpServer);
  const ownServerShown = (server: McpServerListing) => matchesCatalogSearch(`${server.name} ${isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ")}`, search);
  const connectedCount = HOSTED_MCP_APPS.filter((app) => hostedConnected?.[app.id] === true).length + ownServers.filter(mcpServerConnected).length
    + NATIVE_OFFICE_APPS.filter(id => officeConnected[id] === true).length + Number(emailConnected === true) + cliApps.filter(({ instance }) => instance?.cliConnected === true).length;
  const hasOtherCards = shownHosted.size > 0 || showEmail || shownOffice.length > 0
    || filter === "connected" && ownServers.some((server) => mcpServerConnected(server) && ownServerShown(server));
  const hasCards = hasOtherCards || shownClis.length > 0;
  const inventoryReady = hostedConnected !== null && emailConnected !== null;
  const empty = connectedInventoryCopy(inventoryReady ? "ready" : "loading");
  const appGrants = useAppGrants({ status: NO_SERVICES, emailConnected, inventoryReady: emailConnected !== null });
  const close = () => dispatch({ type: "togglePlugins", open: false });
  const chooseFilter = (next: AppsFilter) => {
    setAppsFilter(next === "mcp" || next === "local-ai" ? "all" : next);
    dispatch({ type: "togglePlugins", open: true, surface: next === "mcp" || next === "local-ai" ? next : "apps" });
  };

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter((element) => element.getClientRects().length > 0);
    const controls = focusable();
    (controls.find((element) => element.matches("input")) ?? controls[0] ?? dialog)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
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
    return () => { window.removeEventListener("keydown", onKeyDown); returnFocus?.focus(); };
  }, [dispatch]);

  const pill = "inline-flex h-7 shrink-0 items-center justify-center gap-2 rounded-full px-3 text-[13px] font-medium leading-5 transition-colors";
  const pillTone = (selected: boolean) => selected ? "bg-ink text-app" : "bg-control/70 text-ink-secondary hover:bg-raised-hover hover:text-ink";
  return (
    <div className="glass-popup-frame" style={glassPopupFrameStyle()} onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div aria-hidden="true" className="glass-scrim pointer-events-none absolute inset-0" />
      <div ref={dialogRef} data-tour="apps-panel" role="dialog" data-look="dialog" aria-modal="true" aria-labelledby="plugins-title" tabIndex={-1}
        className="glass-surface apps-surface glass-popup animate-pop-in relative flex max-w-[780px] flex-col overflow-hidden rounded-2xl">
        <header className="flex flex-col gap-4 px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
          <div>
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
            <p className="mt-0.5 text-[13px] leading-5 text-ink-secondary">{t("apps.subtitle")}</p>
          </div>
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-control/70 px-3.5 focus-within:ring-1 focus-within:ring-accent">
            <Search size={15} className="shrink-0 text-ink-secondary" />
            <input value={typed} onChange={(event) => setSearch(event.target.value)} placeholder={t("connectors.searchPlaceholder")}
              aria-label={t("connectors.searchPlaceholder")} className="min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-secondary focus:outline-none" />
          </label>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("apps.categoriesAria")}>
            <button type="button" data-apps-filter="all" aria-pressed={filter === "all"} onClick={() => chooseFilter("all")} className={cn(pill, pillTone(filter === "all"))}>{t("apps.filter.all")}</button>
            {APP_CATEGORIES.map(({ id, label }) => <button key={id} type="button" data-apps-category={id} data-apps-filter={id}
              aria-pressed={filter === id} onClick={() => chooseFilter(id)} className={cn(pill, pillTone(filter === id))}>{t(label)}</button>)}
            <button type="button" data-apps-filter="local-ai" aria-pressed={filter === "local-ai"} onClick={() => chooseFilter(filter === "local-ai" ? "all" : "local-ai")} className={cn(pill, pillTone(filter === "local-ai"))}>
              <BotIcon size={14} aria-hidden="true" />{t("piAgent.cliApps")}
            </button>
            <button type="button" data-apps-filter="mcp" aria-pressed={filter === "mcp"} onClick={() => chooseFilter(filter === "mcp" ? "all" : "mcp")} className={cn(pill, pillTone(filter === "mcp"))}>
              <Server size={14} aria-hidden="true" />{t("apps.filter.mcp")}
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-7 sm:px-7">
          <SavedKeysReset notice />
          {filter !== "mcp" && <div data-apps-grid className="@container flex flex-col gap-7 pt-1">
            {(shownClis.length > 0 || filter === "local-ai") && <section data-apps-section="apps-local-ai-title" aria-labelledby="apps-local-ai-title" className="flex min-w-0 flex-col gap-5">
              <h2 id="apps-local-ai-title" className="px-2 text-[14px] font-semibold text-ink">{t("piAgent.cliApps")}</h2>
              {(["cli", "desktop"] as const).map((source) => {
                const apps = shownClis.filter(({ definition }) => definition.source === source);
                return apps.length > 0 && <div key={source} data-native-app-group={source}>
                  <AppsSection id={`apps-native-${source}-title`} title={t(source === "cli" ? "nativeCli.cliGroup" : "nativeCli.desktopGroup")}
                    description={source === "desktop" ? t("nativeCli.desktopGroupHint") : undefined}>
                    {apps.map(({ definition, instance }) => <NativeCliAppCard key={definition.instanceId} definition={definition} instance={instance} onHost={window.ogb?.remoteClient?.active === true} />)}
                  </AppsSection>
                </div>;
              })}
              {shownClis.length === 0 && <div className="flex min-h-40 flex-col items-center justify-center text-center" role="status">
                <div className="text-[14px] font-medium text-ink">{t("connectors.noAppsFound")}</div>
                <div className="mt-1 text-[13px] text-ink-secondary">{t("connectors.tryDifferentSearch")}</div>
              </div>}
            </section>}
            <div className={filter === "local-ai" || (!hasOtherCards && shownClis.length > 0) ? "hidden" : "contents"}>
            <AppsSection id="apps-grid-title" title={search ? t("connectors.section.results") : filter === "connected" ? t("connectors.section.yours") : t(APP_CATEGORIES.find(category => category.id === filter)?.label ?? "connectors.section.available")}
              after={!hasCards && <div className="flex min-h-40 flex-col items-center justify-center text-center" role="status">
                <div className="text-[14px] font-medium text-ink">{listing === "connected" ? empty.title : t("connectors.noAppsFound")}</div>
                <div className="mt-1 text-[13px] text-ink-secondary">{listing === "connected" ? empty.description : t("connectors.tryDifferentSearch")}</div>
              </div>}>
              <McpServersPanel hostedCards={{ shown: (id) => shownHosted.has(id), onConnections: setHostedConnected, onServers: setMcpServers,
                ...(filter === "connected" ? { ownServers: { shown: ownServerShown, manage: () => chooseFilter("mcp") } } : {}) }} refreshKey={cardsRefresh} />
              {NATIVE_OFFICE_APPS.map(id => <div key={id} className={shownOffice.includes(id) ? "contents" : "hidden"}><NativeOfficeCard id={id} refreshKey={cardsRefresh} onConnection={(id, connected) => setOfficeConnected(current => current[id] === connected ? current : { ...current, [id]: connected })} /></div>)}
              <div data-native-card="email" className={showEmail ? "contents" : "hidden"}><EmailCard refreshKey={cardsRefresh} onConnection={setEmailConnected} /></div>
            </AppsSection>
            </div>
          </div>}
          {filter === "mcp" && <div className="pt-1">
            <McpServersPanel embedded refreshKey={cardsRefresh} />
          </div>}
        </div>
        {appGrants.changing && <AppGrantPrompt key={appGrants.changing} app={appGrants.changing === "email" ? t("email.title") : appGrants.changing}
          slug={appGrants.changing} bots={appGrants.bots} onDone={appGrants.done} onDismiss={appGrants.dismiss} />}
      </div>
    </div>
  );
}
