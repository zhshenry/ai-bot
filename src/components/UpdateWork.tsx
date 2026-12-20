import { useEffect, useState } from "react";
import { Check, CircleCheck, Clock } from "lucide-react";
import { t } from "@/lib/i18n";
import { updateHold, type UpdaterState } from "@/lib/updater";
import { BotAvatar } from "./Avatar";

export function UpdateWork({ state }: { state: UpdaterState }) {
  const tasks = state.tasks!;
  const [seen, setSeen] = useState<typeof tasks>([]);
  const checking = tasks.some(task => task.kind === "checking" || task.kind === "unknown");
  useEffect(() => {
    if (!checking && tasks.length) setSeen(old => [...new Map([...old, ...tasks].map(task => [task.id, task])).values()]);
  }, [checking, tasks]);
  const ready = !tasks.length;
  const hold = updateHold(state);
  return (
    <div className="mt-4 flex min-h-16 flex-col overflow-y-auto border-t border-hairline pt-4">
      <div role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        {ready ? <CircleCheck size={18} className="text-success" /> : <Clock size={18} className="text-warning" />}
        {hold ?? t(seen.length ? "update.work.done" : "update.work.clear")}
      </div>
      {!checking && seen.length > 0 && <ul className="mt-2 min-h-10 max-h-36 overflow-y-auto divide-y divide-hairline">
        {seen.map(task => {
          const active = tasks.some(row => row.id === task.id);
          const label = t(`update.work.${task.kind}`);
          return <li key={task.id} className="flex min-h-10 items-center gap-2 py-1.5 text-[13px]">
            {task.color && <BotAvatar bot={{ name: task.name, color: task.color }} size={24} state="idle" animated={false} trackPointer={false} />}
            <span className="min-w-0 flex-1 truncate text-ink" title={task.name}>{task.name || label}</span>
            <span className="flex shrink-0 items-center gap-1 text-ink-secondary">
              {active ? task.name ? label : t("update.work.running") : <><Check size={14} className="text-success" />{t("update.work.finished")}</>}
            </span>
          </li>;
        })}
      </ul>}
      <p id="update-card-note" className="mt-2 text-[13px] leading-5 text-ink-secondary">
        {t(checking ? "update.work.retry" : ready ? "update.work.ready" : "update.work.wait")}
      </p>
    </div>
  );
}
