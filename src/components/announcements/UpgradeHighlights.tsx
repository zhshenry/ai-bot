import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, BookOpen, BookOpenCheck, Cable, CalendarClock, CalendarDays, Check, ChevronDown, ChevronRight, FileClock, GitBranch, History, ListChecks, ListFilter, ShieldCheck, SlidersHorizontal, Sparkles, SquareTerminal, X } from "lucide-react";
import type { DesktopNoticesState, HighlightItem } from "../../../electron/desktop-prefs.mjs";
import memory from "@/assets/whats-new/memory.webp";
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
  memory: { image: memory, icon: BookOpen, label: "highlights.memory", short: "highlights.shortMemory", title: "highlights.memoryTitle", body: "highlights.memoryBody", note: "highlights.retained", action: null },
  routines: { image: routines, icon: ListChecks, label: "routines.title", short: "highlights.shortTasks", title: "highlights.routineTitle", body: "highlights.routineBody", note: "highlights.schedule", action: null },
  vault: { image: vault, icon: ShieldCheck, label: "settings.section.vault", short: "settings.section.vault", title: "highlights.vaultTitle", body: "highlights.vaultBody", note: "highlights.vaultReview", action: "highlights.openVault" },
  calendar: { image: calendar, icon: CalendarDays, label: "highlights.calendar", short: "highlights.shortCalendar", title: "highlights.calendarTitle", body: "highlights.calendarBody", note: "highlights.calendarGroup", action: "highlights.openCalendar" },
  connections: { image: connections, icon: Cable, label: "highlights.connections", short: "highlights.shortConnections", title: "highlights.connectionsTitle", body: "highlights.connectionsBody", note: "highlights.connectionsNote", action: "highlights.openConnections" },
  management: { image: management, icon: SlidersHorizontal, label: "highlights.management", short: "highlights.shortManagement", title: "highlights.managementTitle", body: "highlights.managementBody", note: "highlights.managementNote", action: "highlights.openConnections" },
  github: { image: github, icon: GitBranch, label: "highlights.github", short: "highlights.github", title: "highlights.githubTitle", body: "highlights.githubBody", note: "highlights.githubNote", action: "highlights.openGithub" },
  codex: { image: codex, icon: SquareTerminal, label: "highlights.codex", short: "highlights.shortCodex", title: "highlights.codexTitle", body: "highlights.codexBody", note: "highlights.codexNote", action: "highlights.openCodex" },
  filter: { image: filter, icon: ListFilter, label: "highlights.filter", short: "highlights.shortFilter", title: "highlights.filterTitle", body: "highlights.filterBody", note: "highlights.filterNote", action: "highlights.openFilter" },
} as const;

function emphasis(text: string) {
  return text.split("**").map((part, i) => i % 2 ? <strong key={i} className="font-bold text-ink">{part}</strong> : part);
}

type Highlights = NonNullable<DesktopNoticesState["highlights"]>;

