import { useEffect, useRef, useState } from "react";
import type { FolderAccessResponse } from "../../shared/folder-access";
import { t } from "@/lib/i18n";
import type { api as requestApi } from "@/state/api";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { SettingRow, SettingsGroup, SettingsRows } from "./SettingsPrimitives";

export function FolderAccessSettings({ botId, request: api, extraFoldersOnly = false }: { botId: string; request: typeof requestApi; extraFoldersOnly?: boolean }) {
  const owner = useOwnerOrAdmin();
  const [data, setData] = useState<FolderAccessResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const alive = useRef(true), lock = useRef(false);
  const base = `/api/bots/${encodeURIComponent(botId)}/folder-access`;
  const refresh = async (signal?: AbortSignal) => {
    try { const result = await api<FolderAccessResponse>(base, { signal }); if (alive.current && !signal?.aborted) { setData(result); setError(null); } }
    catch { if (alive.current && !signal?.aborted) setError(t("folderAccess.error.load")); }
  };
  useEffect(() => {
    if (owner !== true) return;
    alive.current = true; const abort = new AbortController(); void refresh(abort.signal);
    return () => { alive.current = false; abort.abort(); };
  }, [base, api, owner]);
  const revoke = async (id: string) => {
    if (lock.current) return;
    lock.current = true; setSaving(id); setError(null); setNotice(false);
    try { await api(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" }); if (alive.current) { setNotice(true); await refresh(); } }
    catch { if (alive.current) setError(t("folderAccess.error.revoke")); }
    finally { lock.current = false; if (alive.current) setSaving(null); }
  };
  if (owner === false) return null;
  const content = <>
    {data ? <>
      <SettingsRows>
        {!extraFoldersOnly && <SettingRow title={t("folderAccess.workspace")} subtitle={<span className="break-all">{data.workspace}</span>}><span className="text-[13px] text-ink-secondary">{t("folderAccess.mode.write")}</span></SettingRow>}
        {data.grants.map(grant => <SettingRow key={grant.id} title={t(grant.access === "write" ? "folderAccess.mode.write" : "folderAccess.mode.read")} subtitle={<span className="break-all">{grant.path}</span>}>
          <button type="button" className="ui-button" disabled={saving !== null} aria-label={t("folderAccess.revokeLabel", { path: grant.path })} onClick={() => void revoke(grant.id)}>{t(saving === grant.id ? "folderAccess.revoking" : "folderAccess.revoke")}</button>
        </SettingRow>)}
      </SettingsRows>
      {!data.grants.length && <p className="text-[13px] leading-[18px] text-ink-secondary">{t("folderAccess.empty")}</p>}
    </> : !error && <p role="status" className="text-[13px] text-ink-secondary">{t("folderAccess.loading")}</p>}
    {notice && <p role="status" className="text-[13px] text-ink-secondary">{t("folderAccess.revoked")}</p>}
    {error && <p role="alert" className="text-[13px] text-danger">{error}{" "}<button type="button" className="cursor-pointer text-accent-text hover:underline" disabled={saving !== null} onClick={() => void refresh()}>{t("connectors.action.retry")}</button></p>}
  </>;
  return extraFoldersOnly ? <div className="flex flex-col gap-3"><p className="text-[13px] leading-[18px] text-ink-secondary">{t("folderAccess.settingsHint")}</p>{content}</div> : <SettingsGroup label={t("folderAccess.settingsTitle")} description={t("folderAccess.settingsHint")} block="folder-access">{content}</SettingsGroup>;
}
