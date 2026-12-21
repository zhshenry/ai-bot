import { AppDisconnect, CapabilityLine, ConnectionList, ConnectionRow, ConnectionTips } from "./DesktopConnections";
import { ConnectorActions, ConnectorStatus, useConnectorPackage } from "./ConnectorPackage";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { Check, ChevronRight, Loader2, Puzzle, Terminal } from "lucide-react";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { nativeCliName } from "@/lib/native-cli-name";
import { preferredGrokCli } from "@/lib/grok-cli-app";
import { nativeCli, type NativeAppDefinition } from "../../shared/native-cli";
import { InstanceProviderMark } from "./ProviderIcons";
import { NativeCliSetup, nativeCliStatus } from "./NativeCliSettings";
import { SettingsLook } from "./SettingsPrimitives";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { ProductHeading } from "./ProductSources";
import { Select } from "./Select";

type PluginState = "checking" | "absent" | "inactive" | "enabled" | "needsTrust" | "conflict" | "accountChanged" | "signIn" | "unavailable";

function CodexStatusPlugin({ instanceId, page }: { instanceId: string; page: boolean }) {
  const [state, setState] = useState<PluginState>("checking");
  const update = useCallback(async (action?: "install" | "remove", signal?: AbortSignal) => {
    setState("checking");
    try {
      const response = await api(`/api/instances/${encodeURIComponent(instanceId)}/status-plugin`, action
        ? { method: "POST", body: JSON.stringify({ action }) } : { signal }) as { state: PluginState };
      if (!signal?.aborted) setState(response.state || "unavailable");
    } catch { if (!signal?.aborted) setState("unavailable"); }
  }, [instanceId]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void update(undefined, controller.signal); });
    return () => controller.abort();
  }, [update]);
  const installed = ["enabled", "inactive", "needsTrust", "accountChanged"].includes(state);
  const attention = state !== "checking" && state !== "enabled" && state !== "absent";
  const content = <>
    <p role="status" className="text-ink-secondary">{t(`nativeCli.activity.${state}`)}</p>
    {(installed || state === "absent") && <p className="text-[12px] leading-[18px] text-ink-secondary">{t("nativeCli.activity.privacy")}</p>}
    <div className="flex flex-wrap gap-2">
      {state === "absent" && <button type="button" className="ui-button ui-button-sm" onClick={() => void update("install")}>{t("nativeCli.activity.install")}</button>}
      <button type="button" className="ui-button ui-button-sm" disabled={state === "checking"} onClick={() => void update()}>{t("nativeCli.activity.refresh")}</button>
      {installed && <button type="button" className="ui-button ui-button-sm" onClick={() => void update("remove")}>{t("nativeCli.activity.remove")}</button>}
    </div>
  </>;
  return page ? <ConnectionRow icon={Puzzle} title={t("nativeCli.activity.title")} expanded={attention}
    label={t(state === "enabled" ? "appDetails.pluginOn" : state === "absent" ? "appDetails.pluginOff" : attention ? "desktopDetail.attention" : "common.checking")}
    tone={attention ? "attention" : state === "enabled" ? "ready" : "neutral"}>{content}</ConnectionRow>
    : <div className="mt-3 space-y-2 border-t border-ink/10 pt-3 text-[13px] leading-5">
      <p className="font-medium text-ink">{t("nativeCli.activity.title")}</p>{content}
    </div>;
}

