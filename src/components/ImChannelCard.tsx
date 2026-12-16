import { useEffect, useRef, useState } from "react";
import type { ChannelConnectionState, ChannelLoginStatus, ChannelStatus, ImChannelId } from "../../shared/im-channels";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api } from "@/state/api";
import { AppCatalogRow } from "./AppCatalogRow";
import { Select } from "./Select";
import { SettingRow, SettingsGroup, SettingsLook, SettingsRows, SETTINGS_INLINE_INPUT, SETTINGS_INPUT } from "./SettingsPrimitives";

export const IM_CHANNELS = ["weixin", "qq", "feishu"] as const;
export const IM_KEYWORDS = { weixin: "微信 weixin wechat", qq: "qq", feishu: "飞书 feishu lark" };

export function useChannelStates(enabled: boolean, refreshKey: number) {
  const [states, setStates] = useState<Partial<Record<ImChannelId, ChannelConnectionState>>>({});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timers = new Map<ImChannelId, ReturnType<typeof setTimeout>>();
    async function load(channel: ImChannelId) {
      const status = await api<ChannelStatus>(`/api/im-channels/${channel}`, { signal: controller.signal, timeoutMs: 15_000, background: true }).catch(() => null);
      if (controller.signal.aborted) return;
      const state = !status ? "failed" : status.enabled ? status.state : "disconnected";
      setStates(previous => ({ ...previous, [channel]: state }));
      if (state === "connecting" || state === "reconnecting") {
        timers.set(channel, setTimeout(() => void load(channel), 3000));
      }
    }
    for (const channel of IM_CHANNELS) void load(channel);
    return () => { controller.abort(); timers.forEach(clearTimeout); };
  }, [enabled, refreshKey]);
  return states;
}

function ChannelIcon({ channel, size }: { channel: ImChannelId; size: number }) {
  return <img src={`/app-logos/${channel}.png`} alt="" width={size} height={size} className="shrink-0 rounded-xl" />;
}

export function ImChannelRow({ channel, state, onOpen }: { channel: ImChannelId; state?: ChannelConnectionState; onOpen(): void }) {
  return <AppCatalogRow id={channel} name={t(`imChannels.${channel}`)} icon={<ChannelIcon channel={channel} size={40} />}
    connected={state === "connected"} onOpen={onOpen}
    statusLabel={!state ? t("imChannels.loading") : state === "disconnected" || state === "connected" ? undefined : t(`imChannels.${state}`)} />;
}

