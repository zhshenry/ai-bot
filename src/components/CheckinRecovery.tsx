import { useEffect, useState } from "react";
import { AlertCircle, ChevronDown } from "lucide-react";
import type { CheckinReview, RoutineAppAction } from "../../shared/routine-app-action";
import { plainWhen } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";

export function CheckinRecovery({ id, connected, busy }: {
  id: RoutineAppAction["connectionId"]; connected: boolean; busy: boolean;
}) {
  const [tasks, setTasks] = useState<CheckinReview[]>([]);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const path = "/api/routines/checkin-review/" + id;
  useEffect(() => {
    const request = new AbortController();
    setFailed(false);
    setTasks([]);
    setDone(0);
    void api<{ tasks: CheckinReview[] }>(path, { signal: request.signal }).then(data => {
      if (!request.signal.aborted) setTasks(data.tasks ?? []);
    }).catch(error => {
      if (!request.signal.aborted && error?.status !== 403) setFailed(true);
    });
    return () => request.abort();
  }, [path, connected, refresh]);

  async function confirm(selected: CheckinReview[]) {
    if (saving || busy || failed || !connected) return;
    setSaving(true);
    setDone(0);
    try {
      const { restored } = await api<{ restored: number }>(path, {
        method: "POST", body: JSON.stringify({ reviews: selected.map(task => task.review) }),
      });
      setTasks(list => list.filter(task => !selected.includes(task)));
      setDone(restored);
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }

  if (busy || !tasks.length && !failed && !done) return null;
  const same = tasks.filter(task => task.reason === "review" && task.review);
  const button = "ui-button ui-button-sm rounded-full";
  return <div data-checkin-recovery={id} className="min-w-0 space-y-2 px-3 py-3 text-[13px] sm:ps-[46px]">
    {done > 0 && <p role="status" className="text-ink-secondary">{t("checkinReview.done", { count: done })}</p>}
    {failed ? <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="alert" className="text-warning">{t("checkinReview.error")}</span>
      <button type="button" className={button} onClick={() => setRefresh(n => n + 1)}>{t("checkinReview.refresh")}</button>
    </div> : tasks.length > 0 && <>
      <button type="button" aria-expanded={open} className="flex min-h-8 w-full items-center gap-2 text-start text-warning" onClick={() => setOpen(!open)}>
        <AlertCircle size={15} aria-hidden />{t("checkinReview.title", { count: tasks.length })}
        <ChevronDown size={15} aria-hidden className={open ? "ms-auto rotate-180" : "ms-auto"} />
      </button>
      {open && <>
        {(!connected || tasks.some(task => task.review)) && <p className="text-ink-secondary">{t(connected ? "checkinReview.why" : "checkinReview.reconnect")}</p>}
        {tasks.map(task => <div key={task.id} className="space-y-1 break-words rounded-xl bg-inset p-3">
          <div className="font-medium">{task.name}</div>
          <p className="text-ink-secondary">{task.bot} · {plainWhen(task.schedule)}</p>
          <p><bdi>{task.account}</bdi>{task.reason === "account" && <> → <bdi>{task.currentAccount}</bdi></>}</p>
          {task.reason === "account" && connected && <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-warning">{t("checkinReview.account")}</span>
            <button type="button" disabled={saving} className={button} onClick={() => void confirm([task])}>{t("checkinReview.confirmOne")}</button>
          </div>}
          {task.reason !== "review" && task.reason !== "account" && connected && <p>{t(`checkinReview.${task.reason}`)}</p>}
        </div>)}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={button} disabled={saving} onClick={() => setOpen(false)}>{t("checkinReview.later")}</button>
          {tasks.some(task => !task.review) && <button type="button" className={button} disabled={saving} onClick={() => setRefresh(n => n + 1)}>{t("checkinReview.refresh")}</button>}
          {connected && same.length > 0 && <button type="button" className={button} disabled={saving} onClick={() => void confirm(same)}>{t("checkinReview.confirm", { count: same.length })}</button>}
        </div>
      </>}
    </>}
  </div>;
}
