import { ServiceConnectionDetail } from "./ServiceConnectionDetail";
import { ConnectionBlock, ConnectionList, ConnectionRow, ConnectionTips, ConnectionValue, HeroAction, RowAction } from "./DesktopConnections";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CircleCheck, GitPullRequest, Globe, KeyRound, Plus, RefreshCw, Server, Terminal, Wifi, X } from "lucide-react";
import { CODEHUB_SITES, CODEHUB_USERNAME, codeHubAddress, codeHubNeedsLogin, type CodeHubSiteStatus, type CodeHubReport, type CodeHubStatus } from "../../shared/codehub";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, ApiError } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { CompanyCliRows } from "./CompanyCliControls";
import { useConnectorPackage } from "./ConnectorPackage";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { BotSwitch } from "./bot-panel/rows";
import { Select } from "./Select";

const endpoint = "/api/codehub";
const button = "ui-button ui-button-sm shrink-0 rounded-full";
const field = "min-w-0 w-full rounded-lg border border-hairline bg-inset px-3 py-2 text-[13px] text-ink";
const row = "flex w-full min-w-0 items-center gap-3 border-b border-hairline py-4 text-start last:border-b-0";
const tile = "grid size-10 shrink-0 place-items-center rounded-xl bg-control/60 text-ink-secondary";
const title = "text-base font-semibold text-ink";
const muted = "text-[13px] leading-5 text-ink-secondary";

const errorCodes = new Set(["login", "login_expired", "mfa_required", "auth_failed", "login_failed", "login_busy", "login_cancelled",
  "component", "link", "stale", "version", "missing", "format", "account", "grant", "check", "model", "denied", "unavailable", "request_failed"]);
const safeCode = (key: unknown) => typeof key === "string" && errorCodes.has(key) ? key : "request_failed";
const problem = (key: string) => t(("codehub.error." + safeCode(key)) as LocaleKey);
const failure = (error: unknown) => error instanceof ApiError ? safeCode(error.body?.error) : "request_failed";

function LoginForm({ site, busy, submit }: { site: CodeHubSiteStatus; busy: boolean; submit(username: string): void }) {
  const [name, setName] = useState(site.account ?? "");
  const username = name.trim();
  const valid = CODEHUB_USERNAME.test(username);
  return <form data-codehub-login className="space-y-2" onSubmit={event => {
    event.preventDefault();
    if (valid && !busy) submit(username);
  }}>
    <div className="flex items-center gap-2">
      <input className={field} aria-label={t("codehub.username")} placeholder={t("codehub.username")} autoComplete="off"
        maxLength={128} disabled={busy} value={name} onChange={e => setName(e.target.value)} />
      <button type="submit" className="ui-button ui-button-primary shrink-0 rounded-full" disabled={busy || !valid}>
        {t(site.problem === "mfa_required" ? "codehub.verifyMfa" : site.account ? "codehub.signInAgain" : "codehub.signIn")}
      </button>
    </div>
    <p className={muted}>{t(username && !valid ? "codehub.invalidUser" : "codehub.authHint")}</p>
  </form>;
}

function Diagnostics({ site, version, issue }: { site: string; version?: string; issue: string }) {
  const text = [site, "CodeHub CLI " + (version ?? "—"), safeCode(issue), problem(issue)].join("\n");
  const { state, copy } = useCopyFeedback(text);
  return <details className={muted}>
    <summary className="cursor-pointer">{t("codehub.diagnosis")}</summary>
    <p className="my-2 whitespace-pre-line break-all">{text}</p>
    <button className={button} onClick={copy}>{t(state === "failed" ? "common.copyFailed" : state === "copied" ? "codehub.copied" : "codehub.copyDiagnosis")}</button>
  </details>;
}

