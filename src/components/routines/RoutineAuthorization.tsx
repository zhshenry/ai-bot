import { useEffect, useState } from "react";
import { Pencil, ShieldCheck } from "lucide-react";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";

type Authorization = { effective?: string; authorized: boolean; fingerprint: string; updatedAt: number };

export function RoutineAuthorization({ routine, shownPrompt, upgradeBot }: { routine: Routine; shownPrompt: string; upgradeBot?: string }) {
  const path = "/api/routines/" + routine.id + "/authorization";
  const [record, setRecord] = useState<Authorization>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>();
  const review = upgradeBot !== undefined;
  const pending = routine.authorizationRequest;
  const [outcome, setOutcome] = useState<string>();
  useEffect(() => {
    let active = true;
    setRecord(undefined);
    setOutcome(undefined);
    setError(false);
    api<Authorization>(path).then(value => { if (active) setRecord(value); }, cause => {
      if (active && (review || cause?.status !== 403 && cause?.status !== 404)) setError(true);
    });
    return () => { active = false; };
  }, [path, review, pending?.id, routine.updatedAt]);

  if (outcome) return <p role="status" className="text-[13px] text-ink-secondary">{outcome}</p>;
  if (error || record && record.updatedAt !== routine.updatedAt) return <p role="alert" className="text-[13px] text-warning">{t("routines.authorization.refresh")}</p>;
  if (!record) return review ? <p role="status">{t("routines.loading")}</p> : null;
  if (record.authorized) return <p className="flex items-center gap-1.5 text-[13px] text-ink-secondary" role="status">
    <ShieldCheck size={15} aria-hidden="true" />{t("routines.authorization.confirmed")}</p>;

  const original = record.effective ?? routine.prompt;
  const prompt = draft ?? original;
  const confirm = async () => {
    setBusy(true);
    try {
      const changed = review && prompt !== original;
      const body = { fingerprint: record.fingerprint, updatedAt: routine.updatedAt, ...(changed ? { prompt } : {}) };
      const result = await api<Authorization>(path, { method: changed ? "PATCH" : "POST", body: JSON.stringify(body) });
      if (!result.authorized) { setError(true); return; }
      setRecord(result);
      window.dispatchEvent(new Event("routine-upgrade-changed"));
    } catch { setError(true); } finally { setBusy(false); }
  };
  const secondary = "inline-flex min-h-9 items-center gap-1.5 rounded-full bg-raised px-4 font-medium hover:bg-raised-hover disabled:opacity-50";
  const primary = "min-h-9 rounded-full bg-accent px-4 font-semibold text-accent-ink hover:brightness-110 disabled:opacity-50";
  if (pending) {
    if (pending.fingerprint !== record.fingerprint || pending.updatedAt !== record.updatedAt) {
      return <p role="alert">{t("routines.authorization.refresh")}</p>;
    }
    const respond = async (decision: "cancel" | "once" | "always") => {
      if (busy) return;
      setBusy(true);
      try {
        const body = { fingerprint: pending.fingerprint, updatedAt: pending.updatedAt, requestId: pending.id, decision };
        const result = await api<{ expired: boolean }>(path, { method: "POST", body: JSON.stringify(body) });
        setOutcome(t(decision === "cancel" ? "routines.authorization.cancelled" : result.expired ? "routines.authorization.expired" : "routines.authorization.accepted"));
        window.dispatchEvent(new Event("routine-upgrade-changed"));
      } catch { setError(true); } finally { setBusy(false); }
    };
    return <section aria-label={t("routines.authorization.run")} className={review ? "space-y-3" : "w-full max-w-[560px] space-y-3 rounded-3xl border border-hairline/60 bg-card p-4 text-[14px] text-ink"}>
      <h3 className="flex items-center gap-2 text-[16px] font-semibold"><ShieldCheck size={19} className="text-warning" />{t("routines.authorization.run")}</h3>
      {!review && <div><div className="font-semibold [overflow-wrap:anywhere]">{routine.name}</div>
        <div className="mt-0.5 text-[13px] text-ink-secondary">{scheduleLabel(routine.schedule)}</div></div>}
      <div tabIndex={0} className="max-h-44 overflow-auto whitespace-pre-wrap rounded-xl bg-inset px-3 py-2.5 leading-relaxed [overflow-wrap:anywhere]">
        {original}{routine.attachments?.map(file => <div key={file.id}>{file.name}</div>)}
      </div>
      <p className="text-[13px] leading-relaxed text-ink-secondary">
        {t(pending.trigger === "schedule" ? "routines.authorization.schedule" : "routines.authorization.manual")} {t("routines.authorization.scope")}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-hairline/40 pt-3 text-[14px]">
        <button type="button" className="me-auto min-h-9 px-1 text-ink-secondary hover:text-ink disabled:opacity-50" disabled={busy} onClick={() => respond("cancel")}>{t("common.cancel")}</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => respond("once")}>{t("routines.authorization.once")}</button>
        <button type="button" className={primary} disabled={busy} onClick={() => respond("always")}>{t("routines.authorization.always")}</button>
      </div>
    </section>;
  }
  if (editing) return <form className="space-y-2" onSubmit={event => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("instruction") ?? "").trim();
    if (value && value.length <= 20_000) { setDraft(value); setEditing(false); }
  }}>
    <label className="text-[16px] font-semibold">{t("routines.upgrade.edit")}
      <textarea autoFocus required name="instruction" rows={4} maxLength={20000} defaultValue={prompt}
        className="mt-2 block w-full rounded-xl border border-hairline bg-inset p-3 text-[14px] font-normal leading-relaxed" />
    </label>
    <p className="text-ink-secondary">{t("routines.upgrade.draft")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={primary}>{t("routines.upgrade.reviewDraft")}</button>
      <button type="button" className={secondary} onClick={() => setEditing(false)}>{t("common.cancel")}</button>
    </div>
  </form>;

  return <section className={review ? "space-y-2.5" : "space-y-2 rounded-xl border border-hairline/60 p-3 text-[13px]"}>
    {review ? <>
      <h4 className="text-[16px] font-semibold">{t("routines.authorization.title")}</h4>
      <p className="leading-relaxed">{t("routines.upgrade.why", { bot: upgradeBot })}</p>
    </> : <>
      <h3 className="flex items-center gap-1.5 font-medium"><ShieldCheck size={16} aria-hidden="true" />{t("routines.authorization.title")}</h3>
      <p className="leading-relaxed text-ink-secondary">{t("routines.authorization.hint")}</p>
    </>}
    {(review || shownPrompt !== routine.prompt || !!routine.attachments?.length) && <div className={review ? "max-h-44 overflow-auto whitespace-pre-wrap rounded-xl bg-panel px-3 py-2.5 text-[14px] leading-relaxed" : "max-h-44 overflow-auto whitespace-pre-wrap rounded-lg bg-inset p-2 leading-relaxed [overflow-wrap:anywhere]"} tabIndex={0}>
      {prompt}
      {routine.attachments?.map(file => <div key={file.id}>{file.name}</div>)}
    </div>}
    {review && <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-ink-secondary">
      <ShieldCheck className="mt-0.5 shrink-0" size={15} aria-hidden="true" />{t("routines.upgrade.scope", { bot: upgradeBot })}
    </p>}
    <div className="flex flex-wrap gap-2.5">
      <button type="button" disabled={busy} className={review ? primary : "min-h-9 rounded-full bg-accent px-3 font-medium text-accent-ink disabled:opacity-50"} onClick={confirm}>
        {review ? t("routines.upgrade.approve") : t("routines.authorization.confirm")}
      </button>
      {review && <button type="button" disabled={busy} className={secondary} onClick={() => setEditing(true)}>
        <Pencil size={14} />{t("routines.upgrade.edit")}
      </button>}
    </div>
  </section>;
}
