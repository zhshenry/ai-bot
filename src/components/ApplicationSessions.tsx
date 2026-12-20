import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, BriefcaseBusiness, CheckCircle2, ChevronRight, CircleAlert, CircleDashed, CirclePause, Clock3, Copy, EyeOff, LoaderCircle, MessageCircle, MessageSquareText, SquareTerminal, X } from "lucide-react";
import { useCopyFeedback } from "@/lib/copy-text";
import { useRowMenu, type RowMenuItem } from "./use-row-menu";
import { api } from "@/state/api";
import type { CodeAIStatus } from "../../shared/codeai";

import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local";
import { applicationResult } from "../../shared/application-task";
import { applicationTask, sessionGroups, type ApplicationTask } from "@/lib/application-sessions";
import { formatTime } from "@/lib/clock-time";
import { t, intlLocale } from "@/lib/i18n";
import type { Bot, Message } from "@/state/store";
import { Card, rowCls } from "./bot-panel/rows";
import { Select } from "./Select";
import { CodexMark } from "./ProviderIcons";
import { useFullOutput } from "./ToolActivity";

const logos: Record<string, string> = {
  "workbuddy-desktop": "workbuddy.png", "trae-cn-desktop": "trae-cn.png",
  "officeace-desktop": "officeace.png", "codeai-desktop": "codeai.svg", "qoder-cn-desktop": "qoder-cn.png",
};

function Logo({ app }: { app: string }) {
  const Icon = app === "weclaw" ? BriefcaseBusiness : app === "codex" || app === "codex-desktop" ? CodexMark : SquareTerminal;
  return logos[app] ? <img alt="" className="size-7 shrink-0 rounded-md" src={`/app-logos/${logos[app]}`} />
    : <Icon size={26} className="shrink-0 text-ink" />;
}

