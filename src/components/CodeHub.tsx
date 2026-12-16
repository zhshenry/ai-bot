import { useEffect, useRef, useState } from "react";
import { GitPullRequest, X } from "lucide-react";
import { CODEHUB_SITES, type CodeHubReport, type CodeHubStatus } from "../../shared/codehub";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, ApiError } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { CompanyCliControls } from "./CompanyCliControls";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { BotSwitch } from "./bot-panel/rows";
import { Select } from "./Select";

const endpoint = "/api/codehub";
const button = "ui-button ui-button-sm shrink-0 rounded-full";
const field = "min-w-0 w-full rounded-lg border border-hairline bg-inset px-3 py-2 text-[13px] text-ink";
const problem = (key: string) => t(("codehub.error." + key) as LocaleKey);
const failure = (error: unknown) => error instanceof ApiError && typeof error.body?.error === "string" && /^[a-z]+$/.test(error.body.error) ? error.body.error : "unavailable";

export function CodeHubCard({ refreshKey, onConnection, onOpen }: { refreshKey: number; onConnection(value: boolean): void; onOpen?(): void }) {
  const bots = useStoreSelector(state => state.bots);
  const [state, setState] = useState<CodeHubStatus>();
  const [site, setSite] = useState<string>(CODEHUB_SITES[0]);
  const [path, setPath] = useState(""), [link, setLink] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<CodeHubStatus>(endpoint, { signal: controller.signal }).then(status => {
      if (controller.signal.aborted) return;
      setState(status); setSite(status.site); onConnection(status.connected);
    }).catch(() => { if (!controller.signal.aborted) setError("unavailable"); });
    return () => { controller.abort(); pending.current?.abort(); };
  }, [refreshKey, onConnection]);
  async function change(action: string, extra = {}) {
    if (pending.current || !state) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError("");
    try {
      const next = await api<CodeHubStatus>(endpoint, { method: "POST", signal: controller.signal, timeoutMs: ["install", "upgrade"].includes(action) ? 305000 : 155000, body: JSON.stringify({ revision: state.revision, action, ...extra }) });
      setState(next); onConnection(next.connected);
      if (action === "add" || action === "disconnect") setLink("");
      if (action === "disconnect" || next.cliInstall?.phase === "done" && ["install", "upgrade"].includes(action)) setPath("");
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(failure(cause));
        const status = await api<CodeHubStatus>(endpoint, { signal: controller.signal }).catch(() => undefined);
        if (status) { setState(status); onConnection(status.connected); }
      }
    } finally { pending.current = null; setBusy(false); }
  }
  const icon = <div className={`grid shrink-0 place-items-center rounded-xl bg-control text-ink-secondary ${onOpen ? "size-10" : "size-14"}`}><GitPullRequest size={onOpen ? 21 : 28} /></div>;
  if (onOpen) return <AppCatalogRow id="codehub" name="CodeHub" icon={icon} connected={!!state?.connected} onOpen={onOpen} />;
  const issue = error || state?.problem;
  return <div data-app-tile="codehub" className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="flex-1 text-xl font-semibold">CodeHub</h3>
      <button type="button" data-app-action disabled={busy || !state?.supported} className={button} onClick={() => void (state?.configured ? change("disconnect") : change("connect", { site, executable: path }))}>{t(state?.configured ? "connectors.disconnect" : "connectors.action.connect")}</button>
    </div>
    <AppDetailSection kind="capabilities"><p>{t("codehub.about")}</p></AppDetailSection>
    <AppDetailSection kind="status">
      {state && !state.supported ? <p>{t("nativeOffice.windowsOnly")}</p> : state?.configured ? <>
        <p className="break-all">{state.connected && <span className="text-success">{t("apps.connected")} · </span>}{state.account} · {state.site}</p>
        {!state.cliInstall && <details><summary className="cursor-pointer">CodeHub CLI · {state.version}</summary><p className="break-all">{state.executable}</p></details>}
        <button type="button" className={button} disabled={busy} onClick={() => void change("check")}>{t("codehub.check")}</button>
      </> : <>
        <Select aria-label={t("codehub.site")} className="w-full" value={site} onChange={e => setSite(e.target.value)} disabled={busy}>{CODEHUB_SITES.map(host => <option key={host}>{host}</option>)}</Select>
        <p>{t("codehub.login")}</p>
        <details><summary className="cursor-pointer">{t("codehub.component")}</summary>
          <input className={field + " my-2"} aria-label={t("codehub.path")} placeholder={t("codehub.path")} value={path} disabled={busy} onChange={e => setPath(e.target.value)} />
        </details>
      </>}
      {state?.supported && state.cliInstall && <CompanyCliControls name="CodeHub CLI" path={state.executable} version={state.version} managed={state.managed}
        state={state.cliInstall} busy={busy} action={(action, expected) => void change(action, { executable: path.trim(), expected })}>
        {!state.configured && window.ogb?.pickCodeHubCli && <button type="button" className={button} disabled={busy} onClick={async () => {
          try {
            const selected = await window.ogb?.pickCodeHubCli?.();
            if (selected) { setPath(selected); void change("scan", { executable: selected }); }
          } catch { setError("component"); }
        }}>{t("welinkCli.choose")}</button>}
      </CompanyCliControls>}
      {busy && <p role="status">{t("common.checking")} <button type="button" className={button} onClick={() => pending.current?.abort()}>{t("common.cancel")}</button></p>}
      {issue && <p className="text-ink" role="status">{problem(issue)}</p>}
    </AppDetailSection>
    {state?.connected && <div className="space-y-3 text-[13px]">
      <h4 className="text-sm font-semibold">{t("codehub.repos")}</h4>
      {state.projects.map(name => <div key={name} className="flex items-center gap-2"><span className="flex-1 break-all">{name}</span><button type="button" className={button} disabled={busy} onClick={() => void change("remove", { text: name })}>{t("codehub.remove")}</button></div>)}
      <div className="flex gap-2"><input className={field} value={link} onChange={e => setLink(e.target.value)} aria-label={t("codehub.link")} placeholder={t("codehub.link")} /><button type="button" className={button} disabled={busy || !link.trim()} onClick={() => void change("add", { text: link })}>{t("codehub.add")}</button></div>
      <h4 className="text-sm font-semibold">{t("apps.whichBots", { app: "CodeHub" })}</h4>
      <p className="text-ink-secondary">{t("codehub.scope")}</p>
      {bots.filter(bot => !bot.hidden).map(bot => {
        const choice = state.choices.find(c => c.bot === bot.id), grant = state.grants.find(c => c.bot === bot.id);
        const enabled = !!grant && grant.key === choice?.key;
        return <div key={bot.id} className="flex items-center gap-3"><div className="min-w-0 flex-1 break-all">{bot.name}<p className="text-xs text-ink-secondary">{choice ? choice.model + " · " + choice.origin : t("codehub.noModel")}</p></div>
          <BotSwitch color={bot.color} checked={enabled} aria-label={bot.name} disabled={busy || !choice} onClick={() => void change("grant", { bot: bot.id, key: enabled ? undefined : choice?.key })} />
        </div>;
      })}
    </div>}
    <AppDetailSection kind="tips"><p>{t("codehub.tips")}</p></AppDetailSection>
  </div>;
}

