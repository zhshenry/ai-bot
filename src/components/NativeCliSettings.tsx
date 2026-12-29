import { useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { nativeCliName } from "@/lib/native-cli-name";
import { CLI_DEFAULT_MODEL, DESKTOP_NATIVE_KINDS, cursorDesktopNode, nativeApp, nativeCli, nativeCliInstallationSource } from "../../shared/native-cli";
import { SettingsFoldRow, SETTINGS_INPUT } from "./SettingsPrimitives";
import { ConnectionRow, ConnectionValue, ROW_BUTTON } from "./DesktopConnections";
import { SettingRow } from "./AppConnectionDetail";
import { Select } from "./Select";

function nativeCandidates(instance: InstanceInfo): string[] {
  const app = nativeApp(instance.instanceId, instance.driverKind);
  return (instance.cliCandidates ?? []).filter((path) => !app || nativeCliInstallationSource(instance.driverKind, path) === app.source);
}

function setupCommand(instance: InstanceInfo, args?: readonly string[]): string {
  const definition = nativeCli(instance.driverKind)!;
  const cli = DESKTOP_NATIVE_KINDS.includes(definition.driverKind) && (!instance.cli || instance.cli === definition.command)
    ? nativeCandidates(instance)[0] || instance.cliDefault || definition.command : instance.cli || instance.cliDefault || definition.command;
  const windows = instance.install?.platform === "win32";
  const node = definition.driverKind === "cursorAgent" ? cursorDesktopNode(cli) : undefined;
  const programs = node ? [node, cli] : [cli];
  const quoted = windows ? `& ${programs.map((word) => `'${word.replaceAll("'", "''")}'`).join(" ")}` : programs.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(" ");
  return [quoted, ...(args ?? definition.setupArgs)].join(" ");
}

function sourceLabel(kind: string, path: string): string {
  const desktop = nativeCliInstallationSource(kind, path) === "desktop";
  return kind === "codex" ? t(desktop ? "nativeCli.codexDesktop" : "nativeCli.codexCli")
    : t(desktop ? "nativeCli.desktopSource" : "nativeCli.cliSource", { name: nativeCliName(nativeCli(kind)!.name) });
}

export function nativeCliStatus(instance: InstanceInfo): string {
  if (!instance.snapshot.version) return [t(nativeApp(instance.instanceId)?.source === "desktop" ? "nativeCli.desktopNotFound" : "nativeCli.notFound"), instance.nativeConfig?.directoryExists ? t("nativeCli.folderExists") : null].filter(Boolean).join(" · ");
  if (instance.snapshot.notEngineCli) return t("nativeCli.wrongCli");
  const config = instance.nativeConfig;
  const status = t(config?.state === "detected" ? "nativeCli.detected" : config?.state === "unknown" ? "nativeCli.unknown" : "nativeCli.notConfigured");
  const program = instance.cli && instance.cli !== nativeCli(instance.driverKind)?.command ? instance.cli : nativeCandidates(instance)[0];
  return DESKTOP_NATIVE_KINDS.includes(instance.driverKind) && program ? `${sourceLabel(instance.driverKind, program)} · ${status}` : status;
}

export function useNativeCliSetup(instance: InstanceInfo, onHost = false) {
  const { refreshInstances, refreshModels } = useStoreActions();
  const [path, setPath] = useState(instance.cli ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readingModels, setReadingModels] = useState(false);
  const [showReferences, setShowReferences] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const definition = nativeCli(instance.driverKind)!;
  const desktop = DESKTOP_NATIVE_KINDS.includes(definition.driverKind);
  const name = nativeCliName(definition.name);
  const app = nativeApp(instance.instanceId, instance.driverKind);
  const candidates = nativeCandidates(instance);
  const selectedProgram = instance.cli && instance.cli !== definition.command ? instance.cli : candidates[0];
  const command = setupCommand(instance);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);setError("");setMessage("");
    try { await work(); } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const savePath = async (value: string) => {
    if (value) {
      const probe = await api("/api/cli-test", { method: "POST", body: JSON.stringify({ cli: value, driver: instance.driverKind }) }) as { ok: boolean; message?: string };
      if (!probe.ok) throw new Error(probe.message || t("nativeCli.pathFailed"));
    }
    await api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ cli: value }) });
    await refreshInstances();setEditing(false);setMessage(t("nativeCli.pathSaved"));
  };
  const rescan = () => refreshInstances({ reportErrors: true });
  const terminal = async (args?: readonly string[]) => {
    const text = args ? setupCommand(instance, args) : command;
    const opened = !onHost && window.ogb?.openInstallTerminal ? await window.ogb.openInstallTerminal(text) : false;
    if (!opened) await copyText(text);
    setMessage(t(opened ? "nativeCli.terminalOpened" : "nativeCli.commandCopied"));
  };
  const readModels = async () => {
    setReadingModels(true);
    try {
      await refreshModels(instance.instanceId);setMessage(t("nativeCli.modelsRead"));
    } finally { setReadingModels(false); }
  };
  const openFolder = async () => {
    const folder = instance.nativeConfig?.directory;
    if (!folder) return;
    const result = await window.ogb!.openFolder!(folder);
    if (result !== "opened") throw new Error(t("nativeCli.openFailed"));
  };
  const directory = instance.nativeConfig?.directory;
  const canOpen = !onHost && instance.nativeConfig?.directoryExists && Boolean(window.ogb?.openFolder);
  const detected = Boolean(instance.snapshot.version) && !instance.snapshot.notEngineCli;
  const configuredModel = instance.nativeConfig?.resolvedDefaultModel ?? instance.nativeConfig?.defaultModel;
  const models = instance.models.options.filter((model) => model.id !== CLI_DEFAULT_MODEL);
  const references = instance.models.referenceOptions ?? [];
  return {
    definition, desktop, name, app, candidates, selectedProgram, path, setPath, editing, setEditing, busy, readingModels,
    showReferences, setShowReferences, error, message, directory, canOpen, detected, configuredModel, models, references,
    act, savePath, rescan, terminal, readModels, openFolder, setError,
  };
}

