import { useEffect, useRef, useState } from "react";
import { Blocks, ChevronDown, Download, Globe, Server } from "lucide-react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { AppCatalogRow } from "./AppCatalogRow";
import { Select } from "./Select";
import { ConfirmDialog } from "./ConfirmDialog";
import { AppDetailSection } from "./AppDetailSection";
import type { ConnectorProblem } from "../../shared/connector-packages";

interface Source {
  problem?: ConnectorProblem;
  key: string; type: string; revoked?: boolean; version?: string; digest?: string; enabled?: boolean;
  connected: boolean; update: boolean; available?: string; url?: string; allowed: boolean;
  tools?: { name: string; description: string }[]; write?: boolean; bot?: string; account?: string;
  pending?: { token: string; summary: string };
}
type Bot = { id: string; name?: string };
export interface DynamicApp {
  id: string; name: string; description: string; category: string; connected: boolean;
  update: boolean; sources: Source[]; bots: Bot[];
}
type List = { apps: DynamicApp[]; bots: Bot[] };
type Plan = { token: string; version: string; bytes: number; changes: string };
const path = "/api/managed-apps";

export function useDynamicApps(refreshKey: number, force = 0) {
  const [apps, setApps] = useState<DynamicApp[]>([]);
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
    void read().then(() => read(true)).catch(() => {});
    const timer = setInterval(() => {
      if (monitor && document.visibilityState !== "hidden") void read().catch(() => {});
    }, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [refreshKey, revision, force]);
  return { apps, refresh: () => bump(n => n + 1) };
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
  </section>;
}

function SourceDetail({ app, source: s, refresh, select }: { app: DynamicApp; source: Source; select(key: string): void; refresh(): void }) {
  const [bot, choose] = useState("");
  const [account, setAccount] = useState("");
  const [write, setWrite] = useState(false);
  const [plan, setPlan] = useState<Plan>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  async function act(action: string, extra = {}) {
    if (busy) return;
    setBusy(true);
    fail(false);
    try {
      const result = await api<Plan>(path, { method: "POST", timeoutMs: 45000,
        body: JSON.stringify({ key: s.key, digest: s.digest, action, ...extra }) });
      if (action === "prepare") setPlan(result);
      else { setPlan(undefined); setRemove(false); refresh(); }
    } catch { fail(true); setPlan(undefined); setRemove(false); }
    finally { setBusy(false); }
  }
  const web = s.type === "web";
  const canGrant = !!s.version && s.enabled && s.allowed && !s.connected;
  const main = !s.version ? "prepare" : !s.enabled ? "enable" : s.connected ? "disconnect" : "authorize";
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Blocks className="shrink-0 text-ink-secondary" size={36}/>
      <div className="min-w-24 flex-1"><h2 className="break-words text-xl font-semibold">{app.name}</h2>
        <p className="text-xs text-ink-secondary">{origin(app)} · {t("hub.selectedSource", { source: t(web ? "managed.web" : "managed.mcp") })}</p>
      </div>
      <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
      {s.update && <button className="ui-button ui-button-sm" disabled={busy} onClick={() => void act("prepare")}>{t("package.updateShort")}</button>}
      <button data-app-action data-app-connect={!s.connected || undefined} className="ui-button rounded-full px-4" disabled={busy || s.revoked || (main === "authorize" && (!canGrant || !bot || (web && !account.trim()))) || (main === "prepare" && !s.available)}
        onClick={() => void act(main, { bot, account, write })}>{t(main === "enable" ? "package.enable" : main === "disconnect" ? "connectors.disconnect" : "connectors.action.connect")}</button>
      {s.version && <details className="relative"><summary className="cursor-pointer list-none p-2" aria-label={t("package.manage")}>•••</summary>
        <div className="absolute end-0 z-10 grid w-max gap-2 rounded-xl border border-hairline bg-menu p-3 shadow-lg">
          {s.enabled && <button disabled={busy} onClick={() => void act("disable")}>{t("package.disable")}</button>}
          <button disabled={busy || !s.available} onClick={() => void act("prepare")}>{t("package.reinstall")}</button>
          <button disabled={busy} onClick={() => setRemove(true)}>{t("package.uninstall")}</button>
        </div></details>}
      </div>
    </div>
    {error && <p role="alert">{t("package.checkFailed")}</p>}
    <AppDetailSection kind="capabilities"><p>{app.description}</p>
      {s.tools?.map(tool => <p key={tool.name}>{tool.name} · {tool.description}</p>)}
    </AppDetailSection>
    <AppDetailSection kind="status"><div className="divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-menu text-sm">
      {app.sources.map(item => {
        const active = s.key === item.key;
        const Icon = item.type === "web" ? Globe : Server;
        return <div key={item.key}>
          <button className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-start hover:bg-control aria-pressed:bg-control"
            disabled={busy} aria-pressed={active} onClick={() => select(item.key)}>
            <Icon size={17}/><span className="me-auto font-medium">{t(item.type === "web" ? "managed.web" : "managed.mcp")}</span>
            <span className="text-xs text-ink-secondary">{item.version ? "v" + item.version : t("package.notInstalled")}
              {item.update && " → v" + item.available}</span>
            <span className={item.connected ? "text-xs text-success" : "text-xs text-ink-secondary"}>
              {t(item.pending ? "managed.approve" : item.connected ? "apps.connected" : item.version && !item.enabled ? "package.disabled" : "apps.detail.disconnected")}
            </span>
            <ChevronDown size={15} className={active ? "rotate-180 text-accent-text" : ""}/>
          </button>
          {active && <div className="space-y-3 break-words px-4 pb-4 pt-2">
      <p className="break-all text-xs text-ink-secondary">{s.key} {s.url && " · " + s.url}</p>
      {s.connected && <p>{t("apps.connected")} · {app.bots.find(b => b.id === s.bot)?.name ?? s.bot} {s.account}</p>}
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
    {plan && <ConfirmDialog open tone="neutral" icon={<Download size={18}/>} layer="z-[70]" pending={busy} title={t(s.version ? "package.updateTitle" : "package.installTitle", { name: app.name })}
      body={<><p className="break-all">{s.key} · v{plan.version} · {plan.bytes} B</p><p>{plan.changes}</p><p>{t("managed.reauthorize")}</p></>}
      confirmLabel={t("package.confirm")} onCancel={() => setPlan(undefined)} onConfirm={() => void act("install", { token: plan.token })}/>}
    {remove && <ConfirmDialog open layer="z-[70]" pending={busy} title={t("package.removeTitle", { name: app.name })}
      body={t("package.removeBody")} confirmLabel={t("package.uninstall")} onCancel={() => setRemove(false)} onConfirm={() => void act("uninstall")} />}
  </>;
}
