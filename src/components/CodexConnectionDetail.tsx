import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Activity, Circle, CircleCheck, FileText, Loader2, MessagesSquare, SquareTerminal } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import type { nativeProducts } from "@/lib/native-products";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions } from "@/state/store-select";
import { CLI_DEFAULT_MODEL, nativeCliInstallationSource } from "../../shared/native-cli";
import type { ConnectorPackageStatus } from "../../shared/connector-packages";
import { ConnectorPackage, type PackageGate } from "./ConnectorPackage";
import { AppConnectionDetail, ConnectionSettings, SettingRow, type ConnectionWay } from "./AppConnectionDetail";
import { CodexStatusPlugin, NativeCliCapabilities, NativeCliProductIcon, nativeCliTips } from "./NativeCliAppCard";
import { NativeModelList, useNativeCliSetup } from "./NativeCliSettings";
import { AppDisconnect } from "./DesktopConnections";
import { ManagedRuntime } from "./ManagedRuntime";
import { Select } from "./Select";
import { SETTINGS_INPUT } from "./SettingsPrimitives";

type Product = ReturnType<typeof nativeProducts>[number];
type Source = Product["sources"][number];
type Method = ConnectionWay & Source;
type Props = { product: Product; initial: string; enabled?: boolean; onHost: boolean; children: ReactNode;
  onChange(id: string, status: ConnectorPackageStatus): void };

type Check = { login: "signed-in" | "signed-out" | "unknown" | "external"; state: string };
function checkLogin(id: string, signal?: AbortSignal) {
  return api<Check>("/api/instances/" + id + "/native-status", { method: "POST", body: "{}", signal });
}

function method(source: Source, gate: PackageGate): Method {
  const { instance, definition } = source;
  const connected = !!instance?.cliConnected;
  const attention = connected && (instance?.snapshot.authenticated === false || !source.detected || instance?.snapshot.state !== "available" ||
    !!gate.status?.removed || !!gate.status?.missingDependency || !!gate.status?.installed && !gate.installed);
  const state = !connected ? "off" : attention ? "attention" : "ready";
  const uncertain = state === "ready" ? "unknown" : state;
  const verified = instance?.snapshot.authenticated === true ? state : uncertain;
  return { ...source, kind: definition.source, id: definition.instanceId, gate, connected, attention, unavailable: !instance,
    capabilities: definition.source === "cli" ? [
      { icon: SquareTerminal, name: t("connectionDetail.task"), description: t("connectionDetail.taskHint"), state: verified },
      { icon: MessagesSquare, name: t("connectionDetail.history"), description: t("connectionDetail.historyCli"), state },
      { icon: Activity, name: t("connectionDetail.progress"), description: t("connectionDetail.progressHint"), state: verified },
    ] : [
      { icon: MessagesSquare, name: t("connectionDetail.history"), description: t("connectionDetail.historyDesktop"), state },
      { icon: FileText, name: t("connectionDetail.read"), description: t("connectionDetail.readHint"), state },
      { icon: Activity, name: t("connectionDetail.live"), description: t("connectionDetail.liveHint"), state: uncertain },
    ],
  };
}

export function CodexConnectionDetail(props: Props) {
  const [cli, desktop] = props.product.sources;
  const { enabled, onChange } = props;
  return <ConnectorPackage id={cli.definition.instanceId} name={cli.definition.name} enabled={enabled} onChange={onChange} inlineStatus>
    {cliGate => <ConnectorPackage id={desktop.definition.instanceId} name={desktop.definition.name} enabled={enabled} onChange={onChange} inlineStatus>
      {desktopGate => <Detail {...props} methods={[method(desktop, desktopGate), method(cli, cliGate)]} />}
    </ConnectorPackage>}
  </ConnectorPackage>;
}

