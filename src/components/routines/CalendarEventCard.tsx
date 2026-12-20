import { memo, useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CircleAlert, Video } from "lucide-react";

import { BotAvatar } from "@/components/Avatar";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { MAUS_COLORS, type MausState } from "@/lib/mascot";
import { CALENDAR_SLOT_MINUTES } from "@/lib/routine-calendar";
import { routineHeldNote, routineRunLabel } from "@/lib/routine-display";
import type { RoutineRunStatus } from "@/lib/routines";
import { intervalLabel, niceTime } from "@/lib/schedule-label";
import type { BotApartFromTurns, GroupApartFromTurns } from "@/state/apart-from-turns";
import type { CalendarEventItem } from "../RoutineCalendarPage";
import { slotNeedsAttention } from "./CalendarGroup";
import { EVENT_DRAG_TYPE } from "./LimitResetMarkers";

export const HOUR_HEIGHT = 64;

export function statusState(status: RoutineRunStatus): MausState {
  if (status === "running") return "working";
  if (status === "waiting") return "curious";
  if (status === "completed") return "proud";
  if (status === "failed" || status === "missed") return "sad";
  if (status === "cancelled") return "sleeping";
  return "drowsy";
}

export function cardLayout(height: number): "roomy" | "compact" | "tiny" {
  if (height >= 44) return "roomy";
  return height >= 22 ? "compact" : "tiny";
}

