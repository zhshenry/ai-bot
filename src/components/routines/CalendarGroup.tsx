import { useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { niceDate, niceTime } from "@/lib/schedule-label";
import { routineRunLabel } from "@/lib/routine-display";
import { isRoutineProblemRun } from "@/lib/routines";
import type { CalendarEventItem } from "../RoutineCalendarPage";

type Slot = Extract<CalendarEventItem, { kind: "routine" }>;

export function groupWeek(items: CalendarEventItem[]) {
  const buckets = new Map<string, Slot[]>();
  const groups = new Map<string, Slot[]>();
  const cards = items.filter((item) => {
    if (item.kind !== "routine") return true;
    const owner = item.run?.botId ?? item.routine?.botId;
    if (!owner || (item.run?.target ?? item.routine?.target) === "room-goal") return true;
    const key = item.at + ":" + owner;
    const bucket = buckets.get(key);
    if (!bucket) {
      buckets.set(key, [item]);
      return true;
    }
    bucket.push(item);
    groups.set(bucket[0]!.id, bucket);
    return false;
  });
  return { cards, groups };
}

export function slotNeedsAttention(item: Slot) {
  return item.run ? isRoutineProblemRun(item.run) || item.run.status === "waiting" : item.needsYou === true;
}

export function CalendarGroup({ items, owner, onOpen, onClose }: {
  items: Slot[];
  owner?: string;
  onOpen: (item: Slot) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useModalDialog(dialog, onClose);
  const at = items[0]!.at;
  const label = [owner, niceDate(at), niceTime(at)].filter(Boolean).join(" · ");
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/25 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl border border-hairline/40 bg-card p-4 text-ink shadow-xl">
        <div className="mb-2 flex items-center justify-between gap-3 pl-2">
          <h2 className="min-w-0 truncate text-[15px] font-semibold">{label}</h2>
          <button type="button" aria-label={t("common.close")} className="rounded-full p-2 hover:bg-raised" onClick={onClose}><X size={17} /></button>
        </div>
        {items.map((item) => (
          <button key={item.id} type="button" onClick={() => { onClose(); onOpen(item); }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-3 text-left text-[14px] hover:bg-raised">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.run?.routineName ?? item.routine?.name}</span>
            <span className={slotNeedsAttention(item) ? "text-warning" : "text-ink-secondary"}>
              {item.run ? routineRunLabel(item.run) : item.needsYou ? t("automations.status.needsYou") : item.routine?.enabled ? "" : t("routines.pausedSchedule")}
            </span>
            <ChevronRight size={15} className="shrink-0 text-ink-secondary" />
          </button>
        ))}
      </div>
    </div>, document.body);
}
