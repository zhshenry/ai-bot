import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import type { CredentialRecoveryKind, CredentialRecoveryPreview, CredentialRecoveryStatus } from "../../shared/credential-recovery";
import { CREDENTIAL_BACKUP_EXTENSIONS } from "../../shared/storage-identity.mjs";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { credentialFile, credentialRecoveryRequest, downloadCredentialBackup, previewCredentialRecovery } from "@/lib/credential-recovery";
import { Select } from "./Select";
import { SETTINGS_INPUT, SettingRow, SettingsField, SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";
import { WorkspaceBackupRestartNotice } from "./WorkspaceBackupRecovery";

type Mode = "export" | "import" | "rollback";
const scopeTitle = (scope: CredentialRecoveryKind) => t(`credentialRecovery.scope.${scope}`);
function PasswordField({ label, value, onChange, disabled, invalid, errorId, confirm = false }: {
  label: string; value: string; onChange: (value: string) => void; disabled: boolean; invalid?: boolean; errorId: string; confirm?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const id = useId();
  return <div className="flex flex-col gap-1.5">
    <label htmlFor={id} className="text-[13px] font-medium leading-[18px]">{label}</label>
    <div className="relative">
      <input id={id} type={shown ? "text" : "password"} value={value} onChange={event => onChange(event.target.value)} disabled={disabled} maxLength={1024}
        autoComplete={confirm ? "new-password" : "off"} aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined} className={`${SETTINGS_INPUT} pr-10`} />
      <button type="button" disabled={disabled} onClick={() => setShown(!shown)} aria-label={t(shown ? "credentialRecovery.hidePassword" : "credentialRecovery.showPassword")} aria-pressed={shown}
        className="ui-icon-button absolute right-0 top-0 size-8 cursor-pointer text-ink-secondary disabled:opacity-40">{shown ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}</button>
    </div>
  </div>;
}

export function CredentialRecoverySettings({ onRestored }: { onRestored?: () => void }) {
  const [status, setStatus] = useState<CredentialRecoveryStatus | null>(null);
  const [scope, setScope] = useState<CredentialRecoveryKind>("personal");
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CredentialRecoveryPreview | null>(null);
  const [replacement, setReplacement] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [restart, setRestart] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const answer = await api<CredentialRecoveryStatus>("/api/credentials/status", { signal });
      if (!alive.current || signal?.aborted) return;
      setStatus(answer); setScope(current => answer.scopes.includes(current) ? current : answer.scopes[0]); setHidden(false);
      if (answer.pendingRestore) setRestart(true);
    } catch (cause) {
      if (!alive.current || signal?.aborted) return;
      if ((cause as { status?: number }).status === 403) setHidden(true);
      else setError(t("credentialRecovery.error.failed"));
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController(); void refresh(controller.signal);
    return () => { alive.current = false; controller.abort(); request.current?.abort(); };
  }, [refresh]);
  const close = () => {
    if (busy) return;
    request.current?.abort(); setMode(null); setPassword(""); setConfirmation(""); setFile(null); setPreview(null); setReplacement(false); setError(null);
  };
  const open = (next: Mode) => { setNotice(null); setError(null); setPassword(""); setConfirmation(""); setFile(null); setPreview(null); setReplacement(false); setMode(next); };
  const problem = (cause: unknown) => {
    const code = (cause as { body?: { recoveryCode?: string } }).body?.recoveryCode;
    if (code === "conflict") { setPreview(null); setReplacement(false); }
    const key = code && ["password", "scope", "busy", "conflict", "invalid", "unauthorized", "restart"].includes(code) ? code : cause instanceof Error && cause.message === "large" ? "large" : "failed";
    setError(t(`credentialRecovery.error.${key}` as "credentialRecovery.error.failed"));
  };
  const perform = async (work: (signal: AbortSignal) => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    const controller = new AbortController(); request.current = controller;
    try { await work(controller.signal); }
    catch (cause) { if (alive.current && !controller.signal.aborted) problem(cause); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  const finish = async (restartRequired: boolean) => {
    setPassword(""); setConfirmation(""); setFile(null); setPreview(null); setMode(null);
    if (restartRequired) setRestart(true);
    else { setNotice(t("credentialRecovery.restored")); onRestored?.(); await refresh(); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 12) { setError(t("credentialRecovery.passwordHint")); event.currentTarget.querySelector<HTMLInputElement>("input[type=password],input[type=text]")?.focus(); return; }
    if (mode === "export" && password !== confirmation) { setError(t("credentialRecovery.passwordMismatch")); event.currentTarget.querySelectorAll<HTMLInputElement>("input[type=password],input[type=text]")[1]?.focus(); return; }
    void perform(async signal => {
      if (mode === "export") {
        const result = await credentialRecoveryRequest<{ backup: string }>("export", scope, { password }, signal);
        if (!alive.current || signal.aborted) return;
        downloadCredentialBackup(result.backup); setPassword(""); setConfirmation(""); setMode(null); setNotice(t("credentialRecovery.exported"));
      } else if (file) {
        const checked = await previewCredentialRecovery(scope, await credentialFile(file), password, signal);
        if (alive.current && !signal.aborted) setPreview(checked);
      }
    });
  };
  const restore = () => void perform(async signal => {
    if (mode === "rollback") {
      const result = await credentialRecoveryRequest("rollback", scope, {}, signal); if (alive.current) await finish(result.restartRequired);
    } else if (file && preview && (!preview.conflicts.length || replacement)) {
      const result = await credentialRecoveryRequest("import", scope, { password, backup: await credentialFile(file), replace: replacement, revision: preview.revision }, signal); if (alive.current) await finish(result.restartRequired);
    }
  });
  if (hidden) return null;
  return <SettingsGroup label={t("credentialRecovery.title")} description={t("credentialRecovery.description")} block="credential-recovery">
    {restart ? <>
      {status?.canRestart && !restarting ? <button type="button" className="ui-button ui-button-primary self-start" disabled={busy} onClick={() => void perform(async signal => { await credentialRecoveryRequest("restart", scope, {}, signal); setRestarting(true); })}>{t("backup.restartAction")}</button>
        : <WorkspaceBackupRestartNotice serverRestarts={restarting} onRetry={() => window.location.reload()} />}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    </> : <>
      {status && status.scopes.length > 1 && <SettingsField label={t("credentialRecovery.scopeLabel")}>
        <Select value={scope} disabled={busy || mode !== null} onChange={event => { setScope(event.target.value as CredentialRecoveryKind); setError(null); setNotice(null); }} aria-label={t("credentialRecovery.scopeLabel")}>
          {status.scopes.map(choice => <option key={choice} value={choice}>{scopeTitle(choice)}</option>)}
        </Select>
      </SettingsField>}
      <SettingsRows>
        <SettingRow title={t("credentialRecovery.export")} subtitle={status ? scopeTitle(scope) : t("credentialRecovery.loading")}>
          <button type="button" className="ui-button" disabled={!status || status.busy || busy} onClick={() => open("export")}>{t("credentialRecovery.exportAction")}</button>
        </SettingRow>
        <SettingRow title={t("credentialRecovery.import")} subtitle={t("credentialRecovery.importHint")}>
          <button type="button" className="ui-button" disabled={!status || status.busy || busy} onClick={() => open("import")}>{t("backup.chooseFile")}</button>
        </SettingRow>
        {status?.rollback[scope] && <SettingRow title={t("credentialRecovery.rollback")} subtitle={t("credentialRecovery.rollbackHint")}>
          <button type="button" className="ui-button" disabled={busy || status.busy} onClick={() => open("rollback")}>{t("credentialRecovery.rollbackAction")}</button>
        </SettingRow>}
      </SettingsRows>
      {notice && <p role="status" className="text-[13px] text-ink-secondary">{notice}</p>}
      {!mode && error && <p role="alert" className="text-[13px] text-danger">{error}{" "}<button type="button" className="cursor-pointer text-accent-text hover:underline" onClick={() => { setError(null); void refresh(); }}>{t("connectors.action.retry")}</button></p>}
    </>}
    {mode && <SettingsDialog title={t(`credentialRecovery.${mode}`)} onClose={close} busy={busy}>
      <p className="text-[13px] leading-[18px] text-ink-secondary">{scopeTitle(scope)}</p>
      {mode === "rollback" ? <>
        <p className="text-[13px] leading-[18px]">{t("credentialRecovery.rollbackHint")}</p>
        {error && <p role="alert" id={errorId} className="text-[13px] text-danger">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" disabled={busy} className="ui-button" onClick={close}>{t("common.cancel")}</button><button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={restore}>{t("credentialRecovery.rollbackAction")}</button></div>
      </> : <form noValidate className="flex min-w-0 flex-col gap-4" onSubmit={submit}>
        {mode === "import" && <SettingsField label={t("backup.file")}>
          <div className="flex min-w-0 items-center gap-3">
            <input ref={fileInput} type="file" accept={CREDENTIAL_BACKUP_EXTENSIONS.join(",")} className="sr-only" tabIndex={-1} disabled={busy} onChange={event => { setFile(event.target.files?.[0] ?? null); setPassword(""); setPreview(null); setReplacement(false); setError(null); }} />
            <button type="button" className="ui-button shrink-0" disabled={busy} onClick={() => fileInput.current?.click()}>{t("backup.chooseFile")}</button>
            <span className="min-w-0 break-all text-[13px] text-ink-secondary">{file?.name ?? t("backup.noFile")}</span>
          </div>
        </SettingsField>}
        {!preview && <>
          <p className="text-[13px] leading-[18px] text-ink-secondary">{t("credentialRecovery.passwordHint")}</p>
          <PasswordField label={t("backup.exportPassword")} value={password} onChange={setPassword} disabled={busy} invalid={Boolean(error)} errorId={errorId} />
          {mode === "export" && <PasswordField label={t("backup.confirmPassword")} value={confirmation} onChange={setConfirmation} disabled={busy} invalid={Boolean(error)} errorId={errorId} confirm />}
        </>}
        {preview && <>
          <div className="rounded-lg bg-inset p-3 text-[13px] leading-5" data-credential-preview="">
            <p>{t("credentialRecovery.previewReady")}</p>
            <p>{t("credentialRecovery.previewCount", { count: preview.files.length })}</p>
            {preview.providers?.length ? <p>{preview.providers.join(", ")}</p> : null}
            {preview.modelConnections?.length ? <p>{preview.modelConnections.join(", ")}</p> : null}
            {preview.mcpServers?.length ? <p>{preview.mcpServers.join(", ")}</p> : null}
          </div>
          <p className="text-[13px] leading-[18px] text-ink-secondary">{t(preview.restartRequired ? "credentialRecovery.restartHint" : "credentialRecovery.memberHint")}</p>
          {preview.conflicts.length > 0 && <label className="flex cursor-pointer items-start gap-2 text-[13px] leading-5"><input type="checkbox" checked={replacement} disabled={busy} onChange={event => setReplacement(event.target.checked)} className="mt-1 shrink-0" />{t("credentialRecovery.replaceConsent")}</label>}
        </>}
        {error && <p role="alert" id={errorId} className="break-words text-[13px] text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} className="ui-button" onClick={close}>{t("common.cancel")}</button>
          {preview ? <button type="button" className="ui-button ui-button-primary" disabled={busy || Boolean(preview.conflicts.length && !replacement)} onClick={restore}>{t("credentialRecovery.restoreAction")}</button>
            : <button type="submit" className="ui-button ui-button-primary min-w-24 gap-1.5" disabled={busy || mode === "import" && !file}>{busy && <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{t(busy ? "credentialRecovery.working" : mode === "export" ? "credentialRecovery.exportAction" : "backup.validate")}</button>}
        </div>
      </form>}
    </SettingsDialog>}
  </SettingsGroup>;
}
