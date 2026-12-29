import { ServiceConnectionDetail } from "./ServiceConnectionDetail";
import { Bell, MessageCircle, UsersRound } from "lucide-react";
import { AppDetailSection } from "./AppDetailSection";
import { AppDisconnect, ConnectionBlock, ConnectionList, ConnectionTips, ConnectionValue, HeroAction, RowAction } from "./DesktopConnections";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChannelConnectionState, ChannelLoginStatus, ChannelStatus, ImChannelId } from "../../shared/im-channels";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api } from "@/state/api";
import { useStoreDispatch } from "@/state/store-select";
import { useConnectorPackage } from "./ConnectorPackage";
import { AppCatalogRow } from "./AppCatalogRow";
import { FeishuTables } from "./FeishuTables";
import { Select } from "./Select";
import { Segmented, Switch, SETTINGS_INLINE_INPUT, SETTINGS_INPUT } from "./SettingsPrimitives";

export const IM_CHANNELS = ["weixin", "qq", "feishu"] as const;
export const IM_KEYWORDS = { weixin: "微信 weixin wechat", qq: "qq", feishu: "飞书 feishu lark" };

const recentChannels = new WeakMap<ReturnType<typeof useStoreDispatch>, Partial<Record<ImChannelId, { state: ChannelConnectionState; at: number }>>>();
const CHANNEL_REUSE_MS = 30_000;

export function useChannelStates(enabled: boolean, refreshKey: number) {
  const dispatch = useStoreDispatch();
  const [states, setStates] = useState<Partial<Record<ImChannelId, ChannelConnectionState>>>(() => {
    const recent = recentChannels.get(dispatch);
    const initial: Partial<Record<ImChannelId, ChannelConnectionState>> = {};
    const now = Date.now();
    for (const channel of IM_CHANNELS) {
      const entry = recent?.[channel];
      if (entry && now >= entry.at && now - entry.at < CHANNEL_REUSE_MS) initial[channel] = entry.state;
    }
    return initial;
  });
  const update = useCallback((channel: ImChannelId, state: ChannelConnectionState) => {
    const recent = recentChannels.get(dispatch) ?? {};
    if (state === "connected" || state === "disconnected") recent[channel] = { state, at: Date.now() };
    else delete recent[channel];
    recentChannels.set(dispatch, recent);
    setStates(previous => previous[channel] === state ? previous : { ...previous, [channel]: state });
  }, [dispatch]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timers = new Map<ImChannelId, ReturnType<typeof setTimeout>>();
    async function load(channel: ImChannelId) {
      const status = await api<ChannelStatus>(`/api/im-channels/${channel}`, { signal: controller.signal, timeoutMs: 15_000, background: true }).catch(() => null);
      if (controller.signal.aborted) return;
      const state = !status ? "failed" : status.enabled ? status.state : "disconnected";
      update(channel, state);
      if (state === "connecting" || state === "reconnecting") {
        timers.set(channel, setTimeout(() => void load(channel), 3000));
      }
    }
    for (const channel of IM_CHANNELS) void load(channel);
    return () => { controller.abort(); timers.forEach(clearTimeout); };
  }, [enabled, refreshKey, update]);
  return [states, update] as const;
}

function ChannelIcon({ channel, size }: { channel: ImChannelId; size: number }) {
  return <img src={`/app-logos/${channel}.png`} alt="" width={size} height={size} className="shrink-0 rounded-xl" />;
}

export function ImChannelRow({ channel, state, onOpen }: { channel: ImChannelId; state?: ChannelConnectionState; onOpen(): void }) {
  return <AppCatalogRow id={channel} name={t(`imChannels.${channel}`)} icon={<ChannelIcon channel={channel} size={40} />}
    externalState={state === "failed" ? "attention" : undefined} connected={state === "connected"} onOpen={onOpen}
    actionLabel={!state ? t("connectors.action.checkStatus") : undefined}
    statusLabel={state && state !== "disconnected" && state !== "connected" ? t(`imChannels.${state}`) : undefined} />;
}