function Status({ task }: { task: ApplicationTask }) {
  const { status } = task;
  const [Icon, tone] = status === "completed" || status === "created" ? [CheckCircle2, "text-success"] as const
    : status === "failed" ? [CircleAlert, "text-danger"] as const
    : status === "unsent" ? [CircleAlert, "text-warning"] as const
    : status === "waiting" ? [CirclePause, "text-warning"] as const
    : status === "pending" ? [LoaderCircle, "text-accent"] as const
    : status === "queued" || status === "accepted" ? [Clock3, "text-accent"] as const
    : [CircleDashed, "text-ink-secondary"] as const;
  return <span className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium ${tone}`}>
    <Icon size={14} className={status === "pending" ? "motion-safe:animate-spin" : ""} />{task.workbuddyProblem ? t("server.appActions.notExecuted") : t(`appTask.${status}`)}
  </span>;
}

const title = (task: ApplicationTask) => task.task.split("\n", 1)[0];
function WorkBuddyPendingHint() {
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const status = await api<WorkBuddyLocalStatus>("/api/workbuddy/desktop", { signal: controller.signal, background: true }).catch(() => undefined);
      if (controller.signal.aborted) return;
      setStarting(!!status?.control?.starting);
      if (status?.control?.starting) timer = setTimeout(refresh, 1500);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  return t(starting ? "workbuddy.control.starting" : "appTask.hint.pending");
}

function hint(task: ApplicationTask) {
  if (task.workbuddyProblem) return t(`workbuddy.control.problem.${task.workbuddyProblem}`);
  const outcome = task.reason ? t(`appTask.reason.${task.reason}`) : t(`appTask.hint.${task.status}`);
  if (task.app !== "codeai-desktop" || !task.creating) return outcome;
  if (task.pendingSessionId) return outcome + " " + t("appTask.codeaiIndex");
  return task.sessionId ? t("appTask.codeaiSaved") + " " + outcome : outcome;
}
const appName = (task: ApplicationTask) => task.label ?? t("appTask.employee");
const date = (task: ApplicationTask) => new Date(task.message.at).toLocaleString(intlLocale(), { dateStyle: "short", timeStyle: "short" });

function Heading({ task }: { task: ApplicationTask }) {
  const project = task.project?.split(/[\\/]/).filter(Boolean).at(-1);
  return <div className="flex min-w-0 flex-1 items-center gap-3">
    <Logo app={task.app} />
    <div className="min-w-0">
      <h3 className="truncate text-[17px] font-semibold leading-6" title={title(task)}>{title(task)}</h3>
      <div className="truncate text-[13px] text-ink-secondary" title={task.project}>{[appName(task), project].filter(Boolean).join(" · ")}</div>
    </div>
  </div>;
}

function Modal({ header, children, close }: { header: ReactNode; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return createPortal(<dialog ref={dialog} aria-label={t("appTask.sessions")} data-native-view-overlay=""
    className="m-auto h-[min(740px,calc(100dvh-2rem))] w-[min(1050px,calc(100vw-2rem))] max-w-none overflow-hidden rounded-2xl border border-hairline bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/40"
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { event.stopPropagation(); if (event.target === dialog.current) close(); }}>
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-hairline px-4 py-4 sm:px-6">
        {header}
        <button type="button" className="grid size-9 shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-control" aria-label={t("common.close")} onClick={close}><X size={19} /></button>
      </header>
      {children}
      <footer className="flex shrink-0 justify-end border-t border-hairline px-5 py-3">
        <button type="button" className="rounded-full bg-control px-5 py-2 text-sm font-medium hover:bg-raised-hover" onClick={close}>{t("common.close")}</button>
      </footer>
    </div>
  </dialog>, document.body);
}

function Detail({ rounds, initialId, threadId, close }: { rounds: ApplicationTask[]; initialId: string; threadId: string; close: () => void }) {
  const [id, select] = useState(initialId);
  const task = rounds.find(item => item.message.id === id) ?? rounds[0];
  const tool = task.message.tool!;
  const full = useFullOutput(tool.clipped ? { threadId, messageId: task.message.id } : undefined, tool.output);
  const output = full.output ?? tool.output;
  const response = full.state === "done" ? applicationResult(task, { ...tool, clipped: false, output }).response : task.response;
  const project = task.project ?? rounds.find(item => item.project)?.project;
  return <Modal header={<Heading task={{ ...task, project }} />} close={close}>
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable] md:flex-row-reverse md:overflow-hidden md:[scrollbar-gutter:auto]">
      <aside className="shrink-0 border-b border-hairline p-5 md:w-[30%] md:overflow-y-auto md:border-s md:border-b-0 md:p-6">
        <div className="mb-4 flex items-center justify-between gap-2 font-semibold">{task.key && !task.sessionId ? t("appTask.single") : t("appTask.task")}<Status task={task} /></div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-[13px] [overflow-wrap:anywhere] [&>dt]:text-ink-secondary">
          <dt>{t("appTask.application")}</dt><dd>{appName(task)}</dd>
          {project && <><dt>{t("appTask.project")}</dt><dd>{project}</dd></>}
          <dt>{t("appTask.time")}</dt><dd>{date(task)}</dd>
        </dl>
        <p className="mt-4 text-[13px] leading-5 text-ink-secondary">{hint(task)}</p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col bg-composer md:overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-5 pt-5 text-[13px] text-ink-secondary md:px-7">
          {t("appTask.record")}
          {rounds.length > 1 && <Select variant="quiet" size="sm" className="max-w-full" aria-label={t("appTask.task")} value={task.message.id} onChange={e => select(e.target.value)}>
            {rounds.map((item, index) => <option key={item.message.id} value={item.message.id}>{t("appTask.round", { count: index + 1 })} · {date(item)}</option>)}
          </Select>}
        </div>
        <div key={task.message.id} className="space-y-5 p-5 text-[15px] leading-6 [overflow-wrap:anywhere] md:overflow-y-auto md:p-7 md:[scrollbar-gutter:stable]">
          <div className="ms-auto w-fit max-w-[92%] rounded-2xl bg-ink/[0.055] px-4 py-3">
            <div className="mb-1 text-xs text-ink-secondary">{t("appTask.request")} · {formatTime(task.message.at)}</div>
            <p className="whitespace-pre-wrap">{task.task}</p>
          </div>
          {response && <div><div className="mb-2 flex items-center gap-2 font-semibold"><Logo app={task.app} />{appName(task)}</div><p className="whitespace-pre-wrap">{response}</p></div>}
          {full.state === "loading" && <p role="status">{t("botOverview.loading")}</p>}
          {full.state === "failed" && <p role="alert">{t("appTask.unavailable")}</p>}
          {output && output !== response && <details className="text-[13px] text-ink-secondary">
            <summary className="cursor-pointer">{t("appTask.raw")}</summary>
            <pre className="mt-2 whitespace-pre-wrap">{output}</pre>
          </details>}
        </div>
      </div>
    </div>
  </Modal>;
}

const codeAIOpenHints = {
  binding: "appTask.codeaiBinding", missing: "appTask.codeaiMissing", window: "appTask.codeaiWindow",
  notReady: "appTask.codeaiNotReady", unsupported: "appTask.codeaiUnsupported", unconfirmed: "appTask.codeaiUnconfirmed",
  changed: "codeai.problem.changed", auth: "codeai.problem.auth", offline: "codeai.problem.offline", running: "codeai.problem.running",
} as const;

function useNativeOpen(task: ApplicationTask, botId?: string) {
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<Parameters<typeof t>[0]>();
  const id = task.sessionId;
  const codeai = task.app === "codeai-desktop";
  if (!id || (codeai ? !botId || window.ogb?.platform !== "win32" : !["codex", "codex-desktop"].includes(task.app) ||
    !window.ogb?.openCodexThread || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))) return null;
  async function open(link = false) {
    if (!id || busy) return;
    setBusy(true);
    try {
      if (link) {
        const status = await api<CodeAIStatus>("/api/codeai/window", { method: "POST", timeoutMs: 52_000 });
        if (!status.windowCapabilities?.open) {
          setHint(status.windowCapabilities ? "appTask.codeaiUnsupported" : "appTask.codeaiNotReady");
          return;
        }
      }
      const requested = codeai ? (await api<{ requested: boolean }>("/api/codeai/open", {
        method: "POST", body: JSON.stringify({ botId, sessionId: id, project: task.project }), timeoutMs: 65_000,
      })).requested : await window.ogb?.openCodexThread?.(id);
      setHint(requested ? undefined : codeai ? "appTask.noCodeAI" : "appTask.noCodex");
    } catch (error) {
      const problem = (error as { body?: { problem?: unknown } })?.body?.problem;
      setHint(!codeai ? "appTask.noCodex" : typeof problem === "string" && Object.hasOwn(codeAIOpenHints, problem)
        ? codeAIOpenHints[problem as keyof typeof codeAIOpenHints] : "appTask.noCodeAI");
    } finally { setBusy(false); }
  }
  const warning = hint && <p role="alert" className="order-last w-full text-[13px] leading-5 text-ink-secondary">
      {t(hint)}
      {codeai && (hint === "appTask.codeaiWindow" || hint === "codeai.problem.offline" || hint === "codeai.problem.running") &&
        <button type="button" disabled={busy} className="ms-1 font-medium text-ink underline underline-offset-2" onClick={() => void open(true)}>{t("appTask.codeaiLinkOpen")}</button>}
    </p>;
  return { busy, warning, label: t(codeai ? "appTask.openCodeAI" : "appTask.openCodex"), open: () => void open() };
}

function NativeOpen({ task, botId }: { task: ApplicationTask; botId?: string }) {
  const native = useNativeOpen(task, botId);
  return native && <>
    <button type="button" data-native-open disabled={native.busy} onClick={native.open}
      className="inline-flex h-9 items-center gap-1 rounded-full border border-hairline px-3 text-[13px] font-medium hover:bg-control disabled:opacity-60">
      {native.label}{native.busy ? <LoaderCircle size={15} className="motion-safe:animate-spin" /> : <ArrowUpRight size={15} />}
    </button>
    {native.warning}
  </>;
}

export function ApplicationTaskCard({ message, bot, threadId, live }: { message: Message; bot?: Bot; threadId: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const task = applicationTask(message, live, bot);
  if (!task) return null;
  const rounds = open && task.key ? sessionGroups(bot).get(task.key) : undefined;
  return <article data-application-task={task.app} className="w-full min-w-0 max-w-[540px] rounded-[18px] border border-hairline/70 bg-composer px-4 py-4 text-ink shadow-sm sm:px-5">
    <div className="flex items-center gap-3"><Heading task={task} /><Status task={task} /></div>
    <p className={`my-3 text-[14px] leading-[22px] [overflow-wrap:anywhere] ${task.workbuddyProblem ? "" : "line-clamp-2"}`}>
      {task.app === "workbuddy-desktop" && task.status === "pending" ? <WorkBuddyPendingHint /> : task.status === "completed" && task.response?.trim() || hint(task)}
    </p>
    <div className="flex flex-wrap items-center gap-2 border-t border-hairline/70 pt-3">
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-9 items-center gap-1 rounded-full bg-ink px-4 text-[13px] font-medium text-app hover:opacity-85">
        {task.sessionId ? t("appTask.view") : task.key ? t("appTask.viewRequest") : t("appTask.execution")}<ChevronRight size={14} />
      </button>
      <NativeOpen key={task.sessionId} task={task} botId={bot?.id} />
      <time className="ms-auto text-xs text-ink-secondary" title={date(task)}>{formatTime(message.at)}</time>
    </div>
    {open && <Detail threadId={threadId} rounds={rounds ?? [task]} initialId={message.id} close={() => setOpen(false)} />}
  </article>;
}

function SessionRow({ task, botId, view, locate, remove }: {
  task: ApplicationTask; botId: string; view: () => void; locate: () => void; remove: () => void;
}) {
  const native = useNativeOpen(task, botId);
  const copy = useCopyFeedback(task.sessionId ?? "");
  const items: RowMenuItem[] = [
    { id: "view", label: t(task.sessionId ? "appTask.view" : "appTask.viewRequest"), icon: MessageCircle, onSelect: view },
  ];
  if (native) items.push({ id: "open", label: native.label, icon: ArrowUpRight, disabled: native.busy, onSelect: native.open });
  items.push({ id: "locate", label: t("execution.locate"), icon: MessageSquareText, onSelect: locate });
  if (task.sessionId) items.push({ id: "copy", label: t("appTask.copyId"), icon: Copy, onSelect: opener => { opener?.focus(); copy.copy(); } });
  items.push({ id: "remove", label: t("appTask.remove"), icon: EyeOff, danger: true, onSelect: remove });
  const menu = useRowMenu(title(task), items);
  return <div {...menu.trigger}>
    <button type="button" aria-haspopup="menu" className={`${rowCls} min-h-[70px] w-full text-left hover:bg-ink/[0.03]`} onClick={view}>
      <Logo app={task.app} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink" title={title(task)}>{title(task)}</span>
        <span className="mt-1 flex items-center gap-1 text-xs text-ink-secondary"><span className="truncate">{appName(task)}{!task.sessionId && " · " + t("appTask.single")}</span> · <Status task={task} /></span>
      </span>
      {native?.busy ? <LoaderCircle size={15} className="shrink-0 motion-safe:animate-spin" /> :
        copy.state !== "idle" ? <span role="status" className="shrink-0 text-xs text-ink-secondary">{t(copy.state === "copied" ? "chat.copyMessageDone" : "chat.copyMessageFailed")}</span> :
        <ChevronRight size={15} className="shrink-0 text-ink-secondary" />}
    </button>
    {native?.warning && <div className="px-3.5 pb-3">{native.warning}</div>}
    {menu.node}
  </div>;
}

function readRemoved(key: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(saved) ? saved : []);
  } catch { return new Set(); }
}

type SessionsProps = { bot: Bot; onLocate: (messageId: string) => void };

export function ApplicationSessions({ bot, onLocate }: SessionsProps) {
  const storageKey = "aibot.sessions.hidden.v1." + JSON.stringify([bot.id, bot.threadId]);
  return <SessionList key={storageKey} storageKey={storageKey} bot={bot} onLocate={onLocate} />;
}

function SessionList({ bot, onLocate, storageKey }: SessionsProps & { storageKey: string }) {
  const [selection, setSelection] = useState<string>();
  const [removed, setRemoved] = useState(() => readRemoved(storageKey));
  const [saveFailed, setSaveFailed] = useState(false);
  const groups = useMemo(() => sessionGroups(bot), [bot.messages, bot.activeLeafId]);
  const latest = Array.from(groups.values(), rounds => rounds.at(-1)!).reverse().filter(task => !removed.has(task.message.id));
  const selected = selection && groups.get(selection);
  const all = selection === "all";
  const warning = saveFailed && <p role="alert" className="px-3 text-[13px] text-warning">{t("botPanel.library.saveFailed")}</p>;
  if (!latest.length) return warning;
  const remove = (messageId: string) => {
    const next = new Set([...removed, ...readRemoved(storageKey), messageId]);
    setRemoved(next);
    if (latest.length === 1) setSelection(undefined);
    try { localStorage.setItem(storageKey, JSON.stringify([...next])); setSaveFailed(false); }
    catch { setSaveFailed(true); }
  };
  const rows = latest.slice(0, all ? undefined : 3).map(task =>
    <SessionRow key={task.message.id} task={task} botId={bot.id} view={() => setSelection(task.key)}
      locate={() => { setSelection(undefined); onLocate(task.message.id); }} remove={() => remove(task.message.id)} />);
  return <>
    <Card anchor="application-sessions" label={t("appTask.sessions")} action={latest.length > 3 && <button type="button" onClick={() => setSelection("all")} className="hover:text-ink">{t("botOverview.viewAll")}</button>}>
      {rows.slice(0, 3)}
    </Card>
    {!all && warning}
    {all && <Modal header={<h3 className="flex-1 font-semibold">{t("appTask.recent")}</h3>} close={() => setSelection(undefined)}>
      {warning}
      <div className="min-h-0 flex-1 divide-y divide-hairline overflow-y-auto px-3">{rows}</div>
    </Modal>}
    {selected && <Detail threadId={bot.threadId} rounds={selected} initialId={selected.at(-1)!.message.id} close={() => setSelection(undefined)} />}
  </>;
}
