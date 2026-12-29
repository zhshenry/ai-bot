import { useEffect, useRef, useState } from "react";
import type {
  LocalAiAuthorizedBot, LocalAiNativeSession, LocalAiSessionCapabilities, LocalAiSessionDeskActions,
} from "../../shared/local-ai-apps";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { AppDetailSection } from "./AppDetailSection";
import { ConfirmDialog } from "./ConfirmDialog";
import { LocalAiSessionsDesk } from "./LocalAiSessionsDesk";
import { Select } from "./Select";

type Sessions = {
  profile?: { legacy: boolean; token: string };
  unavailable?: boolean;
  nextCursor?: string | null;
  threads: LocalAiNativeSession[];
  selectedBotId: string;
  bots: (LocalAiAuthorizedBot & { canBind: boolean })[];
  capabilities: LocalAiSessionCapabilities;
};
type Action = "bind" | "unbind" | "rename" | "fork" | "compact" | "stop" | "open";
const endpoint = "/api/local-ai/sessions";

export function LocalAiConnectedSessions({ appName, sources, onContinue }: {
  appName: string;
  sources: readonly { id: string; name: string }[];
  onContinue(botId: string): void;
}) {
  const [choice, setChoice] = useState("");
  const application = (sources.find(source => source.id === choice) ?? sources[0])?.id;
  if (!application) return null;
  return <AppDetailSection kind="sessions" page={sources.length > 1}>
    {sources.length > 1 && <Select popup="menu" value={application} aria-label={t("nativeCli.source")}
      onChange={event => setChoice(event.currentTarget.value)}>
      {sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
    </Select>}
    <SourceSessions key={application} application={application} appName={appName} onContinue={onContinue} />
  </AppDetailSection>;
}

function SourceSessions({ application, appName, onContinue }: {
  application: string; appName: string; onContinue(botId: string): void;
}) {
  const [data, setData] = useState<Sessions>();
  const [pages, setPages] = useState<string[]>([]);
  const [switching, setSwitching] = useState(false);
  const [notice, setNotice] = useState<"loadError" | "actionError" | "focused" | "stopRequested" | "compacted" | "compactSkipped" | "compactStarted">();
  const selection = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const current = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  async function request(botId = selection.current, operation?: { action: Action; threadId: string; title?: string; stopToken?: string }
    | { action: "profile"; legacy: boolean; token: string }, cursors: string[] = []) {
    if (current.current) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, timeoutMs: 35_000 };
    current.current = controller;
    selection.current = botId;
    if (list.current?.contains(document.activeElement)) {
      list.current.closest<HTMLElement>("[data-local-session-dialog]")?.focus({ preventScroll: true });
    }
    setLoading(true);
    setNotice(undefined);
    try {
      if (operation) {
        const result = await api<{ ok: boolean; focused?: boolean; status?: string }>(endpoint, { ...options, method: "POST",
          body: JSON.stringify({ application, botId, ...operation, confirmed: true }) });
        if (controller.signal.aborted) return;
        if (!result.ok || (operation.action === "open" && !result.focused)) throw new Error("Session action failed");
        if (operation.action === "open") return setNotice("focused");
        if (result.status === "stop-requested") setNotice("stopRequested");
        if (operation.action === "compact") {
          if (result.status === "compacted") setNotice("compacted");
          else if (result.status === "skipped") setNotice("compactSkipped");
          else if (result.status === "started") setNotice("compactStarted");
        }
      }
      const query = new URLSearchParams({ application });
      if (application !== "codex" && application !== "codex-desktop") query.set("view", "page");
      if (botId) query.set("botId", botId);
      const cursor = cursors.at(-1);
      if (cursor) query.set("cursor", cursor);
      const updated = await api<Sessions>(endpoint + "?" + query, options);
      if (controller.signal.aborted) return;
      if ((botId && updated.selectedBotId !== botId) || !updated.bots?.some(bot => bot.id === updated.selectedBotId) || !Array.isArray(updated.threads)) {
        throw new Error("Missing authorized Bot");
      }
      selection.current = updated.selectedBotId;
      setPages(cursors);
      setData({ ...updated, threads: updated.threads.map(thread => ({ ...thread, canStop: !!thread.canStop && !!thread.stopToken })) });
    } catch {
      if (!controller.signal.aborted) {
        setData(undefined);
        setNotice(operation ? "actionError" : "loadError");
      }
    } finally {
      if (current.current === controller) {
        current.current = null;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void request(); });
    return () => { cancelled = true; current.current?.abort(); current.current = null; };
  }, [application]);
  const run = (action: Action, session: LocalAiNativeSession, title?: string, botId = data?.selectedBotId) =>
    request(botId, { action, threadId: session.id, title });
  const actions: LocalAiSessionDeskActions = {
    onRefresh: () => request(data?.selectedBotId),
    onBind: (session, botId) => run("bind", session, undefined, botId),
    onUnbind: session => run("unbind", session),
    onRename: (session, title) => run("rename", session, title),
    onFork: session => run("fork", session),
    onCompact: session => run("compact", session),
    onStop: session => request(data?.selectedBotId, { action: "stop", threadId: session.id, stopToken: session.stopToken }),
    onOpenNative: session => run("open", session),
    onContinue: session => {
      if (session.boundBotId && session.boundBotId === data?.selectedBotId) onContinue(session.boundBotId);
    },
  };
  const next = data?.nextCursor && !pages.includes(data.nextCursor) ? data.nextCursor : undefined;
  const switchLabel = t(data?.profile?.legacy ? "localAi.sessions.currentProfile" : "localAi.sessions.previousProfile");
  return <>
    {notice && <p role={data ? "status" : "alert"} className="text-[13px]">
      {t(`localAi.sessions.${notice}`)}
      {!data && <button type="button" className="ms-2 text-accent-text" onClick={() => void request()}>{t("connectors.action.retry")}</button>}
    </p>}
    {!data && loading && <p role="status">{t("common.checking")}</p>}
    {data && <>
      {data.bots.length > 1 && <Select popup="menu" disabled={loading} value={data.selectedBotId}
        aria-label={t("localAi.newSession.botLabel")} onChange={event => void request(event.currentTarget.value)}>
        {data.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
      </Select>}
      {data.profile && <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span>{t(data.profile.legacy ? "localAi.sessions.usingPrevious" : "localAi.sessions.foundPrevious")}</span>
        <button type="button" data-profile-switch className="text-accent-text" disabled={loading} onClick={() => setSwitching(true)}>{switchLabel}</button>
        <ConfirmDialog open={switching} layer="z-[70]" tone="neutral" title={switchLabel} confirmLabel={switchLabel}
          body={t("localAi.sessions.profileScope", { bot: data.bots.find(bot => bot.id === data.selectedBotId)!.name, app: appName })}
          onCancel={() => setSwitching(false)} onConfirm={() => {
            setSwitching(false);
            if (data.profile) void request(data.selectedBotId, { action: "profile", legacy: !data.profile.legacy, token: data.profile.token });
          }} />
      </div>}
      {data.unavailable ? <p role="status">{t("localAi.sessions.loadError")}
        <button type="button" disabled={loading} className="ms-2 text-accent-text" onClick={() => void request()}>{t("connectors.action.retry")}</button>
      </p> : <div ref={list} inert={loading} aria-busy={loading}>
        {(next || pages.length > 0) && <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="me-auto text-xs text-ink-secondary">{t("connectionDetail.loadedHint")}</span>
          <button className="ui-button ui-button-xs" type="button" data-session-page="previous" disabled={loading || !pages.length}
            onClick={() => void request(data.selectedBotId, undefined, pages.slice(0, -1))}>{t("intelligentUi.previous")}</button>
          <button className="ui-button ui-button-xs" type="button" data-session-page="next" disabled={loading || !next}
            onClick={() => next && void request(data.selectedBotId, undefined, [...pages, next])}>{t("intelligentUi.next")}</button>
        </div>}
        <LocalAiSessionsDesk key={JSON.stringify([data.selectedBotId, pages.length])} appName={appName} sessions={data.threads}
          capabilities={data.capabilities} bots={data.bots.filter(bot => bot.canBind)} loading={loading} actions={actions} />
      </div>}
    </>}
  </>;
}
