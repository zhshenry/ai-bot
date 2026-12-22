import { Bell, MessageCircle, UsersRound } from "lucide-react";
import { AppDetailSection } from "./AppDetailSection";
import { AppDisconnect, CapabilityLine, ConnectionList, ConnectionRow, ConnectionTips } from "./DesktopConnections";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChannelConnectionState, ChannelLoginStatus, ChannelStatus, ImChannelId } from "../../shared/im-channels";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api } from "@/state/api";
import { ConnectorActions, useConnectorPackage } from "./ConnectorPackage";
import { AppCatalogRow } from "./AppCatalogRow";
import { FeishuTables } from "./FeishuTables";
import { Select } from "./Select";
import { Switch, SettingRow, SettingsGroup, SettingsLook, SettingsRows, SETTINGS_INLINE_INPUT, SETTINGS_INPUT } from "./SettingsPrimitives";

export const IM_CHANNELS = ["weixin", "qq", "feishu"] as const;
export const IM_KEYWORDS = { weixin: "微信 weixin wechat", qq: "qq", feishu: "飞书 feishu lark" };

export function useChannelStates(enabled: boolean, refreshKey: number) {
  const [states, setStates] = useState<Partial<Record<ImChannelId, ChannelConnectionState>>>({});
  const update = useCallback((channel: ImChannelId, state: ChannelConnectionState) => {
    setStates(previous => previous[channel] === state ? previous : { ...previous, [channel]: state });
  }, []);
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
    statusLabel={!state ? t("imChannels.loading") : state === "disconnected" || state === "connected" ? undefined : t(`imChannels.${state}`)} />;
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
  const connect = qr ? <button data-app-action={!status?.enabled || undefined} type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !status} onClick={() => connector.connect(() => { setPin(""); void change("/login", "POST"); }, status?.enabled)}>{t(login.image ? "imChannels.newQr" : "imChannels.getQr")}</button>
    : <button data-app-action={!status?.enabled || undefined} type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !status || !appId.trim() || (!secret && !(status.hasSecret && status.appId === appId.trim()))}
      onClick={() => connector.connect(() => void change("", "PUT", { appId, ...(secret ? { appSecret: secret } : {}) }).then(ok => { if (ok) setSecret(""); }), status?.enabled)}>{t("imChannels.connect")}</button>;
  return <SettingsLook.Provider value={true}><div className="flex flex-col gap-5" data-im-channel={channel}>
    <div className="flex flex-wrap items-center gap-3">
      <ChannelIcon channel={channel} size={56} />
      <div className="min-w-0 flex-auto">
        <h2 className="max-sm:text-[16px] text-[20px] font-semibold text-ink">{name}</h2>
      </div>
      <ConnectorActions>{status?.enabled
        ? <button type="button" data-app-action className="bg-menu! text-ink! border-hairline! hover:bg-control!" disabled={busy} onClick={() => setDisconnect(status.appId)}>{t("imChannels.disconnect")}</button>
        : connect}</ConnectorActions>
    </div>
    <AppDetailSection kind="capabilities">
      <CapabilityLine title={t("appDetails.messages")} line={qq ? t("imChannels.qqScope") : channel === "feishu" ? t("imChannels.base.scope") : t("imChannels.scopeFor", { name })} />
    </AppDetailSection>
    <AppDetailSection kind="status">
      {channel !== "weixin" && <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" onClick={() => void openExternalLink(channel === "qq" ? "https://q.qq.com" : "https://open.feishu.cn/app")}>{t("imChannels.console")}</button>}
      <ConnectionList connector>
        <ConnectionRow icon={MessageCircle} title={t("appDetails.channel")}
          expanded={!status?.enabled || !!pendingLogin || issue || login.state === "failed" || login.state === "expired"}
          label={status ? t(`imChannels.${status.state}`) : t(failed ? "desktopDetail.attention" : "common.checking")}
          tone={issue ? "attention" : status?.state === "connected" ? "ready" : status?.enabled || !status ? "progress" : "neutral"}>
          <SettingsGroup>
            <SettingsRows>
              {channel === "feishu" && <div className="flex gap-1 px-4 py-3">
                {([false, true] as const).map(mode => <button type="button" key={String(mode)} aria-pressed={manual === mode}
                  className={`ui-button ui-button-sm rounded-full ${manual === mode ? "ui-button-primary" : ""}`}
                  disabled={busy || !status} onClick={async () => {
                    if (manual === mode) return;
                    if (pendingLogin && !await change("/login", "DELETE", { id: login.id })) return;
                    setSecret(""); setAppId(status?.appId ?? ""); setFailed(false); setManual(mode);
                  }}>{t(mode ? "imChannels.manual" : "imChannels.scan")}</button>)}
              </div>}
              {!qq && status && !status.enabled && <SettingRow title={t("imChannels.reception")} subtitle={t("imChannels.receptionHint")}>
                {bots(status.receptionBotId, t("imChannels.reception"), botId => void change("/reception", "PATCH", { botId }))}
              </SettingRow>}
              {!qr && <><SettingRow title={t("imChannels.appId")}><input className={`${SETTINGS_INPUT} max-w-[260px]`} aria-label={t("imChannels.appId")} value={appId} onChange={event => setAppId(event.target.value)} disabled={busy || !status} maxLength={200} autoComplete="off" /></SettingRow>
              <SettingRow title={t("imChannels.secret")} subtitle={status?.hasSecret ? t("imChannels.savedSecret") : undefined}>
                <input className={`${SETTINGS_INPUT} max-w-[260px]`} type="password" aria-label={t("imChannels.secret")} value={secret} onChange={event => setSecret(event.target.value)} disabled={busy || !status} autoComplete="new-password" maxLength={2000} />
              </SettingRow>
              </>}
              {qr && <>
                <SettingRow title={t(channel === "feishu" ? "imChannels.feishuLogin" : "imChannels.weixinLogin")} subtitle={t(channel === "feishu" ? "imChannels.feishuLoginHint" : "imChannels.weixinLoginHint")}>
                  {status?.enabled ? connect : null}
                </SettingRow>
                {login.state !== "idle" && <div className="flex flex-col items-center gap-3 p-4" aria-live="polite">
                  {login.image && <img src={login.image} alt={t(channel === "feishu" ? "imChannels.feishuQrAlt" : "imChannels.qrAlt")} width={224} height={224} className="max-w-full rounded-lg bg-white" />}
                  <p className="text-[13px] text-ink-secondary">{channel === "feishu" && login.state === "waiting" ? t(login.image ? "imChannels.feishuWait" : "imChannels.generating") : t(`imChannels.login.${login.state}`)}</p>
                  {login.state === "need-pin" && <div className="flex max-w-full items-center gap-2">
                    <input type="password" className={SETTINGS_INLINE_INPUT} aria-label={t("imChannels.phonePin")} inputMode="numeric" maxLength={12} autoComplete="off" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ""))} disabled={busy} />
                    <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !/^\d{4,12}$/.test(pin)} onClick={() => void change("/login/pin", "POST", { id: login.id, pin }).then(ok => { if (ok) setPin(""); })}>{t("imChannels.submitPin")}</button>
                  </div>}
                  {pendingLogin && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy} onClick={() => void change("/login", "DELETE", { id: login.id })}>{t("imChannels.cancelLogin")}</button>}
                </div>}
              </>}
              {status?.enabled && <SettingRow title={t("imChannels.connection")} subtitle={t(`imChannels.${status.state}`)}>
                <div data-settings-drop="" className="flex flex-wrap gap-2">
                  {!qr && connect}
                  <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => connector.connect(() => void change("/reconnect", "POST"), true)}>{t("imChannels.reconnect")}</button>
                </div>
              </SettingRow>}
              {status?.enabled && !qq && <SettingRow title={t("imChannels.lastExchange")} subtitle={last ? t(`imChannels.reply.${last.reply}`, { time: new Date(last.receivedAt).toLocaleString() }) : t("imChannels.noExchange")}>{null}</SettingRow>}
            </SettingsRows>
          </SettingsGroup>
        </ConnectionRow>
        {status?.enabled && <>
          <ConnectionRow icon={UsersRound} title={t("imChannels.accounts")}
            tone={status.pendingPairings ? "attention" : status.accounts.length ? "ready" : "neutral"}
            label={status.pendingPairings ? t("imChannels.pending", { count: status.pendingPairings }) : status.accounts.length ? t("appDetails.paired", { count: status.accounts.length }) : t("imChannels.notPaired")}
            expanded={!!status.pendingPairings || !status.accounts.length}>
            <SettingsGroup description={t(qq ? "imChannels.qqPair" : status.accounts.length ? "imChannels.extraPair" : "imChannels.pairHint")}>
              <SettingsRows>
                <SettingRow title={t("imChannels.reception")} subtitle={t("imChannels.receptionHint")}>
                  {bots(status.receptionBotId, t("imChannels.reception"), botId => void change("/reception", "PATCH", { botId }))}
                </SettingRow>
                {qq && <SettingRow title={t("imChannels.qqTarget")}>
                  <Select aria-label={t("imChannels.qqTarget")} className="max-w-[220px]" disabled={busy} value={groupBot ?? ""} onChange={event => setGroupBot(event.target.value || null)}>
                    <option value="">{t("imChannels.qqPrivate")}</option>
                    {status.bots.map(bot => <option value={bot.id} key={bot.id}>{t("imChannels.qqGroup", { name: bot.name })}</option>)}
                  </Select>
                </SettingRow>}
                <SettingRow title={t("imChannels.pairCode")} subtitle={t("imChannels.pending", { count: status.pendingPairings })}>
                  <input className={SETTINGS_INLINE_INPUT} aria-label={t("imChannels.pairCode")} value={code} inputMode="numeric" maxLength={6} autoComplete="off" disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} />
                  <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void change("/pair", "POST", { code, ...(qq && groupBot ? { groupBotId: groupBot } : {}) }).then(ok => { if (ok) { setCode(""); setGroupBot(null); } })}>{t("imChannels.pair")}</button>
                </SettingRow>
                {status.accounts.map(account => <SettingRow key={account.id} title={account.group ? t("imChannels.qqGroup", { name: account.openId.replace(/^group:/, "").slice(-12) }) : account.openId} className="break-all">
                  {bots(account.botId, t("imChannels.accountBot", { account: account.openId }), botId => void change(`/accounts/${account.id}`, "PATCH", { botId }), true, account.group)}
                  <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => void change(`/accounts/${account.id}`, "DELETE")}>{t("imChannels.revoke")}</button>
                </SettingRow>)}
                {status.accounts.length === 0 && <SettingRow title={t("imChannels.empty")}>{null}</SettingRow>}
              </SettingsRows>
            </SettingsGroup>
          </ConnectionRow>
          {channel === "feishu" && <FeishuTables key={status.appId} status={status} busy={busy} change={change} />}
          {notifications && notifications.length > 0 && <ConnectionRow icon={Bell} title={t("appDetails.notifyTitle")}
            tone={notifications.some(a => a.notifyBotId) ? "ready" : "neutral"}
            label={t("appDetails.notify", { count: notifications.filter(a => a.notifyBotId).length })}>
            <SettingsRows>
              {notifications.map(account => <SettingRow key={account.id} title={account.openId} subtitle={t(!(account.routedBotId ?? account.botId) ? "imChannels.qqChoose" : qq ? "imChannels.qqNotifyHint" : "imChannels.feishuNotifyHint")}>
                <Switch aria-label={t("imChannels.qqNotify") + " · " + account.openId} checked={Boolean(account.notifyBotId)} disabled={busy || !(account.routedBotId ?? account.botId)}
                  onClick={() => void change("/notifications", "PATCH", { accountId: account.id, botId: account.notifyBotId ? null : account.routedBotId ?? account.botId })} />
              </SettingRow>)}
            </SettingsRows>
          </ConnectionRow>}
        </>}
      </ConnectionList>
      {issue && <p role={feishuIssue === "retrying" ? "status" : "alert"} className="px-4 text-[12px] leading-4 text-ink-secondary">
        {feishuIssue ? t(`imChannels.feishu.${feishuIssue}`) : t("imChannels.error")}
      </p>}
      {!status && !failed && <p role="status" className="px-4 text-[12px] text-ink-secondary">{t("imChannels.loading")}</p>}
      {status && status.pendingReplies > 0 && <SettingRow title={t("imChannels.replies", { count: status.pendingReplies })}>
        <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => void change("/retry-replies", "POST")}>{t("imChannels.retryReplies")}</button>
      </SettingRow>}
    </AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips items={status?.enabled ? [privacy, setup] : [setup, privacy]} /></AppDetailSection>
    {disconnect !== undefined && status?.enabled && <AppDisconnect name={name} disabled={busy || disconnect !== status.appId}
      body={channel === "feishu" ? t("appDetails.feishuDisconnect") : t("appDetails.channelDisconnect", { name })} onCancel={() => setDisconnect(undefined)}
      onConfirm={() => { setDisconnect(undefined); void change("", "DELETE").then(ok => { if (ok) setSecret(""); }); }} />}
  </div></SettingsLook.Provider>;
}
