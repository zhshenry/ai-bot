import { useEffect, useState } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { t } from "@/lib/i18n";
import { listLogins } from "@/lib/logins";
import { loginMatchesHost, loginUsableBy, type LoginSummary } from "../../shared/logins";
import { api } from "@/state/api";
import {
  businessRows, canUse, connection, grantRequests, preset, targets,
  type Account, type Bot, type Change, type Connection, type Source, type Target,
} from "@/lib/managed-permissions";
import type { DynamicApp } from "./DynamicApps";
import { Select } from "./Select";
import { ConfirmDialog } from "./ConfirmDialog";

export function sourceName(s: Source) {
  return t(s.type === "skill" ? "managed.skill" : s.type === "web" ? "managed.web" : "managed.mcp");
}
function label(account: Account) {
  return account.accountLabel && account.accountIdentity !== account.accountLabel
    ? account.accountLabel + " · " + account.accountIdentity : account.accountIdentity;
}
function policy({cap}: Target) {
  return t(cap.operation === "read" ? "managed.read" : cap.confirmation === "always" || cap.operation === "transaction"
    ? "managed.always" : cap.confirmation === "required" ? "managed.require" : "managed.inherit");
}
function useAction(refresh: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  const send = async (requests: object[]) => {
    if (busy) return;
    fail(false);
    setBusy(true);
    try {
      for (const request of requests)
        await api("/api/managed-apps", { method: "POST", body: JSON.stringify(request) });
      return true;
    } catch { fail(true); return false; }
    finally { setBusy(false); refresh(); }
  };
  return { busy, send, alert: error && <p role="alert" className="text-xs text-warning">{t("managed.changed")}</p> };
}
type Panel = { app: DynamicApp; refresh(): void };

