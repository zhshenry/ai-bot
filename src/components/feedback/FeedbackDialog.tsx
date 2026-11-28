import { useEffect, useState } from "react";
import { Clipboard, Download, RefreshCw, Send } from "lucide-react";
import { t } from "@/lib/i18n";
import { Select } from "../Select";
import { SettingsDialog } from "../settings/SettingsDialog";
import type { FeedbackDelivery, FeedbackMode, FeedbackRecord } from "../../../shared/feedback.mjs";

export function feedbackRecordLabel(record: FeedbackRecord): string {
  if (record.status === "local" && record.handoff) return t(record.handoff.state === "sent" ? "feedback.summarySent" : record.handoff.state === "unconfirmed" || record.handoff.state === "sending" ? "feedback.summaryUnknown" : "feedback.packageSaved");
  if (record.status === "local") return t("feedback.local");
  if (record.status === "pending") return t(record.error ? "feedback.deliveryUnknown" : "feedback.pending");
  if (record.status === "failed") return t("feedback.forwardFailed");
  if (record.progress === "resolved" && record.fixVersion) return t("feedback.resolved", { version: record.fixVersion });
  if (record.progress === "in-progress") return t("feedback.inProgress");
  if (record.progress === "waiting-release") return t("feedback.waitingRelease");
  if (record.progress === "closed") return t("feedback.closed");
  return t("feedback.submitted");
}
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const bridge = window.ogb?.feedback;
  const [description, setDescription] = useState(""), [records, setRecords] = useState<FeedbackRecord[]>([]), [record, setRecord] = useState<FeedbackRecord>();
  const [delivery, setDelivery] = useState<FeedbackDelivery>(), [busy, setBusy] = useState(false), [error, setError] = useState(false), [notice, setNotice] = useState("");
  const update = (next: FeedbackRecord) => { setRecord(next); setRecords(previous => [next, ...previous.filter(item => item.payload.feedbackId !== next.payload.feedbackId)]); };
  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    void bridge.list().then(value => { if (alive) setRecords(value); }, () => { if (alive) setError(true); });
    void bridge.delivery().then(value => { if (alive) setDelivery(value); }, () => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [bridge]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(false); setNotice("");
    try { await action(); } catch { setError(true); } finally { setBusy(false); }
  };
  const prepared = record && record.payload.description === description.trim();
  return <SettingsDialog title={t("sidebar.menu.feedback")} onClose={onClose} busy={busy} footer={bridge ? <>
    <button type="button" className="ui-button" disabled={busy || !description.trim()} onClick={() => void run(async () => { const value = await bridge.prepare(description, "settings/app"); setDescription(value.payload.description); update(value); })}>{t("feedback.preview")}</button>
    <button type="button" className="ui-button flex items-center gap-1.5 bg-ink text-app" disabled={busy || !prepared || !delivery || delivery.channel === "unavailable" || delivery.channel === "welink" && (record?.handoff?.state === "sent" || record?.handoff?.state === "unconfirmed" || record?.handoff?.state === "sending") || record?.status === "submitted"}
      onClick={() => void run(async () => { update(await bridge.send(record!.payload.feedbackId, delivery!.channel)); })}><Send size={14} />{t(delivery?.channel === "welink" ? "feedback.sendSummary" : "feedback.send")}</button>
  </> : undefined}>
    {!bridge ? <p className="text-[13px] text-ink-secondary">{t("feedback.desktopOnly")}</p> : <>
      <p className="text-[13px] leading-relaxed text-ink-secondary">{t("feedback.privacy")}</p>
      <label className="flex flex-col gap-2 text-[13px]">{t("feedback.description")}<textarea value={description} disabled={busy} maxLength={4000} rows={4} className="resize-none rounded-lg border border-hairline/40 bg-inset p-3 text-[13px] text-ink focus-visible:outline-focus" placeholder={t("feedback.placeholder")} onChange={event => { setDescription(event.target.value); setRecord(undefined); }} /></label>
      <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-[13px] text-ink-secondary">{t("feedback.route")}<Select size="sm" value={delivery?.mode ?? "auto"} disabled={busy || !delivery} onChange={event => void run(async () => { setDelivery(await bridge.setMode(event.target.value as FeedbackMode)); })}>
        <option value="auto">{t("feedback.auto")}</option><option value="online">{t("feedback.online")}</option><option value="intranet">{t("feedback.intranet")}</option>
      </Select></label><button type="button" disabled={busy} className="ui-button flex items-center gap-1 text-[12px]" onClick={() => void run(async () => { setDelivery(await bridge.delivery(true)); })}><RefreshCw size={13} />{t("feedback.recheck")}</button></div>
      <p role="status" className="text-[12px] leading-relaxed text-ink-secondary">{t(!delivery ? "feedback.detecting" : delivery.channel === "welink" ? "feedback.routeWeLink" : delivery.channel === "online" ? "feedback.routeOnline" : "feedback.routeUnavailable", { receiver: delivery?.receiver ?? "" })}</p>
      {delivery?.channel === "welink" && <p className="text-[12px] text-ink-secondary">{t(delivery.cliAvailable ? "feedback.packetManual" : "feedback.noCli")}</p>}
      {record && <section className="flex flex-col gap-2 rounded-lg border border-hairline/30 p-3" aria-label={t("feedback.previewTitle")}>
        <p className="text-[13px] font-medium">{feedbackRecordLabel(record)}</p>
        <p className="break-all font-mono text-[11px] text-ink-secondary">{record.payload.feedbackId}</p>
        <details open><summary className="cursor-pointer text-[12px] text-ink-secondary">{t("feedback.payload")}</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md bg-inset p-2 font-mono text-[11px]">{JSON.stringify(record.payload, null, 2)}</pre></details>
        {record.error && <p role="alert" className="text-[12px] text-danger">{t("feedback.receiptError")}</p>}
        {record.handoff && <><p className="break-all text-[12px] text-ink-secondary">{t("feedback.packagePath")}: {record.handoff.packagePath}</p>{record.handoff.error && <p role="alert" className="text-[12px] text-danger">{t("feedback.handoffError")}</p>}</>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className="ui-button flex items-center gap-1 text-[12px]" onClick={() => void run(async () => { await bridge.copy(record.payload.feedbackId); setNotice(t("feedback.copied")); })}><Clipboard size={13} />{t("feedback.copy")}</button>
          <button type="button" disabled={busy} className="ui-button flex items-center gap-1 text-[12px]" onClick={() => void run(async () => { if (await bridge.export(record.payload.feedbackId)) setNotice(t("feedback.exported")); })}><Download size={13} />{t("feedback.export")}</button>
          <button type="button" disabled={busy} className="ui-button text-[12px]" onClick={() => void run(async () => { update(await bridge.refresh(record.payload.feedbackId)); })}>{t("feedback.refresh")}</button>
          {delivery?.channel === "welink" && <button type="button" disabled={busy} className="ui-button text-[12px]" onClick={() => void run(async () => { const value = await bridge.copyWelink(record.payload.feedbackId); update(value.record); setNotice(t(value.opened ? "feedback.manualOpened" : "feedback.manualCopied")); })}>{t("feedback.manual")}</button>}
        </div>
      </section>}
      {records.length > 0 && <section className="flex flex-col gap-2"><h2 className="text-[13px] font-medium">{t("feedback.history")}</h2><div className="max-h-40 overflow-y-auto">{records.map(item => <button type="button" key={item.payload.feedbackId} disabled={busy} className="flex w-full flex-col gap-1 rounded-lg px-2 py-2 text-left hover:bg-menu-hover" onClick={() => { setRecord(item); setDescription(item.payload.description); }}>
        <span className="line-clamp-1 text-[13px]">{item.payload.description}</span><span className="text-[11px] text-ink-secondary">{new Date(item.createdAt).toLocaleString(document.documentElement.lang)} · {feedbackRecordLabel(item)}</span>
      </button>)}</div></section>}
      {notice && <p role="status" className="text-[12px] text-ink-secondary">{notice}</p>}{error && <p role="alert" className="text-[12px] text-danger">{t("feedback.failed")}</p>}
    </>}
  </SettingsDialog>;
}