function AddSite({ state, busy, save, back }: { state: CodeHubStatus; busy: boolean; save(site: string): void; back(): void }) {
  const [address, setAddress] = useState("");
  const parsed = codeHubAddress(address);
  const duplicate = state.sites.some(s => s.site === parsed?.site);
  const options = CODEHUB_SITES.filter(host => !state.sites.some(s => s.site === host));
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (parsed && !duplicate && !busy) save(parsed.site); }}>
    <div><h4 className={title}>{t("codehub.addSite")}</h4><p className={muted}>{t("codehub.addHint")}</p></div>
    <input autoFocus aria-label={t("codehub.address")} placeholder={t("codehub.address")} className={field}
      value={address} onChange={e => setAddress(e.target.value)} disabled={busy} />
    {address.trim() && <div role="status" className="flex items-center gap-3 break-all">
      {parsed ? <><span className={tile}><Globe size={19} /></span><div><strong>{parsed.site}</strong>
        <p className={muted}>{duplicate ? t("codehub.duplicate") : parsed.name}{!duplicate && (parsed.mr ? " · MR !" + parsed.mr : parsed.issue ? " · Issue #" + parsed.issue : "")}</p>
      </div></> : <p className="text-danger">{t("codehub.invalid")}</p>}
    </div>}
    {options.length > 0 && <Select popup="menu" aria-label={t("codehub.site")} className="w-full" value={options.find(host => host === address) ?? ""} onChange={e => setAddress(e.target.value)} disabled={busy}>
      <option value="">{t("codehub.quick")}</option>{options.map(host => <option key={host}>{host}</option>)}
    </Select>}
    <div className="flex justify-end gap-2">
      <button type="button" className={button} disabled={busy} onClick={back}>{t("common.cancel")}</button>
      <button type="submit" className={button + " ui-button-primary"} disabled={busy || !parsed || duplicate}>{t("codehub.saveSite")}</button>
    </div>
  </form>;
}