export const CalendarEventCard = memo(function CalendarEventCard({
  item,
  bots,
  groups,
  compact,
  bundle,
  showOwnerLine,
  layout,
  selected = false,
  onOpen,
  onResize,
}: {
  item: CalendarEventItem;
  bots: readonly BotApartFromTurns[];
  groups: readonly GroupApartFromTurns[];
  compact: boolean;
  bundle?: Extract<CalendarEventItem, { kind: "routine" }>[];
  showOwnerLine?: boolean;
  layout: { column: number; columns: number };
  selected?: boolean;
  onOpen: (item: CalendarEventItem) => void;
  onResize: (item: CalendarEventItem, minutes: number) => void;
  /** Drawn again in a new language. */
  locale?: string;
}) {
  const isCall = item.kind === "call";
  const routine = item.kind === "routine" ? item.routine : null;
  const run = item.kind === "routine" ? item.run : null;
  const isRoomGoal = !isCall && (run?.target ?? routine?.target) === "room-goal";
  const roomId = isRoomGoal ? run?.groupId ?? routine?.groupId : undefined;
  const room = roomId ? groups.find((candidate) => candidate.id === roomId) ?? { name: t("routines.group") } : undefined;
  const ownerIds = isCall ? item.call.botIds : [run?.botId ?? routine?.botId ?? ""];
  const ownerBots = ownerIds.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
  const primary = ownerBots[0];
  const name = bundle ? t("roomCard.tasks.many", { count: bundle.length }) : isCall ? item.call.name : run?.routineName ?? routine?.name ?? t("routines.event.automation");
  const color = isCall ? "var(--color-accent)" : primary ? MAUS_COLORS[primary.color] : "var(--color-ink-tertiary)";
  const paused = bundle ? bundle.every((member) => !member.run && !member.routine?.enabled) : Boolean(routine && !run && !routine.enabled);
  const [previewDuration, setPreviewDuration] = useState(item.durationMinutes);
  useEffect(() => setPreviewDuration(item.durationMinutes), [item.durationMinutes]);
  const status = bundle ? undefined : run?.status;
  const attention = bundle ? bundle.some(slotNeedsAttention) : item.kind === "routine" && slotNeedsAttention(item);
  const statusLabel = bundle ? (attention ? t("automations.status.needsYou") : undefined) : run ? routineRunLabel(run) : undefined;
  const canMove = isCall || !bundle && Boolean(routine && !run && !paused && routine.schedule.type !== "cron");
  const schedule = bundle ? undefined : isCall ? item.call.schedule : routine?.schedule;
  const recurring = Boolean(schedule && schedule.type !== "once");
  const intervalCadence = schedule?.type === "interval" ? intervalLabel(schedule.everyMinutes) : null;
  const height = showOwnerLine && !isCall ? 52 : Math.max(16, (previewDuration / 60) * HOUR_HEIGHT);
  const fit = cardLayout(height);
  const who = isCall ? t(ownerBots.length === 1 ? "routines.botCountOne" : "routines.botCountMany", { count: ownerBots.length }) : room ? room.name : primary?.name;
  const details = [name, niceTime(item.at), who, intervalCadence, paused ? (routine && routineHeldNote(routine)) ?? t("routines.pausedSchedule") : statusLabel].filter(Boolean).join(" · ");
  const cronHint = !bundle && routine?.schedule.type === "cron" ? t("routines.event.cronMoveHint") : "";

  const beginResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const startDuration = previewDuration;
    let next = startDuration;
    const move = (pointer: PointerEvent) => {
      next = Math.max(CALENDAR_SLOT_MINUTES, Math.min(240, Math.round((startDuration + ((pointer.clientY - startY) / HOUR_HEIGHT) * 60) / CALENDAR_SLOT_MINUTES) * CALENDAR_SLOT_MINUTES));
      setPreviewDuration(next);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (next === item.durationMinutes) return;
      if (recurring && !window.confirm(t("routines.event.resizeSeries"))) {
        setPreviewDuration(item.durationMinutes);
        return;
      }
      onResize(item, next);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up, { once: true });
  };

  const dot = !isCall && <span data-event-status={paused ? "paused" : attention ? "needs-you" : "working"} className="shrink-0">{attention && <CircleAlert size={13} className="text-warning" />}</span>;
  const avatar = (size: number) => isCall
    ? <Video size={13} className="mt-0.5 shrink-0" />
    : primary ? <BotAvatar bot={primary} state={status ? statusState(status) : paused ? "sleeping" : "idle"} size={size} animated={status === "running" || status === "waiting"} /> : null;

  return (
    <button
      data-event-card
      data-event-fit={fit}
      type="button"
      draggable={canMove}
      title={cronHint ? `${details}\n${cronHint}` : details}
      onDragStart={(event) => {
        if (!canMove) return event.preventDefault();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(EVENT_DRAG_TYPE, JSON.stringify({ kind: item.kind, id: isCall ? item.call.id : routine!.id, at: item.at }));
      }}
      onClick={(event) => { event.stopPropagation(); onOpen(item); }}
      aria-pressed={selected}
      aria-label={details}
      className={cn(
        "group absolute z-10 overflow-hidden rounded-lg border border-transparent text-left transition hover:z-20 focus:z-20 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        fit === "roomy" ? "px-1.5 py-1" : "px-1.5 py-0",
        paused && "border-dashed border-hairline opacity-70",
        status === "cancelled" && "opacity-55",
        selected && "z-20 ring-2 ring-accent ring-offset-1 ring-offset-app",
      )}
      style={{
        left: `calc(${(layout.column / layout.columns) * 100}% + 2px)`,
        width: `calc(${100 / layout.columns}% - 4px)`,
        top: `${((new Date(item.at).getHours() * 60 + new Date(item.at).getMinutes()) / 60) * HOUR_HEIGHT}px`,
        height: `${height}px`,
        background: `color-mix(in srgb, ${color} ${paused ? 5 : 10}%, var(--color-app))`,
        color: `color-mix(in srgb, ${color} 50%, var(--color-ink))`,
      }}
    >
      {fit === "roomy" && !isCall ? (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1"><span className="flex-1 truncate text-[13px] font-semibold">{name}</span>{dot}</div>
          <div className="flex items-center gap-1 text-[11px]">
            {avatar(18)}<span data-event-owner="" className="min-w-0 flex-1 truncate">{who}</span>
            <span className="shrink-0 tabular-nums">{niceTime(item.at)}</span>
          </div>
        </div>
      ) : fit === "roomy" ? (
        <div className="flex min-w-0 items-start gap-1.5">
          {avatar(compact ? 18 : 22)}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-semibold leading-tight">{name}</div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] opacity-80">{dot}<span className="truncate">{niceTime(item.at)} · {who}</span></div>
          </div>
          {ownerBots.length > 1 && <span className="rounded bg-inset/60 px-1 py-0.5 text-[8px]">+{ownerBots.length - 1}</span>}
        </div>
      ) : fit === "compact" ? (
        <div className="flex h-full min-w-0 items-center gap-1">
          {avatar(17)}
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold leading-none">{name}</span>
          {!isCall && <span data-event-owner="" className={compact ? "sr-only" : "max-w-[38%] truncate text-[12px]"}>{who}</span>}
          {dot}
          <span className="shrink-0 text-[11px] leading-none tabular-nums opacity-80">{niceTime(item.at)}</span>
        </div>
      ) : (
        <div className="flex h-full min-w-0 items-center truncate text-[10px] font-semibold leading-none">{name}</div>
      )}
      {isCall && <div onPointerDown={beginResize} className="absolute inset-x-1 bottom-0 h-1.5 cursor-ns-resize rounded-full opacity-0 transition group-hover:opacity-100" aria-label={t("routines.event.resize")}><div className="mx-auto mt-0.5 h-0.5 w-5 rounded-full bg-current opacity-50" /></div>}
    </button>
  );
});
