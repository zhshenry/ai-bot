import { useCallback, useEffect, useState } from "react";
import { ChevronRight, CircleCheck, ShieldCheck, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { closeInbox } from "@/state/inbox";
import { api } from "@/state/api";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";

type Item = { id: string; name: string; updatedAt: number; approval: boolean; progress: boolean; files: string[] };
const pending = (task: Item) => task.approval || task.progress;

export function useOpenRoutineUpgrade() {
  const dispatch = useStoreDispatch();
  return () => {
    closeInbox();
    dispatch({ type: "showRoutines", view: "list", section: "upgrade" });
  };
}

export function useRoutineUpgrade() {
  const [tasks, setTasks] = useState<Item[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [revision, setRevision] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const version = useStoreSelector(state => state.routines?.map(row => row.id + row.updatedAt + (row.authorizationRequest?.id ?? "")).join(","));
  const modes = useStoreSelector(state => state.bots?.map(bot => bot.approvalMode).join(","));
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    window.addEventListener("routine-upgrade-changed", refresh);
    return () => window.removeEventListener("routine-upgrade-changed", refresh);
  }, [refresh]);
  useEffect(() => {
    if (!version) { setTasks([]); setStatus("ready"); return; }
    let active = true;
    api<{ tasks: Item[] }>("/api/routines/upgrade").then(result => {
      if (!active) return;
      if (!Array.isArray(result?.tasks)) { setStatus("error"); return; }
      setStatus("ready");
      setTasks(result.tasks);
      setDismissed(localStorage.getItem("routine-upgrade-v1") === result.tasks.map(row => row.id).sort().join(","));
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [version, revision, modes]);
  const outstanding = tasks.filter(pending);
  const count = outstanding.length;
  const dismiss = () => {
    localStorage.setItem("routine-upgrade-v1", tasks.map(row => row.id).sort().join(","));
    setDismissed(true);
  };
  return { tasks, outstanding, count, status, refresh, visible: count > 0 || tasks.length > 0 && !dismissed, dismiss };
}

export function RoutineUpgradeNotice({ tasks, count, dismiss }: ReturnType<typeof useRoutineUpgrade>) {
  const openTasks = useOpenRoutineUpgrade();
  if (count) return <button type="button" onClick={openTasks}
    className="my-2 flex w-full items-center gap-2 rounded-2xl bg-raised px-3 py-3 text-start text-[13px] hover:bg-raised-hover">
    <ShieldCheck size={17} className="shrink-0 text-accent-text" />
    <span className="min-w-0 flex-1">
      <span className="block font-medium">{t("routines.upgrade.review", { count })}</span>
      <span className="mt-1 block text-[12px] text-ink-secondary">{t("routines.upgrade.wait")}</span>
    </span>
    <ChevronRight size={15} className="shrink-0 text-ink-secondary" />
  </button>;
  return <section className="my-2 rounded-2xl bg-raised px-3 py-2 text-[13px] leading-relaxed ring-1 ring-hairline/50">
    <div className="flex items-center gap-2 font-medium">
      <CircleCheck size={17} className="shrink-0 text-success" />
      {t("routines.upgrade.done", { count: tasks.length })}
      <button type="button" className="ms-auto p-1 text-ink-secondary" aria-label={t("common.close")} onClick={dismiss}><X size={15} /></button>
    </div>
    <p className="mb-1 text-[12px] text-ink-secondary">{t("routines.upgrade.kept")}</p>
  </section>;
}
