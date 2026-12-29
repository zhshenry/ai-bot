import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RefreshCw, Search, X } from "lucide-react";
import { filterLocalAiSessions, type LocalAiAuthorizedBot, type LocalAiNativeSession } from "../../shared/local-ai-apps";
import { intlLocale, t } from "@/lib/i18n";
import { api } from "@/state/api";
import { ConnectionCapability, type ConnectionWay } from "./AppConnectionDetail";

type Live = {
  selectedBotId?: string;
  bots: LocalAiAuthorizedBot[];
  scope?: string;
  canRead?: boolean;
  canRun?: boolean;
  canStopManaged?: boolean;
  capabilities?: { canBind: boolean };
  managed?: { matchedId?: string; title?: string; stopping: boolean }[];
  task?: "ready" | "failed";
  content?: "ready" | "partial" | "empty" | "failed";
  partial: boolean;
  unresolved?: number;
  issue?: "timeout" | "unavailable";
  threads: { id: string; title: string; cwd: string; state: "running" | "idle" | "approval" | "input" | "unknown" }[];
};
type Page = {
  bots: LocalAiAuthorizedBot[];
  selectedBotId: string; scope: string; threads: LocalAiNativeSession[];
  nextCursor?: string; partial?: boolean;
};
type Row = ConnectionWay["capabilities"][number];
const endpoint = "/api/local-ai/sessions";
type DetailKey = Extract<Parameters<typeof t>[0], `connectionDetail.${string}`> extends `connectionDetail.${infer Key}` ? Key : never;
const label = (key: DetailKey) => t(`connectionDetail.${key}`);
const state = (key: string) => key === "ready" || key === "authorized" ? "ready" : ["pendingTask", "onDemand", "notRead", "reading", "emptyContent", "emptyHistory"].includes(key) ? "off" : "unknown";
const activity = { approval: "connectionDetail.approval", input: "connectionDetail.input", running: "localAi.sessions.state.running", idle: "connectionDetail.idle", unknown: "connectionDetail.unknown", stopping: "connectionDetail.stopping" } as const;

function trackedSessions(threads: Live["threads"], managed: Live["managed"] = []) {
  const native = threads.filter(row => row.state !== "unknown" && !managed.some(job => job.matchedId === row.id));
  const jobs = managed.map((job, index) => {
    const match = threads.find(row => row.id === job.matchedId);
    const status = match?.state;
    const state: keyof typeof activity = job.stopping ? "stopping" : status === "approval" || status === "input" ? status : "running";
    return { id: "managed:" + index, title: "AI Bot · " + (job.title || label("desktopTask")), cwd: match?.cwd, state };
  });
  return [...jobs, ...native];
}

function problem(error: unknown) {
  const e = error as { body?: { code?: string }; name?: string };
  return e?.name === "TimeoutError" ? "timeout" : e?.body?.code ?? "unavailable";
}

