import { useEffect, useRef, useState } from "react";
import { BookOpen, Blocks, ChevronDown, Download, Globe, Server } from "lucide-react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { AppCatalogRow } from "./AppCatalogRow";
import { Select } from "./Select";
import { ConfirmDialog } from "./ConfirmDialog";
import { AppDetailSection } from "./AppDetailSection";
import type { Source, Bot } from "@/lib/managed-permissions";
import { ManagedPermissions, sourceName, SourceAccounts } from "./ManagedPermissions";

export interface DynamicApp {
  id: string; name: string; description: string; category: string; connected: boolean;
  update: boolean; sources: Source[]; bots: Bot[];
}
type List = { apps: DynamicApp[]; bots: Bot[] };
type Plan = { origins?: string[]; reauthorize?: boolean; addedCapabilities?: string[]; token: string; version: string; bytes: number; changes: string };
const path = "/api/managed-apps";

export function useDynamicApps(refreshKey: number, force = 0) {
  const [apps, setApps] = useState<DynamicApp[]>([]);
  const [ready, setReady] = useState(false);
  const lastForce = useRef(0);
  const [revision, bump] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let monitor = false;
    const manual = force !== lastForce.current;
    lastForce.current = force;
    let seq = 0;
    const read = async (remote = false) => {
      const request = ++seq;
      const result = await api<List>(path, { signal, background: true, timeoutMs: 45000,
        ...(remote && { method: "POST", body: JSON.stringify({ action: "refresh", ...(manual && { manual }) }) }) });
      if (request === seq && !signal.aborted && Array.isArray(result.apps)) {
        monitor = result.apps.some(app => app.connected);
        setApps(result.apps.map(app => ({ ...app, bots: result.bots })));
      }
    };
    void read().finally(() => { if (!signal.aborted) setReady(true); }).then(() => read(true)).catch(() => {});
    const timer = setInterval(() => {
      if (monitor && document.visibilityState !== "hidden") void read().catch(() => {});
    }, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [refreshKey, revision, force]);
  return { apps, ready, refresh: () => bump(n => n + 1) };
}

function origin(app: DynamicApp) { return t(app.id.startsWith("enterprise:") ? "managed.enterprise" : "managed.public"); }

export function DynamicAppCard({ app, onOpen }: { app: DynamicApp; onOpen(): void }) {
  const pending = app.sources.some(source => source.pending);
  return <AppCatalogRow id={app.id} name={app.name} onOpen={onOpen} connected={app.connected}
    icon={<Blocks className="shrink-0 text-ink-secondary" size={30} />}
    caption={origin(app) + " · " + app.description} attention={pending}
    statusLabel={pending ? t("managed.approve") : undefined} />;
}

export function DynamicAppDetail({ app, refresh }: { app: DynamicApp; refresh(): void }) {
  const [key, select] = useState("");
  const source = app.sources.find(s => s.key === key) ?? app.sources.find(s => s.pending) ?? app.sources[0];
  return <section className="space-y-4">
    <SourceDetail key={source.key + source.digest} source={source} app={app} select={select} refresh={refresh} />
    <ManagedPermissions key={app.id} app={app} refresh={refresh}/>
  </section>;
}