function Dialog({ title, close, children, actions, locked }: { locked?: boolean; title: string; close(): void; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalDialog(ref, close);
  return createPortal(<div className="fixed inset-0 z-[65] grid place-items-center bg-black/40 p-3">
    <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
      className="ui-modal flex h-[460px] max-h-[calc(100dvh-24px)] w-full min-w-0 max-w-[540px] flex-col overflow-hidden rounded-2xl border border-hairline bg-panel text-ink shadow-2xl">
      <h3 className="px-6 pt-6 text-xl font-semibold">{title}</h3>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4 text-sm [scrollbar-gutter:stable] [overflow-wrap:anywhere]">{children}</div>
      <footer className="flex flex-wrap justify-end gap-2 px-6 pb-5">
        <button type="button" className="ui-button ui-button-secondary" disabled={locked} onClick={close}>{t("common.cancel")}</button>
        {actions}
      </footer>
    </div>
  </div>, document.body);
}

function Summary({ way }: { way: Method }) {
  const instance = way.instance!;
  const program = instance.cli && instance.cli !== "codex" ? instance.cli : instance.cliCandidates?.find(path =>
    nativeCliInstallationSource(instance.driverKind, path) === way.kind) || instance.cliDefault;
  return <div className="space-y-2 rounded-xl bg-control/60 p-4 text-ink">
    <div className="flex justify-between gap-2"><strong>{way.definition.name}</strong>
      <span className="text-ink-secondary">{way.detected ? t("connectionDetail.reuse") : t("connectionDetail.missing")}</span></div>
    {program && <p className="truncate font-mono text-xs text-ink-secondary" title={program}>{program}</p>}
    <p>{instance.nativeConfig?.provider && instance.nativeConfig.provider !== "openai" ? t("connectionDetail.custom", { provider: instance.nativeConfig.provider })
      : instance.snapshot.account?.email || t(instance.snapshot.authenticated ? "connectionDetail.available" : "connectionDetail.unknown")}</p>
  </div>;
}

function Detail({ methods, initial, product, onHost, children }: Props & { methods: Method[] }) {
  const { refreshInstances, dispatch } = useStoreActions();
  const [id, select] = useState(initial);
  const [dialog, setDialog] = useState<"disconnect" | "review" | "setup" | "verify" | "retry">();
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const [loginCheck, setLoginCheck] = useState<{ instance: InstanceInfo; result: Check }>();
  const withLogin = (way: Method, result = loginCheck?.instance === way.instance ? loginCheck?.result : undefined) => {
    if (!way.instance || !result) return way;
    const { login, state } = result;
    return method({ ...way, instance: { ...way.instance, snapshot: { ...way.instance.snapshot,
      state: state === "available" ? "available" : "unavailable",
      authenticated: login === "signed-out" ? false : login === "signed-in" || undefined } } }, way.gate);
  };
  const current = methods.find(m => m.id === id)!;
  const selected = withLogin(current);
  const { instance, gate, definition } = selected;
  const cancel = () => { if (!active.current) { setDialog(undefined); setError(""); } };
  useEffect(() => () => { active.current = null; }, []);
  async function run(target: string, connect?: boolean) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError("");
    if (connect) setDialog("verify");
    try {
      const result = connect === undefined ? undefined : await api<{ instances: InstanceInfo[] }>("/api/instances/" + encodeURIComponent(target), {
        method: "PATCH", body: JSON.stringify({ cliConnected: connect }), signal: controller.signal,
      });
      if (Array.isArray(result?.instances)) dispatch({ type: "instances", instances: result.instances });
      else await refreshInstances({ reportErrors: true });
      if (active.current !== controller) return;
      setChecked(prev => ({ ...prev, [target]: new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }) }));
      setDialog(undefined);
    } catch (e) {
      if (active.current === controller) {
        setError(e instanceof Error ? e.message : String(e));
        setDialog(connect ? "retry" : undefined);
        if (connect !== undefined) void refreshInstances({ cached: true });
      }
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }
  async function inspect(way: Method, adding = false) {
    if (active.current || !way.instance) return;
    if (adding && onHost && !way.connected && way.instance.snapshot.authenticated !== true) {
      setError(t("nativeCli.onHost"));
      return;
    }
    if (onHost || !way.detected || adding && (way.connected || way.instance.snapshot.authenticated !== undefined)) {
      if (adding) change(way);
      else await run(way.id);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError(""); setLoginCheck(undefined);
    try {
      const result = await checkLogin(way.id, controller.signal);
      if (active.current !== controller) return;
      setLoginCheck({ instance: way.instance, result });
      setChecked(prev => ({ ...prev, [way.id]: new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }) }));
      if (result.login === "unknown") {
        setError(t("connectionDetail.unknownLogin"));
        if (adding) setDialog("setup");
      } else if (adding) change(withLogin(way, result));
    } catch (e) {
      if (active.current === controller) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }
  function change(way: Method) {
    setError("");
    if (way.connected) return setDialog("disconnect");
    if (!way.detected || way.instance?.snapshot.state !== "available" || way.instance.snapshot.authenticated === false) return setDialog("setup");
    setDialog(undefined);
    way.gate.connect(installed => installed ? void run(way.id, true) : setDialog("review"), false, <Summary way={way} />);
  }
  const name = definition.name;
  const title = t("connectionDetail.connect", { name });
  const button = (label: string, action: () => void) => <button type="button" className="ui-button ui-button-primary" onClick={action}>{label}</button>;
  return <div data-app-tile={product.id}>
    <AppConnectionDetail name={product.name} icon={<NativeCliProductIcon instance={instance ?? product.preferred.instance} />}
      methods={methods.map(m => withLogin(m))} selected={selected} select={next => { if (!busy) { select(next); setError(""); } }}
      change={way => void inspect(methods.find(m => m.id === way.id)!, true)} pending={busy} refresh={() => void inspect(current)} checked={checked[id]}>
      {error && !dialog && <p role="alert" className="text-sm text-danger">{error}</p>}
      {gate.row}
      {instance ? <NativeSettings key={id} instance={instance} way={selected} onHost={onHost} check={() => inspect(current)} />
        : <p role="status">{t("connectionDetail.unavailable")}</p>}
      <div className="space-y-1 text-xs leading-5 text-ink-secondary" data-app-detail-section="tips">
        <NativeCliCapabilities definitions={[definition]} />
        {nativeCliTips(definition).map(text => <p key={text}>{text}</p>)}
      </div>
      {children}
    </AppConnectionDetail>
    {dialog === "disconnect" && <AppDisconnect name={name} disabled={busy} onCancel={cancel} onConfirm={() => {
      setDialog(undefined); void run(id, false);
    }} />}
    {dialog === "setup" && instance && <Dialog title={title} close={cancel} actions={!error && selected.detected && instance.snapshot.state === "available" && instance.snapshot.authenticated !== false && button(t("connectionDetail.resume"), () => void inspect(current, true))}>
      <p>{t("connectionDetail.notReady")}</p>
      <NativeSetup instance={instance} onHost={onHost} check={() => inspect(current, true)} />
      {error && <p role="alert" className="text-danger">{error}</p>}
    </Dialog>}
    {dialog === "review" && instance && <Dialog title={title} close={cancel}
      actions={button(t("connectors.action.connect"), () => void run(id, true))}>
      <Summary way={selected} />
      <div className="flex justify-between gap-2"><span>{t("connectionDetail.source", {name})} {gate.status?.installed && "v" + gate.status.installed.version}</span>
        <span>{t("connectionDetail.reuse")}</span></div>
      <p className="text-ink-secondary">{t("connectionDetail.approved")}</p>
    </Dialog>}
    {(dialog === "verify" || dialog === "retry") && <Dialog locked={busy} title={t("connectionDetail.connecting", {name})} close={cancel}
      actions={dialog === "retry" && button(t("connectionDetail.check"), () => void run(id))}>
      <ol aria-live="polite">{[name, t("connectionDetail.source",{name})+(gate.status?.installed ? " v"+gate.status.installed.version : ""),
        t("connectionDetail.access"), t("connectionDetail.verify")].map((label,i) => <li className="cd-step" key={i} data-stage={i<3 ? "done" : "current"}>
          {i<3 ? <CircleCheck size={17}/> : busy ? <Loader2 className="animate-spin" size={17}/> : <Circle size={17}/>}{label}
        </li>)}</ol>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </Dialog>}
  </div>;
}

