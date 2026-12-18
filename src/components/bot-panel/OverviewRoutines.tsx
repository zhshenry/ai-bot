import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Clock3, MessageCircle, Pause, Play, Plus, Trash2 } from "lucide-react";
import { t } from "@/lib/i18n";
import { routineFinished, routineHeldNote, routineScheduleState } from "@/lib/routine-display";
import type { Routine } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import type { Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { RoutineEditor } from "../RoutinesPage";
import { ConfirmDialog } from "../ConfirmDialog";
import { Layer } from "../Layer";
import { BotSwitch, Card, NoteRow, RowIcon } from "./rows";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { useHeldMenuMotion } from "../MenuMotion";
import { MENU_ITEM, MENU_ITEM_SEPARATOR, MENU_SHEET } from "../menu-recipe";
import { nextMenuIndex } from "../SidebarPopoverMenu";

export function OverviewRoutines({ bot, routines }: { bot: Bot; routines: Routine[] }) {
  const dispatch = useStoreDispatch();
  const state = useStoreSelector(s => ({ config: s.config, load: s.routinesLoadState }), sameFields);
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const deleting = routines.find(routine => routine.id === deleteId);
  const entry = useRef<HTMLButtonElement | null>(null);
  const addEntry = useRef<HTMLButtonElement | null>(null);
  const [menu, setMenu] = useState<{ id: string; left: number; top: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuEntry = useRef<HTMLButtonElement | null>(null);
  const motion = useHeldMenuMotion(menu);
  const selected = routines.find(routine => routine.id === motion.value?.id);
  const closeMenu = () => { setMenu(null); menuEntry.current?.focus(); };
  const showMenu = (routine: Routine, row: HTMLElement, left: number, top: number) => {
    menuEntry.current = row.querySelector("button");
    setMenu({ id: routine.id, left, top });
  };
  usePopoverDismiss(menu !== null, menuRef, closeMenu);
  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!menu || !node) return;
    const width = node.offsetWidth, height = node.offsetHeight;
    node.style.left = `${Math.max(8, Math.min(menu.left, window.innerWidth - width - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(menu.top, window.innerHeight - height - 8))}px`;
    node.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [menu]);
  const openEditor = (button: HTMLButtonElement, routine: Routine | "new") => { entry.current = button; setEditing(routine); };
  const closeEditor = () => { setEditing(null); queueMicrotask(() => (entry.current?.isConnected ? entry.current : addEntry.current)?.focus()); };
  return <>
    <Card anchor="routines" label={t("botSettings.simple.routines")} action={
      <button ref={addEntry} type="button" data-panel-action="new-routine" aria-label={t("botPanel.routines.add")} onClick={event => openEditor(event.currentTarget, "new")}
        className="flex size-6 items-center justify-center rounded-md text-ink-secondary hover:bg-ink/[0.04] hover:text-ink"><Plus size={17} /></button>
    }>
      {state.load === "loading" && routines.length === 0 && <NoteRow>{t("routines.loading")}</NoteRow>}
      {state.load === "error" && <NoteRow tone="warn">{t("routines.loadError")}</NoteRow>}
      {state.config?.routinesUnreadable && <NoteRow tone="warn">{t("routines.unreadable")}</NoteRow>}
      {state.load !== "loading" && state.load !== "error" && !state.config?.routinesUnreadable && routines.length === 0 && <button type="button" onClick={event => openEditor(event.currentTarget, "new")} className="w-full px-3.5 py-4 text-left text-[13px] text-ink-secondary hover:bg-ink/[0.03]">{t("routines.empty")}</button>}
      {routines.map(routine => {
        const warning = routine.warning || routineHeldNote(routine)
          || (routine.enabled && state.config?.heldBots?.includes(bot.id) ? t("routines.botHeld") : null)
          || (routine.enabled && state.config?.pausedBots?.includes(bot.id) ? t("routines.botPausedRuns") : null)
          || (routine.failureStreak ? t("routines.failureStreak", { count: routine.failureStreak }) : null)
          || (routine.noStartStreak ? t("routines.noStartStreak", { count: routine.noStartStreak }) : null);
        const schedule = scheduleLabel(routine.schedule);
        return <div key={routine.id} data-panel-routine={routine.id} className="flex min-h-[68px] items-center gap-3 pr-3.5 hover:bg-ink/[0.03]"
          onContextMenu={event => { event.preventDefault(); event.stopPropagation(); showMenu(routine, event.currentTarget, event.clientX, event.clientY); }}
          onKeyDown={event => {
            if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
            event.preventDefault(); event.stopPropagation();
            const box = event.currentTarget.getBoundingClientRect();
            showMenu(routine, event.currentTarget, box.left + 8, box.bottom);
          }}>
          <button type="button" onClick={event => openEditor(event.currentTarget, routine)} className="flex min-w-0 flex-1 items-center gap-2.5 py-3 pl-3.5 text-left">
            <RowIcon icon={Clock3} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-ink" title={routine.name}>{routine.name}</span>
              <span className="mt-0.5 block truncate text-[13px] text-ink-secondary" title={schedule}>{schedule}</span>
              {warning && <span role="status" className="mt-1 block text-[12px] leading-snug text-warning">{warning}</span>}
            </span>
          </button>
          {routineFinished(routine) ? <span className="shrink-0 text-[12px] text-ink-secondary">{routineScheduleState(routine)}</span> :
            <BotSwitch color={bot.color} checked={routine.enabled} disabled={state.config?.routinesUnreadable}
              aria-label={t("routines.toggle", { name: routine.name })}
              onClick={() => dispatch({ type: "updateRoutine", routineId: routine.id, patch: { enabled: !routine.enabled } })} />}
        </div>;
      })}
    </Card>
    {motion.shown && motion.value && selected && <Layer><div ref={menuRef} role="menu" aria-label={selected.name} {...motion.exitProps}
      style={{ left: motion.value.left, top: motion.value.top }} className={`fixed z-50 w-[200px] max-w-[calc(100vw-16px)] ${MENU_SHEET} ${motion.className}`}
      onKeyDown={event => {
        if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); event.stopPropagation(); closeMenu(); return; }
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
        const next = nextMenuIndex(event.key, buttons.indexOf(document.activeElement as HTMLButtonElement), buttons.length);
        if (next !== null) { event.preventDefault(); buttons[next]?.focus(); }
      }}>
      <button type="button" role="menuitem" disabled={state.config?.routinesUnreadable || routineFinished(selected)} className={`${MENU_ITEM} text-ink hover:bg-menu-hover disabled:opacity-50`}
        onClick={() => { dispatch({ type: "updateRoutine", routineId: selected.id, patch: { enabled: !selected.enabled } }); closeMenu(); }}>
        {selected.enabled ? <Pause size={16} className="text-ink-secondary" /> : <Play size={16} className="text-ink-secondary" />}{t(selected.enabled ? "routines.pause" : "routines.resume")}
      </button>
      <button type="button" role="menuitem" className={`${MENU_ITEM} text-ink hover:bg-menu-hover`}
        onClick={() => { closeMenu(); if (menuEntry.current) openEditor(menuEntry.current, selected); }}><MessageCircle size={16} className="text-ink-secondary" />{t("routines.edit")}</button>
      <div role="separator" className={MENU_ITEM_SEPARATOR} />
      <button type="button" role="menuitem" disabled={state.config?.routinesUnreadable} className={`${MENU_ITEM} text-danger hover:bg-danger/10 disabled:opacity-50`}
        onClick={() => { closeMenu(); setDeleteId(selected.id); }}><Trash2 size={16} />{t("routines.delete")}</button>
    </div></Layer>}
    {deleting && <ConfirmDialog open title={t("routines.deleteTitle")} icon={<Trash2 size={18} />}
      body={<>
        <span className="block max-h-[25dvh] overflow-y-auto text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{deleting.name}</span>
        <span className="mb-3 block [overflow-wrap:anywhere]">{scheduleLabel(deleting.schedule)}</span>
        {t("routines.deleteBody")}
      </>}
      confirmLabel={t("routines.delete")} confirmDisabled={state.config?.routinesUnreadable}
      returnFocusRef={addEntry} onCancel={() => setDeleteId(null)}
      onConfirm={() => {
        setDeleteId(null);
        dispatch({ type: "deleteRoutine", routineId: deleting.id });
        queueMicrotask(() => addEntry.current?.focus());
      }} />}
    {editing && <Layer modal><RoutineEditor key={editing === "new" ? "new" : editing.id} routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} onClose={closeEditor} onLogs={editing === "new" ? undefined : () => {
      dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: editing.id });
      setEditing(null);
    }} /></Layer>}
  </>;
}
