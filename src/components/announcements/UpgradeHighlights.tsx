import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, BookOpenCheck, Cable, CalendarClock, CalendarDays, Check, ChevronDown, ChevronRight, CodeXml, FileClock, FileText, FlaskConical, GitBranch, Globe, History, LayoutGrid, ListChecks, ListFilter, Monitor, PanelsTopLeft, Plug, Server, ShieldCheck, SlidersHorizontal, Sparkles, SquareTerminal, X } from "lucide-react";
import type { DesktopNoticesState, HighlightCatalog, HighlightItem } from "../../../electron/desktop-prefs.mjs";
import connectorUpdate from "@/assets/whats-new/connector-update.webp";
import intelligentUi from "@/assets/whats-new/intelligent-ui.webp";
import backgroundTask from "@/assets/whats-new/background-task.webp";
import { openBotSettings } from "../bot-panel/panel-link";
import routines from "@/assets/whats-new/routine.webp";
import vault from "@/assets/whats-new/vault.webp";
import calendar from "@/assets/whats-new/calendar.webp";
import connections from "@/assets/whats-new/connections.webp";
import management from "@/assets/whats-new/management.webp";
import github from "@/assets/whats-new/github.webp";
import codex from "@/assets/whats-new/codex-status.webp";
import filter from "@/assets/whats-new/memory-filter.webp";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { useMediaQuery } from "@/lib/use-media-query";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { Layer } from "../Layer";
import { SidebarPopoverMenu } from "../SidebarPopoverMenu";
import { useOpenRoutineUpgrade, useRoutineUpgrade } from "../routines/RoutineUpgradeNotice";

const pages = {
  appArchitecture: { image: connectorUpdate, icon: LayoutGrid, label: "highlights.architecture", short: "highlights.shortArchitecture", title: "highlights.architectureTitle", body: "highlights.architectureBody", note: "highlights.architectureNote", action: "highlights.manageApps" },
  intelligentUi: { image: intelligentUi, icon: FlaskConical, label: "settings.experimental.intelligentUi", short: "settings.experimental.intelligentUi", title: "highlights.intelligentTitle", body: "highlights.intelligentBody", note: "highlights.intelligentNote", action: "highlights.openBeta" },
  connectorUpdate: { image: connectorUpdate, icon: LayoutGrid, label: "highlights.connectors", short: "highlights.connectors", title: "highlights.connectorsTitle", body: "highlights.connectorsBody", note: "highlights.connectorsNote", action: "highlights.manageApps" },
  backgroundTask: { image: backgroundTask, icon: PanelsTopLeft, label: "highlights.background", short: "highlights.background", title: "highlights.backgroundTitle", body: "highlights.backgroundBody", note: "highlights.backgroundNote", action: "highlights.openSessions" },
  memory: { image: filter, icon: BookOpenCheck, label: "highlights.memory", short: "highlights.shortMemory", title: "highlights.filterTitle", body: "highlights.memoryBody", note: "highlights.retained", action: "highlights.openFilter" },
  routines: { image: routines, icon: ListChecks, label: "routines.title", short: "highlights.shortTasks", title: "highlights.routineTitle", body: "highlights.routineBody", note: "highlights.schedule", action: null },
  vault: { image: vault, icon: ShieldCheck, label: "settings.section.vault", short: "settings.section.vault", title: "highlights.vaultTitle", body: "highlights.vaultBody", note: "highlights.vaultReview", action: "highlights.openVault" },
  calendar: { image: calendar, icon: CalendarDays, label: "highlights.calendar", short: "highlights.shortCalendar", title: "highlights.calendarTitle", body: "highlights.calendarBody", note: "highlights.calendarGroup", action: "highlights.openCalendar" },
  connections: { image: connections, icon: Cable, label: "highlights.connections", short: "highlights.shortConnections", title: "highlights.connectionsTitle", body: "highlights.connectionsBody", note: "highlights.connectionsNote", action: "highlights.openConnections" },
  management: { image: management, icon: SlidersHorizontal, label: "highlights.management", short: "highlights.shortManagement", title: "highlights.managementTitle", body: "highlights.managementBody", note: "highlights.managementNote", action: "highlights.openConnections" },
  github: { image: github, icon: GitBranch, label: "highlights.github", short: "highlights.github", title: "highlights.githubTitle", body: "highlights.githubBody", note: "highlights.githubNote", action: "highlights.openGithub" },
  codex: { image: codex, icon: SquareTerminal, label: "highlights.codex", short: "highlights.shortCodex", title: "highlights.codexTitle", body: "highlights.codexBody", note: "highlights.codexNote", action: "highlights.openCodex" },
  filter: { image: filter, icon: ListFilter, label: "highlights.filter", short: "highlights.shortFilter", title: "highlights.filterTitle", body: "highlights.filterBody", note: "highlights.filterNote", action: "highlights.openFilter" },
} as const;

