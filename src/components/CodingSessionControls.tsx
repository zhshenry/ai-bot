import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, BellOff, CircleStop, ListPlus, MessageSquarePlus, RefreshCw } from "lucide-react";
import type { CodingSessionAction, CodingSessionView } from "../../shared/coding-sessions";
import { api } from "@/state/api";
import { canInspectSession, sessionActions, type ApplicationTask } from "@/lib/application-sessions";
import { intlLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

type Confirmation = "stop" | "steer" | "queue" | "remove";
export type Observation = Pick<CodingSessionView, "state" | "tracking" | "observedAt">;
export type SessionReport = (id: string, observation?: Observation) => void;
export type SessionTarget = { task: ApplicationTask; botId?: string; threadId: string; report?: SessionReport };
const icons = { track: Bell, untrack: BellOff, stop: CircleStop, steer: MessageSquarePlus, queue: ListPlus };
const timestamp = (time: number) => new Date(time).toLocaleTimeString(intlLocale());

async function sessionRequest(signal: AbortSignal, target: { botId: string; threadId: string; messageId: string },
  action: "inspect" | CodingSessionAction, token?: string, message?: string) {
  const result = await api<CodingSessionView>("/api/coding-sessions", { method: "POST", signal,
    timeoutMs: 20000, body: JSON.stringify({ ...target, action, token, message }) });
  if (!Number.isFinite(result?.observedAt) || result.observedAt > Date.now() + 5000 || !Array.isArray(result.actions))
    throw new Error("Missing observation");
  return result;
}

export function RefreshSessions({ tasks, botId, threadId, report }: {
  tasks: ApplicationTask[]; botId: string; threadId: string; report: SessionReport;
}) {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [unchecked, setUnchecked] = useState(0);
  useLayoutEffect(() => () => active.current?.abort(), []);
  const ids = tasks.filter(canInspectSession).map(task => task.message.id);
  async function refresh() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setUnchecked(0);
    let index = 0, missing = 0;
    async function worker() {
      while (index < ids.length && !controller.signal.aborted) {
        const messageId = ids[index++];
        const result = await sessionRequest(controller.signal, { botId, threadId, messageId }, "inspect").catch(() => undefined);
        if (controller.signal.aborted) return;
        if (!result || result.state === "unknown" || result.observedAt + 60000 <= Date.now()) missing++;
        report(messageId, result);
      }
    }
    await Promise.all([worker(), worker()]);
    if (!controller.signal.aborted) { active.current = null; setBusy(false); setUnchecked(missing); }
  }
  if (!botId || !threadId || !ids.length && !busy && !unchecked) return null;
  return <>
    {!!unchecked && <span role="status" className="text-xs text-ink-secondary">{t("sessionControl.unchecked", { count: unchecked })}</span>}
    <button type="button" data-session-refresh="" disabled={busy || !ids.length} onClick={() => void refresh()}
      aria-label={t("sessionControl.refreshVisible")} title={t("sessionControl.refreshVisible")}
      className="grid size-7 shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-control disabled:opacity-60">
      <RefreshCw size={14} className={busy ? "motion-safe:animate-spin" : ""} />
    </button>
  </>;
}

function ActionDialog({ task, view, action, cancel, submit }: {
  task: ApplicationTask; view?: CodingSessionView; action: Confirmation; cancel(): void; submit(message?: string): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  const writing = action === "queue" || action === "steer";
  const project = view?.project ?? task.project;
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    node.querySelector("button")?.focus();
    return () => node.close();
  }, []);
  return createPortal(<dialog ref={ref} data-native-view-overlay="" aria-label={t(`sessionControl.${action}`)}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); cancel(); }} onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) cancel(); }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[min(440px,calc(100vw-2rem))] overflow-auto rounded-2xl border border-hairline bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/40">
    <div className="space-y-4 p-5 text-sm [overflow-wrap:anywhere]">
      <h3 className="text-base font-semibold">{t(`sessionControl.${action}`)}</h3>
      <div className="space-y-1 rounded-xl border border-hairline bg-composer p-3">
        <p className="line-clamp-2 font-medium">{task.task}</p>
        <p className="text-[13px] text-ink-secondary">{[task.label ?? t("appTask.employee"), project].filter(Boolean).join(" · ")}</p>
        {task.sessionId && <p>{t("sessionControl.session")} · {task.sessionId}</p>}
        {view?.turnId && <p>{t("sessionControl.turn")} · {view.turnId}</p>}
      </div>
      <p>{t(`sessionControl.effect.${action}`)}</p>
      {writing && <textarea rows={4} maxLength={4000} value={message} onChange={e => setMessage(e.target.value)}
        aria-label={t("sessionControl.instruction")} placeholder={t("sessionControl.instruction")}
        className="block w-full resize-y rounded-xl border border-hairline bg-composer p-3" />}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="ui-button ui-button-secondary" onClick={cancel}>{t("common.cancel")}</button>
        <button type="button" disabled={writing && !message.trim()} className={action === "stop" || action === "remove" ? "ui-button bg-danger text-white" : "ui-button ui-button-primary"}
          onClick={() => submit(writing ? message.trim() : undefined)}>{t(`sessionControl.confirm.${action}`)}</button>
      </div>
    </div>
  </dialog>, document.body);
}

