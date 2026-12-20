import { Table2 } from "lucide-react";
import { ConnectionRow } from "./DesktopConnections";
import { useState } from "react";
import type { ChannelStatus } from "../../shared/im-channels";
import { t } from "@/lib/i18n";
import { Select } from "./Select";
import { Switch, SettingRow, SettingsGroup, SettingsRows, SETTINGS_INPUT } from "./SettingsPrimitives";

export function FeishuTables({ status, busy, change }: {
  status: ChannelStatus;
  busy: boolean;
  change(path: string, method: string, body: unknown): Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [botId, setBot] = useState("");
  const [accountId, setAccount] = useState("");
  const [writable, setWritable] = useState(false);
  const [failed, setFailed] = useState(false);
  const accounts = status.accounts.filter(item => item.routedBotId === botId);
  function reset() {
    setUrl(""); setName(""); setBot(""); setAccount(""); setWritable(false); setFailed(false); setAdding(false);
  }
  async function save() {
    if (await change("/tables", "POST", { url: url.trim(), name: name.trim(), botId, accountId: accountId || undefined, writable, appId: status.appId })) reset();
    else setFailed(true);
  }
  const count = status.tables?.length ?? 0;
  return <ConnectionRow title={t("imChannels.base.title")} icon={Table2} tone={failed ? "attention" : count ? "ready" : "neutral"}
    expanded={failed || adding} label={t("appDetails.tables", { count })}>
    <SettingsGroup description={t("imChannels.base.intro")}>
      <SettingsRows>
        {status.tables?.map(table => {
          const bot = status.bots.find(item => item.id === table.botId);
          const account = status.accounts.find(item => item.id === table.accountId && item.routedBotId === table.botId);
          const target = table.accountId ? account?.openId ?? t("imChannels.base.missing") : t("imChannels.base.local");
          return <SettingRow key={table.id} title={table.name} className="break-all"
            subtitle={[table.tableId, bot?.name ?? t("imChannels.base.missing"), target, t(table.writable ? "imChannels.base.editable" : "imChannels.base.readOnly")].join(" · ")}>
            <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy}
              onClick={async () => setFailed(!await change("/tables", "DELETE", { id: table.id }))}>{t("imChannels.base.revoke")}</button>
          </SettingRow>;
        })}
        {adding && <>
          <SettingRow title={t("imChannels.base.name")}><input className={SETTINGS_INPUT} disabled={busy} aria-label={t("imChannels.base.name")} value={name} maxLength={64} onChange={e => setName(e.target.value)} /></SettingRow>
          <SettingRow title={t("imChannels.base.url")}><input className={SETTINGS_INPUT} disabled={busy} aria-label={t("imChannels.base.url")} placeholder="https://…feishu.cn/base/…?table=tbl…" autoComplete="off" value={url} maxLength={2048} onChange={e => setUrl(e.target.value)} /></SettingRow>
          <SettingRow title={t("imChannels.base.bot")}>
            <Select className="max-w-[220px]" disabled={busy} aria-label={t("imChannels.base.bot")} value={botId} onChange={e => { setBot(e.target.value); setAccount(""); }}>
              <option value="">{t("imChannels.base.select")}</option>
              {status.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
            </Select>
          </SettingRow>
          <SettingRow title={t("imChannels.base.account")}>
            <Select className="max-w-[220px]" aria-label={t("imChannels.base.account")} disabled={busy || !accounts.length} value={accountId} onChange={e => setAccount(e.target.value)}>
              <option value="">{t("imChannels.base.local")}</option>
              {accounts.map(account => <option key={account.id} value={account.id}>{account.openId}</option>)}
            </Select>
          </SettingRow>
          <SettingRow title={t("imChannels.base.write")} subtitle={t("imChannels.base.confirm")}>
            <Switch aria-label={t("imChannels.base.write")} disabled={busy} checked={writable} onClick={() => setWritable(!writable)} />
          </SettingRow>
        </>}
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
          {adding ? <>
            <button type="button" disabled={busy} className="ui-button ui-button-sm rounded-full" onClick={reset}>{t("imChannels.base.cancel")}</button>
            <button type="button" disabled={busy || !botId || !name.trim() || !url.trim() || Boolean(accountId && !accounts.some(item => item.id === accountId))}
              className="ui-button ui-button-sm ui-button-primary rounded-full" onClick={() => void save()}>{t("imChannels.base.check")}</button>
          </> : <button type="button" disabled={busy || !status.hasSecret} className="ui-button ui-button-sm rounded-full" onClick={() => setAdding(true)}>{t("imChannels.base.add")}</button>}
        </div>
      </SettingsRows>
      {failed && <p role="alert" className="px-4 text-[12px] text-ink-secondary">{t("imChannels.base.error")}</p>}
    </SettingsGroup>
  </ConnectionRow>;
}
