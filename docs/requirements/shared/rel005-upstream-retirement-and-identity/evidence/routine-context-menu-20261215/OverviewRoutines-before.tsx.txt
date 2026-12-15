import { useRef, useState } from "react";
import { Clock3, Plus } from "lucide-react";
import { t } from "@/lib/i18n";
import { routineFinished, routineHeldNote, routineScheduleState } from "@/lib/routine-display";
import type { Routine } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import type { Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { RoutineEditor } from "../RoutinesPage";
import { Layer } from "../Layer";
import { BotSwitch, Card, NoteRow, RowIcon } from "./rows";

export function OverviewRoutines({ bot, routines }: { bot: Bot; routines: Routine[] }) {
  const dispatch = useStoreDispatch();
  const state = useStoreSelector(s => ({ config: s.config, load: s.routinesLoadState }), sameFields);
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  const entry = useRef<HTMLButtonElement | null>(null);
  const addEntry = useRef<HTMLButtonElement | null>(null);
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
        return <div key={routine.id} data-panel-routine={routine.id} className="flex min-h-[68px] items-center gap-3 pr-3.5">
          <button type="button" onClick={event => openEditor(event.currentTarget, routine)} className="flex min-w-0 flex-1 items-center gap-2.5 py-3 pl-3.5 text-left hover:bg-ink/[0.03]">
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
    {editing && <Layer modal><RoutineEditor key={editing === "new" ? "new" : editing.id} routine={editing === "new" ? undefined : editing} bots={[bot]} lockedBotId={bot.id} onClose={closeEditor} onLogs={editing === "new" ? undefined : () => {
      dispatch({ type: "showRoutines", section: "logs", botId: bot.id, routineId: editing.id });
      setEditing(null);
    }} /></Layer>}
  </>;
}
