import { useEffect, useRef, useState } from "react";
import type {
  LocalAiAuthorizedBot, LocalAiNativeSession, LocalAiSessionCapabilities, LocalAiSessionDeskActions,
} from "../../shared/local-ai-apps";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { AppDetailSection } from "./AppDetailSection";
import { LocalAiSessionsDesk } from "./LocalAiSessionsDesk";
import { Select } from "./Select";

type Sessions = {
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
  return <AppDetailSection kind="sessions">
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
  const [notice, setNotice] = useState<"loadError" | "actionError" | "focused" | "stopRequested" | "compacted" | "compactSkipped" | "compactStarted">();
  const selection = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const current = useRef<AbortController | null>(null);
  async function request(botId = selection.current, operation?: { action: Action; threadId: string; title?: string; stopToken?: string }) {
    if (current.current) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, timeoutMs: 35_000 };
    current.current = controller;
    selection.current = botId;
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
      if (botId) query.set("botId", botId);
      const updated = await api<Sessions>(endpoint + "?" + query, options);
      if (controller.signal.aborted) return;
      if ((botId && updated.selectedBotId !== botId) || !updated.bots?.some(bot => bot.id === updated.selectedBotId) || !Array.isArray(updated.threads)) {
        throw new Error("Missing authorized Bot");
      }
      selection.current = updated.selectedBotId;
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
    void request();
    return () => { current.current?.abort(); current.current = null; };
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
      <div inert={loading} aria-busy={loading}>
        <LocalAiSessionsDesk key={data.selectedBotId} appName={appName} sessions={data.threads}
          capabilities={data.capabilities} bots={data.bots.filter(bot => bot.canBind)} loading={loading} actions={actions} />
      </div>
    </>}
  </>;
}