export function NativeCliAppCard({ definition, instance: initialInstance, sources, product, productIcon, onHost = false, onOpen, page = false }: {
  productIcon?: ReactNode;
  product?: { id: string; name: string };
  definition: NativeAppDefinition; instance?: InstanceInfo; sources?: readonly InstanceInfo[]; onHost?: boolean; onOpen?(): void; page?: boolean;
}) {
  const setupId = useId();
  const connector = useConnectorPackage();
  const { refreshInstances } = useStoreActions();
  const [source, setSource] = useState<string | undefined>(definition.instanceId === "cursor" ? "cursor" : undefined);
  const instance = sources ? preferredGrokCli(sources, source) : initialInstance;
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [confirm, setConfirm] = useState<string>();
  const connected = sources ? sources.some(instance => instance.cliConnected === true) : instance?.cliConnected === true;
  const name = nativeCliName(definition.name);
  const family = nativeCli(definition.driverKind)!.instanceId;
  const controlFamily = definition.source !== "cli" ? undefined : family === "claude" ? "claudeCli" as const : family === "codex" ? "codexCli" as const : family === "grok" ? "grokCli" as const : family === "hermes" ? "hermes" as const : undefined;
  const detailKey = family === "trae-cn" || family === "qoder-cn" || family === "workbuddy-code" ? "acp" : controlFamily ?? family;
  const version = instance?.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const description = instance ? `${version ? `v${version} · ` : ""}${nativeCliStatus(instance)}` : t("nativeCli.checking");
  const connect = async () => {
    if (!instance || busy) return;
    setBusy(true);setError("");
    try {
      const targets = connected && sources ? sources.filter(item => item.cliConnected === true) : [instance];
      for (const target of targets) await api(`/api/instances/${encodeURIComponent(target.instanceId)}`, { method: "PATCH", body: JSON.stringify({ cliConnected: !connected }) });
      await refreshInstances({ reportErrors: true });
    } catch (error) { setError(error instanceof Error ? error.message : String(error));setOpen(true); }
    finally { setBusy(false); }
  };
  const rescan = async () => {
    if (busy) return;
    setBusy(true);setError("");
    try { await refreshInstances({ reportErrors: true }); }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const icon = <div className={page ? "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-control/70" : "flex size-10 shrink-0 items-center justify-center rounded-lg bg-control/70"} aria-hidden="true">
    {instance ? <InstanceProviderMark instance={instance} size={page ? 36 : 28} /> : <Terminal size={page ? 26 : 19} className="text-ink-secondary" />}
  </div>;
  if (onOpen) return <AppCatalogRow id={`cli-${product?.id ?? definition.instanceId}`} name={product?.name ?? name} icon={icon} connected={connected} onOpen={onOpen}
    caption={definition.source === "desktop" ? t("hub.desktop") : undefined}
    data-native-cli={definition.driverKind} data-native-source={definition.source} data-cli-connected={connected} />;
  const plugin = connected && family === "codex" && !onHost && instance &&
    <CodexStatusPlugin key={instance.instanceId} instanceId={instance.instanceId} page={page} />;
  const targets = (sources ?? (instance ? [instance] : [])).filter(item => item.cliConnected).map(item => item.instanceId);
  const targetKey = JSON.stringify(targets);
  const needsSetup = !instance?.snapshot.version || instance.snapshot.notEngineCli || instance.nativeConfig?.state !== "detected";
  const setup = instance && <div id={setupId} className="min-w-0 space-y-2">
    {page && sources && sources.length > 1 && <label className="mb-3 flex min-w-0 flex-col gap-1 text-[12px] text-ink-secondary">
      {t("nativeCli.codexSource")}
      <Select popup="menu" data-grok-cli-source value={instance.instanceId} disabled={busy} onChange={event => setSource(event.currentTarget.value)} className="w-full">
        {sources.map(item => <option key={item.instanceId} value={item.instanceId}>{nativeCli(item.driverKind)!.command}{item.snapshot.version ? ` · ${item.snapshot.version}` : ""}</option>)}
      </Select>
    </label>}
    <button type="button" disabled={busy} onClick={() => void rescan()} className="ui-button ui-button-sm mb-3">{t("nativeCli.rescan")}</button>
    <SettingsLook.Provider value={true}><div data-settings-look="simple"><NativeCliSetup key={instance.instanceId} instance={instance} onHost={onHost} className="px-0 pb-1" /></div></SettingsLook.Provider>
  </div>;
  return <div data-app-tile={`cli-${definition.instanceId}`} data-native-cli={definition.driverKind} data-native-source={definition.source} data-cli-connected={connected}
    className={page ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40"}>
    <div className={page ? "flex flex-wrap items-center gap-2 sm:gap-4" : "flex items-center gap-3"}>
      {productIcon ?? icon}
      <div className={page ? "min-w-0 flex-auto" : "min-w-0 flex-1"}>
        <div className="flex min-w-0 items-center gap-1.5">
          <span title={name} className={page ? "min-w-0 break-words max-sm:text-[16px] text-[20px] font-semibold leading-7 text-ink" : "truncate text-[14px] font-semibold leading-5 text-ink"}><ProductHeading name={name} /></span>
          {!page && connected && <Check size={13} strokeWidth={2.5} className="shrink-0 text-success" aria-label={t("apps.connected")} />}
        </div>
        {!page && <p className="truncate text-[13px] leading-[18px] text-ink-secondary" title={description}>{description}</p>}
      </div>
      <ConnectorActions><button type="button" data-cli-connect data-app-action={page || undefined} data-app-connect={page && !connected || undefined} disabled={busy || !instance} aria-busy={busy || undefined}
        aria-label={t(connected ? "nativeCli.disconnectApp" : "nativeCli.connectApp", { name })} onClick={() => connected ? page ? setConfirm(targetKey) : void connect() : connector.connect(connect)}
        className={page && connected ? "bg-menu! text-ink! border-hairline! hover:bg-control!" : page ? "ui-button shrink-0 rounded-full px-4" : "inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center gap-2 rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink hover:bg-raised-hover disabled:opacity-40"}>
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : t(connected ? "connectors.disconnect" : "connectors.action.connect")}
      </button></ConnectorActions>
    </div>
    {page && <AppDetailSection kind="capabilities"><div data-native-cli-capabilities><CapabilityLine title={t("appDetails.tasks")} line={t(`nativeCli.details.capability.${detailKey}`)} /></div></AppDetailSection>}
    <AppDetailSection kind="status" page={page}>
      {page && !instance && <><p role="status">{description}</p><ConnectorStatus standalone /></>}
      {instance && <div className={page ? "min-w-0" : "min-w-0 ps-[52px]"}>
        {error && <p role="alert" className="mt-1.5 text-[12px] leading-4 text-danger">{error}</p>}
        {!page && <button type="button" data-cli-details aria-expanded={open} aria-controls={setupId} onClick={() => setOpen(!open)}
          className="mt-1 inline-flex items-center gap-1 text-[12px] leading-5 text-ink-secondary hover:text-ink">
          <ChevronRight size={12} aria-hidden="true" className={open ? "rotate-90" : ""} />{t("nativeCli.appDetails")}
        </button>}
        {page ? <ConnectionList connector>
          <ConnectionRow icon={Terminal} title={t("appDetails.setup")} tone={needsSetup ? "attention" : connected ? "ready" : "neutral"}
            label={t(connected ? "apps.connected" : "apps.detail.disconnected")} expanded={!!error || !product && needsSetup}>
            <p className="break-all">{description}</p>
            {setup}
          </ConnectionRow>
          {plugin}
        </ConnectionList> : open && <>{setup}{plugin}</>}
      </div>}
    </AppDetailSection>
    {page && <AppDetailSection kind="tips"><ConnectionTips items={[
      t(controlFamily ? `nativeCli.details.usage.${controlFamily}` : "nativeCli.details.usage"), t(`nativeCli.details.limit.${detailKey}`),
      ...(definition.source === "desktop" ? [t("nativeCli.details.desktopConnection")] : []),
    ]} /></AppDetailSection>}
    {confirm && connected && <AppDisconnect name={name} disabled={busy || confirm !== targetKey}
      body={targets.length > 1 ? t("appDetails.sourcesDisconnect", { name, count: targets.length }) : undefined}
      onCancel={() => setConfirm(undefined)} onConfirm={() => { setConfirm(undefined); void connect(); }} />}
  </div>;
}