export function CodeHubCard({ refreshKey, onConnection, onOpen }: { refreshKey: number; onConnection(value: boolean): void; onOpen?(): void }) {
  const connector = useConnectorPackage();
  const bots = useStoreSelector(state => state.bots);
  const [state, setState] = useState<CodeHubStatus>();
  const [page, setPage] = useState("");
  const [savedSite, setSavedSite] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [path, setPath] = useState(""), [link, setLink] = useState("");
  const [operation, setOperation] = useState(""), [error, setError] = useState(""), [manual, setManual] = useState(false);
  const busy = !!operation, waiting = operation === "login";
  const pending = useRef<AbortController | null>(null);
  const list = !!onOpen;
  useEffect(() => {
    const controller = new AbortController();
    api<CodeHubStatus>(list ? endpoint : endpoint + "?discover=1", { signal: controller.signal }).then(status => {
      if (controller.signal.aborted) return;
      setState(status); onConnection(status.connected);
    }).catch(cause => { if (!controller.signal.aborted) setError(failure(cause)); });
    return () => { controller.abort(); pending.current?.abort(); };
  }, [refreshKey, onConnection, list]);
  const show = (next = "") => { setPage(next); setSavedSite(""); setConfirm(false); setLink(""); setError(""); };
  const icon = <div className={tile + (onOpen ? "" : " sm:size-14")}><GitPullRequest size={onOpen ? 21 : 26} /></div>;
  if (onOpen) return <AppCatalogRow attention={state?.sites?.some(site => !!site.problem && site.problem !== "check")} id="codehub" name="CodeHub" icon={icon} connected={!!state?.connected} onOpen={onOpen} />;
  const sites = state?.sites ?? [];
  const current = sites.find(s => s.site === page);
  async function change(action: string, extra = {}) {
    if (pending.current || !state) return;
    const controller = new AbortController();
    pending.current = controller;
    setOperation(action); setError("");
    try {
      const next = action === "discover"
        ? await api<CodeHubStatus>(endpoint + "?discover=1", { signal: controller.signal })
        : await api<CodeHubStatus>(endpoint, { method: "POST", signal: controller.signal, timeoutMs: ["install", "upgrade", "login"].includes(action) ? 305000 : 155000, body: JSON.stringify({ revision: state.revision, action, site: current?.site, ...extra }) });
      if (controller.signal.aborted) return;
      setState({ ...next, discovered: next.discovered ?? state.discovered }); onConnection(next.connected);
      if (action === "save" || action === "disconnect") show();
      if (action === "save") setSavedSite(next.sites.at(-1)!.site);
      if (action === "add") setLink("");
      if (action === "disconnect" || next.cliInstall?.phase === "done" && ["install", "upgrade"].includes(action)) setPath("");
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(failure(cause));
        const status = await api<CodeHubStatus>(endpoint, { signal: controller.signal }).catch(() => undefined);
        if (status) { setState({ ...status, discovered: state.discovered }); onConnection(status.connected); }
      }
    } finally { pending.current = null; setOperation(""); }
  }
  const discovered = state?.discovered?.filter(item => !sites.some(s => s.site === item.site));
  const count = sites.filter(s => s.connected).length;
  const authSite = current ? (codeHubNeedsLogin(current.problem) ? current : undefined) : sites.find(s => codeHubNeedsLogin(s.problem));
  const offline = !count && sites.some(s => s.problem === "unavailable") && sites.every(s => !s.problem || s.problem === "unavailable");
  const partial = sites.some(s => s.problem && s.problem !== "check");
  const issue = error || current?.problem;
  const notice = authSite ? t(authSite.problem === "mfa_required" ? "codehub.mfa" : "codehub.authTitle") : offline ? t("codehub.offlineTitle") : partial ? t("codehub.some") : count ? t("codehub.ready", { count }) : state?.configured ? t("codehub.checkTitle") : t("codehub.first");
  const hint = authSite ? (current ? problem(authSite.problem!) : authSite.site) : offline ? t("codehub.retryHint") : partial || count ? t("codehub.someHint") : state?.configured ? t("codehub.checkHint") : t("codehub.firstHint");
  const connectSite = current && !current.account;
  const cliBusy = !!state?.cliInstall && ["downloading", "checking", "verifying"].includes(state.cliInstall.phase);
  const cliIssue = state?.cliInstall?.phase === "error" || issue === "component";
  const cliVersion = state?.cliInstall?.current ?? state?.version;
  const file = (path?: string) => path?.split(/[\\/]/).at(-1);
  const siteState = (item: CodeHubSiteStatus) => t(item.connected ? "apps.connected" : item.problem === "mfa_required" ? "codehub.mfa"
    : codeHubNeedsLogin(item.problem) ? "codehub.signInAgain" : item.problem === "unavailable" ? "codehub.offline" : item.problem ? "codehub.needsCheck" : "codehub.pending");
  const hero = <HeroAction quiet={!connectSite} connect={!!connectSite || undefined} disabled={busy || !state?.supported || !!connectSite && connector.checking}
    onClick={() => { if (connectSite) connector.connect(() => void change("connect", { executable: path }), state?.configured); else show("add"); }}>
    {connectSite ? t("connectors.action.connect") : <><Plus size={16} aria-hidden="true" />{t("codehub.addSite")}</>}
  </HeroAction>;
  const cliSub = state ? [file(state.executable), state.cliInstall?.current ?? state.version ? `v${state.cliInstall?.current ?? state.version}` : undefined,
    state.managed ? t("companyCli.managed") : state.executable ? t("companyCli.external") : undefined].filter(Boolean).join(" · ") : "";
  const top = state && <ConnectionList>
    <ConnectionBlock kind="codehub-cli" icon={Terminal} title="CodeHub CLI" connector expanded={cliIssue || cliBusy || undefined}
      sub={cliSub || undefined}
      tone={cliIssue ? "attention" : cliBusy ? "progress" : state.executable ? "neutral" : "attention"}
      label={t(cliIssue ? "desktopDetail.attention" : cliBusy ? "common.checking" : !state.executable ? "companyCli.missing" : "package.installed")}>
      <ConnectionValue label={t("nativeCli.signIn")}>{t(state.configured ? "codehub.signedIn" : "codehub.login")}</ConnectionValue>
      <ConnectionValue label={t("nativeCli.path")} mono={!!state.executable} sub={!state.executable ? t("codehub.error.component") : undefined}
        actions={<>
          {window.ogb?.pickCodeHubCli && <RowAction disabled={busy} onClick={async () => {
            try {
              const selected = await window.ogb?.pickCodeHubCli?.();
              if (selected) { setPath(selected); void change("scan", { executable: selected }); }
            } catch { setError("component"); }
          }}>{t("welinkCli.choose")}</RowAction>}
          {!state.executable && <RowAction aria-expanded={manual} onClick={() => setManual(!manual)}>{t("companyCli.manualPath")}</RowAction>}
        </>}>
        {state.executable ?? t("nativeCli.unset")}
      </ConnectionValue>
      {manual && !state.executable && <div className="connection-value-body">
        <input className={field} aria-label={t("codehub.path")} placeholder={t("codehub.path")} value={path} disabled={busy} onChange={e => setPath(e.target.value)} />
      </div>}
      {state.cliInstall ? <CompanyCliRows path={state.executable} version={state.version} managed={state.managed} state={state.cliInstall} busy={busy}
        action={(action, expected) => void change(action, { executable: path.trim(), expected })} />
        : state.executable && <ConnectionValue label={t("desktopDetail.version")}
          actions={<RowAction disabled={busy} onClick={() => void change(current?.account ? "check" : "checkAll")}>{t("companyCli.check")}</RowAction>}>
          {t("companyCli.current", { version: cliVersion ?? "—" })}
        </ConnectionValue>}
    </ConnectionBlock>
    <ConnectionBlock kind="codehub-sites" icon={Globe} title={t("codehub.saved")}
      sub={sites.length ? t("codehub.sitesSummary", { total: sites.length, connected: count }) : t("codehub.noSites")}>
      {!sites.length && <p className="connection-value-body">{t("codehub.none")}</p>}
      {sites.map(item => <ConnectionRow key={item.site} title={item.site}
        caption={[item.account, t("codehub.counts", { repos: item.projects.length, bots: item.grants.filter(g => state.choices.some(c => c.key === g.key)).length })].filter(Boolean).join(" · ")}
        tone={item.connected ? "ready" : item.problem && item.problem !== "check" ? "attention" : "neutral"} label={siteState(item)}>
        <p className="connection-lead">{item.account ? item.connected ? t("apps.connected") : t("codehub.last", { account: item.account }) : t("codehub.pending")}</p>
        <div className="connection-acts">
          <RowAction disabled={busy} onClick={() => show(item.site)}>{t("codehub.manage")}</RowAction>
          <RowAction disabled={busy} onClick={() => { show(item.site); setConfirm(true); }}>{t("codehub.removeSite")}</RowAction>
        </div>
      </ConnectionRow>)}
      <ConnectionRow title={t("codehub.found")} tone="neutral" label={String(discovered?.length ?? 0)} expanded={!sites.length && !!discovered?.length || undefined}>
        {discovered?.length
          ? discovered.map(item => <div key={item.site} className="flex items-center gap-3">
            <span className={tile}><Globe size={20} /></span>
            <div className="min-w-0 flex-1 break-all"><strong>{item.site}</strong><p className={muted}>{item.source === "git" ? t("codehub.git") : "CodeHub CLI"}</p></div>
            <RowAction disabled={busy} onClick={() => void change("save", { site: item.site })}>{t("codehub.saveSite")}</RowAction>
          </div>)
          : <p>{t("codehub.noNew")}</p>}
        <div className="connection-acts">
          <RowAction disabled={busy} onClick={() => void change("discover")}><RefreshCw size={13} aria-hidden="true" />{t("companyCli.scan")}</RowAction>
        </div>
      </ConnectionRow>
    </ConnectionBlock>
  </ConnectionList>;
  return <div data-app-tile="codehub" className="flex min-w-0 flex-col gap-5 text-sm text-ink">
    <ServiceConnectionDetail id="codehub" kind="cli" name="CodeHub" icon={icon} action={hero}
      capability={t("appDetails.review")} description={t("codehub.about")} connected={!!count} partial={partial}
      attention={!!(issue || partial || offline || authSite)} pending={busy}
      label={sites.length ? t("codehub.sitesSummary", { total: sites.length, connected: count }) : t("codehub.noSites")}
      tips={!page || current ? <AppDetailSection kind="tips"><ConnectionTips items={t("codehub.tips").split(/(?<=。)|(?<=\.)\s+/u).filter(Boolean)} /></AppDetailSection> : null}>
      {state?.supported && <div role="status" className={"flex shrink-0 items-center gap-3 rounded-xl p-3 sm:p-4 max-[520px]:grid max-[520px]:grid-cols-[auto_1fr_auto] max-[520px]:gap-y-1 " + (offline || partial ? "bg-warning/[0.07]" : "bg-control/40")}>
        {offline ? <Wifi className="shrink-0 text-warning" size={22} /> : authSite ? <KeyRound className="shrink-0 text-warning" size={21} /> : count && !partial ? <CircleCheck className="shrink-0 text-success" size={22} /> : <Server className="shrink-0 text-ink-secondary" size={21} />}
        <div className="min-w-0 flex-1 max-[520px]:contents"><strong>{notice}</strong><p className={muted + " break-words max-[520px]:col-span-full max-[520px]:row-start-2"}>{hint}</p></div>
        {authSite && !current ? <button type="button" className={button} disabled={busy} onClick={() => show(authSite.site)}>{t(authSite.problem === "mfa_required" ? "codehub.verifyMfa" : "codehub.signInAgain")}</button>
          : state.configured && !current && <button type="button" className={button} disabled={busy} onClick={() => void change("checkAll")}>{t("codehub.check")}</button>}
      </div>}
      <div key={page} className="min-w-0 space-y-4">
        {page && <button type="button" data-codehub-back className="inline-flex min-h-11 items-center gap-2 rounded-full border border-hairline bg-control/60 px-4 text-sm font-semibold hover:bg-control" disabled={busy} onClick={() => show()}><ArrowLeft size={18} />{t("codehub.back")}</button>}
        {savedSite && <p role="status" className="break-all text-success">{savedSite} · {t("codehub.savedHint")}</p>}
        {busy && <p role="status">{t(waiting ? "codehub.waiting" : "common.checking")} <button type="button" className={button} onClick={() => {
          if (waiting) setError("login_cancelled");
          pending.current?.abort();
        }}>{t(waiting ? "codehub.cancelWait" : "common.cancel")}</button></p>}
        {issue && !waiting && issue !== authSite?.problem && !(current && issue === "unavailable" && offline) && <p role="status" className="text-danger">{problem(issue)}</p>}
        {state && !state.supported && <p>{t("nativeOffice.windowsOnly")}</p>}
        {state?.supported && (page === "add" ? <AddSite state={state} busy={busy} save={site => void change("save", { site })} back={() => show()} /> : current ? <>
          <div className="flex items-center gap-3">
            <span className={tile}><Server size={20} /></span>
            <div className="min-w-0 flex-1 break-all"><strong>{current.site}</strong><p className={muted}>{current.account ? current.connected ? current.account : t("codehub.last", { account: current.account }) : t("codehub.pending")}</p></div>
          </div>
          {current.account && !current.connected && <p className={muted}>{t("codehub.localHint")}</p>}
          {!current.account && !issue && <p className={muted}>{t("codehub.login")}</p>}
          {!current.connected && issue !== "component" && <LoginForm site={current} busy={busy || connector.checking} submit={username => connector.connect(() => void change("login", { username, executable: path }), state.configured)} />}
          {issue && issue !== "check" && !waiting && <Diagnostics key={issue} site={current.site} version={current.cliVersion ?? state.version ?? state.cliInstall?.current} issue={issue} />}
          <ConnectionList>
            <ConnectionBlock kind="codehub-site" icon={GitPullRequest} title={t("codehub.repos")} label={String(current.projects.length)} tone="neutral" connector>
              {!current.projects.length && <p className="connection-value-body">{t("codehub.noRepos")}</p>}
              {current.projects.map(name => <ConnectionValue key={name} label={t("codehub.repos")}
                actions={current.connected ? <RowAction disabled={busy} onClick={() => void change("remove", { text: name })}>{t("codehub.remove")}</RowAction> : undefined}>
                <span className="break-all">{name}</span>
              </ConnectionValue>)}
              {current.connected && <form className="connection-value-body flex gap-2" onSubmit={e => { e.preventDefault(); if (link.trim()) void change("add", { text: link }); }}>
                <input className={field} disabled={busy} value={link} onChange={e => setLink(e.target.value)} aria-label={t("codehub.link")} placeholder={t("codehub.link")} />
                <button type="submit" className={button} disabled={busy || !link.trim()}>{t("codehub.add")}</button>
              </form>}
            </ConnectionBlock>
          </ConnectionList>
          <section className="rounded-xl border border-hairline bg-menu p-3 sm:p-4">
            <h4 className={title}>{t("codehub.scopeTitle")}</h4>
            {current.connected && <p className={muted}>{t("codehub.scope")}</p>}
            {bots.filter(bot => !bot.hidden).map(bot => {
              const choice = state.choices.find(c => c.bot === bot.id), grant = current.grants.find(c => c.bot === bot.id);
              const enabled = !!grant && grant.key === choice?.key;
              return <div key={bot.id} className={row}><div className="min-w-0 flex-1 break-all">{bot.name}
                <p className={muted}>{choice ? choice.model + " · " + choice.origin : t("codehub.noModel")}</p></div>
                <BotSwitch color={bot.color} checked={enabled} aria-label={bot.name} disabled={busy || !choice || !current.connected} onClick={() => void change("grant", { bot: bot.id, key: enabled ? undefined : choice?.key })} />
              </div>;
            })}
          </section>
          {confirm ? <div className="space-y-3"><p>{t("codehub.confirm")}</p>
            <div className="flex gap-2"><button type="button" className={button} disabled={busy} onClick={() => setConfirm(false)}>{t("common.cancel")}</button>
              <button type="button" className={button + " text-danger"} disabled={busy} onClick={() => void change("disconnect")}>{t("codehub.confirmRemove")}</button>
            </div></div> : <button type="button" className="text-danger" disabled={busy} onClick={() => setConfirm(true)}>{t("codehub.removeSite")}</button>}
        </> : top)}
      </div>
    </ServiceConnectionDetail>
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