const connectionMethods = [
  [Server, "highlights.methodMcp"], [Monitor, "highlights.methodDesktop"], [SquareTerminal, "highlights.methodCli"],
  [Globe, "highlights.methodWeb"], [CodeXml, "highlights.methodApi"], [Plug, "highlights.methodLocal"],
] as const;

function emphasis(text: string) {
  return text.split("**").map((part, i) => i % 2 ? <strong key={i} className="font-bold text-ink">{part}</strong> : part);
}

const exampleMethods = [
  [Server, "highlights.methodMcp", "highlights.searchDocs"],
  [Monitor, "highlights.desktop", "highlights.editContent"],
  [SquareTerminal, "highlights.cli", "highlights.batchExport"],
] as const;

function ArchitectureExample() {
  return <div className="mt-4 grid min-h-32 content-center rounded-2xl bg-accent/[0.05] px-1 py-3 text-center text-[13px] max-[380px]:mt-2.5 max-[380px]:min-h-28 max-[380px]:py-2 sm:px-2">
    <div className="flex items-center justify-center gap-1.5">
      <FileText size={16} className="text-accent-text" />
      <strong className="text-[14px] font-semibold">{t("highlights.sampleApp")}</strong>
      <span className="rounded-md bg-composer px-1 text-[12px] text-ink-secondary">{t("highlights.example")}</span>
    </div>
    <div aria-hidden="true" className="relative mx-auto mt-4 mb-1.5 h-3 w-2/3 rounded-t-lg border-x border-t border-accent/35">
      <div className="absolute bottom-0 left-1/2 h-6 w-px bg-accent/35" />
    </div>
    <ul className="grid grid-cols-3 leading-5 max-[390px]:text-[12px]">
      {exampleMethods.map(([Icon, label, capability]) => <li key={label}>
        <span className="flex items-center justify-center gap-1 font-semibold sm:gap-1.5">
          <Icon size={16} className="shrink-0 text-accent-text max-[390px]:size-3.5" />{t(label)}
        </span>
        <span className="mt-0.5 block text-ink-secondary">{t(capability)}</span>
      </li>)}
    </ul>
  </div>;
}