export function CodexCapabilities({ application, appName, botId, chatId, rows, attention }: {
  application: string; appName: string; botId?: string; chatId?: string; rows: Row[]; attention: boolean;
}) {
  const [retry, refresh] = useState(0);
  const [data, setData] = useState<Live>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ application, view: "live" });
    if (botId) params.set("botId", botId);
    if (botId && chatId) params.set("chatId", chatId);
    void api<Live>(endpoint + "?" + params, { signal: controller.signal, timeoutMs: 8500 }).then(result => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.threads) || !Array.isArray(result.bots) || botId && result.selectedBotId !== botId) {
        setError("unavailable");
      } else setData(result);
    }).catch(err => { if (!controller.signal.aborted) setError(problem(err)); });
    return () => controller.abort();
  }, [application, botId, chatId, retry]);
  function reload() {
    setData(undefined); setError(""); refresh(value => value + 1);
  }
  const [task, history, content, live] = rows;
  const desktop = application === "codex-desktop";
  const selected = data?.selectedBotId;
  const chooseBot = data && !selected && data.bots.length > 0;
  const denied = !chooseBot && (error === "permission" || !!data && (!selected || !data.canRead));
  const checking = !data && !error;
  function authorization(allowed?: boolean): DetailKey {
    if (chooseBot) return "chooseBot";
    if (error === "permission" || data && (!selected || !allowed)) return "notAuthorized";
    return !data || attention ? "unknown" : "authorized";
  }
  const grant = authorization(data?.canRun);
  const dispatch = grant === "authorized" && data?.task === "failed" ? "executionFailed"
    : desktop || grant === "notAuthorized" || attention ? grant : data?.task === "ready" ? "ready" : "pendingTask";
  const contentProblem = data?.content === "failed" ? "readFailed" : data?.content === "partial" ? "partialContent" : undefined;
  const contentKey = desktop ? authorization(data?.canRun && data.canRead)
    : denied ? "notAuthorized" : contentProblem ?? (data?.content === "empty" ? "emptyContent" : data?.content === "ready" ? "ready" : "onDemand");
  const managed = desktop && data?.canStopManaged ? data.managed : undefined;
  const sessions = denied || chooseBot ? [] : trackedSessions(data?.threads ?? [], managed);
  const running = sessions.filter(row => row.state === "running").length;
  const pending = sessions.filter(row => row.state === "approval" || row.state === "input").length;
  const stopping = sessions.some(row => row.state === "stopping");
  const idle = !!sessions.length && !data?.partial && !data?.issue && !data?.unresolved && sessions.length === data?.threads.length && !running && !pending && !stopping;
  const summary = [running && t("connectionDetail.running", { count: running }), pending && t("connectionDetail.waiting", { count: pending })].filter(Boolean).join(" · ") || (stopping ? label("stopping") : "");
  const issue = data?.issue || error;
  const quiet = desktop && !issue && !denied && !chooseBot && !summary && !idle;
  function trackingStatus() {
    if (denied || chooseBot) return label(denied ? "notAuthorized" : "chooseBot");
    if (summary) return summary;
    if (idle) return label("idle");
    if (!desktop) return label("unknown");
    if (issue) return label(issue === "timeout" ? "checkTimeout" : "checkFailed");
    return label(managed ? "noBackgroundTasks" : "noLiveData");
  }
  return <>
    <ConnectionCapability {...task} label={label(dispatch)} state={state(dispatch)} checking={desktop && checking}
      description={!desktop && data?.canRun && !data.canStopManaged ? label("runOnly") : task.description} />
    {denied || chooseBot ? <ConnectionCapability {...history} state="unknown" label={label(denied ? "notAuthorized" : "chooseBot")} /> :
      <History key={retry} application={application} selected={selected ?? botId} scope={data?.scope} appName={appName}
        row={desktop && data && !data.capabilities?.canBind ? { ...history, description: label("historyReadOnly") } : history}
        contentProblem={desktop ? contentProblem : undefined} reload={reload} />}
    <ConnectionCapability {...content} state={state(contentKey)} label={label(contentKey)} checking={desktop && checking} />
    <ConnectionCapability {...live} checking={checking} state={quiet || stopping && !pending && !running ? "neutral" : idle || running ? "ready" : "unknown"}
      description={desktop && data && !data.canStopManaged ? label("sessionsHint") : live.description} label={trackingStatus()}>
      {!checking && !denied && !chooseBot && <>
        {sessions.map(row => <div key={row.id} data-live-session={row.id} className="flex items-center justify-between gap-2 text-[13px]">
          <span className="truncate" title={row.cwd}>{row.title}</span>
          <span className="shrink-0 text-ink-secondary">{t(activity[row.state])}</span>
        </div>)}
        {!!managed?.length && <p className="text-[13px] text-ink-secondary">{label("managedScope")}</p>}
        {!!data?.unresolved && <p className="text-[13px] text-ink-secondary">{t("connectionDetail.unresolved", { count: data.unresolved })}</p>}
        {data?.partial && summary && !data.unresolved && !issue && <p className="text-[13px] text-ink-secondary">{t("codexOverview.partial")}</p>}
        {quiet && <p className="text-[13px] text-ink-secondary">{label("desktopScope")}</p>}
        {(!desktop && !summary && !idle || issue) && <p role="status" className="text-[13px]">
          {label(issue === "timeout" ? "liveTimeout" : issue === "changed" ? "changed" : "liveUnavailable")}
          <button type="button" className="ms-2 text-accent-text" onClick={reload}>{t("connectors.action.retry")}</button>
        </p>}
      </>}
    </ConnectionCapability>
  </>;
}

