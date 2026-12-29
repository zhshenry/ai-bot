import { AppDisconnect, CapabilityLine, ConnectionBlock, ConnectionHeader, ConnectionList, ConnectionTips, ConnectionValue, HeroAction, RowAction, type WayAction } from "./DesktopConnections";
import { ConnectionCapability } from "./AppConnectionDetail";
import { useConnectorPackage } from "./ConnectorPackage";
import { useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { LocalConnectionDetail, LocalLayout } from "./LocalConnectionDetail";
import { Loader2, Monitor, Puzzle, RefreshCw, SquareTerminal, Terminal } from "lucide-react";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { nativeCliName } from "@/lib/native-cli-name";
import { preferredGrokCli } from "@/lib/grok-cli-app";
import { nativeCli, type NativeAppDefinition } from "../../shared/native-cli";
import { InstanceProviderMark } from "./ProviderIcons";
import { ManagedRuntime } from "./ManagedRuntime";
import { NativeCliModels, NativeCliRows, nativeCliStatus } from "./NativeCliSettings";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { Select } from "./Select";

type PluginState = "checking" | "absent" | "inactive" | "enabled" | "needsTrust" | "conflict" | "accountChanged" | "signIn" | "unavailable";

export function CodexStatusPlugin({ instanceId }: { instanceId: string }) {
  const hintId = useId();
  const [state, setState] = useState<PluginState>("checking");
  const [checking, setChecking] = useState(true);
  const update = useCallback(async (action?: "install" | "remove", signal?: AbortSignal) => {
    setChecking(true);
    try {
      const response = await api(`/api/instances/${encodeURIComponent(instanceId)}/status-plugin`, action
        ? { method: "POST", body: JSON.stringify({ action }) } : { signal }) as { state: PluginState };
      if (!signal?.aborted) setState(response.state || "unavailable");
    } catch { if (!signal?.aborted) setState("unavailable"); }
    finally { if (!signal?.aborted) setChecking(false); }
  }, [instanceId]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void update(undefined, controller.signal); });
    return () => controller.abort();
  }, [update]);
  const installed = ["enabled", "inactive", "needsTrust", "accountChanged"].includes(state);
  const attention = state !== "checking" && state !== "enabled" && state !== "absent";
  const hint = [!attention && t(`nativeCli.activity.${state}`), t("nativeCli.activity.privacy")].filter(Boolean).join(" ");
  const refresh = t("nativeCli.activity.refresh");
  return <div className="cd-plugin" aria-busy={checking}>
    <ConnectionCapability icon={Puzzle} name={t("nativeCli.activity.title")}
      description={t(attention ? `nativeCli.activity.${state}` : "nativeCli.activity.description")}
      checking={checking} state={attention ? "attention" : state === "enabled" ? "ready" : "off"}
      label={attention ? undefined : t(state === "enabled" ? "appDetails.pluginOn" : "appDetails.pluginOff")}
      actions={<div className="cd-plugin-actions flex items-center gap-2">
        {(installed || state === "absent") && <span className="sr-only" id={hintId}>{hint}</span>}
        <button type="button" className="cd-action cd-plugin-check" aria-label={refresh} title={refresh} disabled={checking} onClick={() => void update()}>
          <RefreshCw size={14} aria-hidden="true" /><span>{refresh}</span></button>
        {installed && <button type="button" className="cd-action text-danger" title={hint} aria-describedby={hintId}
          disabled={checking} onClick={() => void update("remove")}>{t("nativeCli.activity.remove")}</button>}
        {state === "absent" && <button type="button" className="cd-action cd-primary" title={hint} aria-describedby={hintId}
          disabled={checking} onClick={() => void update("install")}>{t("nativeCli.activity.install")}</button>}
      </div>} />
  </div>;
}

function cliDetail(definition: NativeAppDefinition) {
  const family = nativeCli(definition.driverKind)!.instanceId;
  const controlFamily = definition.source !== "cli" ? undefined : family === "claude" ? "claudeCli" as const : family === "codex" ? "codexCli" as const : family === "grok" ? "grokCli" as const : family === "hermes" ? "hermes" as const : undefined;
  const detailKey = (family === "trae-cn" || family === "qoder-cn" || family === "workbuddy-code" ? "acp" : controlFamily ?? family) as
    "acp" | "claudeCli" | "codexCli" | "grokCli" | "hermes" | "claude" | "codex" | "grok" | "cursor" | "pi" | "deepseek";
  return { detailKey, controlFamily };
}

