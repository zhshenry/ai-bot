import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";

type Authorization = { effective?: string; authorized: boolean; fingerprint: string; updatedAt: number };

export function RoutineAuthorization({ routine, shownPrompt }: { routine: Routine; shownPrompt: string }) {
  const path = "/api/routines/" + routine.id + "/authorization";
  const [record, setRecord] = useState<Authorization>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    api<Authorization>(path).then(value => { if (active) setRecord(value); }, cause => {
      if (active && cause?.status !== 403 && cause?.status !== 404) setError(true);
    });
    return () => { active = false; };
  }, [path]);

  if (error || record && record.updatedAt !== routine.updatedAt) return <p role="alert" className="text-[13px] text-warning">{t("routines.authorization.refresh")}</p>;
  if (!record) return null;
  if (record.authorized) return <p className="flex items-center gap-1.5 text-[13px] text-ink-secondary" role="status">
    <ShieldCheck size={15} aria-hidden="true" />{t("routines.authorization.confirmed")}</p>;

  return <section className="space-y-2 rounded-xl border border-hairline/60 p-3 text-[13px]">
    <h3 className="flex items-center gap-1.5 font-medium"><ShieldCheck size={16} aria-hidden="true" />{t("routines.authorization.title")}</h3>
    <p className="leading-relaxed text-ink-secondary">{t("routines.authorization.hint")}</p>
    {(shownPrompt !== routine.prompt || !!routine.attachments?.length) && <div className="max-h-44 overflow-auto whitespace-pre-wrap rounded-lg bg-inset p-2 leading-relaxed [overflow-wrap:anywhere]" tabIndex={0}>
      {record.effective ?? routine.prompt}
      {routine.attachments?.map(file => <div key={file.id}>{file.name}</div>)}
    </div>}
    <button type="button" disabled={busy} className="min-h-9 rounded-full bg-accent px-3 font-medium text-accent-ink disabled:opacity-50"
      onClick={async () => {
        setBusy(true);
        try {
          const body = { fingerprint: record.fingerprint, updatedAt: routine.updatedAt };
          setRecord(await api<Authorization>(path, { method: "POST", body: JSON.stringify(body) }));
          window.dispatchEvent(new Event("routine-upgrade-changed"));
        } catch { setError(true); } finally { setBusy(false); }
      }}>{t("routines.authorization.confirm")}</button>
  </section>;
}