function IntelligentUiExample() {
  const [byTeam, setByTeam] = useState(false);
  const [days, setDays] = useState(4);
  const duration = days === 1 ? t("highlights.day") : t("highlights.days", { count: days });
  const people = Math.ceil(800 / (25 * days));
  return <div className="mt-4 grid min-h-32 content-center gap-2.5 rounded-2xl bg-accent/[0.05] p-3 text-[13px] tabular-nums max-[390px]:px-2 max-[390px]:text-[12px] max-[380px]:mt-2.5 max-[380px]:min-h-28 max-[380px]:gap-1 max-[380px]:py-2 sm:px-4">
    <div role="group" aria-label={t("highlights.questions")} className="flex gap-2 max-[390px]:gap-1"
      onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = event.target === event.currentTarget.firstElementChild;
        setByTeam(next);
        event.currentTarget.querySelectorAll("button")[next ? 1 : 0]?.focus();
      }}>
      {(["highlights.staffing", "highlights.byTeam"] as const).map((key, i) =>
        <button type="button" key={key} aria-pressed={byTeam === (i === 1)} onClick={() => setByTeam(i === 1)}
          className="min-h-8 rounded-full border border-ink/15 bg-composer px-3 py-1 hover:border-accent aria-pressed:border-accent/40 aria-pressed:bg-accent/10 aria-pressed:font-semibold aria-pressed:text-accent-text max-[390px]:px-2">{t(key)}</button>)}
    </div>
    <div className="grid items-center" aria-live="polite">
      <div className="col-start-1 row-start-1 min-w-0 aria-hidden:invisible" aria-hidden={byTeam} inert={byTeam}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="highlight-days" className="text-balance">{t("highlights.tickets")}</label>
          <output htmlFor="highlight-days" className="whitespace-nowrap [&_strong]:text-[18px] [&_strong]:text-accent-text">{emphasis(t("highlights.people", { count: people }))}</output>
        </div>
        <div className="flex items-center gap-4">
          <input type="range" id="highlight-days" min={1} max={8} value={days} aria-valuetext={duration}
            className="h-8 min-w-0 flex-1 accent-accent" onChange={event => setDays(event.currentTarget.valueAsNumber)} />
          <span className="font-semibold">{duration}</span>
        </div>
      </div>
      <table aria-hidden={!byTeam} className="col-start-1 row-start-1 w-full table-fixed text-center leading-6 aria-hidden:invisible [&_th]:font-normal [&_th]:text-ink-secondary">
        <thead className="border-b border-accent/20"><tr>
          <th>{t("highlights.group")}</th><th>{t("highlights.first")}</th><th>{t("highlights.second")}</th><th>{t("highlights.third")}</th><th>{t("highlights.total")}</th>
        </tr></thead>
        <tbody><tr><th>{t("highlights.ticketCount")}</th><td>360</td><td>260</td><td>180</td><td className="font-semibold text-accent-text">800</td></tr></tbody>
      </table>
    </div>
  </div>;
}

type Highlights = NonNullable<DesktopNoticesState["highlights"]>;

let resume: { version: string; item: HighlightItem } | undefined;

