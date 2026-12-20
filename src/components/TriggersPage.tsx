import { useEffect, useMemo, useRef, useState } from "react";
import "./automations/task-center.css";
import { CalendarDays, CircleAlert, Clock3, History, Inbox, Plus, Search, X, Zap } from "lucide-react";

import { automationsFrom, automationSentence, automationStatus, latestRun, nextWhen, orderAutomations, plainWhen, runLine, statusLine, type Automation } from "@/lib/automations";
import { closeInbox, useInboxSupport, useInboxView } from "@/state/inbox";
import { usePendingFailures } from "./inbox/pending-failures";
import { inboxFixes } from "./inbox/inbox-view";
import { InboxPanel } from "./inbox/InboxPanel";
import { TaskRuns } from "./automations/TaskRuns";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isRoutineProblemRun } from "@/lib/routines";
import { saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import { botInDepartment, filterableDepartments, GENERAL_DEPARTMENT } from "@/lib/department-filter";
import { type Bot } from "@/state/store";
import { useBotsApartFromTurns } from "@/state/apart-from-turns";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useMinuteTick } from "@/lib/minute-tick";
import { useAllAutomationActions } from "./automations/app-actions";
import { AutomationPanel } from "./automations/AutomationPanel";
import { AutomationsCalendar } from "./automations/AutomationsCalendar";
import { LimitWarnings } from "./automations/LimitWarnings";
import { NewAutomation, type SetUpKind } from "./automations/NewAutomation";
import { RoutineUpgradeList } from "./automations/RoutineUpgradeList";
import { useRoutineUpgrade } from "./routines/RoutineUpgradeNotice";
import { BotAvatar } from "./Avatar";
import { AutomationBotFilter } from "./routines/CalendarSidebar";
import { FixButton } from "./automations/parts";
import { RoutineEditor } from "./RoutineCalendarPage";
import { Select } from "./Select";
import { Switch } from "./SettingsPrimitives";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageHeader } from "./ToolPageShell";
import { WebhookEditor } from "./WebhookTrigger";
import { schedulableBots, useTeamPeople } from "@/state/team-people";

const NO_BOTS: Bot[] = [];