type View = "index" | "native";

function History({ application, appName, row, selected, scope, contentProblem, reload }: {
  application: string; appName: string; row: Row; selected?: string; scope?: string; contentProblem?: "readFailed" | "partialContent"; reload(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Page>();
  const [mode, setMode] = useState<View>("index");
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  const active = useRef<AbortController | null>(null);
  const cursors = useRef(new Set<string>());
  const retry = useRef<{ view: View; cursor?: string }>({ view: "index" });
  const changed = !!data && (scope && data.scope !== scope || selected && data.selectedBotId !== selected);
  useEffect(() => {
    if (changed) reload();
  }, [changed]);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const trigger = document.activeElement;
    node.showModal();
    node.querySelector("input")?.focus();
    return () => {
      active.current?.abort();
      active.current = null;
      node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);

  async function load(view: View, cursor?: string) {
    if (active.current || changed) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setFailure("");
    const botId = selected ?? data?.selectedBotId;
    const token = scope ?? data?.scope;
    try {
      const params = new URLSearchParams({ application, view });
      if (botId) params.set("botId", botId);
      if (token) params.set("scope", token);
      if (cursor) params.set("cursor", cursor);
      const page = await api<Page>(endpoint + "?" + params, { signal: controller.signal, timeoutMs: 35_000 });
      if (controller.signal.aborted) return;
      if (!page.scope || !page.bots?.some(item => item.id === page.selectedBotId) || !Array.isArray(page.threads)) throw new Error();
      if (botId && page.selectedBotId !== botId || token && page.scope !== token) return reload();
      if (!cursor) cursors.current.clear();
      else cursors.current.add(cursor);
      if (page.nextCursor && cursors.current.has(page.nextCursor)) throw new Error();
      const threads = new Map((cursor ? data?.threads : [])?.map(item => [item.id, item]));
      for (const item of page.threads) threads.set(item.id, item);
      setMode(view);
      setData({ ...page, threads: [...threads.values()] });
    } catch (err) {
      if (controller.signal.aborted) return;
      const code = problem(err);
      if (["permission", "changed", "offline"].includes(code)) return reload();
      retry.current = { view, cursor };
      setFailure(code);
    } finally {
      if (active.current === controller) { active.current = null; setLoading(false); }
    }
  }

  function show() {
    setData(undefined);
    setQuery("");
    setMode("index");
    setOpen(true);
    void load("index");
  }
  function close() {
    setOpen(false);
    setLoading(false);
  }

  const desktop = application === "codex-desktop";
  function historyStatus() {
    if (loading) return "reading";
    if (failure) return failure === "timeout" ? "readTimeout" : "readFailed";
    if (contentProblem) return contentProblem;
    if (data && !data.threads.length && !data.partial) return "emptyHistory";
    if (desktop) return "viewSessions";
    return !data ? "notRead" : data.threads.length ? "ready" : "unknown";
  }
  const key = historyStatus();
  const neutral = desktop && (key === "viewSessions" || key === "reading" || key === "emptyHistory");
  if (changed) return null;
  const visible = filterLocalAiSessions(data?.threads ?? [], "all", query);
  return <>
    <ConnectionCapability {...row} label={label(key)} state={neutral ? "neutral" : state(key)} onOpenDialog={show} />
    {open && createPortal(<dialog ref={dialog} data-codex-history="" data-native-view-overlay="" aria-label={row.name}
      className="m-auto h-[min(560px,calc(100dvh-24px))] w-[min(620px,calc(100vw-24px))] max-w-none overflow-hidden rounded-2xl border border-hairline bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/40"
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={event => {
        if (event.key === "Tab") event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
      }}
      onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) close(); }}>
      <div className="flex h-full flex-col">
        <header className="shrink-0 space-y-4 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <div className="flex items-center gap-3">
            <h3 className="text-lg font-semibold">{row.name}</h3>
            <span className="min-w-0 flex-1 truncate text-[13px] text-ink-secondary">{appName}</span>
            <button type="button" className="grid size-8 shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-control"
              aria-label={t("common.close")} onClick={close}><X size={18} /></button>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-control px-3 text-ink-secondary focus-within:ring-1 focus-within:ring-accent">
              <Search size={16} className="shrink-0" aria-hidden="true" />
              <input data-session-search="" value={query} onChange={event => setQuery(event.currentTarget.value)}
                className="min-w-0 flex-1 bg-transparent text-sm text-ink focus:outline-none"
                placeholder={t("localAi.sessions.searchPlaceholder")} aria-label={t("localAi.sessions.searchPlaceholder")} />
              {query && <button type="button" aria-label={t("hub.clear")} onClick={() => setQuery("")}><X size={15} /></button>}
            </div>
            <button type="button" aria-label={t("localAi.quota.refresh")} disabled={loading} onClick={() => void load(mode)}
              className="grid size-9 shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-control">
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6" aria-busy={loading}>
          <ul className="divide-y divide-hairline">
            {visible.map(session => <li key={session.id} data-native-session-row={session.id} className="space-y-1 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 truncate text-sm font-medium" title={session.title}>{session.title}</span>
                {session.updatedAt && <time className="text-xs text-ink-secondary" dateTime={session.updatedAt}>
                  {new Date(session.updatedAt).toLocaleString(intlLocale(), { dateStyle: "short", timeStyle: "short" })}
                </time>}
              </div>
              <div className="flex gap-3 text-[13px] text-ink-secondary">
                <span className="min-w-0 flex-1 truncate" title={session.cwd}>{session.cwd}</span>
                {session.model && <span className="max-w-1/2 truncate" title={session.model}>{session.model}</span>}
              </div>
            </li>)}
          </ul>
          {loading ? <p role="status" className="py-5 text-center text-sm text-ink-secondary">{label("reading")}</p>
            : failure ? <p role="alert" className="py-5 text-center text-sm">
              {label(failure === "timeout" ? "timeoutHint" : "historyFailure")}
              <button type="button" className="ms-2 text-accent-text" onClick={() => void load(retry.current.view, retry.current.cursor)}>{t("connectors.action.retry")}</button>
            </p>
            : !visible.length && <p role="status" className="py-5 text-center text-sm text-ink-secondary">
              {data?.threads.length ? t("localAi.sessions.emptyFiltered") : label(data?.partial ? "noMatches" : "emptyHistory")}
            </p>}
          {!loading && !failure && data?.nextCursor && <div className="flex justify-center py-3">
            <button type="button" data-history-more="" className="cd-action" onClick={() => void load(mode, data.nextCursor)}>{label("more")}</button>
          </div>}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-3 text-xs text-ink-secondary sm:px-6">
          {label(mode === "index" ? "previewHint" : "loadedHint")}
          {mode === "index" && <button type="button" data-verify-history="" className="text-[13px] text-accent-text disabled:opacity-50"
            disabled={loading} onClick={() => void load("native")}>{label("verifyHistory")}</button>}
        </footer>
      </div>
    </dialog>, document.body)}
  </>;
}