export function NativeCliSetup({ instance, className, onHost = false }: { instance: InstanceInfo; className?: string; onHost?: boolean }) {
  const modelsId = useId(), referencesId = useId(), configId = useId(), pathId = useId();
  const setup = useNativeCliSetup(instance, onHost);
  const { definition, desktop, name, app, candidates, selectedProgram, path, setPath, editing, setEditing, busy, readingModels, error, message,
    directory, canOpen, detected, configuredModel, models, references, act, savePath, terminal, readModels, setError, openFolder } = setup;
  const showReferences = setup.showReferences, setShowReferences = setup.setShowReferences;
  return <div data-native-cli-setup={instance.driverKind} className={cn("flex min-w-0 flex-col gap-3 px-4 pb-4 pt-1", className)}>
    <section aria-labelledby={modelsId} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h4 id={modelsId} className="text-[13px] font-medium leading-[18px] text-ink">{t("nativeCli.models")}</h4>
          {detected && <span data-native-model-count className="text-[12px] text-ink-secondary">{t("nativeCli.modelCount", { count: String(models.length) })}</span>}
        </div>
        <button type="button" disabled={busy || !detected} aria-busy={readingModels || undefined} className="ui-button ui-button-sm" onClick={() => void act(readModels)}>
          {readingModels && <Loader2 size={12} aria-hidden="true" className="animate-spin" />}{t("nativeCli.readModels")}</button>
      </div>
      <p className="break-all text-[12px] leading-4 text-ink-secondary">{t("model.followCli")}{configuredModel ? ` → ${configuredModel}` : ""}</p>
      {detected && models.length > 0 ? <ul data-native-models className="grid max-h-40 min-w-0 grid-cols-1 gap-x-4 overflow-y-auto [scrollbar-gutter:stable] @min-[480px]/rows:grid-cols-2">
        {models.map((model) => <li key={model.id} data-native-model={model.id} className="flex min-w-0 items-center justify-between gap-2 py-1.5">
          <div className="min-w-0" title={model.id}>
            <p className="truncate text-[13px] leading-[18px] text-ink">{model.label}</p>
            {model.label !== model.id && <p className="truncate font-mono text-[11px] leading-4 text-ink-secondary">{model.id}</p>}
          </div>
          {(model.id === configuredModel || model.orgBlocked || model.needsCliUpdate) && <span className="shrink-0 text-[11px] text-ink-secondary">{t(model.orgBlocked ? "nativeCli.modelBlocked" : model.needsCliUpdate ? "nativeCli.modelNeedsUpdate" : "nativeCli.defaultModel")}</span>}
        </li>)}
      </ul> : <p data-native-models-empty className="text-[12px] leading-4 text-ink-secondary">{t(detected ? "nativeCli.noModels" : "nativeCli.modelsNeedCli")}</p>}
    </section>
    {references.length > 0 && <section className="-mx-4 min-w-0 border-t-[0.5px] border-(--settings-edge)">
      <SettingsFoldRow id={referencesId} title={t("nativeCli.referenceModels")} subtitle={t("nativeCli.referenceHint")}
        value={t("nativeCli.modelCount", { count: String(references.length) })}
        open={showReferences} onToggle={() => setShowReferences(!showReferences)}>
        <ul data-native-model-references className="mx-4 grid max-h-40 min-w-0 grid-cols-1 gap-x-4 overflow-y-auto [scrollbar-gutter:stable] @min-[480px]/rows:grid-cols-2">
          {references.map((model) => <li key={model.id} data-native-model-reference={model.id} className="min-w-0 py-1.5" title={model.id}>
            <p className="truncate text-[13px] leading-[18px] text-ink-secondary">{model.label}</p>
            {model.label !== model.id && <p className="truncate font-mono text-[11px] leading-4 text-ink-secondary">{model.id}</p>}
          </li>)}
        </ul>
      </SettingsFoldRow>
    </section>}
    {desktop && <div data-native-runtime={definition.driverKind} data-codex-runtime={definition.driverKind === "codex" || undefined} className="flex min-w-0 flex-col gap-1 border-t-[0.5px] border-(--settings-edge) pt-3">
      <p className="text-[13px] font-medium leading-[18px] text-ink">{t("nativeCli.codexSource")} · {selectedProgram ? sourceLabel(definition.driverKind, selectedProgram) : t("nativeCli.notFound")}</p>
      {selectedProgram && <p className="break-all font-mono text-[12px] leading-4 text-ink-secondary">{selectedProgram}</p>}
      <p className="text-[12px] leading-4 text-ink-secondary">{t("nativeCli.sourceAutoHint")}</p>
      {nativeApp(instance.instanceId)?.source === "desktop" && (definition.driverKind === "cursorAgent" || definition.driverKind === "claudeAgent") && <p className="text-[12px] leading-4 text-ink-secondary">{t("nativeCli.desktopCacheHint", { name })}</p>}
    </div>}
    <section aria-labelledby={configId} className="flex min-w-0 flex-col gap-2 border-t-[0.5px] border-(--settings-edge) pt-3">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 id={configId} className="text-[13px] font-medium leading-[18px] text-ink">{t("nativeCli.configFolder")}</h4>
          <p className="truncate font-mono text-[12px] leading-4 text-ink-secondary" title={directory}>{directory || t("nativeCli.notConfigured")}</p>
        </div>
        <button type="button" disabled={busy || !canOpen} className="ui-button ui-button-sm shrink-0" onClick={() => void act(openFolder)}>{t("nativeCli.openConfig")}</button>
      </div>
      {!detected && instance.nativeConfig?.directoryExists && <p className="text-[12px] leading-4 text-ink-secondary">{t("nativeCli.folderWithoutCli")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || onHost || !detected} className="ui-button ui-button-sm" onClick={() => void act(terminal)}>{t("nativeCli.terminal")}</button>
        <button type="button" disabled={busy} className="ui-button ui-button-sm" aria-expanded={editing} aria-controls={pathId} onClick={() => { setPath(instance.cli ?? "");setEditing(!editing);setError(""); }}>{t(app?.source === "desktop" ? "nativeCli.setProgramPath" : "nativeCli.setPath")}</button>
      </div>
    </section>
    {onHost && <p className="text-[12px] leading-[18px] text-ink-secondary">{t("nativeCli.onHost")}</p>}
    {editing && <form id={pathId} noValidate className="flex min-w-0 flex-col gap-2" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault();setEditing(false);setError(""); } }} onSubmit={(event) => { event.preventDefault();if (path.trim()) void act(() => savePath(path.trim())); }}>
      {desktop && candidates.length > 0 && <>
        <label className="text-[13px] text-ink" htmlFor={`${pathId}-source`}>{t("nativeCli.detectedPrograms", { name })}</label>
        <Select id={`${pathId}-source`} value={candidates.includes(path) ? path : ""} disabled={busy} className="w-full max-w-full" onChange={(event) => { if (event.target.value) setPath(event.target.value); }}>
          <option value="">{t("nativeCli.codexChoose")}</option>
          {candidates.map((candidate) => <option key={candidate} value={candidate}>{sourceLabel(definition.driverKind, candidate)} · {candidate}</option>)}
        </Select>
      </>}
      <label className="text-[13px] text-ink" htmlFor={`native-cli-path-${instance.instanceId}`}>{t(app?.source === "desktop" ? "nativeCli.programPathLabel" : "nativeCli.pathLabel", { name: app?.source === "desktop" ? nativeCliName(app.name) : name })}</label>
      <input id={`native-cli-path-${instance.instanceId}`} type="text" value={path} disabled={busy} onChange={(event) => setPath(event.target.value)}
        placeholder={instance.cliDefault || definition.command} spellCheck={false}
        className={cn(SETTINGS_INPUT, "font-mono")} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} className="ui-button" onClick={() => setEditing(false)}>{t("common.cancel")}</button>
        <button type="button" disabled={busy} className="ui-button" onClick={() => void act(() => savePath(""))}>{t("nativeCli.defaultPath")}</button>
        <button type="submit" disabled={busy || !path.trim()} className="ui-button ui-button-primary">{busy ? t("common.checking") : t("nativeCli.checkSave")}</button>
      </div>
    </form>}
    {error && <p role="alert" className="text-[12px] leading-[18px] text-danger">{error}</p>}
    {message && <p role="status" className="text-[12px] leading-[18px] text-ink-secondary">{message}</p>}
  </div>;
}

