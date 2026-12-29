import { t } from "@/lib/i18n";
import { memo, useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CornerDownLeft, Crown, MessageSquare, Search, Users } from "lucide-react";
import { BotAvatar } from "./Avatar";
import { Layer } from "./Layer";
import { api, formatTime, openBot } from "@/state/store";
import { useBotsApartFromTurns, useGroupsApartFromTurns, type BotApartFromTurns, type GroupApartFromTurns } from "@/state/apart-from-turns";
import { useStoreRef } from "@/state/store-ref";
import { useStoreSelector } from "@/state/store-select";
import { useActiveLocale } from "@/lib/use-active-locale";
import { rankByName } from "@/lib/palette-rank";
import { myDefaultBot, useViewerEmail } from "@/lib/default-bot";
import { BOTS_SECTION_ID, PINNED_SECTION_ID, orderedSidebarSections, partitionSidebarBots, sectionsInUse, simpleOrderedSections, userSectionId, userSectionName, withPrimaryTile } from "@/lib/sidebar-layout";
import { loadSectionOrder, loadSimpleSectionOrder } from "@/lib/sidebar-preferences";
import { useShowThreads } from "@/lib/thread-preferences";
import { cn } from "@/lib/cn";
import { type SearchHit, visibleSearchHits } from "@/lib/search-hit";
import { showToolCallsEnabled } from "@/lib/feature-flags";
import { landOnSearchHit } from "@/lib/focus-message";
import { imeComposing } from "@/lib/send-key";

type PaletteEntry =
  | { kind: "bot"; bot: BotApartFromTurns }
  | { kind: "room"; group: GroupApartFromTurns }
  | { kind: "message"; hit: SearchHit };
type PaletteFilter = "all" | PaletteEntry["kind"];
const FILTERS = ["all", "bot", "room", "message"] as const;
const FILTER_LABELS = { all: "palette.all", bot: "palette.bots", room: "palette.groups", message: "palette.messages" } as const;
const OPEN_EVENT = "aibot:open-command-palette";