export function useCodeHubReview(thread: string, bot: string | undefined, model: string | undefined) {
  const [report, setReport] = useState<(CodeHubReport & { revision: string })>();
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    setReport(undefined); setError(""); setBusy(false);
    return () => { pending.current?.abort(); pending.current = null; };
  }, [thread, bot, model]);
  const read = async (text: string, previous?: typeof report) => {
    if (!bot || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const options = { signal: controller.signal, timeoutMs: 155000 };
    setBusy(true); setReport(undefined); setError("");
    try {
      const { revision } = previous ?? await api<CodeHubStatus>(endpoint, options);
      const result = await api<CodeHubReport>(endpoint, { ...options, method: "POST", body: JSON.stringify({ action: "read", text, bot, thread, revision,
        previous: previous && { version: previous.version, text: previous.text.slice(0, 8000) } }) });
      if (!controller.signal.aborted) { setReport({ ...result, revision }); return true; }
    } catch (cause) { if (!controller.signal.aborted) setError(failure(cause)); }
    finally { if (pending.current === controller) { pending.current = null; setBusy(false); } }
  };
  const panel = (busy || error || report) && <div className="mb-2 max-h-[40vh] space-y-2 overflow-auto rounded-2xl border border-hairline bg-raised p-4 text-[13px] leading-5" role="status">
    <div className="flex items-center justify-between"><strong>CodeHub · {t(busy ? "common.checking" : "codehub.private")}</strong>
      <button type="button" aria-label={t("common.close")} onClick={() => { pending.current?.abort(); setReport(undefined); setError(""); }}><X size={16}/></button></div>
    {error && <p>{problem(error)}</p>}
    {report && <>
      <p className="break-all text-ink-secondary"><a className="underline" href={report.source} target="_blank" rel="noreferrer">{report.source}</a> {report.version}</p>
      {report.notes !== undefined && <p>{t("codehub.coverage", { files: report.files ?? "—", notes: report.notes })}</p>}
      {report.partial && <p className="text-warning">{t("codehub.partial")}</p>}
      {report.changed && <p className="text-warning">{t("codehub.changed")}</p>}
      <p className="whitespace-pre-wrap break-words">{report.text}</p>
      {report.version && <button type="button" className={button} onClick={() => void read(report.source, report)}>{t("codehub.repeat")}</button>}
    </>}
  </div>;
  return { panel, read, busy };
}