export function UpgradeHighlights({ items: latest, version: latestVersion, archive, previous = [], previousVersion, replay = false, onClose: close, onUpdates }: Omit<Highlights, "id" | "previous"> & {
  previous?: HighlightItem[];
  replay?: boolean;
  archive?: HighlightCatalog;
  onClose: () => void;
  onUpdates: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const history = replay ? archive : undefined;
  const [archived, setArchived] = useState(() => Boolean(history && resume?.version === history.version));
  const { version, items: approved } = archived && history ? history : { version: latestVersion, items: latest };
  const moreButton = () => dialog.current?.querySelector<HTMLButtonElement>('[data-highlight-tabs] [aria-haspopup="menu"]');
  const openMenu = () => dialog.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"][aria-expanded="true"]');
  useModalDialog(dialog, () => {
    const menu = openMenu();
    if (menu) menu.click();
    else onClose();
  });
  const [selection, setSelection] = useState<{ items: HighlightItem[]; index: number }>();
  const upgrade = useRoutineUpgrade();
  const count = upgrade.status === "ready" ? upgrade.count : 0;
  const priority = (replay || previous.length > 0) && count > 0 && approved.includes("routines");
  const items = selection?.items ?? (priority ? ["routines" as const, ...approved.filter(k => k !== "routines")] : approved).slice(0, 8);
  const release = version.split("-")[0]!;
  const [start, setStart] = useState(() => replay && resume?.version === release ? resume.item : undefined);
  const index = selection?.index ?? (start ? Math.max(0, items.indexOf(start)) : 0);
  const onClose = () => {
    resume = { version: release, item: items[index]! };
    close();
  };
  const finish = () => {
    resume = undefined;
    close();
  };
  const select = (next: number) => setSelection({ items, index: next });
  const openTasks = useOpenRoutineUpgrade();
  const dispatch = useStoreDispatch();
  const botId = useStoreSelector(s => s.bots.find(b => !b.hidden && b.id === s.selectedId)?.id);
  const cliOnly = useStoreSelector(s => s.instances.some(a => a.instanceId === "codex" && a.cliConnected) &&
    !s.instances.some(a => a.instanceId === "codex-desktop" && a.cliConnected));
  const open = (item: HighlightItem) => {
    onClose();
    switch (item) {
      case "vault": return dispatch({ type: "toggleAppSettings", open: true, section: "vault" });
      case "calendar": return dispatch({ type: "showRoutines", view: "calendar" });
      case "backgroundTask": return openBotSettings(dispatch, "overview", { botId, anchor: "application-sessions" });
      case "intelligentUi": return dispatch({ type: "toggleAppSettings", open: true, section: "beta" });
      case "appArchitecture":
      case "connectorUpdate":
      case "management": return dispatch({ type: "togglePlugins", open: true, surface: "apps" });
      case "github": return dispatch({ type: "togglePlugins", open: true, surface: "apps", detail: "github" });
      case "connections": return dispatch({ type: "togglePlugins", open: true, surface: "local-ai" });
      case "codex": return dispatch({ type: "togglePlugins", open: true, surface: "local-ai", detail: cliOnly ? "codex" : "codex-desktop" });
      case "memory":
      case "filter": return dispatch({ type: "toggleSettings", open: true, section: "memory", botId });
    }
  };
  const multiple = items.length > 1;
  const last = index === items.length - 1;
  const title = t("highlights.title");
  const compact = useMediaQuery("(max-width: 520px)");
  const menu = items.length > 4 || (previous.length > 0 && previous.length < items.length);
  const limit = menu ? compact ? 3 : 4 : items.length;
  const extra = index >= limit;
  const current = items[index]!;
  const pair = items.length === 2 && !menu;
  const examples = items.includes("intelligentUi");
  const short = compact && !pair || !activeLocale().startsWith("zh");
  const label = (key: HighlightItem) => t(short ? pages[key].short : pages[key].label);
  const dot = (key: HighlightItem) => key === "routines" && count > 0 ? <span className="size-1.5 shrink-0 rounded-full bg-warning" /> : null;
  const group = (older: boolean) => items.filter(key => previous.includes(key) === older).map((key, i) => {
    const Icon = pages[key].icon;
    return {
      key, label: t(pages[key].label), icon: <Icon />, checked: key === current, active: key === current,
      heading: i === 0 ? [older ? previousVersion : version, t(replay ? "highlights.title" : older ? "highlights.previous" : "highlights.current")].join("  ") : undefined,
      separatorBefore: older && i === 0 && previous.length < items.length,
      trailing: <>{dot(key)}{key === current && <Check size={16} className="text-accent-text" />}</>,
      onSelect: () => select(items.indexOf(key)),
    };
  });
  const navigate = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement) return;
    if (!multiple || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || openMenu() || (event.target as HTMLElement).closest('[role="menu"]')) return;
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : event.key === "ArrowRight" ? (index + 1) % items.length
      : event.key === "ArrowLeft" ? (index + items.length - 1) % items.length : null;
    if (next === null) return;
    event.preventDefault();
    select(next);
    if (next >= limit) moreButton()?.focus();
    else dialog.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return <Layer modal>
    <div className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-3" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} data-upgrade-highlights="" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        onKeyDown={navigate} className="ui-modal animate-pop-in relative flex max-h-full w-[528px] max-w-full flex-col overflow-hidden rounded-[24px] border-0 bg-composer text-ink outline-none! motion-reduce:animate-none">
        <div className="relative aspect-[528/204] max-h-[30dvh] w-full shrink-0 overflow-hidden bg-raised">
          {items.map((item, i) => <img key={item} src={pages[item].image} alt=""
            className="absolute inset-0 size-full object-cover transition-opacity duration-200 motion-reduce:transition-none" style={{ opacity: index === i ? 1 : 0 }} />)}
          {!history && <span className="absolute start-3 top-3 flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[13px] font-semibold text-[#264f91] max-[360px]:start-2 max-[360px]:gap-1 max-[360px]:px-1.5 max-[360px]:text-[12px] sm:start-5 sm:top-4 sm:py-1.5">
            <Sparkles size={15} />{title}
          </span>}
          <button type="button" onClick={onClose} aria-label={t("common.close")}
            className="absolute end-3 top-3 flex size-8 items-center justify-center rounded-full bg-white/80 text-slate-700 shadow-sm hover:bg-white sm:end-4 sm:top-4"><X size={18} /></button>
        </div>
        {history && <div data-highlight-version="" className="absolute start-3 top-3 z-10 sm:start-5 sm:top-4 [&_[role=menu]]:start-0 [&_[role=menu]]:end-auto [&_[role=menu]]:w-max [&_[role=menu]]:min-w-[178px] [&_[aria-checked=true]]:bg-accent/10 [&_[aria-checked=true]]:text-accent-text [&_[role=menuitemradio]>span:first-child]:flex-none [&_[role=menuitemradio]]:tabular-nums">
          <SidebarPopoverMenu placement="below" ariaLabel={t("highlights.switchVersion")} triggerLabel={t("highlights.chooseVersion", { version })}
            triggerClassName="flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[13px] font-semibold text-[#264f91] hover:bg-white sm:py-1.5"
            renderTrigger={({ open }) => <><Sparkles size={15} /><span className="me-0.5 border-e border-current/20 pe-1.5 leading-none max-[510px]:hidden">{title}</span>
              <span className="text-[12px] tabular-nums">{version}</span><ChevronDown size={14} className={cn(open && "rotate-180")} /></>}
            items={[latestVersion, history.version].map((release, i) => ({
              key: release, label: release, checked: release === version,
              trailing: <>
                <span className={cn("flex-1 pe-2 text-[12px]", release !== version && "text-ink-secondary")}>{t(i ? "highlights.lastRelease" : "highlights.current")}</span>
                <Check size={16} className={cn(release !== version && "invisible")} />
              </>,
              onSelect: () => {
                if (version === release) return;
                setArchived(i === 1);
                setSelection(undefined);
                setStart(undefined);
              },
            }))} />
        </div>}
        <div className={cn("min-h-0 overflow-y-auto px-5 pt-5 sm:px-8", examples && "max-[380px]:px-4 max-[380px]:pt-3")}>
          {multiple && <div data-highlight-tabs="" className={cn("mb-4 flex items-center justify-between gap-2 sm:mb-5", examples && "max-[380px]:mb-3")}>
            <div className={cn("flex min-w-0 items-center rounded-full bg-ink/[0.055] p-[3px]", !pair && "flex-1")}>
              <div role="tablist" aria-label={title} className="flex min-w-0 flex-1 gap-px">
                {items.slice(0, limit).map((item, i) => <button key={item} type="button" role="tab" id={`highlight-${item}`} aria-controls="highlight-detail"
                  aria-label={t(pages[item].label)} aria-description={item === "routines" && count > 0 ? t("highlights.pending", { count }) : undefined}
                  aria-selected={index === i} tabIndex={index === i ? 0 : -1} onClick={() => select(i)}
                  className={cn(pair ? "min-w-[88px] px-3 max-[360px]:px-2" : "flex-1", "flex h-[30px] min-w-0 items-center justify-center gap-1 rounded-full text-[13px] font-medium text-ink-secondary hover:bg-ink/5 aria-selected:bg-composer aria-selected:font-semibold aria-selected:text-ink aria-selected:shadow-sm",
                    !compact && (item === "calendar" || item === "codex" || item === "routines" && count > 0) && "grow-[1.2]")}>
                  <span className="truncate">{label(item)}</span>{dot(item)}
                </button>)}
              </div>
              {menu && <>
                <span className="mx-1 h-3.5 w-px bg-ink/10 max-[380px]:mx-0.5" />
                <SidebarPopoverMenu align="end" width={218} ariaLabel={t("highlights.more")}
                  triggerLabel={extra ? t(pages[current].label) : t("highlights.more")}
                  items={[...group(false), ...group(true)]}
                  triggerClassName={cn("flex h-[30px] w-[98px] items-center justify-center gap-1 rounded-full text-[13px] max-[521px]:w-[78px] max-[370px]:w-[70px]",
                    extra ? "bg-composer font-semibold text-ink shadow-sm" : "text-ink-secondary hover:bg-ink/5 aria-expanded:bg-ink/5")}
                  renderTrigger={({ open }) => <><span className="truncate">{extra ? label(current) : t("highlights.more")}</span>
                    {extra && dot(current)}<ChevronDown size={14} className={cn("shrink-0", open && "rotate-180")} /></>} />
              </>}
            </div>
            <span className="w-8 shrink-0 text-end text-[13px] whitespace-nowrap text-ink-secondary tabular-nums max-[380px]:hidden">{index + 1} / {items.length}</span>
          </div>}
          <div id="highlight-detail" role={multiple ? "tabpanel" : undefined} aria-label={extra ? t(pages[current].label) : undefined}
            aria-labelledby={multiple && !extra ? `highlight-${current}` : undefined} aria-live="polite" aria-atomic="true" className={cn("grid", history && multiple && "sm:min-h-[208px]")}>
            {items.map((item, i) => {
              const Icon = item === "routines" ? CalendarClock : item === "filter" ? BookOpenCheck : pages[item].icon;
              const key = pages[item].action;
              const action = key ? t(key) : null;
              return <section key={item} inert={index !== i} aria-hidden={index !== i}
                className="col-start-1 row-start-1 min-w-0 aria-hidden:invisible">
                <h2 className={cn("text-[22px] leading-[1.36] font-semibold tracking-tight text-balance sm:text-[25px]", examples && "max-[380px]:text-[20px]")}>{(item === "connectorUpdate" || item === "backgroundTask" || examples) && activeLocale().startsWith("zh")
                  ? t(pages[item].title).split(/(?<=，)/).map(part => <span key={part} className="inline-block">{part}</span>) : t(pages[item].title)}</h2>
                <p className={cn("mt-2.5 text-[14px] leading-[1.7] text-ink-secondary sm:text-[15px]",
                  item === "connectorUpdate" ? "text-balance" : "text-pretty",
                  examples && "max-[380px]:mt-1.5 max-[380px]:leading-[1.5] sm:whitespace-pre-line")}>{emphasis(t(pages[item].body))}
                  {item === "management" && <span className="block">{t("highlights.managementExample")}</span>}
                  {item === "vault" && <span className="block text-[13px]">{t("highlights.vaultScope")}</span>}
                </p>
                {item === "appArchitecture" && <ArchitectureExample />}
                {item === "intelligentUi" && <IntelligentUiExample />}
                {item === "connectorUpdate" && (
                  <ul className="mt-4 grid grid-cols-[1fr_1.17fr_1fr] gap-x-3.5 gap-y-3 text-[14px] leading-5 font-medium max-[510px]:mt-3.5 max-[510px]:grid-cols-[1.15fr_1fr] max-[510px]:gap-x-2 max-[510px]:gap-y-2.5 max-[510px]:text-[13px] max-[350px]:text-[12px]">
                    {connectionMethods.map(([MethodIcon, methodLabel]) => (
                      <li key={methodLabel} className="flex items-center gap-2 max-[510px]:gap-1.5 max-[350px]:gap-1">
                        <MethodIcon aria-hidden="true" size={16} className="shrink-0 text-accent-text max-[350px]:size-3.5" />{t(methodLabel)}
                      </li>
                    ))}
                  </ul>
                )}
                {item === "routines" && count > 0 ? (
                  <button type="button" onClick={() => { onClose(); openTasks(); }}
                    className="mt-4 flex min-h-[63px] w-full items-center gap-2 rounded-2xl bg-accent/[0.07] p-2.5 text-start text-[13px] hover:bg-accent/10 sm:mt-5 sm:gap-3 sm:px-4">
                    <FileClock size={20} className="shrink-0 text-accent-text max-[380px]:hidden" />
                    <span className="flex-1"><strong className="block font-semibold sm:text-[14px]">{t("highlights.pending", { count })}</strong>
                      <span className="text-[12px] text-ink-secondary">{t("highlights.paused")}</span></span>
                    <span className="flex items-center font-medium text-accent-text">{t("highlights.tasks")}<ChevronRight size={15} /></span>
                  </button>
                ) : (item === "memory" || item === "filter" || item === "backgroundTask") && !botId ? (
                  <p className="mt-4 text-[14px] text-ink-secondary">{emphasis(t(pages[item].note))}</p>
                ) : action ? (
                  <button type="button" aria-label={action} aria-describedby={`highlight-note-${item}`}
                    className={cn("mt-4 flex min-h-[63px] w-full items-center gap-3 rounded-2xl bg-ink/[0.045] px-4 py-2.5 text-start hover:bg-ink/[0.08] max-[430px]:gap-2 max-[430px]:px-3 sm:mt-5", examples && "max-[380px]:mt-2.5 max-[380px]:py-2")}
                    onClick={() => open(item)}>
                    <Icon size={21} className="shrink-0 text-accent-text" />
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[14px] leading-[21px] font-semibold">{action}</strong>
                      <span id={`highlight-note-${item}`} className="mt-0.5 block text-[13px] leading-[19px] text-ink-secondary max-[430px]:text-[12px] max-[430px]:text-balance">{emphasis(t(pages[item].note))}</span>
                    </span>
                    <ChevronRight size={17} className="shrink-0 text-ink-secondary" />
                  </button>
                ) : (
                  <div className="mt-4 flex min-h-[63px] flex-col justify-center gap-2.5 text-[13px] leading-[23px] sm:mt-5 sm:text-[14px]">
                    <p className="flex gap-2.5"><Icon size={18} className="mt-0.5 shrink-0 text-accent-text" />{t(pages[item].note)}</p>
                    <p className="flex gap-2.5"><ListChecks size={18} className="mt-0.5 shrink-0 text-accent-text" /><span>{emphasis(t("highlights.review"))}</span></p>
                  </div>
                )}
              </section>;
            })}
          </div>
        </div>
        <footer className={cn("flex shrink-0 items-center justify-between gap-2 px-5 py-5 sm:px-8 sm:py-7", examples && "max-[380px]:py-3")}>
          <button type="button" onClick={onUpdates} className="-ms-2 flex min-h-9 items-center gap-1.5 rounded-full px-2 text-[13px] font-medium text-ink-secondary hover:bg-ink/5 hover:text-ink">
            <History size={16} />{t("highlights.all")}
          </button>
          <button type="button" onClick={last ? finish : () => select(index + 1)}
            className="flex h-10 min-w-[100px] items-center justify-center gap-1.5 rounded-full bg-accent px-5 text-[14px] font-semibold text-accent-ink hover:brightness-95">
            {last ? t("highlights.done") : <>{t("highlights.next")}<ArrowRight size={17} /></>}
          </button>
        </footer>
      </div>
    </div>
  </Layer>;
}
