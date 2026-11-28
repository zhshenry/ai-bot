import { useEffect, useId, useRef, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import type { FolderAccessRequest } from "../../shared/folder-access";
import type { OptionCardData } from "@/state/store";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { AskCard, AskDetail, AskError, AskSettledLine, ASK_DARK_PRIMARY, ASK_SECONDARY_BUTTON } from "./AskCard";
import { SETTINGS_INPUT } from "./SettingsPrimitives";

export function FolderAccessCard({ card, interactive = false }: { card: OptionCardData; interactive?: boolean }) {
  const request = card.folderAccess!;
  const [selected, setSelected] = useState<FolderAccessRequest | null>(null);
  const [result, setResult] = useState(request.result);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owner = useOwnerOrAdmin();
  const alive = useRef(true), locked = useRef(false), controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pathId = useId(), errorId = useId();
  useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; }, []);
  const current = selected ?? request;
  const ended = card.expired || card.dismissed || card.stopped;
  const outcome = result ?? current.result ?? (card.answered === "allow" ? "allowed" : card.answered ? "denied" : undefined);
  const canPick = Boolean(window.ogb?.pickFolder) && !window.ogb?.remoteClient?.active;
  const send = async (behavior: "choose" | "allow" | "deny", path?: string) => {
    if (locked.current) return;
    if (behavior === "choose" && !path?.trim()) { setError(t("folderAccess.error.path")); input.current?.focus(); return; }
    locked.current = true; setBusy(true); setError(null);
    const abort = new AbortController(); controller.current = abort;
    try {
      const answer = await api<{ request?: FolderAccessRequest; result?: "allowed" | "denied" }>(`/api/bots/${encodeURIComponent(current.botId)}/folder-access/${encodeURIComponent(current.requestId)}?threadId=${encodeURIComponent(current.threadId)}`, {
        method: "POST", body: JSON.stringify({ behavior, ...(path ? { path } : {}) }), signal: abort.signal,
      });
      if (!alive.current) return;
      if (answer.request) setSelected(answer.request);
      if (answer.result) setResult(answer.result);
    } catch (cause) {
      if (alive.current && !abort.signal.aborted) {
        const code = (cause as { body?: { folderAccessCode?: string } }).body?.folderAccessCode;
        setError(t(code === "unauthorized" ? "folderAccess.error.unauthorized" : code === "changed" ? "folderAccess.error.changed" : "folderAccess.error.invalid"));
        if (behavior === "choose") input.current?.focus();
      }
    } finally { locked.current = false; if (alive.current) setBusy(false); }
  };
  const pick = async () => {
    if (busy) return;
    try { const chosen = await window.ogb?.pickFolder?.(current.path); if (chosen && alive.current) await send("choose", chosen); }
    catch { if (alive.current) setError(t("folderAccess.error.invalid")); }
  };
  if (outcome || ended) return <AskSettledLine icon={<FolderOpen size={14} aria-hidden="true" />} detail={current.path && <span className="mt-1 block break-all">{current.path}</span>}>{t(ended ? "folderAccess.expired" : outcome === "allowed" ? "folderAccess.allowed" : "folderAccess.denied")}</AskSettledLine>;
  if (!interactive) return <div className="flex min-w-0 flex-col gap-1 text-[13px] leading-[18px] text-ink-secondary"><span>{t("folderAccess.requestTitle", { name: current.botName })}</span><span className="break-all">{current.path ?? t("folderAccess.chooseHint")}</span></div>;
  return <AskCard ariaLabel={t("folderAccess.title")} title={t("folderAccess.requestTitle", { name: current.botName })}
    kicker={{ icon: <FolderOpen />, label: t(current.access === "write" ? "folderAccess.mode.write" : "folderAccess.mode.read") }}
    subtitle={t("folderAccess.scopeHint")}
    footer={<>
      <button type="button" className={ASK_SECONDARY_BUTTON} disabled={busy || owner !== true} onClick={() => void send("deny")}>{t("common.cancel")}</button>
      <button type="button" className={ASK_DARK_PRIMARY} aria-busy={busy || undefined} disabled={busy || owner !== true || !current.path} onClick={() => void send("allow", current.path)}>
        {busy ? <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FolderOpen size={14} aria-hidden="true" />}{t("folderAccess.allow")}
      </button>
    </>}>
    {current.path && <AskDetail text={current.path} mono label={t("folderAccess.path")} />}
    {current.reason && <p className="mt-2 break-words text-[13px] leading-[18px] text-ink-secondary">{current.reason}</p>}
    {!current.path && (canPick ? <button type="button" className={ASK_SECONDARY_BUTTON} disabled={busy || owner !== true} onClick={() => void pick()}>{t("folderAccess.choose")}</button>
      : <form noValidate className="flex min-w-0 flex-col gap-2" onSubmit={event => { event.preventDefault(); void send("choose", draft); }}>
        <label htmlFor={pathId} className="text-[13px] font-medium">{t("folderAccess.path")}</label>
        <input ref={input} id={pathId} value={draft} onChange={event => setDraft(event.target.value)} maxLength={4096} disabled={busy || owner !== true} aria-invalid={Boolean(error) || undefined} aria-describedby={error ? errorId : undefined} className={SETTINGS_INPUT} />
        <button type="submit" className={`${ASK_SECONDARY_BUTTON} self-start`} disabled={busy || owner !== true}>{t("folderAccess.check")}</button>
      </form>)}
    {owner !== true && <p className="mt-2 text-[13px] text-ink-secondary">{t("folderAccess.error.unauthorized")}</p>}
    {error && <div id={errorId}><AskError>{error}</AskError></div>}
  </AskCard>;
}