export function ImChannelCard({ channel, onState }: { channel: ImChannelId; onState?(channel: ImChannelId, state: ChannelConnectionState): void }) {
  const connector = useConnectorPackage();
  const endpoint = `/api/im-channels/${channel}`;
  useActiveLocale();
  const [status, setStatus] = useState<ChannelStatus | null>(null);
  const current = status && (status.enabled ? status.state : "disconnected");
  useEffect(() => { if (current) onState?.(channel, current); }, [onState, channel, current]);
  const [manual, setManual] = useState(false);
  const [appId, setAppId] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [groupBot, setGroupBot] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [login, setLogin] = useState<ChannelLoginStatus>({ state: "idle" });
  const loginRef = useRef<ChannelLoginStatus>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const connection = useRef<AbortController | null>(null);
  const writing = useRef(false), version = useRef(0);

  useEffect(() => {
    const controller = new AbortController(); connection.current = controller;
    let timer: ReturnType<typeof setTimeout>, initial = true;
    const poll = async () => {
      const readVersion = version.current;
      try {
        if (!writing.current) {
          const [answer, loginAnswer] = await Promise.all([api<ChannelStatus>(endpoint, { signal: controller.signal, timeoutMs: 15_000, background: !initial }), channel !== "qq" ? api<ChannelLoginStatus>(endpoint + "/login", { signal: controller.signal, timeoutMs: 15_000, background: !initial }) : Promise.resolve<ChannelLoginStatus>({ state: "idle" })]);
          if (!controller.signal.aborted && readVersion === version.current) {
            if (loginAnswer.state === "confirmed" && loginRef.current.state !== "confirmed") {
              setAppId(answer.appId); setSecret(""); setPin("");
            }
            setStatus(answer); setLogin(loginAnswer); loginRef.current = loginAnswer;
            if (initial) { setAppId(answer.appId); setFailed(false); initial = false; }
          }
        }
      } catch { if (!controller.signal.aborted && initial) setFailed(true); }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 3000); }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); connection.current = null; const pending = loginRef.current; if (channel !== "qq" && pending.id && ["waiting", "scanned", "need-pin"].includes(pending.state)) void api(endpoint + "/login", { method: "DELETE", body: JSON.stringify({ id: pending.id }), timeoutMs: 5000 }).catch(() => {}); };
  }, [channel, endpoint]);

  async function change(path: string, method: string, body?: unknown): Promise<boolean> {
    const controller = connection.current;
    if (!controller || writing.current) return false;
    writing.current = true; version.current++; setBusy(true); setFailed(false);
    try {
      const answer = await api<ChannelStatus | ChannelLoginStatus>(endpoint + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: controller.signal, timeoutMs: 20_000 });
      if (controller.signal.aborted) return false;
      if ("accounts" in answer) {
        setStatus(answer);
        if (!path) { setAppId(answer.appId); setLogin({ state: "idle" }); loginRef.current = { state: "idle" }; }
      } else { setLogin(answer); loginRef.current = answer; } return true;
    } catch { if (!controller.signal.aborted && path !== "/tables") setFailed(true); return false; }
    finally { writing.current = false; if (!controller.signal.aborted) setBusy(false); }
  }

  const bots = (value: string | null, label: string, update: (id: string | null) => void, followReception = false, group = false) => (
    <Select aria-label={label} className="max-w-[220px]" value={value ?? ""} disabled={busy} onChange={event => update(event.target.value || null)}>
      {!group && <option value="">{t(followReception ? "imChannels.followReception" : "imChannels.defaultBot")}</option>}
      {status?.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
    </Select>
  );
  const name = t(`imChannels.${channel}`);
  const qq = channel === "qq";
  const qr = channel === "weixin" || (channel === "feishu" && !manual);
  const pendingLogin = login.id && ["waiting", "scanned", "need-pin"].includes(login.state);
  const last = status?.lastConversation;
  const feishuIssue = channel === "feishu" && manual && failed && appId.trim() && !/^cli_[0-9a-fA-F]{16}$/.test(appId.trim())
    ? "invalidId" : status?.feishuIssue;
  const [disconnect, setDisconnect] = useState<string>();
  const notifications = (qq || channel === "feishu") && status?.accounts.filter(a => !a.group);
  const issue = !!(feishuIssue || failed || status?.error || status?.state === "failed");
  const setup = t(qq ? "imChannels.qqSetup" : qr ? "appDetails.scan" : "imChannels.setup");
  const privacy = t(qq ? "imChannels.qqPrivacy" : channel === "feishu" ? "imChannels.base.privacy" : "imChannels.privacy");
  const openConsole = () => void openExternalLink(channel === "qq" ? "https://q.qq.com" : "https://open.feishu.cn/app");
  const connectButton = (primary = false) => qr
    ? <RowAction primary={primary} disabled={busy || !status} onClick={() => connector.connect(() => { setPin(""); void change("/login", "POST"); }, status?.enabled)}>{t(login.image ? "imChannels.newQr" : "imChannels.getQr")}</RowAction>
    : <RowAction primary={primary} disabled={busy || !status || !appId.trim() || (!secret && !(status.hasSecret && status.appId === appId.trim()))}
      onClick={() => connector.connect(() => void change("", "PUT", { appId, ...(secret ? { appSecret: secret } : {}) }).then(ok => { if (ok) setSecret(""); }), status?.enabled)}>{t("imChannels.connect")}</RowAction>;
  const hint = t(channel === "feishu" ? "imChannels.feishuLoginHint" : "imChannels.weixinLoginHint");
  const botName = (id: string | null | undefined) => status?.bots.find(bot => bot.id === id)?.name ?? t("imChannels.followReception");
  return <div data-app-tile={channel} data-im-channel={channel}>
    <ServiceConnectionDetail id={channel} kind="api" name={name} icon={<ChannelIcon channel={channel} size={56} />}
      connected={current === "connected"} pending={busy} attention={issue}
      label={issue ? undefined : current ? t(`imChannels.${current}`) : t("common.checking")}
      action={status?.enabled && <HeroAction quiet disabled={busy} onClick={() => setDisconnect(status.appId)}>{t("imChannels.disconnect")}</HeroAction>}
      capability={t("appDetails.messages")} description={t(qq ? "imChannels.qqScope" : channel === "feishu" ? "imChannels.base.scope" : "imChannels.scopeFor", { name })}
      tips={<AppDetailSection kind="tips"><ConnectionTips items={status?.enabled ? [privacy, setup] : [setup, privacy]} /></AppDetailSection>}>
    <ConnectionList>
      <ConnectionBlock kind="channel" icon={MessageCircle} title={t("appDetails.channel")} sub={name} connector
        expanded={!status?.enabled || !!pendingLogin || issue || login.state === "failed" || login.state === "expired" || undefined}
        label={issue ? t("desktopDetail.attention") : pendingLogin ? t(login.state === "waiting" ? "imChannels.waitingScan" : "imChannels.waitingConfirm")
          : status ? t(`imChannels.${status.state}`) : t(failed ? "desktopDetail.attention" : "common.checking")}
        tone={issue ? "attention" : status?.state === "connected" ? "ready" : pendingLogin || status?.enabled || !status ? "progress" : "neutral"}>
        {channel === "feishu" && <ConnectionValue label={t("imChannels.method")} control>
          <Segmented value={manual ? "manual" : "scan"} label={t("imChannels.method")} disabled={busy || !status} onChange={mode => void (async () => {
            if ((mode === "manual") === manual) return;
            if (pendingLogin && !await change("/login", "DELETE", { id: login.id })) return;
            setSecret(""); setAppId(status?.appId ?? ""); setFailed(false); setManual(mode === "manual");
          })()} options={[{ value: "scan", label: t("imChannels.scan") }, { value: "manual", label: t("imChannels.manual") }]} />
        </ConnectionValue>}
        {qr && <ConnectionValue label={t("imChannels.loginMethod")} sub={pendingLogin ? undefined : hint}
          actions={pendingLogin ? <RowAction disabled={busy} onClick={() => void change("/login", "DELETE", { id: login.id })}>{t("imChannels.cancelLogin")}</RowAction>
            : login.state === "expired" || login.state === "failed" || !status?.enabled || login.image ? connectButton(!status?.enabled) : undefined}>
          {t("imChannels.qrLogin")}
        </ConnectionValue>}
        {login.state !== "idle" && <div className="connection-value-body flex flex-col items-center gap-3" aria-live="polite">
          {login.image && <img src={login.image} alt={t(channel === "feishu" ? "imChannels.feishuQrAlt" : "imChannels.qrAlt")} width={224} height={224} className="max-w-full rounded-lg bg-white" />}
          <p>{channel === "feishu" && login.state === "waiting" ? t(login.image ? "imChannels.feishuWait" : "imChannels.generating") : t(`imChannels.login.${login.state}`)}</p>
          {login.state === "need-pin" && <div className="flex max-w-full items-center gap-2">
            <input type="password" className={SETTINGS_INLINE_INPUT} aria-label={t("imChannels.phonePin")} inputMode="numeric" maxLength={12} autoComplete="off" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ""))} disabled={busy} />
            <RowAction disabled={busy || !/^\d{4,12}$/.test(pin)} onClick={() => void change("/login/pin", "POST", { id: login.id, pin }).then(ok => { if (ok) setPin(""); })}>{t("imChannels.submitPin")}</RowAction>
          </div>}
        </div>}
        {!qr && <>
          <ConnectionValue label={t("imChannels.appId")} control actions={<RowAction onClick={openConsole}>{t("imChannels.console")}</RowAction>}>
            <input className={`${SETTINGS_INPUT} max-w-[240px] font-mono`} aria-label={t("imChannels.appId")} value={appId} onChange={event => setAppId(event.target.value)} disabled={busy || !status} maxLength={200} autoComplete="off" />
          </ConnectionValue>
          <ConnectionValue label={t("imChannels.secret")} control tone={feishuIssue ? "attention" : undefined}
            sub={feishuIssue ? t(`imChannels.feishu.${feishuIssue}`) : status?.hasSecret ? t("imChannels.savedSecret") : undefined}
            actions={connectButton()}>
            <input className={`${SETTINGS_INPUT} max-w-[240px]`} type="password" aria-label={t("imChannels.secret")} value={secret} onChange={event => setSecret(event.target.value)} disabled={busy || !status} autoComplete="new-password" maxLength={2000} />
          </ConnectionValue>
        </>}
        {!qq && status && !status.enabled && <ConnectionValue label={t("imChannels.reception")} control sub={t("imChannels.receptionHint")}>
          {bots(status.receptionBotId, t("imChannels.reception"), botId => void change("/reception", "PATCH", { botId }))}
        </ConnectionValue>}
        {status?.enabled && <>
          <ConnectionValue label={t("imChannels.connection")}
            sub={last ? t(`imChannels.reply.${last.reply}`, { time: new Date(last.receivedAt).toLocaleString() }) : t("imChannels.noExchange")}
            actions={<RowAction disabled={busy} onClick={() => connector.connect(() => void change("/reconnect", "POST"), true)}>{t("imChannels.reconnect")}</RowAction>}>
            {t(`imChannels.${status.state}`)}
          </ConnectionValue>
          {status.pendingReplies > 0 && <ConnectionValue label={t("imChannels.repliesLabel")} tone="attention"
            actions={<RowAction disabled={busy} onClick={() => void change("/retry-replies", "POST")}>{t("imChannels.retryReplies")}</RowAction>}>
            {t("imChannels.replies", { count: status.pendingReplies })}
          </ConnectionValue>}
        </>}
        {issue && <p role={feishuIssue === "retrying" ? "status" : "alert"} className="connection-value-body">{feishuIssue ? t(`imChannels.feishu.${feishuIssue}`) : t("imChannels.error")}</p>}
        {!status && !failed && <p role="status" className="connection-value-body">{t("imChannels.loading")}</p>}
      </ConnectionBlock>
      {status?.enabled && <>
        <ConnectionBlock kind="accounts" icon={UsersRound} title={t("imChannels.accounts")} sub={t("appDetails.paired", { count: status.accounts.length })}
          expanded={!!status.pendingPairings || !status.accounts.length || undefined}
          tone={status.pendingPairings ? "attention" : status.accounts.length ? "ready" : "neutral"}
          label={status.pendingPairings ? t("imChannels.pending", { count: status.pendingPairings }) : status.accounts.length ? t("appDetails.paired", { count: status.accounts.length }) : t("imChannels.notPaired")}>
          <p className="connection-value-body">{t(qq ? "imChannels.qqPair" : status.accounts.length ? "imChannels.extraPair" : "imChannels.pairHint")}</p>
          <ConnectionValue label={t("imChannels.reception")} control sub={t("imChannels.receptionHint")}>
            {bots(status.receptionBotId, t("imChannels.reception"), botId => void change("/reception", "PATCH", { botId }))}
          </ConnectionValue>
          {qq && <ConnectionValue label={t("imChannels.qqTarget")} control>
            <Select aria-label={t("imChannels.qqTarget")} size="sm" className="max-w-[220px]" disabled={busy} value={groupBot ?? ""} onChange={event => setGroupBot(event.target.value || null)}>
              <option value="">{t("imChannels.qqPrivate")}</option>
              {status.bots.map(bot => <option value={bot.id} key={bot.id}>{t("imChannels.qqGroup", { name: bot.name })}</option>)}
            </Select>
          </ConnectionValue>}
          <ConnectionValue label={t("imChannels.pairCode")} control sub={t("imChannels.pending", { count: status.pendingPairings })}
            actions={<RowAction disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void change("/pair", "POST", { code, ...(qq && groupBot ? { groupBotId: groupBot } : {}) }).then(ok => { if (ok) { setCode(""); setGroupBot(null); } })}>{t("imChannels.pair")}</RowAction>}>
            <input className={SETTINGS_INLINE_INPUT} aria-label={t("imChannels.pairCode")} value={code} inputMode="numeric" maxLength={6} autoComplete="off" disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} />
          </ConnectionValue>
          {status.accounts.map(account => <ConnectionValue key={account.id} label={t("imChannels.account")} mono={!account.group}
            sub={account.group ? t("imChannels.qqGroup", { name: account.openId.replace(/^group:/, "").slice(-12) }) : botName(account.botId)}
            actions={<>
              <Select aria-label={t("imChannels.accountBot", { account: account.openId })} size="sm" className="max-w-[150px]" disabled={busy} value={account.botId ?? ""} onChange={event => void change(`/accounts/${account.id}`, "PATCH", { botId: event.target.value || null })}>
                <option value="">{t("imChannels.followReception")}</option>
                {status.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
              </Select>
              <RowAction disabled={busy} onClick={() => void change(`/accounts/${account.id}`, "DELETE")}>{t("imChannels.revoke")}</RowAction>
            </>}>
            {account.group ? t("imChannels.qqGroup", { name: account.openId.replace(/^group:/, "").slice(-12) }) : account.openId}
          </ConnectionValue>)}
          {status.accounts.length === 0 && <p className="connection-value-body">{t("imChannels.empty")}</p>}
        </ConnectionBlock>
        {channel === "feishu" && <FeishuTables key={status.appId} status={status} busy={busy} change={change} />}
        {notifications && notifications.length > 0 && <ConnectionBlock kind="notify" icon={Bell} title={t("appDetails.notifyTitle")}
          sub={t("appDetails.notify", { count: notifications.filter(a => a.notifyBotId).length })}
          tone={notifications.some(a => a.notifyBotId) ? "ready" : "neutral"}
          label={t(notifications.some(a => a.notifyBotId) ? "apps.connected" : "apps.detail.disconnected")}>
          {notifications.map(account => <ConnectionValue key={account.id} label={account.openId} className="truncate"
            sub={t(!(account.routedBotId ?? account.botId) ? "imChannels.qqChoose" : qq ? "imChannels.qqNotifyHint" : "imChannels.feishuNotifyHint")}
            actions={<Switch aria-label={t("imChannels.qqNotify") + " · " + account.openId} checked={Boolean(account.notifyBotId)} disabled={busy || !(account.routedBotId ?? account.botId)}
              onClick={() => void change("/notifications", "PATCH", { accountId: account.id, botId: account.notifyBotId ? null : account.routedBotId ?? account.botId })} />}>
            {botName(account.routedBotId ?? account.botId)}
          </ConnectionValue>)}
        </ConnectionBlock>}
      </>}
    </ConnectionList>
    </ServiceConnectionDetail>
    {disconnect !== undefined && status?.enabled && <AppDisconnect name={name} disabled={busy || disconnect !== status.appId}
      body={channel === "feishu" ? t("appDetails.feishuDisconnect") : t("appDetails.channelDisconnect", { name })} onCancel={() => setDisconnect(undefined)}
      onConfirm={() => { setDisconnect(undefined); void change("", "DELETE").then(ok => { if (ok) setSecret(""); }); }} />}
  </div>;
}