function SourceDetail({ app, source: s, refresh, select }: { app: DynamicApp; source: Source; select(key: string): void; refresh(): void }) {
  const [bot, choose] = useState("");
  const [account, setAccount] = useState("");
  const [write, setWrite] = useState(false);
  const [plans, setPlans] = useState<(Plan & { source: Source })[]>([]);
  const updates = app.sources.filter(item => item.update && !item.revoked && item.enabled);
  async function upgrade(targets: Source[] = []) {
    if (busy) return;
    setBusy(true);
    fail(false);
    try {
      if (targets.length) {
        const prepared = await Promise.all(targets.map(async source => {
          const plan = await api<Plan>(path, { method: "POST", timeoutMs: 45000,
            body: JSON.stringify({ key: source.key, digest: source.digest, action: "prepare" }) });
          if (plan.version !== source.available) throw Error("Version changed");
          return { ...plan, source };
        }));
        setPlans(prepared);
      } else {
        for (const { source, token } of plans) {
          await api(path, { method: "POST", timeoutMs: 45000,
            body: JSON.stringify({ key: source.key, digest: source.digest, action: "install", token }) });
        }
      }
    } catch { fail(true); }
    finally {
      if (!targets.length) { setPlans([]); refresh(); }
      setBusy(false);
    }
  }
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  async function act(action: string, extra = {}) {
    if (busy) return;
    if (action === "prepare") return upgrade([s]);
    setBusy(true);
    fail(false);
    try {
      await api<Plan>(path, { method: "POST", timeoutMs: 45000,
        body: JSON.stringify({ key: s.key, digest: s.digest, action, ...extra }) });
      setRemove(false); refresh();
    } catch { fail(true); setRemove(false); }
    finally { setBusy(false); }
  }
  const web = s.type === "web";
  const managed = Array.isArray(s.instances);
  const canGrant = !managed && !!s.version && s.enabled && s.allowed && !s.connected;
  const main = !s.version ? "prepare" : !s.enabled ? "enable" : managed ? "manage" : s.connected ? "disconnect" : "authorize";
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Blocks className="shrink-0 text-ink-secondary" size={36}/>
      <div className="min-w-24 flex-1"><h2 className="break-words text-xl font-semibold">{app.name}</h2>
        <p className="text-xs text-ink-secondary">{origin(app)} · {t("hub.selectedSource", { source: sourceName(s) })}</p>
      </div>
      <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
      {updates.length > 1 && <button className="ui-button ui-button-sm" disabled={busy} onClick={() => void upgrade(updates)}>
        {t("managed.allUpdates")} · {updates.length}</button>}
      {s.update && <button className="ui-button ui-button-sm" disabled={busy} onClick={() => void act("prepare")}>{t("package.updateShort")}</button>}
      {main !== "manage" && <button data-app-action data-app-connect={!s.connected || undefined} className="ui-button rounded-full px-4" disabled={busy || s.revoked || (main === "authorize" && (!canGrant || !bot || (web && !account.trim()))) || (main === "prepare" && !s.available)}
        onClick={() => void act(main, { bot, account, write })}>{t(main === "enable" ? "package.enable" : main === "disconnect" ? "connectors.disconnect" : "connectors.action.connect")}</button>}
      {s.version && <details className="relative"><summary className="cursor-pointer list-none p-2" aria-label={t("package.manage")}>•••</summary>
        <div className="absolute end-0 z-10 grid w-max gap-2 rounded-xl border border-hairline bg-menu p-3 shadow-lg">
          {managed && !!s.botGrants?.length && <button disabled={busy} onClick={() => void act("disconnect")}>{t("connectors.disconnect")}</button>}
          {s.enabled && <button disabled={busy} onClick={() => void act("disable")}>{t("package.disable")}</button>}
          <button disabled={busy || !s.available} onClick={() => void act("prepare")}>{t("package.reinstall")}</button>
          <button disabled={busy} onClick={() => setRemove(true)}>{t("package.uninstall")}</button>
        </div></details>}
      </div>
    </div>
    {error && <p role="alert">{t("package.checkFailed")}</p>}
    <AppDetailSection kind="capabilities"><p>{app.description}</p>
      {s.description && <p>{s.description}</p>}
      {s.capabilities?.map(cap => <p key={cap.id}><strong>{cap.name}</strong> · {cap.description}</p>)}
      {!s.capabilities?.length && s.tools?.map(tool => <p key={tool.name}>{tool.name} · {tool.description}</p>)}
    </AppDetailSection>
    <AppDetailSection kind="status"><div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-menu text-sm">
      {app.sources.map(item => {
        const active = s.key === item.key;
        const Icon = item.type === "web" ? Globe : item.type === "skill" ? BookOpen : Server;
        return <div key={item.key}>
          <button className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-start hover:bg-control aria-pressed:bg-control"
            disabled={busy} aria-pressed={active} onClick={() => select(item.key)}>
            <Icon size={17}/><span className="me-auto font-medium">{sourceName(item)}</span>
            <span className="text-xs text-ink-secondary">{item.version ? "v" + item.version : t("package.notInstalled")}
              {item.update && " → v" + item.available}</span>
            <span className={item.connected ? "text-xs text-success" : "text-xs text-ink-secondary"}>
              {item.version && <>{t(item.enabled ? "managed.enabled" : "package.disabled")}{item.type !== "skill" && " · "}</>}
              {item.type !== "skill" && t(item.pending ? "managed.approve" : item.connected ? "apps.connected"
                : item.instances?.some(i => i.status === "expired") ? "managed.expired"
                : item.instances?.some(i => i.status === "valid") && item.connectionState !== "disconnected" ? "managed.bound" : "apps.detail.disconnected")}
            </span>
            <ChevronDown size={15} className={active ? "rotate-180 text-accent-text" : ""}/>
          </button>
          {active && <div className="space-y-3 break-words px-4 pb-4 pt-2">
      <p className="break-all text-xs text-ink-secondary">{s.key} {s.url && " · " + s.url}</p>
      {managed && <SourceAccounts app={app} source={s} refresh={refresh}/>}
      {!managed && s.connected && <p>{t("apps.connected")} · {app.bots.find(b => b.id === s.bot)?.name ?? s.bot} {s.account}</p>}
      {(s.revoked || s.problem || !s.available || (s.version && !s.allowed)) &&
        <p>{t(s.revoked ? "package.revoked" : s.problem ? `package.problem.${s.problem}` : "managed.blocked")}</p>}
      {canGrant && <div className="grid gap-3">
        <Select popup="menu" className="w-full" aria-label={t("managed.bot")} value={bot} onChange={e => choose(e.target.value)}>
          <option value="">{t("managed.bot")}</option>{app.bots.map(b => <option key={b.id} value={b.id}>{b.name || b.id}</option>)}
        </Select>
        {web && <input className="rounded-lg bg-control p-2" placeholder={t("managed.account")} aria-label={t("managed.account")} value={account} onChange={e => setAccount(e.target.value)} />}
        {s.write && <label><input type="checkbox" checked={write} onChange={e => setWrite(e.target.checked)} /> {t("package.write")}</label>}
      </div>}
      {s.pending && <div><pre className="whitespace-pre-wrap break-all">{s.pending.summary}</pre>
        <button className="ui-button" disabled={busy} onClick={() => void act("answer", { token: s.pending?.token, approve: true })}>{t("managed.approve")}</button>
        <button className="ui-button" disabled={busy} onClick={() => void act("answer", { token: s.pending?.token, approve: false })}>{t("common.cancel")}</button></div>}
          </div>}
        </div>;
      })}
    </div></AppDetailSection>
    {!!plans.length && <ConfirmDialog open tone="neutral" icon={<Download size={18}/>} layer="z-[70]" pending={busy}
      title={t(plans.length > 1 || s.version ? "package.updateTitle" : "package.installTitle", { name: app.name })}
      body={<div className="max-h-[52vh] space-y-3 overflow-auto break-words">{plans.map(plan => <div key={plan.source.key}>
        <p className="font-medium">{sourceName(plan.source)} · v{plan.version} · {plan.bytes} B</p>
        <p>{plan.changes}</p>
        {plan.origins?.map(url => <p className="break-all" key={url}>{url}</p>)}
        {plan.origins?.some(url => url.startsWith("http:")) && <p className="text-warning">{t("managed.http")}</p>}
        {!!plan.addedCapabilities?.length && <p>{t("managed.added")} · {plan.addedCapabilities.join(", ")}</p>}
        {plan.reauthorize && <p className="text-warning">{t("package.batchAgain")}</p>}
      </div>)}</div>} confirmLabel={t("package.confirm")} onCancel={() => setPlans([])} onConfirm={() => void upgrade()}/>}
    {remove && <ConfirmDialog open layer="z-[70]" pending={busy} title={t("package.removeTitle", { name: app.name })}
      body={t("package.removeBody")} confirmLabel={t("package.uninstall")} onCancel={() => setRemove(false)} onConfirm={() => void act("uninstall")} />}
  </>;
}