export function NativeCliCapabilities({ definitions }: { definitions: readonly NativeAppDefinition[] }) {
  const line = [...new Set(definitions.flatMap(definition => t(`nativeCli.details.capability.${cliDetail(definition).detailKey}`).split(" · ")))].join(" · ");
  return <div data-native-cli-capabilities><CapabilityLine title={t("appDetails.tasks")} line={line} /></div>;
}

export function NativeCliProductIcon({ instance }: { instance?: InstanceInfo }) {
  return <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-control/70" aria-hidden="true">
    {instance ? <InstanceProviderMark instance={instance} size={36} /> : <Terminal size={26} className="text-ink-secondary" />}
  </div>;
}

export function nativeCliTips(definition: NativeAppDefinition) {
  const { detailKey, controlFamily } = cliDetail(definition);
  return [
    t(controlFamily ? `nativeCli.details.usage.${controlFamily}` : "nativeCli.details.usage"), t(`nativeCli.details.limit.${detailKey}`),
    ...(definition.source === "desktop" ? [t("nativeCli.details.desktopConnection")] : []),
  ];
}

export function NativeCliAppCard({ definition, instance: initialInstance, sources, product, productIcon, onHost = false, onOpen, primary = false }: {
  productIcon?: ReactNode;
  product?: { id: string; name: string };
  definition: NativeAppDefinition; instance?: InstanceInfo; sources?: readonly InstanceInfo[]; onHost?: boolean; onOpen?(): void;
} & WayAction) {
  const connector = useConnectorPackage();
  const view = useContext(LocalLayout);
  const { refreshInstances } = useStoreActions();
  const [source, setSource] = useState<string | undefined>(definition.instanceId === "cursor" ? "cursor" : undefined);
  const instance = sources ? preferredGrokCli(sources, source) : initialInstance;
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const connected = !!instance?.cliConnected;
  const name = nativeCliName(definition.name);
  const version = instance?.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const description = instance ? `${version ? `v${version} · ` : ""}${nativeCliStatus(instance)}` : t("nativeCli.checking");
  const connect = async () => {
    if (!instance || busy) return;
    setBusy(true);setError("");
    try {
      const targets = connected && sources ? sources.filter(item => item.cliConnected === true) : [instance];
      for (const target of targets) await api(`/api/instances/${encodeURIComponent(target.instanceId)}`, { method: "PATCH", body: JSON.stringify({ cliConnected: !connected }) });
      await refreshInstances({ reportErrors: true });
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const rescan = async () => {
    if (busy) return;
    setBusy(true);setError("");
    try { await refreshInstances({ reportErrors: true }); }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const desktopSource = definition.source === "desktop";
  const workBuddyCode = definition.instanceId === "workbuddy-code" && <span aria-hidden="true" className="relative size-full">
    <img src="/app-logos/workbuddy.png" alt="" className="size-full rounded-[inherit]" />
    <SquareTerminal size={17} className="absolute -bottom-0.5 -end-0.5 rounded bg-ink text-panel ring-2 ring-panel" />
  </span>;
  const icon = <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-control/70" aria-hidden="true">
    {workBuddyCode || (instance ? <InstanceProviderMark instance={instance} size={36} /> : <Terminal size={26} className="text-ink-secondary" />)}
  </div>;
  if (onOpen) {
    const tileIcon = <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-control/70" aria-hidden="true">
      {workBuddyCode || (instance ? <InstanceProviderMark instance={instance} size={28} /> : <Terminal size={19} className="text-ink-secondary" />)}
    </div>;
    return <AppCatalogRow id={`cli-${product?.id ?? definition.instanceId}`} name={product?.name ?? name} icon={tileIcon}
      connected={sources ? sources.some(item => item.cliConnected === true) : connected} onOpen={onOpen}
      caption={desktopSource ? t("hub.desktop") : undefined}
      data-native-cli={definition.driverKind} data-native-source={definition.source} data-cli-connected={connected} />;
  }
  const plugin = connected && nativeCli(definition.driverKind)!.instanceId === "codex" && !onHost && instance && <CodexStatusPlugin key={"status-" + instance.instanceId} instanceId={instance.instanceId} />;
  const needsSetup = !!instance && (!instance.snapshot.version || instance.snapshot.notEngineCli || instance.nativeConfig?.state !== "detected");
  const actionLabel = t(busy ? "common.checking" : connected ? "connectors.disconnect" : "connectors.action.connect");
  const actionProps = { disabled: busy || !instance, "aria-busy": busy || undefined,
    "aria-label": t(connected ? "nativeCli.disconnectApp" : "nativeCli.connectApp", { name }), "data-cli-connect": "", "data-app-connect": !connected || undefined } as const;
  const runAction = () => connected ? setConfirm(true) : void connector.connect(connect);
  const actionContent = <>{busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}{actionLabel}</>;
  const block = <ConnectionBlock kind="cli" id={definition.instanceId} icon={desktopSource ? Monitor : SquareTerminal} title={t(desktopSource ? "hub.sourceDesktop" : "hub.sourceCli")}
    sub={name} connector expanded={!!error || undefined}
    tone={connected ? needsSetup ? "attention" : "ready" : "neutral"}
    label={t(connected ? needsSetup ? "desktopDetail.attention" : "apps.connected" : "apps.detail.disconnected")}
    actions={product ? <RowAction primary={!connected && primary} quiet={connected} onClick={runAction} {...actionProps}>{actionContent}</RowAction> : undefined}
    notice={error && <p role="alert" className="text-danger">{error}</p>}>
    {instance && sources && sources.length > 1 && <ConnectionValue label={t("nativeCli.source")} control
      actions={<RowAction disabled={busy} onClick={() => void rescan()}>{t("nativeCli.rescan")}</RowAction>}>
      <Select popup="menu" data-grok-cli-source value={instance.instanceId} disabled={busy} onChange={event => setSource(event.currentTarget.value)} className="w-full">
        {sources.map(item => <option key={item.instanceId} value={item.instanceId}>{nativeCli(item.driverKind)!.command}{item.snapshot.version ? ` · ${item.snapshot.version}` : ""}</option>)}
      </Select>
    </ConnectionValue>}
    {!desktopSource && !onHost && instance && ["claude", "codex", "grok", "pi"].includes(instance.instanceId) &&
      <ManagedRuntime key={"runtime-" + instance.instanceId} application={instance.instanceId} refresh={() => refreshInstances({ reportErrors:true })}
        explicit={!!instance.cli && instance.cli !== instance.cliDefault && !!instance.snapshot.version} />}
    {instance ? <NativeCliRows detail={!!view} key={instance.instanceId} instance={instance} onHost={onHost} /> : <p role="status" className="connection-value-body">{description}</p>}
    {plugin}
  </ConnectionBlock>;
  const confirmDialog = confirm && connected && <AppDisconnect name={name} disabled={busy}
    body={sources && sources.filter(item => item.cliConnected).length > 1 ? t("appDetails.sourcesDisconnect", { name, count: sources.filter(item => item.cliConnected).length }) : undefined}
    onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void connect(); }} />;
  if (view) return <>
    <LocalConnectionDetail view={view} icon={productIcon ?? icon} cli={!desktopSource} instance={instance?.instanceId}
      connected={connected} attention={!!error || connected && needsSetup} pending={busy}
      sessions={{ connected }} tasks={{ connected, attention: connected && needsSetup, description: t(`nativeCli.details.capability.${cliDetail(definition).detailKey}`) }}
      models={instance && <NativeCliModels key={instance.instanceId} instance={instance} onHost={onHost} />}
      actionLabel={actionLabel} actionDisabled={actionProps.disabled} runAction={runAction} refresh={rescan}
      tips={<AppDetailSection kind="tips"><ConnectionTips items={nativeCliTips(definition)} /></AppDetailSection>}>
      {block}
    </LocalConnectionDetail>{confirmDialog}
  </>;
  if (product) return <>{block}{confirmDialog}</>;
  const data = { "data-native-cli": definition.driverKind, "data-native-source": definition.source, "data-cli-connected": connected };
  return <div data-app-tile={`cli-${definition.instanceId}`} {...data} className="flex min-w-0 flex-col gap-5">
    <ConnectionHeader name={name} icon={productIcon ?? icon} action={<HeroAction quiet={connected} onClick={runAction} {...actionProps}>{actionContent}</HeroAction>} />
    <AppDetailSection kind="capabilities"><NativeCliCapabilities definitions={[definition]} /></AppDetailSection>
    <AppDetailSection kind="status"><ConnectionList>{block}</ConnectionList></AppDetailSection>
    <AppDetailSection kind="tips"><ConnectionTips items={nativeCliTips(definition)} /></AppDetailSection>
    {confirmDialog}
  </div>;
}