type Setup = ReturnType<typeof useNativeCliSetup>;

function Feedback({ setup }: { setup: Setup }) {
  return <>{setup.error && <p role="alert" className="text-sm text-danger">{setup.error}</p>}
    {setup.message && <p role="status" className="text-sm text-ink-secondary">{setup.message}</p>}</>;
}

function ProgramEditor({ setup }: { setup: Setup }) {
  const { candidates, path, setPath, busy, act, savePath } = setup;
  return <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (path.trim()) void act(() => savePath(path.trim())); }}>
    {!!candidates.length && <Select aria-label={t("nativeCli.detectedPrograms", { name: setup.name })}
      value={candidates.includes(path) ? path : ""} disabled={busy} className="w-full" onChange={e => setPath(e.target.value)}>
      <option value="">{t("nativeCli.codexChoose")}</option>
      {candidates.map(value => <option value={value} key={value}>{value}</option>)}
    </Select>}
    <label className="block">{t("connectionDetail.path")}
      <input className={SETTINGS_INPUT + " mt-2 w-full font-mono"} spellCheck={false} disabled={busy} value={path}
        placeholder={setup.definition.command} onChange={e => setPath(e.target.value)} />
    </label>
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="ui-button" disabled={busy} onClick={() => void act(() => savePath(""))}>{t("nativeCli.defaultPath")}</button>
      <button type="submit" className="ui-button ui-button-primary" disabled={busy || !path.trim()}>{t("nativeCli.checkSave")}</button>
    </div>
  </form>;
}