export function UpgradeHighlights({ items: approved, version, previous = [], previousVersion, onClose, onUpdates }: Omit<Highlights, "id"> & {
  onClose: () => void;
  onUpdates: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const moreButton = () => dialog.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
  useModalDialog(dialog, () => {
    const more = moreButton();
    if (more?.getAttribute("aria-expanded") === "true") more.click();
    else onClose();
  });
  const [selection, setSelection] = useState<{ items: HighlightItem[]; index: number }>();
  const upgrade = useRoutineUpgrade();
  const count = upgrade.status === "ready" ? upgrade.count : 0;
  const priority = previous.length > 0 && count > 0 && approved.includes("routines");
  const items = selection?.items ?? (priority ? ["routines" as const, ...approved.filter(k => k !== "routines")] : approved).slice(0, 8);
  const index = selection?.index ?? 0;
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
      case "management": return dispatch({ type: "togglePlugins", open: true, surface: "apps" });
      case "github": return dispatch({ type: "togglePlugins", open: true, surface: "apps", detail: "github" });
      case "connections": return dispatch({ type: "togglePlugins", open: true, surface: "local-ai" });
      case "codex": return dispatch({ type: "togglePlugins", open: true, surface: "local-ai", detail: cliOnly ? "codex" : "codex-desktop" });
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
  const short = compact && !pair || !activeLocale().startsWith("zh");
  const label = (key: HighlightItem) => t(short ? pages[key].short : pages[key].label);
  const dot = (key: HighlightItem) => key === "routines" && count > 0 ? <span className="size-1.5 shrink-0 rounded-full bg-warning" /> : null;
  const group = (older: boolean) => items.filter(key => previous.includes(key) === older).map((key, i) => {
    const Icon = pages[key].icon;
    return {
      key, label: t(pages[key].label), icon: <Icon />, checked: key === current, active: key === current,
      heading: i === 0 ? [older ? previousVersion : version, t(older ? "highlights.previous" : "highlights.current")].join("  ") : undefined,
      separatorBefore: older && i === 0 && previous.length < items.length,
      trailing: <>{dot(key)}{key === current && <Check size={16} className="text-accent-text" />}</>,
      onSelect: () => select(items.indexOf(key)),
    };
  });
  const navigate = (event: KeyboardEvent) => {
    if (!multiple || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || moreButton()?.getAttribute("aria-expanded") === "true") return;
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
        onKeyDown={navigate} className="ui-modal animate-pop-in flex max-h-full w-[528px] max-w-full flex-col overflow-hidden rounded-[24px] border-0 bg-composer text-ink outline-none! motion-reduce:animate-none">
        <div className="relative aspect-[528/204] max-h-[30dvh] w-full shrink-0 overflow-hidden bg-raised">
          {items.map((item, i) => <img key={item} src={pages[item].image} alt=""
            className="absolute inset-0 size-full object-cover transition-opacity duration-200 motion-reduce:transition-none" style={{ opacity: index === i ? 1 : 0 }} />)}
          <span className="absolute start-3 top-3 flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[13px] font-semibold text-[#264f91] sm:start-5 sm:top-4 sm:py-1.5">
            <Sparkles size={15} />{title}
          </span>
          <button type="button" onClick={onClose} aria-label={t("common.close")}
            className="absolute end-3 top-3 flex size-8 items-center justify-center rounded-full bg-white/80 text-slate-700 shadow-sm hover:bg-white sm:end-4 sm:top-4"><X size={18} /></button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pt-5 sm:px-8">
          {multiple && <div className="mb-4 flex items-center justify-between gap-2 sm:mb-5">
            <div className={cn("flex min-w-0 items-center rounded-full bg-ink/[0.055] p-[3px]", !pair && "flex-1")}>
              <div role="tablist" aria-label={title} className="flex min-w-0 flex-1 gap-px">
                {items.slice(0, limit).map((item, i) => <button key={item} type="button" role="tab" id={`highlight-${item}`} aria-controls="highlight-detail"
                  aria-label={t(pages[item].label)} aria-description={item === "routines" && count > 0 ? t("highlights.pending", { count }) : undefined}
                  aria-selected={index === i} tabIndex={index === i ? 0 : -1} onClick={() => select(i)}
                  className={cn(pair ? "w-[88px]" : "flex-1", "flex h-[30px] min-w-0 items-center justify-center gap-1 rounded-full text-[13px] font-medium text-ink-secondary hover:bg-ink/5 aria-selected:bg-composer aria-selected:font-semibold aria-selected:text-ink aria-selected:shadow-sm",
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
            aria-labelledby={multiple && !extra ? `highlight-${current}` : undefined} aria-live="polite" aria-atomic="true" className="grid">
            {items.map((item, i) => {
              const Icon = item === "memory" ? ShieldCheck : item === "routines" ? CalendarClock : item === "filter" ? BookOpenCheck : pages[item].icon;
              const SecondIcon = item === "memory" ? History : ListChecks;
              const key = pages[item].action;
              const action = key ? t(key) : null;
              return <section key={item} inert={index !== i} aria-hidden={index !== i}
                className="col-start-1 row-start-1 min-w-0 aria-hidden:invisible">
                <h2 className="text-[22px] leading-[1.36] font-semibold tracking-tight text-balance sm:text-[25px]">{t(pages[item].title)}</h2>
                <p className="mt-2.5 text-[14px] leading-[1.7] text-pretty text-ink-secondary sm:text-[15px]">{emphasis(t(pages[item].body))}
                  {item === "management" && <span className="block">{t("highlights.managementExample")}</span>}
                  {item === "vault" && <span className="block text-[13px]">{t("highlights.vaultScope")}</span>}
                </p>
                {item === "routines" && count > 0 ? (
                  <button type="button" onClick={() => { onClose(); openTasks(); }}
                    className="mt-4 flex min-h-[63px] w-full items-center gap-2 rounded-2xl bg-accent/[0.07] p-2.5 text-start text-[13px] hover:bg-accent/10 sm:mt-5 sm:gap-3 sm:px-4">
                    <FileClock size={20} className="shrink-0 text-accent-text max-[380px]:hidden" />
                    <span className="flex-1"><strong className="block font-semibold sm:text-[14px]">{t("highlights.pending", { count })}</strong>
                      <span className="text-[12px] text-ink-secondary">{t("highlights.paused")}</span></span>
                    <span className="flex items-center font-medium text-accent-text">{t("highlights.tasks")}<ChevronRight size={15} /></span>
                  </button>
                ) : item === "filter" && !botId ? (
                  <p className="mt-4 text-[14px] text-ink-secondary">{t(pages.filter.note)}</p>
                ) : action ? (
                  <button type="button" aria-label={action} aria-describedby={`highlight-note-${item}`}
                    className="mt-4 flex min-h-[63px] w-full items-center gap-3 rounded-2xl bg-ink/[0.045] px-4 py-2.5 text-start hover:bg-ink/[0.08] max-[430px]:gap-2 max-[430px]:px-3 sm:mt-5"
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
                    <p className="flex gap-2.5"><SecondIcon size={18} className="mt-0.5 shrink-0 text-accent-text" /><span>{emphasis(t(item === "memory" ? "highlights.undo" : "highlights.review"))}</span></p>
                  </div>
                )}
              </section>;
            })}
          </div>
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-2 px-5 py-5 sm:px-8 sm:py-7">
          <button type="button" onClick={onUpdates} className="-ms-2 flex min-h-9 items-center gap-1.5 rounded-full px-2 text-[13px] font-medium text-ink-secondary hover:bg-ink/5 hover:text-ink">
            <History size={16} />{t("highlights.all")}
          </button>
          <button type="button" onClick={last ? onClose : () => select(index + 1)}
            className="flex h-10 min-w-[100px] items-center justify-center gap-1.5 rounded-full bg-accent px-5 text-[14px] font-semibold text-accent-ink hover:brightness-95">
            {last ? t("highlights.done") : <>{t("highlights.next")}<ArrowRight size={17} /></>}
          </button>
        </footer>
      </div>
    </div>
  </Layer>;
}
