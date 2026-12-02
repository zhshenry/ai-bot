import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { Select } from "../Select";
import { SettingRow, SettingsField, SettingsFormFoot, SettingsRows, SETTINGS_INPUT } from "../SettingsPrimitives";
import { finishKeyFocus, useKeyFocus } from "../keys/key-focus";
import type { KeyId } from "../keys/key-catalog";

export interface ServiceConnection {
  provider: string;
  url: string;
  model: string;
  voice?: string;
  account?: string;
}

export interface ServiceProvider extends ServiceConnection {
  name: string;
  models?: readonly { id: string; name: string }[];
  voices?: readonly { id: string; name: string }[];
  modelHint?: string;
  modelLabel?: string;
  keyNote?: string;
  fixedUrl?: boolean;
  fixedModel?: boolean;
  hideModel?: boolean;
  optionalKey?: boolean;
  savedKey?: boolean;
  accountLabel?: string;
  secretAccount?: boolean;
  savedAccount?: boolean;
  keyLabel?: string;
  off?: boolean;
}

export interface ConnectionDraft extends ServiceConnection { key: string }

export function ConnectionCard({ id, title, connection, providers, hasKey, configured, onSave, onTest, onRemove, focusKeys, focusProviders, keyNote }: {
  id: string;
  title: string;
  connection: ServiceConnection;
  providers: readonly ServiceProvider[];
  hasKey: boolean;
  configured: boolean;
  onSave: (draft: ConnectionDraft) => Promise<void>;
  onTest?: () => Promise<string>;
  onRemove?: () => Promise<void>;
  focusKeys?: readonly KeyId[];
  focusProviders?: Partial<Record<KeyId, string>>;
  keyNote?: string;
}) {
  const [draft, setDraft] = useState<ConnectionDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<"url" | "key" | "model" | "account" | null>(null);
  const [verdict, setVerdict] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const focus = useKeyFocus();
  useEffect(() => {
    if (!focus?.row || !focusKeys?.includes(focus.row)) return;
    const provider = focus.id ? focusProviders?.[focus.id] : undefined;
    const preset = providers.find((entry) => entry.provider === provider);
    setDraft({ ...(preset && preset.provider !== connection.provider ? preset : connection), key: "" });
    const frame = requestAnimationFrame(() => { keyInput.current?.focus(); finishKeyFocus(focus); });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  const chosen = providers.find((entry) => entry.provider === (draft ?? connection).provider) ?? providers[0]!;
  const keptKey = Boolean(draft && ((hasKey && draft.provider === connection.provider && draft.url === connection.url && draft.account === connection.account) || (chosen.savedKey && draft.url === chosen.url && draft.account === chosen.account)));
  const close = () => { setDraft(null); setError(""); setInvalid(null); requestAnimationFrame(() => opener.current?.focus()); };
  const save = async () => {
    if (!draft || busy) return;
    let missing: typeof invalid = null;
    if (!chosen.off) {
      try { new URL(draft.url.trim()); } catch { missing = "url"; }
      missing ??= !chosen.optionalKey && !keptKey && !draft.key.trim() ? "key" : !draft.model.trim() ? "model" : null;
      missing ??= chosen.accountLabel && !chosen.savedAccount && !draft.account?.trim() ? "account" : null;
    }
    if (missing) {
      setInvalid(missing); setError(t(missing === "url" ? "aiServices.invalidUrl" : "aiServices.required"));
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>(`[name="${missing}"]`)?.focus()); return;
    }
    setBusy(true); setError(""); setInvalid(null); setVerdict("");
    try { await onSave({ ...draft, url: draft.url.trim(), model: draft.model.trim(), key: draft.key.trim(), ...(draft.account !== undefined ? { account: draft.account.trim() } : {}), ...(draft.voice !== undefined ? { voice: draft.voice.trim() } : {}) }); close(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const test = async () => {
    if (!onTest || busy) return;
    setBusy(true); setError(""); setVerdict("");
    try { setVerdict(await onTest()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!onRemove || busy) return;
    setBusy(true); setError(""); setVerdict("");
    try { await onRemove(); close(); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  return <SettingsRows>
    <SettingRow title={title} tag={t(configured ? "aiServices.configured" : "aiServices.notConfigured")}
      subtitle={<span className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]"><span>{providers.find((entry) => entry.provider === connection.provider)?.name ?? connection.provider}{connection.model && !providers.find((entry) => entry.provider === connection.provider)?.hideModel ? ` · ${connection.model}` : ""}</span>{connection.url && <span className="break-all">{connection.url}</span>}</span>}
      message={!draft && (error || verdict) ? <span role={error ? "alert" : "status"} className={error ? "text-danger" : undefined}>{error || verdict}</span> : undefined}>
      {!draft && onTest && <button type="button" data-service-test={id} className="ui-button ui-button-sm min-w-20" disabled={busy || !configured} onClick={() => void test()}>{t(busy ? "keys.testing" : "keys.test")}</button>}
      <button ref={opener} type="button" data-service-edit={id} className="ui-button ui-button-sm" disabled={busy} aria-expanded={draft !== null}
        onClick={() => { setError(""); setInvalid(null); setVerdict(""); setDraft({ ...connection, key: "" }); }}>{t("piAgent.editConnection")}</button>
    </SettingRow>
    {draft && <form ref={form} noValidate data-service-form={id} className="flex min-w-0 flex-col gap-3 border-t border-(--settings-edge) px-4 pt-4"
      onSubmit={(event) => { event.preventDefault(); void save(); }}
      onKeyDown={(event) => { if (event.key === "Escape" && !busy && !event.defaultPrevented) { event.preventDefault(); event.stopPropagation(); close(); } }}>
      <SettingsField label={t("aiServices.provider")}><Select autoFocus value={draft.provider} disabled={busy}
        onChange={(event) => { const next = providers.find((entry) => entry.provider === event.target.value)!; setError(""); setInvalid(null); setDraft({ provider: next.provider, url: next.url, model: next.model, ...(next.account !== undefined ? { account: next.account } : {}), ...(next.voice !== undefined ? { voice: next.voice } : {}), key: "" }); }}>
        {providers.map((entry) => <option key={entry.provider} value={entry.provider}>{entry.name}</option>)}
      </Select></SettingsField>
      {!chosen.off && <>
        <SettingsField label={t("piAgent.apiUrl")} hint={chosen.fixedUrl ? t("aiServices.fixedAddress") : undefined}><input name="url" type="url" aria-invalid={invalid === "url" || undefined} aria-describedby={invalid === "url" ? `${id}-error` : undefined} className={SETTINGS_INPUT} value={draft.url} readOnly={chosen.fixedUrl} disabled={busy} autoComplete="off" spellCheck={false} onChange={(event) => setDraft({ ...draft, url: event.target.value })} /></SettingsField>
        {chosen.accountLabel && <SettingsField label={chosen.accountLabel} hint={chosen.savedAccount ? t("piAgent.keepKey") : undefined}>
          <input name="account" type={chosen.secretAccount ? "password" : "text"} aria-invalid={invalid === "account" || undefined} aria-describedby={invalid === "account" ? `${id}-error` : undefined} className={SETTINGS_INPUT} value={draft.account ?? ""} disabled={busy} autoComplete="off" spellCheck={false} onChange={(event) => setDraft({ ...draft, account: event.target.value })} />
        </SettingsField>}
        <SettingsField label={chosen.keyLabel || t("piAgent.apiKey")} hint={<span className="flex flex-col gap-1"><span>{keptKey ? t("piAgent.keepKey") : t(chosen.optionalKey ? "piAgent.optionalKey" : "aiServices.newKey")}</span>{(chosen.keyNote || (keyNote && draft.provider === connection.provider)) && <span>{chosen.keyNote || keyNote}</span>}</span>}>
          <input name="key" ref={keyInput} type="password" aria-invalid={invalid === "key" || undefined} aria-describedby={invalid === "key" ? `${id}-error` : undefined} className={SETTINGS_INPUT} value={draft.key} disabled={busy} autoComplete="new-password" onChange={(event) => setDraft({ ...draft, key: event.target.value })} />
        </SettingsField>
        {!chosen.hideModel && <SettingsField label={chosen.modelLabel || t("aiServices.model")} hint={chosen.modelHint}>
          <input name="model" list={`${id}-models`} aria-invalid={invalid === "model" || undefined} aria-describedby={invalid === "model" ? `${id}-error` : undefined} className={SETTINGS_INPUT} value={draft.model} readOnly={chosen.fixedModel} disabled={busy} autoComplete="off" spellCheck={false} onChange={(event) => setDraft({ ...draft, model: event.target.value })} />
          {chosen.models && <datalist id={`${id}-models`}>{chosen.models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</datalist>}
        </SettingsField>}
        {draft.voice !== undefined && <SettingsField label={t("aiServices.voice")} hint={chosen.voices ? t("aiServices.voiceHint") : undefined}>
          <input name="voice" list={chosen.voices ? `${id}-voices` : undefined} className={SETTINGS_INPUT} value={draft.voice} disabled={busy} autoComplete="off" spellCheck={false} onChange={(event) => setDraft({ ...draft, voice: event.target.value })} />
          {chosen.voices && <datalist id={`${id}-voices`}>{chosen.voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}</datalist>}
        </SettingsField>}
      </>}
      <SettingsFormFoot status={error ? <span id={`${id}-error`} role="alert" className="text-danger">{error}</span> : undefined}>
        {onRemove && keptKey && draft.provider === connection.provider && <button type="button" className="settings-quiet mr-auto" disabled={busy} data-danger="" onClick={() => void remove()}>{t("keys.removeKey")}</button>}
        <button type="button" className="ui-button" disabled={busy} onClick={close}>{t("common.cancel")}</button>
        <button type="submit" className="ui-button ui-button-primary" disabled={busy}>{t(busy ? "settings.threads.saving" : "common.save")}</button>
      </SettingsFormFoot>
    </form>}
  </SettingsRows>;
}