export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export const CommandPalette = memo(function CommandPalette({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const store = useStoreRef(), dispatch = store.dispatch, allBots = useBotsApartFromTurns(), groups = useGroupsApartFromTurns();
  const sections = useStoreSelector((state) => state.sections);
  const showTools = useStoreSelector(state => showToolCallsEnabled(state.config));
  const viewerEmail = useViewerEmail();
  useActiveLocale();
  const showThreads = useShowThreads();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PaletteFilter | null>(null);
  const [messageHits, setMessageHits] = useState<SearchHit[] | null>([]);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null), dialogRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null), openerRef = useRef<HTMLElement | null>(null);
  const q = query.trim().toLowerCase(), activeFilter = filter ?? (q ? "all" : "bot");
  const searchMessages = Boolean(q) && (activeFilter === "all" || activeFilter === "message");

  useEffect(() => {
    const onOpen = () => {
      if (open) return;
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery(""); setFilter(null); setMessageHits([]); setError(null); setCursor(0); setOpen(true);
    };
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        if (open) setOpen(false); else onOpen();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener(OPEN_EVENT, onOpen); };
  }, [open]);

  useEffect(() => { onOpenChange?.(open); }, [onOpenChange, open]);
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    return () => { if (openerRef.current?.isConnected) openerRef.current.focus({ preventScroll: true }); };
  }, [open]);
  useEffect(() => {
    if (!open || !searchMessages) { setMessageHits([]); setError(null); return; }
    setMessageHits(null); setError(null);
    let alive = true;
    const timer = setTimeout(() => {
      api<{ hits?: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=40`)
        .then((result) => { if (alive) setMessageHits(result.hits ?? []); })
        .catch((reason: unknown) => {
          if (alive) { setMessageHits([]); setError(reason instanceof Error ? reason.message : String(reason)); }
        });
    }, 150);
    return () => { alive = false; clearTimeout(timer); };
  }, [open, q, searchMessages]);
  useEffect(() => setCursor(0), [q, activeFilter]);
  useEffect(() => { selectedRef.current?.scrollIntoView({ block: "nearest" }); }, [cursor, messageHits, q, activeFilter]);
  if (!open) return null;

  const bots = activeFilter === "all" || activeFilter === "bot" ? rankByName(allBots.filter((bot) => !bot.hidden), q) : [];
  const parts = withPrimaryTile(partitionSidebarBots(bots, { viewerEmail }), myDefaultBot(allBots, viewerEmail)?.id);
  const filed = [...parts.sectionedBots, ...parts.sectionChiefs];
  const filedIds = new Set(filed.map((bot) => bot.id));
  const names = sectionsInUse(sections ?? [], filed);
  const natural = [
    ...(parts.pinnedBots.length ? [PINNED_SECTION_ID] : []),
    ...(parts.unsectionedBots.length ? [BOTS_SECTION_ID] : []),
    ...names.filter((name) => filed.some((bot) => bot.section === name)).map(userSectionId),
  ];
  const order = simpleOrderedSections(orderedSidebarSections(natural, loadSectionOrder()), loadSimpleSectionOrder());
  const directories = [
    ...(parts.primary ? [{ id: "primary", label: t("palette.myBots"), bots: [parts.primary] }] : []),
    ...order.map((section) => ({
      id: section,
      label: section === PINNED_SECTION_ID ? t("sidebar.section.pinned") : section === BOTS_SECTION_ID ? t("palette.bots") : userSectionName(section)!,
      bots: section === PINNED_SECTION_ID ? parts.pinnedBots : section === BOTS_SECTION_ID ? parts.unsectionedBots : bots.filter((bot) => filedIds.has(bot.id) && bot.section === userSectionName(section)),
    })),
  ];
  const rooms = activeFilter === "all" || activeFilter === "room" ? rankByName(groups, q) : [];
  const hits = searchMessages ? visibleSearchHits(messageHits ?? [], showTools) : [];
  const entries: PaletteEntry[] = [
    ...directories.flatMap((section) => section.bots.map((bot): PaletteEntry => ({ kind: "bot", bot }))),
    ...rooms.map((group): PaletteEntry => ({ kind: "room", group })),
    ...hits.map((hit): PaletteEntry => ({ kind: "message", hit })),
  ];
  const selected = entries.length ? Math.min(cursor, entries.length - 1) : 0;
  const activate = async (entry: PaletteEntry) => {
    if (entry.kind === "message") {
      try { await landOnSearchHit(entry.hit, store.state(), dispatch, showThreads); }
      catch (reason) { dispatch({ type: "error", message: reason instanceof Error ? reason.message : String(reason) }); }
    } else if (entry.kind === "bot") {
      const bot = store.state().bots.find((candidate) => candidate.id === entry.bot.id);
      if (bot) openBot(dispatch, bot, showThreads);
    } else dispatch({ type: "select", id: entry.group.id });
    setOpen(false);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); }
    else if (event.key === "Tab") {
      const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>('input, button:not([disabled]):not([tabindex="-1"])') ?? [])];
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    } else if (event.target === inputRef.current) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setCursor(entries.length ? (selected + (event.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length : 0);
      } else if (event.key === "Enter") { event.preventDefault(); const entry = entries[selected]; if (entry) void activate(entry); }
    }
  };
  const row = (entry: PaletteEntry, index: number, children: React.ReactNode) => {
    const key = entry.kind === "bot" ? `bot:${entry.bot.id}` : entry.kind === "room" ? `room:${entry.group.id}` : `message:${entry.hit.threadId}:${entry.hit.messageId}`;
    return <button key={key} id={`${id}-${index}`} role="option" aria-selected={index === selected} tabIndex={-1}
      data-palette-bot={entry.kind === "bot" ? entry.bot.id : undefined}
      ref={index === selected ? selectedRef : undefined} onClick={() => void activate(entry)} onMouseMove={() => setCursor(index)}
      className={cn("flex min-h-14 w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left", index === selected ? "bg-menu-active" : "hover:bg-menu-hover")}>
      {children}
      {index === selected && <kbd aria-hidden="true" className="ml-auto shrink-0 rounded-md bg-ink/[0.06] px-2 py-1 text-[12px] text-ink-secondary max-sm:hidden">Enter</kbd>}
    </button>;
  };
  const heading = (label: string) => <div className="px-2.5 pt-3 pb-1.5 text-[13px] leading-[18px] text-ink-secondary">{label}</div>;
  let index = 0;

  return <Layer modal><div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 pb-4 pt-12 [:root[data-skin=daylight]_&]:bg-black/[0.18]"
    onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); setOpen(false); } }} onKeyDown={onKeyDown}>
    <div ref={dialogRef} role="dialog" data-look="dialog" aria-modal="true" aria-label={t("palette.label")}
      className="popover-surface flex h-[608px] max-h-[calc(100dvh-80px)] w-[552px] max-w-full flex-col overflow-hidden rounded-[20px] border border-hairline/50 bg-menu text-ink shadow-2xl shadow-black/20">
      <div className="mx-4 flex h-14 shrink-0 items-center gap-3 border-b border-hairline/40 px-2.5 max-sm:gap-2 max-sm:px-0">
        <Search size={20} aria-hidden="true" className="shrink-0 text-ink-secondary" />
        <input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} role="combobox" aria-expanded="true" aria-autocomplete="list"
          aria-controls={`${id}-results`} aria-activedescendant={entries.length ? `${id}-${selected}` : undefined}
          aria-label={t("commandPalette.searchLabel")} placeholder={t("commandPalette.searchPlaceholder")}
          className="min-w-0 flex-1 bg-transparent text-[16px] text-ink placeholder-shown:text-ellipsis placeholder:text-ink-secondary max-[480px]:placeholder:text-[14px] focus:outline-none" />
        <button type="button" onClick={() => setOpen(false)} aria-label={t("common.close")} className="shrink-0 rounded-md bg-ink/[0.06] px-2 py-1 text-[12px] text-ink-secondary focus-visible:outline-2 focus-visible:outline-focus">Esc</button>
      </div>
      <div id={`${id}-results`} role="listbox" aria-label={t("palette.label")} aria-busy={searchMessages && messageHits === null}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-1 pb-2.5 [scrollbar-gutter:stable]">
        {directories.map((section) => <div key={section.id}>{heading(section.label)}{section.bots.map((bot) => row({ kind: "bot", bot }, index++, <>
          <span className="relative -m-[3px] shrink-0"><BotAvatar bot={bot} state="idle" size={42} animated={false} />
            {bot.id === parts.primary?.id && bot.chiefOfStaff && <span aria-label={t("sidebar.bot.chiefOfStaff")} className="absolute right-0 bottom-0 flex size-3 items-center justify-center rounded-full bg-[#E8993A] text-white ring-2 ring-menu"><Crown size={8} fill="currentColor" aria-hidden="true" /></span>}
          </span>
          <span className="min-w-0"><span className="block truncate text-[14px] font-medium leading-5">{bot.name}</span>
            {(bot.title || bot.description) && <span className="block truncate text-[13px] leading-[18px] text-ink-secondary">{bot.title || bot.description}</span>}</span>
        </>))}</div>)}
        {rooms.length > 0 && <div>{heading(t("palette.groups"))}{rooms.map((group) => row({ kind: "room", group }, index++, <>
          <Users size={20} aria-hidden="true" className="mx-2 shrink-0 text-ink-secondary" /><span className="min-w-0 truncate text-[14px] font-medium">{group.name}</span>
        </>))}</div>}
        {searchMessages && <div>{heading(t("palette.messages"))}
          {messageHits === null && <p role="status" className="px-4 py-4 text-[14px] text-ink-secondary">{t("palette.searching")}</p>}
          {error && <p role="alert" className="px-4 py-4 text-[14px] text-danger">{t("search.failed", { error })}</p>}
          {hits.map((hit) => row({ kind: "message", hit }, index++, <>
            <MessageSquare size={20} aria-hidden="true" className="mx-2 shrink-0 self-start text-ink-secondary" />
            <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{hit.name}{hit.task && <span className="font-normal text-ink-secondary"> · {hit.task}</span>}</span>
              <span className="mt-0.5 block text-[12px] text-ink-secondary">{hit.from && `${hit.from} · `}{formatTime(hit.at)}</span>
              <span className="mt-1 line-clamp-2 text-[13px] text-ink-secondary">{hit.snippet.slice(0, hit.matchStart)}<mark className="rounded-sm bg-accent/20 text-ink">{hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength)}</mark>{hit.snippet.slice(hit.matchStart + hit.matchLength)}</span>
              {!hit.onActivePath && <span className="block text-[12px] text-ink-secondary">{t("search.otherVersion")}</span>}
            </span>
          </>))}
        </div>}
        {!q && activeFilter === "message" && <p className="px-4 py-8 text-[14px] text-ink-secondary">{t("palette.enterQuery")}</p>}
        {entries.length === 0 && !(searchMessages && messageHits === null) && !error && !(activeFilter === "message" && !q) &&
          <p className="px-4 py-8 text-[14px] text-ink-secondary">{q ? t("sidebar.noMatch", { query }) : t("palette.empty")}</p>}
      </div>
      <div role="group" aria-label={t("palette.label")} className="mx-4 flex h-[52px] shrink-0 items-center gap-1 overflow-x-auto border-t border-hairline/40">
        {FILTERS.map((kind) => <button key={kind} type="button" data-palette-filter={kind} aria-pressed={activeFilter === kind} onClick={() => setFilter(kind)}
          className={cn("shrink-0 rounded-full px-3 py-1.5 text-[13px] max-sm:px-2 focus-visible:outline-2 focus-visible:outline-focus", activeFilter === kind ? "bg-menu-active font-medium text-ink" : "text-ink-secondary hover:bg-menu-hover")}>{t(FILTER_LABELS[kind])}</button>)}
      </div>
      <div className="mx-4 flex h-10 shrink-0 items-center gap-5 border-t border-hairline/40 px-2.5 text-[12px] text-ink-secondary max-sm:gap-3 max-sm:px-0">
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="flex"><ArrowUp size={12} /><ArrowDown size={12} /></span>{t("palette.select")}</span>
        <span className="flex items-center gap-1.5"><CornerDownLeft size={13} aria-hidden="true" />{t("palette.open")}</span>
        <span className="flex items-center gap-1.5"><kbd>Esc</kbd>{t("common.close")}</span>
      </div>
    </div>
  </div></Layer>;
});
