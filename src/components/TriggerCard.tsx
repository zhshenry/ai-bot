import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { Ellipsis, Undo2, Zap } from "lucide-react";

import { automationFor, automationSentence, automationStatus, capital, cardAutomation, plainWhen, firstRunLine, lastWhen, latestRun, nextWhen, runLine } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import { api, ApiError, useStore, type OptionCardData } from "@/state/store";
import { appWaitingLine } from "@/lib/app-automations";
import { useMinuteTick } from "@/lib/minute-tick";
import { useAllAutomationActions } from "./automations/app-actions";
import { BotAvatar } from "./Avatar";
import { ELEVATED_CARD } from "./elevated";

// The editors live with the Automations page; a chat only loads one when Edit is pressed.
const RoutineEditor = lazy(async () => ({ default: (await import("./RoutinesPage")).RoutineEditor }));
const WebhookEditor = lazy(async () => ({ default: (await import("./WebhookTrigger")).WebhookEditor }));

const ACTION = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full px-2 text-[13px] text-ink-secondary hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50 pointer-coarse:min-h-10";

/** What a chat-made automation leaves in the conversation: one sentence, what happens next or what happened last. */
export function TriggerCard({ card, threadId, grouped }: { card: OptionCardData; threadId?: string; grouped?: boolean }) {
  const { state, dispatch } = useStore();
  const actions = useAllAutomationActions();
  useMinuteTick();
  const [editing, setEditing] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState<string>();
  const ref = cardAutomation(card);
  if (!ref) return null;
  const automation = automationFor(ref, { routines: state.routines, webhooks: state.webhooks, runs: state.routineRuns, bots: state.bots });
  const appAction = ref.kind === "schedule" ? state.routines.find(routine => routine.id === ref.id)?.appAction : undefined;
  const revoke = async () => {
    if (revoking) return; setRevoking(true); setError(undefined);
    try { await api(`/api/routines/${encodeURIComponent(ref.id)}/app-authorization`, { method: "DELETE" }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setRevoking(false); }
  };
  const updated = card.routineRequest?.operation.action === "update";
  const fallbackName = card.routineRequest?.undo?.name ?? card.webhookRequest?.undo?.name ?? card.appTriggerRequest?.undo?.name ?? card.title;

  if (card.undone || !automation) {
    if (!card.undone && ref.kind === "schedule" && state.routinesLoadState === "loading") return null;
    return (
      <div data-trigger-card={ref.id} className="flex w-full max-w-[560px] items-center gap-2 text-[13px] text-ink-tertiary">
        {card.undone ? <Undo2 size={13} /> : <Zap size={13} />}
        <span>{card.undone ? t(updated ? "automations.change.restored" : "automations.card.removed") : `${t("automations.card.gone")} · ${fallbackName}`}</span>
      </div>
    );
  }

  const bot = state.bots.find((bot) => bot.id === automation.botId) ?? { name: t("routines.unavailableBot"), color: "blue" as const };
  const botName = bot.name;
  const sentence = automationSentence(automation, botName);
  const status = automationStatus(automation);
  const last = latestRun(automation);
  const next = automation.nextRunAt != null ? nextWhen(automation.nextRunAt) : null;
  const lastRan = last && `${t("automations.card.lastRan", { when: lastWhen(last.startedAt ?? last.scheduledFor) })} ${runLine(last).mark} ${runLine(last).text}`;
  let line: string;
  if (status.state === "paused") line = t("automations.status.paused");
  else if (status.state === "done") line = [t("automations.status.done"), lastRan].filter(Boolean).join(" · ");
  else if (status.state === "needs-you") line = t("automations.needsYou", { reason: status.reason ?? "" });
  else if (lastRan) line = [lastRan, next && t("automations.next", { when: next })].filter(Boolean).join(" · ");
  else line = (updated ? null : firstRunLine(automation)) ?? (next ? t("automations.card.next", { when: next }) : automation.appTrigger ? appWaitingLine(automation.appTrigger) : capital(t("automations.notRunYet")));

  const undo = () => {
    if (!threadId || !card.requestId || undoing) return;
    setUndoing(true);
    setError(undefined);
    api(`/api/threads/${threadId}/undo`, { method: "POST", body: JSON.stringify({ requestId: card.requestId }) })
      .catch((failure: unknown) => setError(failure instanceof ApiError && failure.body?.code === "changed-since"
        ? t("automations.card.changedSince")
        : failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setUndoing(false));
  };
  const title = t(updated ? "automations.change.updated" : "automations.card.setUp", { sentence: automation.name });
  const canUndo = !updated || Boolean(card.routineRequest?.undo?.before);
  const undoButton = (card.autoApplied || card.routineRequest?.undo) && canUndo && threadId && card.requestId &&
    <button type="button" onClick={undo} disabled={undoing} className={ACTION}><Undo2 size={14} aria-hidden="true" />{undoing ? t("automations.card.undoing") : appAction ? t(updated ? "automations.change.undoUpdate" : "automations.change.undoNew") : t("automations.card.undo")}</button>;
  const visibleBots = state.bots.filter((bot) => !bot.hidden);

  return (
    <section data-trigger-card={automation.id} data-automation-status={status.state} aria-label={sentence} className={grouped ? "w-full py-3 text-ink" : cn("w-full max-w-[560px] rounded-[26px] p-4 text-ink", ELEVATED_CARD)}>
      <header className="mb-1 flex items-start gap-2.5">
        {appAction ? <img className="size-6 shrink-0 rounded-md" src={`/app-logos/${appAction.connectionId.replace(/-desktop$/, "")}.png`} alt="" /> : <Zap size={18} aria-hidden="true" className={cn("mt-0.5 shrink-0", status.state === "needs-you" ? "text-warning" : automation.enabled ? "text-accent" : "text-ink-tertiary")} />}
        <h3 className="min-w-0 flex-1 text-[16px] font-semibold leading-6">
          <button type="button" onClick={() => dispatch({ type: "showRoutines", view: "list", routineId: automation.id })} title={title} className="block w-full truncate rounded text-left hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            {title}
          </button>
        </h3>
      </header>
      <p className="break-words text-[14px] leading-6 text-ink-secondary">{appAction && automation.schedule ? [plainWhen(automation.schedule), appAction.accountName].filter(Boolean).join(" · ") : sentence}</p>
      {card.routineRequest?.storageNotice && <p className="mt-1 text-[13px] leading-5 text-ink-secondary">{card.routineRequest.storageNotice}</p>}
      <p className={cn("break-words text-[13px] leading-5", grouped ? "mt-0.5" : "mt-2", status.state === "needs-you" ? "text-warning" : "text-ink-secondary")} title={line}>{line}</p>
      <footer className={cn("flex flex-wrap items-center justify-between gap-2", grouped ? "mt-1" : "mt-4 border-t border-hairline/60 pt-3")}>
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-tertiary">
          <BotAvatar bot={bot} state="happy" size={16} animated={false} motion="none" motionKey={0} label="" />
          <span className="truncate" title={botName}>{botName}</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {status.state !== "done" && (!appAction || appAction.authorization) && <button type="button" disabled={Boolean(actions.busy)} onClick={() => void actions.toggle(automation)} className={ACTION}>{automation.enabled ? t("automations.pause") : t("automations.resume")}</button>}
          <button type="button" onClick={() => setEditing(true)} className={ACTION}>{t("automations.edit")}</button>
          {automation.kind === "webhook" && <button type="button" disabled={Boolean(actions.busy)} onClick={() => void actions.copyAddress(automation.id)} className={ACTION}>{actions.copied === automation.id ? t("automations.address.copied") : t("automations.address.copy")}</button>}
          {appAction?.authorization ? <details className="group w-fit open:w-full">
            <summary aria-label={t("automations.change.more")} className={cn(ACTION, "ml-auto cursor-pointer list-none")}><Ellipsis size={17} /></summary>
            <div className="flex flex-wrap justify-end gap-2">
              {undoButton}
              <button type="button" data-revoke-app-authorization disabled={revoking} title={t("workbuddy.revokeHint")} onClick={() => void revoke()} className={ACTION}>{t("workbuddy.revoke")}</button>
            </div>
          </details> : undoButton}
        </div>
      </footer>
      {!grouped && card.routineRequest && card.subtitle && <details className="mt-2 text-[13px] text-ink-secondary">
        <summary className="cursor-pointer">{t("approval.applied.details")}</summary>
        <p className="mt-1 whitespace-pre-wrap break-words">{card.subtitle}</p>
      </details>}
      {(error || actions.error) && <div role="alert" className="mt-2 text-[13px] leading-5 text-warning">{error ?? actions.error}</div>}
      {/* On the page, not in the transcript: the transcript's scroller would clip it and the composer would cover Save. */}
      {editing && createPortal(
        <Suspense fallback={null}>
          {automation.kind === "schedule"
            ? <RoutineEditor routine={state.routines.find((routine) => routine.id === automation.id)} bots={visibleBots} plain onClose={() => setEditing(false)} />
            : <WebhookEditor webhook={state.webhooks.find((webhook) => webhook.id === automation.id)} bots={visibleBots} onClose={() => setEditing(false)} onCredential={(credential, id) => saveWebhookCredential(webhookCredentialStore(), id, credential)} />}
        </Suspense>,
        document.body,
      )}
    </section>
  );
}