/** Automations: every schedule and every "when another app sends something", each as one plain sentence. */
export function TriggersPage({ onBack, onOpenRoom }: { onBack: () => void; onOpenRoom: (id: string) => void }) {
  const state = useStoreSelector((s) => ({
    routinesFocus: s.routinesFocus, routines: s.routines, webhooks: s.webhooks, routineRuns: s.routineRuns, sections: s.sections,
    routinesUnreadable: s.config?.routinesUnreadable, routinesLoadState: s.routinesLoadState, hydrated: s.hydrated,
  }), sameFields), bots = useBotsApartFromTurns(), dispatch = useStoreDispatch();
  const actions = useAllAutomationActions();
  useMinuteTick();
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const focus = state.routinesFocus;
  const view = focus?.section === "logs" || focus?.section === "inbox" ? focus.section : focus?.view === "calendar" ? "calendar" : "list";
  const [search, setSearch] = useState<string | null>(null);
  const query = search?.trim().toLowerCase() ?? "";
  const [occurrence, setOccurrence] = useState<string | null>();
  const inbox = useInboxView();
  const supported = useInboxSupport() !== "no";
  const [openId, setOpenId] = useState<string | null>(focus?.section !== "logs" ? focus?.routineId ?? null : null);
  const [botFilter, setBotFilter] = useState(focus?.botId ?? "all");
  const [department, setDepartment] = useState("all");
  const [newText, setNewText] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: SetUpKind; id?: string; botId?: string } | null>(null);
  const upgrade = useRoutineUpgrade();
  const routinesOnly = window.ogb?.remoteClient?.active === true;
  const visibleBots = bots.filter((bot) => !bot.hidden);
  // An editor reads each bot's threads, so while one is open the page follows every change to the bots.
  const editorBots = useStoreSelector((s) => editing ? s.bots : NO_BOTS).filter((bot) => !bot.hidden);
  const team = useTeamPeople();
  const botName = (botId: string) => bots.find((bot) => bot.id === botId)?.name ?? t("routines.unavailableBot");

  useEffect(() => {
    setBotFilter(focus?.botId ?? "all");
    setOpenId(focus?.section === "logs" ? null : focus?.routineId ?? null);
    setOccurrence(undefined);
    setSearch(null);
    closeInbox();
  }, [focus]);
  useEffect(() => { backButtonRef.current?.focus({ preventScroll: true }); }, []);

  const all = useMemo(() => automationsFrom({ routines: state.routines, webhooks: routinesOnly ? [] : state.webhooks, runs: state.routineRuns, bots }),
    [state.routines, state.webhooks, state.routineRuns, bots, routinesOnly]);
  const departments = filterableDepartments(bots, [...new Set([...(state.sections ?? []), ...bots.flatMap((bot) => bot.section ? [bot.section] : [])])]);
  const showDepartments = departments.names.length + (departments.hasGeneral ? 1 : 0) > 1;
  const activeDepartment = department === "all" || (department === GENERAL_DEPARTMENT ? departments.hasGeneral : departments.names.includes(department)) ? department : "all";
  useEffect(() => {
    if (activeDepartment === department) return;
    setDepartment("all");
    setBotFilter("all");
  }, [activeDepartment, department]);
  const inDepartment = (botId: string) => botInDepartment(bots.find((bot) => bot.id === botId), activeDepartment);
  const departmentBots = visibleBots.filter((bot) => botInDepartment(bot, activeDepartment));
  const selectedBot = departmentBots.some((bot) => bot.id === botFilter) ? botFilter : "all";
  const matches = (botId?: string) => inDepartment(botId ?? "") && (selectedBot === "all" || botId === selectedBot);
  const matchesText = (name: string, botId: string) => !query || [name, botName(botId)].join(" ").toLowerCase().includes(query);
  const listed = orderAutomations(all.filter(item => matches(item.botId) && matchesText(item.name, item.botId)));
  const routineIds = new Set(listed.map(item => item.id));
  const failures = usePendingFailures();
  const count = (inbox?.rows.filter(row => row.tab === "needs-you" && matches(row.from.botId ?? row.origin?.botId ?? row.via?.botId)).length ?? 0)
    + inboxFixes(team?.needsYou, inbox).filter(fix => "botIds" in fix ? fix.botIds.some(matches) : matches(fix.botId)).length
    + failures.filter(run => matches(run.botId)).length
    + upgrade.outstanding.filter(task => all.some(item => item.id === task.id && matches(item.botId))).length;
  const tabs = [
    ["inbox", "tasks.pending", Inbox], ["list", "automations.title", Zap],
    ["calendar", "automations.calendar", CalendarDays], ["logs", "tasks.history", History],
  ] as const;
  const botId = selectedBot === "all" ? undefined : selectedBot;
  const closeDetail = () => { setOpenId(null); setOccurrence(undefined); };
  const clearRoutine = () => dispatch({ type: "showRoutines", section: "logs", botId });
  const open = all.find((automation) => automation.id === openId) ?? null;
  const sentenceOf = (automation: Automation) => automationSentence(automation, botName(automation.botId));

  const editRoutine = editing?.kind === "schedule" ? state.routines.find((routine) => routine.id === editing.id) : undefined;
  const editWebhook = editing?.kind === "webhook" ? state.webhooks.find((webhook) => webhook.id === editing.id) : undefined;

  if (focus?.section === "upgrade") return (
    <ToolPage>
      <ToolPageHeader backLabel={t("automations.back")} onBack={onBack} backRef={backButtonRef} besideSidebar>
        <h1 data-tour="automations-page" className={TOOL_PAGE_TITLE}>{t("automations.title")}</h1>
        <button type="button" className="ms-auto min-h-9 rounded-full bg-raised px-4 text-[13px] font-medium text-ink hover:bg-raised-hover"
          onClick={() => dispatch({ type: "showRoutines", view: "list" })}>{t("routines.upgrade.all")}</button>
      </ToolPageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[796px] p-4 sm:p-6">
          {state.routinesUnreadable ? <p role="alert" className="text-danger">{t("routines.unreadable")}</p>
            : state.routinesLoadState === "error" ? <p role="alert">{t("routines.loadError")}</p>
            : !state.hydrated || state.routinesLoadState === "loading" ? <p role="status">{t("routines.loading")}</p>
            : <RoutineUpgradeList {...upgrade} />}
        </div>
      </div>
    </ToolPage>
  );

  return (
    <ToolPage>
      <ToolPageHeader backLabel={t("automations.back")} onBack={onBack} backRef={backButtonRef} besideSidebar>
          <h1 data-tour="automations-page" className={TOOL_PAGE_TITLE}>{t("tasks.title")}</h1>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {showDepartments && (
              <Select size="sm" aria-label={t("automations.allDepartments")} value={activeDepartment} onChange={(event) => { setDepartment(event.target.value); setBotFilter("all"); closeDetail(); }} className="max-w-[180px]">
                <option value="all">{t("automations.allDepartments")}</option>
                {departments.names.map((name) => <option key={name} value={name}>{name}</option>)}
                {departments.hasGeneral && <option value={GENERAL_DEPARTMENT}>{t("automations.generalDepartment")}</option>}
              </Select>
            )}
            <AutomationBotFilter bots={departmentBots} teamNames={showDepartments && activeDepartment === "all" ? departments.names : undefined}
              value={selectedBot} onChange={value => { setBotFilter(value); closeDetail(); }} />
            <button type="button" onClick={() => setNewText("")} className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-semibold text-accent-ink hover:brightness-110"><Plus size={15} aria-hidden="true" />{t("automations.new")}</button>
          </div>
      </ToolPageHeader>

      <div role="group" data-task-tabs="" aria-label={t("automations.view")}>
        {tabs.map(([option, label, Icon]) => (option !== "inbox" || supported) && (
          <button key={option} type="button" aria-label={t(label)} data-task-tab={option} aria-pressed={view === option}
            onClick={() => dispatch(option === "inbox" || option === "logs" ? { type: "showRoutines", section: option, botId } : { type: "showRoutines", view: option, botId })}>
            <Icon size={16} aria-hidden="true" />{t(label)}{option === "inbox" && count > 0 && <span>{count}</span>}
          </button>
        ))}
        <button type="button" className="ms-auto" aria-expanded={search !== null} aria-label={t("tasks.search")} onClick={() => { closeDetail(); setSearch(search === null ? "" : null); }}>
          {search === null ? <Search size={16} /> : <X size={16} />}
        </button>
      </div>
      {search !== null && <input autoFocus type="search" aria-label={t("tasks.search")} placeholder={t("tasks.search")} value={search}
        className="mx-4 my-2 rounded-lg bg-inset px-3 py-2 text-[13px] focus:outline-accent" onChange={event => { setSearch(event.target.value); closeDetail(); }}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setSearch(null); } }} />}
      <div className="relative flex min-h-0 flex-1" data-task-body="">
        {view === "inbox" ? <InboxPanel key={JSON.stringify([activeDepartment, selectedBot, query])} center={{ query, matches, routineIds }} />
        : view === "logs" ? <TaskRuns key={JSON.stringify([focus?.nonce, activeDepartment, selectedBot, query])} bots={bots} routineId={focus?.routineId} initialStatus={focus?.runStatus}
            runs={state.routineRuns.filter(run => matches(run.botId) && matchesText(run.routineName, run.botId) && (!routinesOnly || !run.webhookId))} clearRoutine={clearRoutine} />
        : view === "calendar" ? <AutomationsCalendar query={query} onOpenOccurrence={(id, runId) => { setOpenId(id || null); setOccurrence(runId ?? null); }} botFilter={selectedBot} department={activeDepartment} selectedAutomationId={openId} onOpenAutomation={setOpenId} onOpenRoom={onOpenRoom} /> : (
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-task-list="">
            <div className="mx-auto w-full px-4 pb-6 sm:px-6">
              <LimitWarnings botFilter={selectedBot} />
              {state.routinesUnreadable && <div role="alert" className="mb-4 rounded-lg bg-danger/10 p-3 text-[12px] leading-relaxed text-danger" data-routines-unreadable="">{t("routines.unreadable")}</div>}
              {all.length === 0 && !state.routinesUnreadable && state.routinesLoadState !== "loading" && state.hydrated ? (
                <section aria-label={t("automations.empty.title")} className="px-6 py-16 text-center">
                  <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent/10 text-accent"><Zap size={22} /></div>
                  <h2 className="text-[17px] font-semibold text-ink">{t("automations.empty.title")}</h2>
                  <button type="button" onClick={() => setNewText(t("automations.empty.example"))} className="mt-3 text-[14px] text-accent-text underline-offset-2 hover:underline">{t("automations.empty.try")}</button>
                  <div><button type="button" onClick={() => setNewText("")} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-[13px] font-medium text-accent-ink hover:brightness-110"><Plus size={15} />{t("automations.new")}</button></div>
                </section>
              ) : (
                <ul aria-label={t("automations.title")}>
                  <li className="task-grid task-header" aria-hidden="true">
                    <span>{t("tasks.name")}</span><span>{t("tasks.bot")}</span><span>{t("tasks.trigger")}</span><span>{t("tasks.status")}</span>
                  </li>
                  {!listed.length && <li className="py-10 text-center text-ink-secondary">{t("inbox.noMatch")}</li>}
                  {listed.map((automation) => {
                    const status = automationStatus(automation);
                    const pending = automation.kind === "schedule" && upgrade.outstanding.find(item => item.id === automation.id);
                    const name = automation.name.trim();
                    const owner = bots.find((bot) => bot.id === automation.botId);
                    const latest = latestRun(automation);
                    const problemLine = latest && isRoutineProblemRun(latest) ? runLine(latest) : null;
                    return (
                      <li key={automation.id} data-automation={automation.id} data-automation-status={status.state} className={cn("task-grid relative", openId === automation.id && "bg-raised/60")}>
                        <div className="contents">
                          <button type="button" onClick={() => { setOpenId(automation.id); setOccurrence(undefined); }} title={sentenceOf(automation)} className="block text-left text-[15px] font-semibold leading-snug text-ink after:absolute after:inset-0 hover:text-accent-text">{name || sentenceOf(automation)}</button>

                          <div className="contents text-[13px] text-ink-secondary">
                            {!owner && <span>—</span>}{owner && <span data-automation-owner="" className="flex min-w-0 items-center gap-1.5 font-medium text-ink">
                              <BotAvatar bot={owner} size={22} animated={false} /><span className="truncate">{owner.name}</span>
                            </span>}
                            {!automation.schedule && <span className="truncate">{sentenceOf(automation)}</span>}{automation.schedule && <span className="flex min-w-0 items-center gap-1.5"><Clock3 size={14} className="shrink-0" />{plainWhen(automation.schedule)}</span>}
                          </div>
                          <div className="task-state min-w-0">
                          {pending ? <div className="flex flex-wrap items-center gap-x-3 text-[13px]">
                            <span className="text-ink-secondary">{pending.progress ? t("routines.upgrade.pendingProgress") : t("routines.upgrade.pendingApproval")}</span>
                            <button type="button" className="relative z-10 min-h-8 font-medium text-accent-text hover:underline"
                              onClick={() => dispatch({ type: "showRoutines", view: "list", section: "upgrade" })}>{t("routines.upgrade.continue")}</button>
                          </div> : status.state === "needs-you"
                            ? <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-warning">{t("automations.needsYou", { reason: status.reason ?? "" })}<FixButton automation={automation} status={status} actions={actions} onEdit={() => setEditing({ kind: automation.kind, id: automation.id })} className="relative z-10" /></div>
                            : (!problemLine || status.state !== "working" || automation.appTrigger) && <div className="mt-1 text-[13px] text-ink-secondary">{statusLine(automation)}</div>}
                          {problemLine && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                            <button data-automation-problem="" type="button" onClick={() => { setOpenId(automation.id); setOccurrence(latest?.id); }} className="relative flex items-center gap-1 text-left text-danger">
                              <CircleAlert size={14} className="shrink-0" /><span className="[overflow-wrap:anywhere]">{problemLine.when} {problemLine.text}</span>
                            </button>
                            {!pending && status.state === "working" && !automation.appTrigger && automation.nextRunAt != null && <span className="text-ink-secondary">{t("automations.next", { when: nextWhen(automation.nextRunAt) })}</span>}
                          </div>}
                          {!!automation.noStartStreak && <div className="mt-1 text-[13px] text-warning" data-automation-no-start="">{t("routines.noStartStreak", { count: automation.noStartStreak })}</div>}
                          {actions.error && actions.errorFor?.endsWith(`:${automation.id}`) && <p role="alert" className="mt-1 text-[12px] text-danger">{actions.error}</p>}
                          </div>
                        </div>
                        {status.state !== "done" && <Switch checked={automation.enabled} disabled={actions.busy === `toggle:${automation.id}`} aria-label={t("automations.toggle", { name: automation.name })} onClick={() => void actions.toggle(automation)} className="relative z-10 mt-0.5 shrink-0" />}
                      </li>
                    );
                  })}
                </ul>
              )}
              {actions.error && !listed.some((automation) => actions.errorFor?.endsWith(`:${automation.id}`)) && <p role="alert" className="mt-3 text-[12px] text-danger">{actions.error}</p>}
              <RoutineWakeBar />
            </div>
          </div>
        )}
        {open && (view === "list" || view === "calendar") && (
          <div className="task-automation-detail">
            <AutomationPanel key={open.id} automation={open} sentence={sentenceOf(open)} occurrence={occurrence} onLogs={() => dispatch({ type: "showRoutines", section: "logs", botId: open.botId, routineId: open.id })} onClose={closeDetail} onDeleted={closeDetail} onEdit={() => setEditing({ kind: open.kind, id: open.id })} />
          </div>
        )}
      </div>

      {newText !== null && (
        <NewAutomation initialText={newText} onClose={() => setNewText(null)} onSetUpYourself={(kind, botId) => { setNewText(null); setEditing({ kind, botId }); }} />
      )}
      {editing?.kind === "schedule" && (editRoutine || !editing.id) && <RoutineEditor routine={editRoutine} bots={schedulableBots(editorBots, team, editRoutine?.botId)} initialBotId={editing.botId} plain onClose={() => setEditing(null)} />}
      {editing?.kind === "webhook" && (editWebhook || !editing.id) && (
        <WebhookEditor webhook={editWebhook} bots={editorBots} initialBotId={editing.botId} onClose={() => setEditing(null)} onCredential={(credential, id) => { saveWebhookCredential(webhookCredentialStore(), id, credential); setOpenId(id); }} />
      )}
    </ToolPage>
  );
}


function RoutineWakeBar() {
  const bridge = typeof window !== "undefined" ? window.ogb?.routines : undefined;
  const [state, setState] = useState<DesktopRoutineWake | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    const load = () => bridge.wakeState().then((next) => { if (!cancelled) setState(next); }).catch(() => {});
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [bridge]);
  if (!bridge || !state) return null;
  return (
    <div className="mt-6 flex items-center justify-between gap-4 px-1 text-[12px] text-ink-secondary">
      <span>{t("automations.wake")}{state.keepAwake && state.onBattery ? ` ${t("automations.wakeBattery")}` : ""}</span>
      <Switch
        checked={state.keepAwake}
        disabled={busy}
        aria-label={t("automations.wake")}
        onClick={() => {
          setBusy(true);
          bridge.keepAwake(!state.keepAwake).then(setState).catch(() => {}).finally(() => setBusy(false));
        }}
        className="shrink-0 disabled:cursor-wait disabled:opacity-50"
      />
    </div>
  );
}
