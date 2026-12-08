import { useEffect, useId, useRef, useState } from "react";
import { Download, Eye, Loader2, Plus, Trash2 } from "lucide-react";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions, useStoreSelector } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { imageInputFor, PI_AGENT_DRIVER, type ImageInputSupport, type PiModelCatalog, type PiProtocol } from "../../shared/pi-agent";
import { Select } from "./Select";
import { SettingRow, SettingsField, SettingsFormFoot, SettingsGroup, SettingsRows, SETTINGS_INPUT } from "./SettingsPrimitives";

interface Draft { instanceId?: string; displayName: string; url: string; protocol: PiProtocol; key: string; models: string[]; imageInput: Record<string, ImageInputSupport>; contextBudgets: Record<string, string>; catalog?: PiModelCatalog }

const budgetTokens = (value: string) => Number(value) * 1_000;
const validBudget = (value: string) => !value.trim() || /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()) && Number.isSafeInteger(budgetTokens(value)) && budgetTokens(value) > 0;
const budgetText = (draft: Draft, model: string) => Object.hasOwn(draft.contextBudgets, model.trim()) ? draft.contextBudgets[model.trim()] : "";

export function PiModelSettings() {
  const instances = useStoreSelector((state) => state.instances);
  const { refreshInstances } = useStoreActions();
  const [draft, setDraft] = useState<Draft | null>(null), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [saved, setSaved] = useState(false);
  const [reading, setReading] = useState(false), [readCount, setReadCount] = useState<number | null>(null);
  const readRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setReading(false);setReadCount(null);setError("");
    return () => { readRequest.current?.abort();readRequest.current = null; };
  }, [draft?.instanceId, draft?.url, draft?.protocol, draft?.key]);
  const fieldId = useId(), opener = useRef<HTMLButtonElement | null>(null);
  const modelInputs = useRef<Array<HTMLInputElement | null>>([]), addModelButton = useRef<HTMLButtonElement | null>(null);
  const invalidBudget = draft?.models.some((model) => !validBudget(budgetText(draft, model))) ?? false;
  const connections = instances.filter((instance) => instance.driverKind === PI_AGENT_DRIVER && instance.modelConnection?.url);
  const edit = (button: HTMLButtonElement, instance?: InstanceInfo) => {
    readRequest.current?.abort();readRequest.current = null;setReading(false);setReadCount(null);
    opener.current = button;setError("");setSaved(false);
    const connection = instance?.modelConnection;
    setDraft({ ...(instance ? { instanceId: instance.instanceId } : {}), displayName: instance?.displayName ?? "", url: connection?.url ?? "",
      protocol: connection?.protocol ?? "openai-completions", key: "", models: connection?.models.slice() ?? [], imageInput: { ...connection?.imageInput },
      contextBudgets: Object.fromEntries(Object.entries(connection?.contextBudgets ?? {}).map(([id, tokens]) => [id, String(tokens / 1_000)])), catalog: connection?.catalog });
  };
  const close = () => { setDraft(null);setError("");requestAnimationFrame(() => opener.current?.focus()); };
  const addModel = () => {
    if (!draft || busy) return;
    const index = draft.models.length;
    setDraft({ ...draft, models: [...draft.models, ""] });
    requestAnimationFrame(() => modelInputs.current[index]?.focus());
  };
  const updateModels = (models: string[]) => {
    if (!draft) return;
    const ids = new Set(models.map((id) => id.trim()));
    setDraft({ ...draft, models, imageInput: Object.fromEntries(Object.entries(draft.imageInput).filter(([id]) => ids.has(id))),
      contextBudgets: Object.fromEntries(Object.entries(draft.contextBudgets).filter(([id]) => ids.has(id))) });
  };
  const removeModel = (index: number) => {
    if (!draft || busy) return;
    const models = draft.models.filter((_, row) => row !== index);
    updateModels(models);
    requestAnimationFrame(() => (models.length ? modelInputs.current[Math.min(index, models.length - 1)] : addModelButton.current)?.focus());
  };
  const save = async () => {
    if (!draft || busy || reading || invalidBudget || !draft.models.some((id) => id.trim())) return;
    setBusy(true);setError("");setSaved(false);
    try {
      const models = [...new Set(draft.models.map((id) => id.trim()).filter(Boolean))];
      await api("/api/instances/pi-agent", { method: "POST", body: JSON.stringify({
        instanceId: draft.instanceId, displayName: draft.displayName.trim(), url: draft.url.trim(), protocol: draft.protocol, models, catalog: draft.catalog,
        imageInput: Object.fromEntries(Object.entries(draft.imageInput).filter(([id, support]) => models.includes(id) && support !== "unknown")),
        contextBudgets: Object.fromEntries(Object.entries(draft.contextBudgets).filter(([id, value]) => models.includes(id) && value.trim()).map(([id, value]) => [id, budgetTokens(value)])),
        ...(draft.key ? { key: draft.key } : {}),
      }) });
      await refreshInstances();close();setSaved(true);
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const readModels = async () => {
    if (!draft || busy || reading || readRequest.current || !draft.url.trim()) return;
    const request = new AbortController();readRequest.current = request;setReading(true);setError("");setReadCount(null);
    try {
      const result = await api<{ models: string[] }>("/api/instances/pi-agent/models", { method: "POST", signal: request.signal, body: JSON.stringify({
        instanceId: draft.instanceId, url: draft.url.trim(), protocol: draft.protocol, catalog: draft.catalog, ...(draft.key ? { key: draft.key } : {}),
      }) });
      if (readRequest.current !== request) return;
      setDraft((current) => current ? { ...current, models: [...new Set([...current.models.filter((id) => id.trim()).map((id) => id.trim()), ...result.models])] } : current);
      setReadCount(result.models.length);
    } catch (cause) { if (readRequest.current === request && !request.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (readRequest.current === request) { readRequest.current = null;setReading(false); } }
  };
  return <SettingsGroup label={t("piAgent.connections")} block="pi-model-connections" description={t("piAgent.connectionsLine")}
    actions={<button type="button" className="ui-button ui-button-sm" disabled={busy} onClick={(event) => edit(event.currentTarget)}>{t("piAgent.addConnection")}</button>}>
    <SettingsRows>
      {connections.map((instance) => <SettingRow key={instance.instanceId} title={instance.displayName} tag={t("piAgent.connectionModels", { count: String(instance.models.options.length) })}
        subtitle={<span className="block break-all">{instance.modelConnection!.url}</span>} className="[overflow-wrap:anywhere]">
        <button type="button" className="ui-button ui-button-sm" disabled={busy} onClick={(event) => edit(event.currentTarget, instance)}>{t("piAgent.editConnection")}</button>
      </SettingRow>)}
      {!connections.length && !draft && <p data-pi-models-empty className="px-4 py-4 text-[13px] leading-[18px] text-ink-secondary">{t("piAgent.noConnection")}</p>}
      {draft && <form data-pi-connection-form noValidate onSubmit={(event) => { event.preventDefault();void save(); }}
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) { event.preventDefault();event.stopPropagation();close(); } }} className="flex min-w-0 flex-col gap-3 border-t border-(--settings-edge) px-4 pt-4">
        <SettingsField label={t("piAgent.connectionName")}><input id={`${fieldId}-name`} autoFocus className={SETTINGS_INPUT} value={draft.displayName} maxLength={80} disabled={busy} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} /></SettingsField>
        <SettingsField label={t("piAgent.protocol")}><Select value={draft.protocol} disabled={busy} onChange={(event) => setDraft({ ...draft, protocol: event.target.value as PiProtocol, imageInput: {} })}>
          <option value="openai-completions">OpenAI Chat Completions</option><option value="openai-responses">OpenAI Responses</option><option value="anthropic-messages">Anthropic Messages</option>
        </Select></SettingsField>
        <SettingsField label={t("piAgent.apiUrl")}><input type="url" className={SETTINGS_INPUT} value={draft.url} autoComplete="off" spellCheck={false} disabled={busy} onChange={(event) => setDraft({ ...draft, url: event.target.value, imageInput: {} })} /></SettingsField>
        <SettingsField label={t("piAgent.apiKey")} hint={draft.instanceId && instances.find((instance) => instance.instanceId === draft.instanceId)?.modelConnection?.hasKey ? t("piAgent.keepKey") : t("piAgent.optionalKey")}>
          <input type="password" className={SETTINGS_INPUT} value={draft.key} autoComplete="new-password" disabled={busy} onChange={(event) => setDraft({ ...draft, key: event.target.value })} />
        </SettingsField>
        <div role="group" aria-labelledby={`${fieldId}-models`} className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <span id={`${fieldId}-models`} className="text-[13px] font-medium leading-[18px] text-ink">{t("piAgent.models")}</span>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" data-pi-read-models className="ui-button ui-button-sm" disabled={busy || reading || !draft.url.trim()} onClick={() => void readModels()}>{reading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}{t(reading ? "piAgent.readingModels" : "piAgent.readModels")}</button>
              <button ref={addModelButton} type="button" data-pi-add-model className="ui-button ui-button-sm" disabled={busy} onClick={addModel}><Plus size={14} aria-hidden="true" />{t("piAgent.addModel")}</button>
            </div>
          </div>
          {draft.models.length ? <div data-pi-model-list className="flex max-h-56 min-w-0 flex-col gap-2 overflow-y-auto p-0.5 [scrollbar-gutter:stable]">
            {draft.models.map((model, index) => {
              const supportsImages = imageInputFor(draft, model.trim()) === "supported";
              const budget = budgetText(draft, model), budgetValid = validBudget(budget);
              return <div key={index} data-pi-model-row className="flex min-w-0 shrink-0 flex-wrap items-end gap-2">
              <input ref={(input) => { modelInputs.current[index] = input; }} data-pi-model-input aria-label={t("piAgent.modelEntry", { index: String(index + 1) })} aria-describedby={`${fieldId}-models-hint`}
                className={`${SETTINGS_INPUT} basis-40 flex-1 font-mono`} value={model} maxLength={256} autoComplete="off" spellCheck={false} disabled={busy}
                onChange={(event) => updateModels(draft.models.map((id, row) => row === index ? event.target.value : id))}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault();if (model.trim()) addModel(); } }} />
              <div data-pi-model-controls className="flex shrink-0 items-end gap-2">
              <label data-pi-context-budget className="flex w-36 shrink-0 flex-col gap-1">
                <span className="text-[12px] leading-4 text-ink-secondary">{t("piAgent.contextBudget")}</span>
                <span className="relative flex min-w-0 items-center">
                  <input data-pi-budget-input type="text" inputMode="decimal" className={`${SETTINGS_INPUT} pr-7 tabular-nums`}
                    aria-label={t("piAgent.contextBudgetForModel", { name: model.trim() || String(index + 1) })} aria-invalid={!budgetValid}
                    aria-describedby={`${fieldId}-budget-hint${budgetValid ? "" : ` ${fieldId}-budget-error-${index}`}`}
                    value={budget} placeholder={t("piAgent.contextBudgetAuto")} autoComplete="off" spellCheck={false} maxLength={24} disabled={busy || !model.trim()}
                    onChange={(event) => setDraft({ ...draft, contextBudgets: { ...draft.contextBudgets, [model.trim()]: event.target.value } })} />
                  <span aria-hidden="true" className="pointer-events-none absolute right-3 text-[12px] text-ink-secondary">K</span>
                </span>
              </label>
              <button type="button" data-pi-image-input className="ui-button ui-button-sm mb-0.5 shrink-0" aria-label={t("piAgent.imageInputForModel", { name: model.trim() || String(index + 1) })}
                aria-pressed={supportsImages} title={t(`piAgent.imageInput.${supportsImages ? "supported" : "unsupported"}`)} disabled={busy || !model.trim()}
                onClick={() => setDraft({ ...draft, imageInput: { ...draft.imageInput, [model.trim()]: supportsImages ? "unsupported" : "supported" } })}>
                <Eye size={14} className={supportsImages ? "text-accent" : "text-ink-tertiary"} aria-hidden="true" />
              </button>
              <button type="button" data-pi-remove-model className="ui-button ui-button-sm mb-0.5 shrink-0" aria-label={t("piAgent.removeModel", { index: String(index + 1) })} disabled={busy} onClick={() => removeModel(index)}><Trash2 size={14} aria-hidden="true" /></button>
              </div>
              {!budgetValid && <p id={`${fieldId}-budget-error-${index}`} role="alert" className="w-full text-[12px] leading-4 text-danger">{t("piAgent.contextBudgetInvalid")}</p>}
            </div>;})}
          </div> : <p className="text-[13px] leading-[18px] text-ink-secondary">{t("piAgent.modelsEmpty")}</p>}
          <p id={`${fieldId}-models-hint`} className="text-[12px] leading-4 text-ink-secondary">{t("piAgent.modelsHint")} {t("piAgent.imageInputHint")}</p>
          <p id={`${fieldId}-budget-hint`} className="text-[12px] leading-4 text-ink-secondary">{t("piAgent.contextBudgetHint")}</p>
          {readCount !== null && <p role="status" className="text-[12px] leading-4 text-ink-secondary">{t("piAgent.modelsRead", { count: String(readCount) })}</p>}
        </div>
        {error && <p role="alert" className="text-[13px] leading-[18px] text-danger">{error}</p>}
        <SettingsFormFoot><button type="button" className="ui-button ui-button-sm" disabled={busy} onClick={close}>{t("common.cancel")}</button><button type="submit" className="ui-button ui-button-primary ui-button-sm" disabled={busy || reading || invalidBudget || !draft.displayName.trim() || !draft.url.trim() || !draft.models.some((id) => id.trim())}>{t(busy ? "common.saving" : "common.save")}</button></SettingsFormFoot>
      </form>}
    </SettingsRows>
    {saved && <p role="status" className="px-4 text-[12px] text-ink-secondary">{t("piAgent.saved")}</p>}
  </SettingsGroup>;
}
