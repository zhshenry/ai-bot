import { CircleCheck, FileClock } from "lucide-react";
import { t } from "@/lib/i18n";
import { scheduleLabel } from "@/lib/schedule-label";
import { useBotsApartFromTurns } from "@/state/apart-from-turns";
import { useStoreSelector } from "@/state/store-select";
import { BotAvatar } from "../Avatar";
import { RoutineAuthorization } from "../routines/RoutineAuthorization";
import { RoutineStatePanel } from "../routines/RoutineStatePanel";
import { useRoutineUpgrade } from "../routines/RoutineUpgradeNotice";

export function RoutineUpgradeList() {
  const { outstanding, count, status, refresh } = useRoutineUpgrade();
  const routines = useStoreSelector(state => state.routines);
  const bots = useBotsApartFromTurns();
  if (status === "loading") return <p role="status">{t("routines.loading")}</p>;
  if (status === "error") return <div role="alert" className="flex items-center gap-3 text-[14px]">
    {t("routines.upgrade.error")}
    <button type="button" onClick={refresh} className="min-h-9 text-accent-text hover:underline">{t("common.tryAgain")}</button>
  </div>;
  if (!count) return <div role="status" className="flex flex-col items-center gap-3 py-16 text-[15px] text-ink-secondary">
    <CircleCheck size={30} className="text-success" />{t("routines.upgrade.empty")}
  </div>;
  return <section data-routine-upgrade-list="">
    <h2 className="text-[18px] font-semibold text-ink" aria-live="polite">{t("routines.upgrade.review", { count })}</h2>
    <p className="mb-5 mt-1 text-[13px] leading-relaxed text-ink-secondary">{t("routines.upgrade.paused")}</p>
    <ul className="space-y-4">
      {outstanding.map(item => {
        const routine = routines.find(task => task.id === item.id);
        const bot = bots.find(candidate => candidate.id === routine?.botId);
        return <li key={item.id} className="space-y-3 rounded-2xl border border-hairline/40 bg-card p-4 text-[13px] text-ink sm:p-5 [&>section]:border-0 [&>section]:p-0">
          <div>
            <h3 className="text-[16px] font-semibold [overflow-wrap:anywhere]">{item.name}</h3>
            {routine && <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-ink-secondary">
              {bot && <BotAvatar bot={bot} size={22} animated={false} />}
              <span className="truncate">{bot?.name ?? t("routines.unavailableBot")}</span>
              <span>· {scheduleLabel(routine.schedule)}</span>
            </div>}
          </div>
          {!routine || routine.updatedAt !== item.updatedAt ? <p role="alert" className="text-warning">{t("routines.authorization.refresh")}</p>
            : item.progress ? <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 font-medium"><FileClock size={16} />{t("routines.upgrade.progress")}</h4>
              <p className="leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">{t("routines.upgrade.import", { files: item.files.join(", ") })}</p>
              <RoutineStatePanel key={item.updatedAt} id={item.id} legacyFiles={item.files} upgrade={item.updatedAt} />
            </div> : <>
              {item.files.length > 0 && <p className="text-ink-secondary [overflow-wrap:anywhere]">{t("routines.upgrade.managed", { files: item.files.join(", ") })}</p>}
              <RoutineAuthorization key={item.updatedAt} routine={routine} shownPrompt="" />
            </>}
        </li>;
      })}
    </ul>
  </section>;
}
