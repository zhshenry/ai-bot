import { CircleCheck } from "lucide-react";
import { t } from "@/lib/i18n";
import { scheduleLabel } from "@/lib/schedule-label";
import { useBotsApartFromTurns } from "@/state/apart-from-turns";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { BotAvatar } from "../Avatar";
import { RoutineAuthorization } from "../routines/RoutineAuthorization";
import { RoutineStatePanel } from "../routines/RoutineStatePanel";
import type { useRoutineUpgrade } from "../routines/RoutineUpgradeNotice";

export function RoutineUpgradeList({ outstanding, count, status, refresh }: ReturnType<typeof useRoutineUpgrade>) {
  const dispatch = useStoreDispatch();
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
    <h2 className="text-[21px] font-semibold tracking-tight text-ink" aria-live="polite">{t("routines.upgrade.review", { count })}</h2>
    <p className="mb-4 mt-1.5 text-[13px] leading-relaxed text-ink-secondary">{t("routines.upgrade.intro")}</p>
    <ul className="space-y-3">
      {outstanding.map(item => {
        const routine = routines.find(task => task.id === item.id);
        const bot = bots.find(candidate => candidate.id === routine?.botId);
        const name = bot?.name ?? t("routines.unavailableBot");
        return <li key={item.id} className="space-y-3 rounded-[18px] border border-hairline/40 bg-menu px-4 py-4 text-[13px] text-ink [overflow-wrap:anywhere] sm:px-5">
          <div className="flex items-center gap-3 border-b border-hairline/30 pb-3">
            {bot && <BotAvatar bot={bot} size={38} animated={false} />}
            <div className="min-w-0">
              <h3 className="text-[16px] font-semibold">{item.name}</h3>
              {routine && <p className="mt-0.5 text-ink-secondary">{name} · {scheduleLabel(routine.schedule)}</p>}
            </div>
          </div>
          {!routine || routine.updatedAt !== item.updatedAt ? <p role="alert" className="text-warning">{t("routines.authorization.refresh")}</p>
            : item.progress ? <div className="space-y-2">
              <h4 className="text-[16px] font-semibold">{t("routines.upgrade.progress")}</h4>
              <p className="pb-1 leading-relaxed">{t("routines.upgrade.whyProgress")}</p>
              <RoutineStatePanel key={item.updatedAt} id={item.id} legacyFiles={item.files} upgrade={item.updatedAt} />
              {item.approval && <p className="text-[12px] text-ink-secondary">{t("routines.upgrade.thenApprove")}</p>}
            </div> : <>
              {item.files.length > 0 && <p className="text-ink-secondary [overflow-wrap:anywhere]">{t("routines.upgrade.managed", { files: item.files.join(", ") })}</p>}
              <RoutineAuthorization key={item.updatedAt} routine={routine} shownPrompt="" upgradeBot={name} />
            </>}
        </li>;
      })}
    </ul>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 px-1 text-[13px] text-ink-secondary">
      {t("routines.upgrade.return")}
      <button type="button" className="min-h-9 text-accent-text hover:underline"
        onClick={() => dispatch({ type: "showRoutines", view: "list" })}>{t("routines.upgrade.later")}</button>
    </div>
  </section>;
}