function Login({ setup, onHost }: { setup: Setup; onHost: boolean }) {
  if (onHost) return <p>{t("nativeCli.onHost")}</p>;
  return <>
    <p>{t("connectionDetail.terminal")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={setup.busy} className="ui-button ui-button-primary"
        onClick={() => void setup.act(() => setup.terminal(["login"]))}>{t("connectionDetail.web")}</button>
      <button type="button" disabled={setup.busy} className="ui-button ui-button-secondary"
        onClick={() => void setup.act(() => setup.terminal(["login", "--device-auth"]))}>{t("connectionDetail.device")}</button>
    </div>
  </>;
}

function Runtime({ instance }: { instance: InstanceInfo }) {
  const { refreshInstances } = useStoreActions();
  return <ManagedRuntime application="codex" refresh={() => refreshInstances({ reportErrors: true })}
    explicit={!!instance.cli && instance.cli !== instance.cliDefault && !!instance.snapshot.version} />;
}

function NativeSetup({ instance, onHost, check }: { instance: InstanceInfo; onHost: boolean; check(): Promise<void> }) {
  const setup = useNativeCliSetup(instance, onHost);
  return <>
    {!setup.detected && !onHost && instance.instanceId === "codex" && <Runtime instance={instance} />}
    {setup.detected ? <Login setup={setup} onHost={onHost} /> : <ProgramEditor setup={setup} />}
    <button type="button" disabled={setup.busy} className="ui-button" onClick={() => void setup.act(setup.detected ? check : setup.rescan)}>{t("connectionDetail.check")}</button>
    <Feedback setup={setup} />
  </>;
}

function TaskModel({ instance, setup }: { instance: InstanceInfo; setup: Setup }) {
  const { refreshInstances, dispatch } = useStoreActions();
  const model = instance.nativeConfig?.taskModel;
  const needsReview = instance.nativeConfig?.taskModelNeedsReview;
  const options = setup.models.filter(item => !item.orgBlocked && !item.needsCliUpdate && !item.id.includes("::"));
  const save = async (value: string) => {
    const result = await api<{ instances: InstanceInfo[] }>("/api/instances/codex", { method: "PATCH", body: JSON.stringify({ cliTaskModel: value === CLI_DEFAULT_MODEL ? null : value }) });
    if (Array.isArray(result?.instances)) dispatch({ type: "instances", instances: result.instances });
    else await refreshInstances({ reportErrors: true });
  };
  return <div className="cd-card cd-model" title={t("connectionDetail.modelScope")}>
    <strong>{t("connectionDetail.model")}</strong>
    <Select aria-label={t("connectionDetail.model")} variant="quiet" popup="menu" className="w-full min-w-0"
      disabled={setup.busy} value={needsReview ? "" : model ?? CLI_DEFAULT_MODEL} onChange={e => { const value = e.target.value; void setup.act(() => save(value)); }}>
      {needsReview && <option value="" disabled>{t("connectionDetail.reviewModel")}</option>}
      <option value={CLI_DEFAULT_MODEL}>{[t("nativeCli.defaultModel"), setup.configuredModel].filter(Boolean).join(" · ")}</option>
      {model && !options.some(item => item.id === model) && <option value={model} disabled>{model} · {t("connectionDetail.unknown")}</option>}
      {options.map(item => <option key={item.id} value={item.id}>{item.label || item.id}</option>)}
    </Select>
    <button type="button" disabled={setup.busy || !setup.detected} onClick={() => void setup.act(setup.readModels)}>{t("nativeCli.readModels")}</button>
  </div>;
}

function NativeSettings({ instance, way, onHost, check }: { instance: InstanceInfo; way: Method; onHost: boolean; check(): Promise<void> }) {
  const setup = useNativeCliSetup(instance, onHost);
  const [login, setLogin] = useState(false);
  const { snapshot, nativeConfig } = instance;
  const { gate } = way;
  const program = setup.selectedProgram || (setup.detected && (instance.cliDefault || instance.cli)) || "";
  const account = snapshot.authenticated === false ? t("connectionDetail.signedOut") : snapshot.account?.email ||
    (nativeConfig?.provider && nativeConfig.provider !== "openai" ? t("connectionDetail.custom",{ provider: nativeConfig.provider }) :
      t(snapshot.authenticated ? "connectionDetail.available" : "connectionDetail.unknown"));
  return <div data-native-cli-setup={way.id} className="space-y-4">
    {way.kind === "cli" && way.connected && <TaskModel setup={setup} instance={instance} />}
    {way.connected && !onHost && <section>
      <h4 className="mb-2 font-semibold">{t("connectionDetail.extras")}</h4>
      <div className="cd-card"><CodexStatusPlugin instanceId={way.id} /></div>
    </section>}
    <ConnectionSettings kind={way.kind} fields={{
      path: { label: t("connectionDetail.path"), value: program || t("connectionDetail.missing"), path: !!program,
        action: <button className="cd-action" type="button" disabled={setup.busy} onClick={() => {
          setup.setPath(program); setup.setEditing(true);
        }}>{t(program ? "connectionDetail.change" : "connectionDetail.choose")}</button> },
      version: snapshot.version ? { label: t("connectionDetail.version"), value: snapshot.version } : undefined,
      account: setup.detected ? { label: t("connectionDetail.account"), value: account,
        action: !onHost && <button type="button" className="cd-action" onClick={() => setLogin(true)}>{t(snapshot.authenticated ? "connectionDetail.again" : "connectionDetail.login")}</button> } : undefined,
      directory: setup.directory ? { label: t("connectionDetail.config"), value: setup.directory, path: true,
        action: setup.canOpen && <button type="button" className="cd-action" disabled={setup.busy}
          onClick={() => void setup.act(setup.openFolder)}>{t("connectionDetail.open")}</button> } : undefined,
    }}>
      {gate.menu && <SettingRow label={t("package.connector")} value={gate.installed && gate.status?.installed ? "v" + gate.status.installed.version : gate.stateNote ?? t("connectionDetail.unknown")} action={gate.menu} />}
      {way.kind === "cli" && !onHost && <Runtime instance={instance} />}
      {setup.detected && <NativeModelList setup={setup} listOnly={way.kind === "cli" && way.connected} />}
      {onHost && <p className="py-3 text-xs text-ink-secondary">{t("nativeCli.onHost")}</p>}
    </ConnectionSettings>
    {setup.editing ? <Dialog title={t("connectionDetail.path")} close={() => setup.setEditing(false)}>
      <ProgramEditor setup={setup} /><Feedback setup={setup} />
    </Dialog> : login ? <Dialog title={t("connectionDetail.login") + " · " + way.definition.name} close={() => setLogin(false)}
      actions={<button type="button" className="ui-button ui-button-primary" disabled={setup.busy}
        onClick={() => void setup.act(async () => { await check(); setLogin(false); })}>{t("connectionDetail.check")}</button>}>
      <Login setup={setup} onHost={onHost} /><Feedback setup={setup} />
    </Dialog> : <Feedback setup={setup} />}
  </div>;
}