export function ImChannelCard({ channel }: { channel: ImChannelId }) {
  const endpoint = `/api/im-channels/${channel}`;
  useActiveLocale();
  const [status, setStatus] = useState<ChannelStatus | null>(null);
  const [appId, setAppId] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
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
          const [answer, loginAnswer] = await Promise.all([api<ChannelStatus>(endpoint, { signal: controller.signal, timeoutMs: 15_000, background: !initial }), channel === "weixin" ? api<ChannelLoginStatus>(endpoint + "/login", { signal: controller.signal, timeoutMs: 15_000, background: !initial }) : Promise.resolve<ChannelLoginStatus>({ state: "idle" })]);
          if (!controller.signal.aborted && readVersion === version.current) {
            setStatus(answer); setLogin(loginAnswer); loginRef.current = loginAnswer;
            if (initial) { setAppId(answer.appId); setFailed(false); initial = false; }
          }
        }
      } catch { if (!controller.signal.aborted && initial) setFailed(true); }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 3000); }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); connection.current = null; const pending = loginRef.current; if (channel === "weixin" && pending.id && ["waiting", "scanned", "need-pin"].includes(pending.state)) void api(endpoint + "/login", { method: "DELETE", body: JSON.stringify({ id: pending.id }), timeoutMs: 5000 }).catch(() => {}); };
  }, [channel, endpoint]);

  async function change(path: string, method: string, body?: unknown): Promise<boolean> {
    const controller = connection.current;
    if (!controller || writing.current) return false;
    writing.current = true; version.current++; setBusy(true); setFailed(false);
    try {
      const answer = await api<ChannelStatus | ChannelLoginStatus>(endpoint + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: controller.signal, timeoutMs: 20_000 });
      if (controller.signal.aborted) return false;
      if ("accounts" in answer) { setStatus(answer); setAppId(answer.appId); } else { setLogin(answer); loginRef.current = answer; } return true;
    } catch { if (!controller.signal.aborted) setFailed(true); return false; }
    finally { writing.current = false; if (!controller.signal.aborted) setBusy(false); }
  }

  const bots = (value: string | null, label: string, update: (id: string | null) => void, followReception = false) => (
    <Select aria-label={label} className="max-w-[220px]" value={value ?? ""} disabled={busy} onChange={event => update(event.target.value || null)}>
      <option value="">{t(followReception ? "imChannels.followReception" : "imChannels.defaultBot")}</option>
      {status?.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
    </Select>
  );
  const name = t(`imChannels.${channel}`);
  return <SettingsLook.Provider value={true}><div className="flex flex-col gap-6" data-im-channel={channel}>
    <div className="flex flex-wrap items-center gap-3">
      <ChannelIcon channel={channel} size={56} />
      <div className="min-w-36 flex-1">
        <h2 className="text-[20px] font-semibold text-ink">{name}</h2>
        <p className="mt-1 text-[13px] text-ink-secondary">{t("imChannels.scopeFor", { name })}</p>
      </div>
      {channel !== "weixin" && <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" onClick={() => void openExternalLink(channel === "qq" ? "https://q.qq.com" : "https://open.feishu.cn/app")}>{t("imChannels.console")}</button>}
    </div>
    <SettingsGroup footnote={t(channel === "feishu" ? "imChannels.setup" : channel === "weixin" ? "imChannels.weixinSetup" : "imChannels.qqSetup")}>
      <SettingsRows>
        {channel !== "weixin" && <><SettingRow title={t("imChannels.appId")}><input className={`${SETTINGS_INPUT} max-w-[260px]`} aria-label={t("imChannels.appId")} value={appId} onChange={event => setAppId(event.target.value)} disabled={busy || !status} maxLength={200} autoComplete="off" /></SettingRow>
        <SettingRow title={t("imChannels.secret")} subtitle={status?.hasSecret ? t("imChannels.savedSecret") : undefined}>
          <input className={`${SETTINGS_INPUT} max-w-[260px]`} type="password" aria-label={t("imChannels.secret")} value={secret} onChange={event => setSecret(event.target.value)} disabled={busy || !status} autoComplete="new-password" maxLength={2000} />
        </SettingRow>
        </>}
        {channel === "weixin" && <>
          <SettingRow title={t("imChannels.weixinLogin")} subtitle={t("imChannels.weixinLoginHint")}>
            <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !status} onClick={() => void change("/login", "POST")}>{t(login.image ? "imChannels.newQr" : "imChannels.getQr")}</button>
          </SettingRow>
          {login.state !== "idle" && <div className="flex flex-col items-center gap-3 p-4" aria-live="polite">
            {login.image && <img src={login.image} alt={t("imChannels.qrAlt")} width={208} height={208} className="rounded-lg bg-white" />}
            <p className="text-[13px] text-ink-secondary">{t(`imChannels.login.${login.state}`)}</p>
            {login.state === "need-pin" && <div className="flex max-w-full items-center gap-2">
              <input type="password" className={SETTINGS_INLINE_INPUT} aria-label={t("imChannels.phonePin")} inputMode="numeric" maxLength={12} autoComplete="off" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, ""))} disabled={busy} />
              <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !/^\d{4,12}$/.test(pin)} onClick={() => void change("/login/pin", "POST", { id: login.id, pin }).then(ok => { if (ok) setPin(""); })}>{t("imChannels.submitPin")}</button>
            </div>}
            {login.id && ["waiting", "scanned", "need-pin"].includes(login.state) && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy} onClick={() => void change("/login", "DELETE", { id: login.id })}>{t("imChannels.cancelLogin")}</button>}
          </div>}
        </>}
        <SettingRow title={t("imChannels.connection")} subtitle={t(`imChannels.${status?.state ?? "disconnected"}`)}>
          <div data-settings-drop="" className="flex flex-wrap gap-2">
          {channel !== "weixin" && <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !status || !appId.trim() || (!secret && !(status.hasSecret && status.appId === appId.trim()))}
            onClick={() => void change("", "PUT", { appId, ...(secret ? { appSecret: secret } : {}) }).then(ok => { if (ok) setSecret(""); })}>{t("imChannels.connect")}</button>}
          {status?.enabled && <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => void change("/reconnect", "POST")}>{t("imChannels.reconnect")}</button>}
          {status?.enabled && <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => void change("", "DELETE").then(ok => { if (ok) setSecret(""); })}>{t("imChannels.disconnect")}</button>}
          </div>
        </SettingRow>
        {status?.enabled && <SettingRow title={t("imChannels.reception")} subtitle={t("imChannels.receptionHint")}>
          {bots(status.receptionBotId, t("imChannels.reception"), botId => void change("/reception", "PATCH", { botId }))}
        </SettingRow>}
      </SettingsRows>
      {(failed || status?.error || status?.state === "failed") && <p role="alert" className="px-4 text-[12px] leading-4 text-ink-secondary">{t("imChannels.error")}</p>}
      {!status && !failed && <p role="status" className="px-4 text-[12px] text-ink-secondary">{t("imChannels.loading")}</p>}
    </SettingsGroup>
    {status?.enabled && <SettingsGroup label={`${t(`imChannels.${channel}`)} · ${t("imChannels.accounts")}`} description={t("imChannels.pairHint")} footnote={t("imChannels.privacy")}>
      <SettingsRows>
        <SettingRow title={t("imChannels.pairCode")} subtitle={t("imChannels.pending", { count: status.pendingPairings })}>
          <input className={SETTINGS_INLINE_INPUT} aria-label={t("imChannels.pairCode")} value={code} inputMode="numeric" maxLength={6} autoComplete="off" disabled={busy} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} />
          <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void change("/pair", "POST", { code }).then(ok => { if (ok) setCode(""); })}>{t("imChannels.pair")}</button>
        </SettingRow>
        {status.accounts.map(account => <SettingRow key={account.id} title={account.openId} className="break-all">
          {bots(account.botId, t("imChannels.accountBot", { account: account.openId }), botId => void change(`/accounts/${account.id}`, "PATCH", { botId }), true)}
          <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => void change(`/accounts/${account.id}`, "DELETE")}>{t("imChannels.revoke")}</button>
        </SettingRow>)}
        {status.accounts.length === 0 && <SettingRow title={t("imChannels.empty")}>{null}</SettingRow>}
        {status.pendingReplies > 0 && <SettingRow title={t("imChannels.replies", { count: status.pendingReplies })}>
          <button type="button" className="ui-button ui-button-sm shrink-0 whitespace-nowrap rounded-full" disabled={busy} onClick={() => void change("/retry-replies", "POST")}>{t("imChannels.retryReplies")}</button>
        </SettingRow>}
      </SettingsRows>
    </SettingsGroup>}
  </div></SettingsLook.Provider>;
}