export function useSessionCheck({ task, botId, threadId, report }: SessionTarget, remove?: () => void) {
  const messageId = task.message.id;
  const supported = !!botId && !!threadId && canInspectSession(task);
  const [view, setView] = useState<CodingSessionView>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<LocaleKey>();
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const pending = useRef<AbortController | null>(null);
  const update = useCallback((next?: CodingSessionView) => {
    setView(next);
    report?.(messageId, next);
  }, [messageId, report]);
  const request = useCallback(async (action: "inspect" | CodingSessionAction, token?: string, message?: string) => {
    if (!botId || !supported || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setNotice(undefined);
    setView(undefined);
    try {
      const result = await sessionRequest(controller.signal, { botId, threadId, messageId }, action, token, message);
      if (controller.signal.aborted) return;
      update(action === "inspect" ? result : { ...result, token: undefined, actions: [] });
      if (action === "track" || action === "untrack") setNotice(result.tracking === (action === "track") && result.outcome !== "unverified"
        ? result.tracking ? "sessionControl.tracked" : "sessionControl.untracked" : "sessionControl.unverified");
      else if (action !== "inspect") setNotice(`sessionControl.${result.outcome ?? "unverified"}`);
    } catch {
      if (!controller.signal.aborted) { update(); setNotice(action === "inspect" ? "sessionControl.readOnly" : "sessionControl.unverified"); }
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setBusy(false); }
    }
  }, [supported, botId, threadId, messageId, update]);
  useLayoutEffect(() => () => { pending.current?.abort(); pending.current = null; }, [request]);
  useEffect(() => {
    if (!view) return;
    const timer = setTimeout(() => {
      setView(undefined);
      setConfirmation(value => value === "remove" ? value : undefined);
      setNotice("sessionControl.expired");
    }, Math.max(0, view.observedAt + 60000 - Date.now()));
    return () => clearTimeout(timer);
  }, [view]);

  const submit = (action: CodingSessionAction, message?: string) => {
    if (!view?.token || !sessionActions(view).includes(action)) {
      update();
      setNotice("sessionControl.expired");
      return;
    }
    void request(action, view.token, message);
  };
  const controls = sessionActions(view).map(id => ({
    id, label: t(`sessionControl.${id}`), icon: icons[id], danger: id === "stop",
    onSelect: () => id === "track" || id === "untrack" ? submit(id) : setConfirmation(id),
  }));
  const dialog = confirmation && <ActionDialog action={confirmation} task={task} view={view}
    cancel={() => setConfirmation(undefined)} submit={message => {
      setConfirmation(undefined);
      if (confirmation === "remove") remove?.();
      else submit(confirmation, message);
    }} />;
  return { supported, view, busy, notice, controls, request, dialog, confirmRemove: () => setConfirmation("remove") };
}

export function SessionControls(props: SessionTarget) {
  const { request, view, busy, notice, controls, dialog, supported } = useSessionCheck(props);
  useEffect(() => { void request("inspect"); }, [request]);
  if (!supported) return null;
  return <section className="mt-4 space-y-3 border-t border-hairline pt-4 text-[13px] leading-5 [overflow-wrap:anywhere]" data-session-controls="">
    <div className="flex items-center justify-between gap-2">
      <h4 className="font-semibold">{t("sessionControl.live")}</h4>
      <button type="button" disabled={busy} className="rounded-full p-1.5 hover:bg-control" aria-label={t("sessionControl.refresh")} onClick={() => void request("inspect")}>
        <RefreshCw size={15} className={busy ? "motion-safe:animate-spin" : ""} />
      </button>
    </div>
    <div className="space-y-1 text-ink-secondary">
      <p className="font-medium text-ink" role="status">{busy ? t("common.checking") : t(`sessionControl.state.${view?.state ?? "unknown"}`)}</p>
      <p>{t("sessionControl.session")} · {props.task.sessionId}</p>
      {view?.turnId && <p>{t("sessionControl.turn")} · {view.turnId}</p>}
      {view?.project && view.project !== props.task.project && <p>{t("appTask.project")} · {view.project}</p>}
      {view && <p>{t("sessionControl.observed", { time: timestamp(view.observedAt) })}</p>}
      {view && !controls.length && !notice && <p>{t("sessionControl.readOnly")}</p>}
    </div>
    {!!controls.length && <div className="flex flex-wrap gap-2">{controls.map(({ id, label, icon: Icon, onSelect, danger }) =>
      <button key={id} type="button" data-session-action={id} onClick={onSelect}
        className={`inline-flex items-center gap-1.5 rounded-full border border-hairline px-3 py-2 hover:bg-control ${danger ? "text-danger" : ""}`}><Icon size={15} />{label}</button>)}</div>}
    {notice && <p role="status">{t(notice)}</p>}
    {dialog}
  </section>;
}