const MODEL_LIST = "grid max-h-40 min-w-0 grid-cols-1 gap-x-4 overflow-y-auto [scrollbar-gutter:stable] @min-[480px]/rows:grid-cols-2";
const ROW_FORM_BUTTON = "ui-button ui-button-xs shrink-0";

export function NativeModelList({ setup, listOnly = false }: { setup: ReturnType<typeof useNativeCliSetup>; listOnly?: boolean }) {
  const { app, detected, busy, readingModels, configuredModel, models, act, readModels } = setup;
  const bundledCodex = app?.instanceId === "codex-desktop";
  return <>
    {!listOnly && <ConnectionValue label={t("nativeCli.model")} sub={detected ? undefined : t(bundledCodex ? "nativeCli.modelsNeedDesktop" : "nativeCli.modelsNeedCli")}
      actions={<button type="button" className={ROW_BUTTON} disabled={busy || !detected} aria-busy={readingModels || undefined} onClick={() => void act(readModels)}>
        {readingModels && <Loader2 size={12} aria-hidden="true" className="animate-spin" />}{t("nativeCli.readModels")}</button>}>
      {t(bundledCodex ? "nativeCli.followDesktop" : "model.followCli")}{configuredModel ? <> → {configuredModel}</> : null}
      {detected && <span className="connection-sub"> · <span data-native-model-count>{t("nativeCli.modelCount", { count: String(models.length) })}</span></span>}
    </ConnectionValue>}
    {detected && models.length === 0 && <p data-native-models-empty className="connection-value-body">{t(bundledCodex ? "nativeCli.noDesktopModels" : "nativeCli.noModels")}</p>}
    {detected && models.length > 0 && <ul data-native-models className={cn(MODEL_LIST, "connection-value-body")}>
      {models.map((model) => <li key={model.id} data-native-model={model.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1.5">
        <div className="min-w-0 max-w-full" title={model.id}>
          <p className="truncate text-[13px] leading-[18px] text-ink">{model.label}</p>
          {model.label !== model.id && <p className="truncate font-mono text-[11px] leading-4 text-ink-secondary">{model.id}</p>}
        </div>
        {(model.id === configuredModel || model.orgBlocked || model.needsCliUpdate) && <span className="max-w-full text-[11px] text-ink-secondary">{model.orgBlocked ? t("nativeCli.modelBlocked")
          : model.needsCliUpdate ? t(bundledCodex ? "nativeCli.desktopNeedsUpdate" : "nativeCli.modelNeedsUpdate")
          : t(bundledCodex ? "nativeCli.desktopDefault" : "nativeCli.defaultModel")}</span>}
      </li>)}
    </ul>}
  </>;
}

function ModelRows({ setup }: { setup: ReturnType<typeof useNativeCliSetup> }) {
  const { references } = setup;
  return <>
    <NativeModelList setup={setup} />
    {references.length > 0 && <ConnectionRow title={t("nativeCli.referenceModels")} caption={t("nativeCli.referenceHint")} tone="neutral" label={t("nativeCli.modelCount", { count: String(references.length) })}>
      <ul data-native-model-references className={MODEL_LIST}>
        {references.map((model) => <li key={model.id} data-native-model-reference={model.id} className="min-w-0 py-1.5" title={model.id}>
          <p className="truncate text-[13px] leading-[18px]">{model.label}</p>
          {model.label !== model.id && <p className="truncate font-mono text-[11px] leading-4 text-ink-secondary">{model.id}</p>}
        </li>)}
      </ul>
    </ConnectionRow>}
  </>;
}

export function NativeCliModels({ instance, onHost }: { instance: InstanceInfo; onHost: boolean }) {
  const setup = useNativeCliSetup(instance, onHost);
  return <section data-app-detail-section="model">
    <h4 className="mb-2 font-semibold">{t("connectionDetail.model")}</h4>
    <div data-connection-card="">
      <ModelRows setup={setup} />
      {setup.error && <p role="alert" className="connection-value-body text-danger">{setup.error}</p>}
      {setup.message && <p role="status" className="connection-value-body">{setup.message}</p>}
    </div>
  </section>;
}

export function NativeCliRows({ instance, onHost = false, detail }: { instance: InstanceInfo; onHost?: boolean; detail?: boolean }) {
  const pathId = useId();
  const setup = useNativeCliSetup(instance, onHost);
  const { definition, desktop, name, app, candidates, selectedProgram, path, setPath, editing, setEditing, busy, error, message,
    directory, canOpen, detected, act, savePath, rescan, terminal } = setup;
  const found = !!instance.snapshot.version;
  const version = instance.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const program = desktop ? selectedProgram : instance.cli || instance.cliDefault;
  const bundledCodex = app?.instanceId === "codex-desktop";
  const pathLabel = t(app?.source === "desktop" ? "nativeCli.programPathLabel" : "nativeCli.pathLabel", { name: app?.source === "desktop" ? nativeCliName(app.name) : name });
  const editButton = useRef<HTMLButtonElement>(null);
  const editPath = () => { setPath(instance.cli ?? ""); setEditing(!editing); };
  const cancelPath = () => { setEditing(false); editButton.current?.focus(); };
  return <div data-native-cli-setup={instance.driverKind} className="min-w-0">
    {detail ? <div className="mx-4" data-native-runtime={desktop ? definition.driverKind : undefined}>
      <SettingRow label={t("connectionDetail.path")} path value={program || t("nativeCli.unset")}
        action={<button ref={editButton} type="button" disabled={busy} aria-expanded={editing} aria-controls={pathId} onClick={editPath}>
          {t(!detected ? "nativeCli.setPath" : app?.source === "desktop" ? "nativeCli.setProgramPath" : "nativeCli.changePath")}
        </button>} />
      <SettingRow label={t("connectionDetail.version")} value={instance.snapshot.notEngineCli ? t("nativeCli.wrongCli")
        : instance.snapshot.version || t(app?.source === "desktop" ? "nativeCli.desktopNotFound" : "nativeCli.notFound")}
        action={<button type="button" disabled={busy} onClick={() => void act(rescan)}>{t("nativeCli.rescan")}</button>} />
      <SettingRow label={t("nativeCli.signIn")} value={t(app?.source === "desktop" ? "nativeCli.desktopSignIn" : "nativeCli.signInTerminal")}
        action={<button type="button" disabled={busy || onHost || !detected} onClick={() => void act(terminal)}>{t("nativeCli.terminal")}</button>} />
      <SettingRow label={t("connectionDetail.config")} path value={directory ?? t("nativeCli.notConfigured")}
        action={<button type="button" disabled={busy || !canOpen} onClick={() => void act(setup.openFolder)}>{t("nativeCli.openConfig")}</button>} />
    </div> : <>
    <ConnectionValue label={t("nativeCli.state")} tone={detected ? undefined : "attention"}
      sub={found ? instance.snapshot.notEngineCli ? undefined : version ? `v${version}` : undefined
        : instance.nativeConfig?.directoryExists ? t("nativeCli.folderExists") : t("nativeCli.notConfigured")}
      actions={<>
        {!detected && <button type="button" className={ROW_BUTTON} disabled={busy} aria-expanded={editing} aria-controls={pathId} onClick={editPath}>{t("nativeCli.setPath")}</button>}
        <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => void act(rescan)}>{t("nativeCli.rescan")}</button>
      </>}>
      {found ? t(bundledCodex ? "nativeCli.desktopDetected" : "nativeCli.detectedState") : t(app?.source === "desktop" ? "nativeCli.desktopNotFound" : "nativeCli.notFound")}
    </ConnectionValue>
    <ConnectionValue label={t(desktop ? "nativeCli.program" : "nativeCli.path")} mono={!!program} data={desktop ? { "data-native-runtime": definition.driverKind } : undefined}
      sub={program ? sourceLabel(definition.driverKind, program) : t("nativeCli.notConfigured")}
      actions={detected && <button type="button" className={ROW_BUTTON} disabled={busy} aria-expanded={editing} aria-controls={pathId} onClick={editPath}>{t(app?.source === "desktop" ? "nativeCli.setProgramPath" : "nativeCli.changePath")}</button>}>
      {program ?? t("nativeCli.unset")}
    </ConnectionValue>
    <ConnectionValue label={t("nativeCli.signIn")} actions={<button type="button" className={ROW_BUTTON} disabled={busy || onHost || !detected} onClick={() => void act(terminal)}>{t("nativeCli.terminal")}</button>}>
      {t(bundledCodex ? "nativeCli.desktopSignIn" : "nativeCli.signInTerminal")}
    </ConnectionValue>
    <ModelRows setup={setup} />
    <ConnectionValue label={t("nativeCli.configFolder")} mono={!!directory} sub={app?.source === "desktop" ? t("nativeCli.sourceAutoHint") : undefined}
      actions={<button type="button" className={ROW_BUTTON} disabled={busy || !canOpen} onClick={() => void act(setup.openFolder)}>{t("nativeCli.openConfig")}</button>}>
      {directory ?? t("nativeCli.notConfigured")}
    </ConnectionValue>
    </>}
    {app?.source === "desktop" && (definition.driverKind === "cursorAgent" || definition.driverKind === "claudeAgent") && <p className="connection-value-body">{t("nativeCli.desktopCacheHint", { name })}</p>}
    {!detected && instance.nativeConfig?.directoryExists && <p className="connection-value-body">{t("nativeCli.folderWithoutCli")}</p>}
    {onHost && <p className="connection-value-body">{t("nativeCli.onHost")}</p>}
    {editing && <form id={pathId} noValidate className="connection-value-body flex min-w-0 flex-col gap-2" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); cancelPath(); } }}
      onSubmit={(event) => { event.preventDefault(); if (path.trim()) void act(() => savePath(path.trim())); }}>
      {desktop && candidates.length > 0 && <Select aria-label={t("nativeCli.detectedPrograms", { name })} popup="menu" value={candidates.includes(path) ? path : ""} disabled={busy} className="w-full max-w-[240px]"
        onChange={(event) => { if (event.target.value) setPath(event.target.value); }}>
        <option value="">{t("nativeCli.codexChoose")}</option>
        {candidates.map((candidate) => <option key={candidate} value={candidate}>{sourceLabel(definition.driverKind, candidate)} · {candidate}</option>)}
      </Select>}
      <input autoFocus={detail} aria-label={pathLabel} type="text" value={path} disabled={busy} onChange={(event) => setPath(event.target.value)}
        placeholder={instance.cliDefault || definition.command} spellCheck={false} className={cn(SETTINGS_INPUT, "max-w-[240px] font-mono")} />
      <div className="connection-value-actions">
        <button type="button" disabled={busy} className={ROW_FORM_BUTTON} onClick={cancelPath}>{t("common.cancel")}</button>
        <button type="button" disabled={busy} className={ROW_FORM_BUTTON} onClick={() => void act(() => savePath(""))}>{t("nativeCli.defaultPath")}</button>
        <button type="submit" disabled={busy || !path.trim()} className={ROW_FORM_BUTTON + " ui-button-primary"}>{busy ? t("common.checking") : t("nativeCli.checkSave")}</button>
      </div>
    </form>}
    {error && <p role="alert" className="connection-value-body text-danger">{error}</p>}
    {message && <p role="status" className="connection-value-body">{message}</p>}
  </div>;
}