export function SourceAccounts({ app, source, refresh }: Panel & { source: Source }) {
  const [id, pick] = useState("");
  const [name, rename] = useState("");
  const [shared, share] = useState(false);
  const [vault, choose] = useState("");
  const [accounts, list] = useState<LoginSummary[]>([]);
  const [creating, create] = useState(false);
  const { send, busy, alert } = useAction(refresh);
  const bot = app.bots.find(b => b.id === id) ?? app.bots[0];
  useEffect(() => {
    if (!creating || !source.url) return;
    let active = true;
    const host = new URL(source.url).hostname;
    void listLogins().then(({ logins }) => {
      if (active) list(logins.filter(l => loginMatchesHost(l, host)));
    }).catch(() => {});
    return () => { active = false; };
  }, [creating, source.url]);
  if (!bot || !source.allowed || !source.enabled || source.type === "skill") return null;
  const logins = accounts.filter(a => loginUsableBy(a, bot.id));
  const login = logins.find(a => a.id === vault);
  const identity = (login?.username ?? name).trim();
  const existing = (source.instances ?? []).find(i => i.accountIdentity === identity && i.status === "valid"
    && (i.shared || !i.ownerBotId || i.ownerBotId === bot.id) && i.shared === shared);
  return <div className="grid min-w-0 gap-2 text-sm">
    {source.instances?.map(account => <div key={account.instanceId} className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 break-all">{label(account)}</span>
      {account.readOnly && <span className="text-xs text-ink-secondary">{t("managed.read")}</span>}
      <span className="ms-auto text-xs text-ink-secondary">{t(account.status !== "valid" ? "managed.expired"
        : account.instanceId === source.defaultInstanceId ? "managed.default" : "managed.bound")}</span>
    </div>)}
    {!creating ? <button className="ui-button ui-button-sm justify-self-start" onClick={() => create(true)}>
      {t(source.instances?.length ? "managed.addAccount" : "connectors.action.connect")}</button> :
    <div className="grid min-w-0 gap-2 rounded-lg bg-control p-3">
      <Select popup="menu" aria-label={t("managed.bot")} value={bot.id} onChange={event => {
        pick(event.target.value); choose(""); share(false);
      }}>{app.bots.map(b => <option key={b.id} value={b.id}>{b.name || b.id}</option>)}</Select>
      {!!logins.length && <Select popup="menu" aria-label={t("managed.vault")} value={vault} onChange={e => choose(e.target.value)}>
        <option value="">{t("managed.manual")}</option>
        {logins.map(l => <option value={l.id} key={l.id}>{l.name || l.username}{l.readOnly && " · " + t("managed.read")}</option>)}
      </Select>}
      {!login && <input className="min-w-0 rounded-lg border border-hairline bg-card px-3 py-2" value={name} maxLength={128}
        aria-label={t("managed.identity")} placeholder={t(source.type === "web" ? "managed.account" : "managed.identity")}
        onChange={event => rename(event.target.value)} />}
      {!bot.restricted && <label className="flex items-center gap-2"><input type="checkbox" checked={shared}
        onChange={e => share(e.target.checked)} />{t("managed.share")}</label>}
      {source.url?.startsWith("http:") && <p className="text-warning">{t("managed.http")}</p>}
      {existing && <p className="text-warning">{t("managed.exists")}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button className="ui-button ui-button-sm" disabled={busy} onClick={() => create(false)}>{t("common.cancel")}</button>
        <button className="ui-button ui-button-sm" disabled={!identity || !!existing || busy} onClick={async () => {
          if (await send([{ key: source.key, appId: app.id, digest: source.digest, action: "create-instance",
            ownerBotId: bot.id, accountIdentity: identity, shared, vaultCredentialId: login?.id, accountLabel: login?.name }])) {
            create(false); rename(""); choose(""); share(false);
          }
        }}>{t("connectors.action.connect")}</button>
      </div>
    </div>}
    {alert}
  </div>;
}

function CapabilityRow({ row, change }: { row: Target[]; change(items: Change[]): void }) {
  const first = row[0]!;
  const allowed = row.filter(i => i.permitted);
  const checked = allowed.filter(i => i.granted);
  const full = !!checked.length && checked.length === allowed.length;
  return <label className="flex cursor-pointer items-start gap-2 py-1.5 text-sm has-disabled:cursor-default">
    <input type="checkbox" className="mt-1" disabled={!allowed.length} checked={full}
      ref={el => { if (el) el.indeterminate = !!checked.length && !full; }}
      onChange={() => change(allowed.map(item => ({ item, grant: !full })))} />
    <span className="min-w-0 flex-1 break-words" title={first.cap.description}>{first.cap.name}
      {row.some(i => i.pending) && <span className="ms-2 text-xs text-warning">{t("managed.new")}</span>}
      <span className="block text-xs text-ink-secondary">{label(first.account)} · {row.map(i => sourceName(i.source)).join(" / ")}</span>
    </span>
    <span className="max-w-[40%] text-end text-xs text-ink-secondary">
      {allowed.length ? [...new Set(allowed.map(policy))].join(" / ") : t(first.bot.restricted ? "managed.restricted" : "managed.unsupported")}
    </span>
  </label>;
}

type Switch = { c: Connection; account: Account; action: "bind-account" | "reconnect" | "set-default" };
function BySource({ c, change, swap }: { c: Connection; change(items: Change[]): void; swap(next: Switch): void }) {
  const { account, source, binding, preferred, valid } = c;
  const ready = account?.status === "valid";
  const other = valid.filter(i => i.instanceId !== account?.instanceId);
  return <div className="grid min-w-0 gap-2 border-t border-hairline py-3">
    <div className="flex flex-wrap items-center gap-2 font-medium">{sourceName(source)}
      <span className="break-all text-xs font-normal text-ink-secondary">{account ? label(account) : t("apps.detail.disconnected")}</span>
      {!ready && binding && <span className="text-xs text-warning">{t("managed.expired")}</span>}
    </div>
    {account?.browserProfileId && <p className="break-all text-xs text-ink-secondary">
      {t(account.shared ? "managed.shared" : "managed.isolated")} · {account.browserProfileId}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {ready && preferred?.instanceId !== account.instanceId && <button className="ui-button ui-button-sm"
        onClick={() => swap({ c, account, action: "set-default" })}>{t("managed.setDefault")}</button>}
      {account && !ready && binding && <button className="ui-button ui-button-sm" onClick={() => swap({ c, account, action: "reconnect" })}>
        {t(!other.length && source.instances!.length > 1 ? "managed.reconnect" : "managed.login")}</button>}
      {!ready && preferred && <button className="ui-button ui-button-sm" onClick={() => swap({ c, account: preferred, action: "bind-account" })}>
        {t("managed.useDefault")}</button>}
      {!!other.length && (ready || other.length > 1 || !preferred) && <Select popup="menu" aria-label={t("managed.choose")} value=""
        onChange={event => { const next = other.find(i => i.instanceId === event.target.value); if (next) swap({ c, account: next, action: "bind-account" }); }}>
        <option value="" disabled>{t("managed.choose")}</option>
        {other.map(i => <option value={i.instanceId} key={i.instanceId}>{label(i)}</option>)}
      </Select>}
    </div>
    {!ready && !other.length && <p className="text-xs text-ink-secondary">{t("managed.connectHint")}</p>}
    {targets(c).map(item => <CapabilityRow key={item.key} row={[item]} change={change}/>)}
  </div>;
}

function BotRow({ app, bot, refresh, ways }: Panel & { bot: Bot; ways: Source[] }) {
  const sources = ways.map(s => connection(s, bot));
  const all = sources.flatMap(targets);
  const level = preset(all);
  const pending = all.filter(i => i.pending && i.permitted);
  const { busy, send, alert } = useAction(refresh);
  const [expanded, expand] = useState(false);
  const [review, setReview] = useState<Change[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [switching, swap] = useState<Switch>();
  function change(changes: Change[], shortcut = false) {
    const diff = changes.filter(({item, grant}) => item.permitted && item.granted !== grant);
    if (!diff.length) return;
    if (diff.some(({ item, grant }) => grant && (item.pending || item.source.url?.startsWith("http:")
      || (shortcut && item.cap.operation !== "read")))) {
      setReview(diff); select([]);
    } else void send(grantRequests(app.id, diff));
  }
  const preview = review.filter(c => c.grant);
  const affected = switching ? switching.c.source.capabilities?.filter(cap => switching.c.binding?.capabilities[cap.id]) ?? [] : [];
  return <fieldset disabled={busy} className="min-w-0 px-3 py-2">
    <div className="flex flex-wrap items-center gap-2">
      <button className="flex min-w-24 flex-1 items-center gap-2 text-start" aria-expanded={expanded}
        onClick={() => expand(!expanded)}>
        <ChevronDown className={expanded ? "shrink-0 rotate-180" : "shrink-0"} size={16}/>
        <span className="break-all font-medium">{bot.name || bot.id}</span>
      </button>
      {bot.restricted && <span className="text-xs text-ink-secondary">{t("managed.restricted")}</span>}
      {!!pending.length && <button className="text-xs text-accent-text"
        onClick={() => change(pending.map(item => ({ item, grant: true })))}>{t("managed.review")} · {pending.length}</button>}
      <Select popup="menu" aria-label={(bot.name || bot.id) + " " + t("managed.permissions")}
        value={level} disabled={!all.some(i => i.permitted)} onChange={event => {
          const value = event.target.value;
          change(all.map(item => ({ item, grant: value === "full" || (value === "read" && item.cap.operation === "read") })), true);
        }}>
        <option value="none">{t("managed.none")}</option>
        <option value="read">{t("managed.read")}</option>
        {!bot.restricted && <option value="full">{t("managed.full")}</option>}
        {level === "custom" && <option value="custom" disabled>{t("managed.custom")}</option>}
      </Select>
    </div>
    {alert}
    {expanded && <div className="mt-2">
      {!all.length && <p className="mb-2 text-xs text-ink-secondary">{t("managed.connectHint")}</p>}
      {businessRows(all).map(row => <CapabilityRow row={row} key={row[0]!.key} change={change}/>)}
      <details open={!all.length} className="mt-2">
        <summary className="cursor-pointer py-1 text-xs text-ink-secondary">{t("managed.bySource")}</summary>
        {sources.map(c => <BySource key={c.source.key} c={c} change={change} swap={swap}/>)}
      </details>
    </div>}
    {!!review.length && <ConfirmDialog open tone="neutral" layer="z-[70]" icon={<ShieldCheck size={18}/>}
      pending={busy} confirmDisabled={!selected.length} title={t("managed.confirmTitle")} cancelLabel={t("managed.later")}
      confirmLabel={t("managed.confirm")} onCancel={() => setReview([])} onConfirm={async () => {
        await send(grantRequests(app.id, review.filter(c => !c.grant || selected.includes(c.item.key))));
        setReview([]);
      }} body={<div className="max-h-[52vh] space-y-3 overflow-y-auto break-words text-sm">
        <p>{app.name} · {bot.name || bot.id}</p>
        {preview.some(c => c.item.source.url?.startsWith("http:")) && <p className="text-warning">{t("managed.http")}</p>}
        {preview.map(({item}) => <label key={item.key} className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={selected.includes(item.key)}
            onChange={e => select(e.target.checked ? [...selected, item.key] : selected.filter(k => k !== item.key))} />
          <span>{item.cap.name} · {policy(item)}
            <span className="block break-all text-xs">{sourceName(item.source)} · {label(item.account)} · {item.source.key}</span>
            <span className="block text-xs">{item.cap.description}</span>
          </span>
        </label>)}
        {review.filter(c => !c.grant).map(({ item }) => <p key={item.key}>{t("managed.revoke")} · {item.cap.name} · {label(item.account)}</p>)}
      </div>}/>}
    {switching && <ConfirmDialog open tone="neutral" layer="z-[70]" pending={busy}
      title={t(switching.action === "set-default" ? "managed.setDefault" : switching.action === "reconnect" ? "managed.login" : "managed.switch")}
      body={<div className="space-y-2 break-words">
        <p>{app.name} · {sourceName(switching.c.source)} · {bot.name || bot.id}</p>
        <p>{switching.action === "bind-account" && switching.c.account && label(switching.c.account) + " → "}{label(switching.account)}</p>
        {switching.action === "set-default" ? <p>{t("managed.defaultHint")}</p> : <>
          {switching.action === "reconnect" && <p>{t("managed.loginHint")}</p>}
          {affected.map(cap => <p key={cap.id}>{cap.name} · {t(canUse(switching.account, cap, bot) ? "managed.keep" : "managed.removed")}</p>)}
        </>}
        {switching.c.source.url?.startsWith("http:") && <p className="text-warning">{t("managed.http")}</p>}
      </div>}
      confirmLabel={t("package.confirm")} onCancel={() => swap(undefined)} onConfirm={async () => {
        const { action, c, account } = switching;
        await send([{ action, key: c.source.key, digest: c.source.digest, appId: app.id, bot: bot.id,
          expectedGrant: c.binding?.grantInstance ?? null, instanceId: account.instanceId, accountIdentity: account.accountIdentity }]);
        swap(undefined);
      }}/>}
  </fieldset>;
}
export function ManagedPermissions({ app, refresh }: Panel) {
  const ways = app.sources.filter(s => s.capabilities?.length && s.type !== "skill" && s.version && !s.revoked);
  if (!ways.length || !app.bots.length) return null;
  return <div className="space-y-2 text-sm">
    <h3 className="font-semibold">{t("managed.permissions")}</h3>
    <div className="divide-y divide-hairline rounded-xl border border-hairline bg-menu">
      {app.bots.map(bot => <BotRow key={bot.id} app={app} bot={bot} refresh={refresh} ways={ways}/>)}
    </div>
    <p className="text-xs text-ink-secondary">{t("managed.skillsHint")}</p>
  </div>;
}
