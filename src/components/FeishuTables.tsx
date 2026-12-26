import { Table2 } from "lucide-react";
import { ConnectionBlock, ConnectionValue, RowAction } from "./DesktopConnections";
import { useState } from "react";
import type { ChannelStatus } from "../../shared/im-channels";
import { t } from "@/lib/i18n";
import { Select } from "./Select";
import { Switch, SETTINGS_INPUT } from "./SettingsPrimitives";

const FIELD = SETTINGS_INPUT + " max-w-[240px]";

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
  return <ConnectionBlock kind="tables" icon={Table2} title={t("imChannels.base.title")} expanded={failed || adding || undefined}
    tone={failed ? "attention" : count ? "ready" : "neutral"}
    label={t(failed ? "desktopDetail.attention" : "appDetails.tables", { count })}>
    <p className="connection-value-body">{t("imChannels.base.intro")}</p>
    {status.tables?.map(table => {
      const bot = status.bots.find(item => item.id === table.botId);
      const account = status.accounts.find(item => item.id === table.accountId && item.routedBotId === table.botId);
      const target = table.accountId ? account?.openId ?? t("imChannels.base.missing") : t("imChannels.base.local");
      return <ConnectionValue key={table.id} label={table.name} data={{ "data-table-id": table.id, title: table.tableId }}
        sub={[bot?.name ?? t("imChannels.base.missing"), target].join(" · ")}
        actions={<RowAction disabled={busy} onClick={async () => setFailed(!await change("/tables", "DELETE", { id: table.id }))}>{t("imChannels.base.revoke")}</RowAction>}>
        {t(table.writable ? "imChannels.base.editable" : "imChannels.base.readOnly")}
      </ConnectionValue>;
    })}
    {adding ? <>
      <ConnectionValue label={t("imChannels.base.name")} control>
        <input className={FIELD} disabled={busy} aria-label={t("imChannels.base.name")} value={name} maxLength={64} onChange={e => setName(e.target.value)} />
      </ConnectionValue>
      <ConnectionValue label={t("imChannels.base.url")} control>
        <input className={FIELD} disabled={busy} aria-label={t("imChannels.base.url")} placeholder="https://…feishu.cn/base/…?table=tbl…" autoComplete="off" value={url} maxLength={2048} onChange={e => setUrl(e.target.value)} />
      </ConnectionValue>
      <ConnectionValue label={t("imChannels.base.bot")} control>
        <Select size="sm" className="max-w-[220px]" disabled={busy} aria-label={t("imChannels.base.bot")} value={botId} onChange={e => { setBot(e.target.value); setAccount(""); }}>
          <option value="">{t("imChannels.base.select")}</option>
          {status.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
        </Select>
      </ConnectionValue>
      <ConnectionValue label={t("imChannels.base.account")} control>
        <Select size="sm" className="max-w-[220px]" aria-label={t("imChannels.base.account")} disabled={busy || !accounts.length} value={accountId} onChange={e => setAccount(e.target.value)}>
          <option value="">{t("imChannels.base.local")}</option>
          {accounts.map(account => <option key={account.id} value={account.id}>{account.openId}</option>)}
        </Select>
      </ConnectionValue>
      <ConnectionValue label={t("imChannels.base.write")} sub={t("imChannels.base.confirm")}
        actions={<Switch aria-label={t("imChannels.base.write")} disabled={busy} checked={writable} onClick={() => setWritable(!writable)} />}>
        {t(writable ? "imChannels.base.editable" : "imChannels.base.readOnly")}
      </ConnectionValue>
      <ConnectionValue label={t("imChannels.base.table")} actions={<>
        <RowAction disabled={busy} onClick={reset}>{t("imChannels.base.cancel")}</RowAction>
        <RowAction primary disabled={busy || !botId || !name.trim() || !url.trim() || Boolean(accountId && !accounts.some(item => item.id === accountId))} onClick={() => void save()}>{t("imChannels.base.check")}</RowAction>
      </>}>{null}</ConnectionValue>
    </> : <ConnectionValue label={t("imChannels.base.table")}
      actions={<RowAction disabled={busy || !status.hasSecret} onClick={() => setAdding(true)}>{t("imChannels.base.add")}</RowAction>} />}
    {failed && <p role="alert" className="connection-value-body">{t("imChannels.base.error")}</p>}
  </ConnectionBlock>;
}
