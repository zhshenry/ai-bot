import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowUpCircle, Download, MoreHorizontal, Package, RefreshCw, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { api, ApiError } from "@/state/api";
import type { LocaleKey } from "@/locales";
import { connectorProblems, isEnterpriseConnectorId, isPublicConnectorId, type ConnectorPackageStatus, type ConnectorPlan } from "../../shared/connector-packages";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";
import { ConfirmDialog } from "./ConfirmDialog";
import { LegacyConnectionsContext } from "./LegacyConnections";

export function availableUpdate(status?: ConnectorPackageStatus, connected = false) {
  if (!status?.configured || !status.available || status.offline || status.removed) return;
  const { installed, available } = status;
  if (!installed) return connected ? available.version : undefined;
  return installed.enabled && !installed.revoked && installed.version !== available.version ? available.version : undefined;
}

type Continuation = (installedNow?: boolean) => void;
export interface PackageGate {
  refresh?(): void;
  busy?: boolean;
  version?: string;
  status?: ConnectorPackageStatus;
  connect(action: Continuation, existing?: boolean, summary?: ReactNode): void;
  installed: boolean;
  checking: boolean;
  row?: ReactNode;
  updateUnavailable?: boolean;
  update?: ReactNode;
  menu?: ReactNode;
  stateNote?: string;
}
const ConnectorContext = createContext<PackageGate>({ connect: action => action(), installed: false, checking: false });
export const useConnectorPackage = () => useContext(ConnectorContext);

export function ConnectorActions({ children, plain = false }: { children?: ReactNode; plain?: boolean }) {
  const { menu, update } = useConnectorPackage();
  if (plain) return <>{update}{children}{menu}</>;
  if (!menu) return <>{children}</>;
  return <div data-package-actions="" className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5 sm:gap-2">
    {update}{children}{menu}
  </div>;
}

export function ConnectorStatus({ standalone = false }: { standalone?: boolean }) {
  const { row } = useConnectorPackage();
  return row && standalone ? <div className="overflow-hidden rounded-[14px] border border-hairline bg-menu">{row}</div> : row;
}

const permissionNames = new Map<string, LocaleKey>([
  ["get_me", "package.identity"], ["search_repositories", "package.search"],
  ["read", "package.read"], ["write", "package.write"], ["receive", "package.receive"],
  ["reply", "package.reply"], ["schedule", "package.schedule"], ["send", "package.send"],
  ["table", "package.table"], ["group", "package.group"], ["session", "package.sessions"],
  ["checkin", "package.checkin"], ["discover", "package.discover"],
]);

export function permissions(names: string[]) {
  return names.map(name => {
    const key = permissionNames.get(name);
    return key ? t(key) : name;
  }).join(" · ");
}

export function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const [scale, unit] = bytes < 1048576 ? [1024, "KB"] as const : [1048576, "MB"] as const;
  return Math.ceil(bytes / scale * 10) / 10 + " " + unit;
}

type Step = "checking" | "confirm" | "downloading" | "error";

export function problemMessage(problem: unknown, fallback: LocaleKey): LocaleKey {
  const known = connectorProblems.find(code => code === problem);
  return known ? `package.problem.${known}` : fallback;
}

function InstallDialog({ name, summary, enterprise, step, error, plan, current, legacy, progress, cancel, confirm }: {
  name: string; summary?: ReactNode; enterprise: boolean; step: Step; error?: LocaleKey; plan?: ConnectorPlan; current?: string; legacy: boolean; progress?: ConnectorPackageStatus["progress"];
  cancel(): void; confirm(approveAdded: boolean): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [approveAdded, setApproveAdded] = useState(false);
  useModalDialog(ref, cancel);
  useEffect(() => { cancelButton.current?.focus(); }, []);
  const updating = current && plan && current !== plan.version;
  const optional = !!current && !!plan?.addedPermissions.length;
  const extra = plan?.dependencies.reduce((sum, dep) => sum + (dep.reused ? 0 : dep.bytes), 0) ?? 0;
  const ready = step === "confirm";
  return createPortal(<div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
    onMouseDown={event => { if (event.target === event.currentTarget) { event.preventDefault(); cancel(); } }}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" data-look="dialog" aria-labelledby="connector-download-title"
      className={`ui-modal flex max-h-[90dvh] w-full ${summary ? "max-w-[540px]" : "max-w-[440px]"} flex-col overflow-hidden rounded-2xl border border-hairline bg-panel text-ink shadow-2xl`}>
      <header className="flex shrink-0 items-center gap-2 px-5 pt-4">
        <Package size={18} className="shrink-0 text-ink-secondary" aria-hidden="true" />
        <h3 className="min-w-0 flex-1 break-words text-[16px] font-semibold" id="connector-download-title">
          {t(legacy ? "package.upgradeTitle" : updating ? "package.updateTitle" : "package.installTitle", { name })}
        </h3>
        <button type="button" aria-label={t("common.close")} className="rounded-full p-1.5 text-ink-secondary hover:bg-control" onClick={cancel}><X size={16} /></button>
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto [scrollbar-gutter:stable] px-5 py-4 text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">
        {step === "checking" && <p role="status">{t("common.checking")}</p>}
        {step === "error" && <p role="alert" className="text-danger">{t(error ?? "package.failed")}</p>}
        {plan && <>{summary}<div className="divide-y divide-hairline rounded-xl border border-hairline bg-menu px-3">
          <div className="flex gap-2 py-2.5">
            <div className="min-w-0 flex-1"><p className="font-medium text-ink">{summary && <>{t("connectionDetail.source", { name })} · </>}{legacy ? <>{t("package.legacy")} → </> : updating && <>v{current} → </>}v{plan.version}</p>
              <p className="text-[12px]">{enterprise ? t("package.enterprise") : plan.source}</p>
            </div><span className="shrink-0 tabular-nums">{size(Math.max(0, plan.bytes - extra))}</span>
          </div>
          {plan.dependencies.map(dep => <div key={dep.name} className="flex gap-2 py-2.5">
            <div className="min-w-0 flex-1"><p className="font-medium text-ink">{dep.name} {dep.version}</p>
              <p className="text-[12px]">{dep.source}</p></div>
            <span className="shrink-0 tabular-nums">{dep.reused ? t("package.reuse") : size(dep.bytes)}</span>
          </div>)}
          <div className="flex justify-between gap-3 py-2.5 font-medium text-ink"><span>{t("package.total")}</span><span>{size(plan.bytes)}</span></div>
        </div>
        {step === "downloading" ? <div role="status">
          <progress className="w-full" value={progress?.received ?? 0} max={progress?.total || plan.bytes || 1} />
          {t("package.progress", { received: size(progress?.received ?? 0), total: size(progress?.total || plan.bytes) })}
        </div> : <>
          {plan.changes && <p className="whitespace-pre-line">{plan.changes}</p>}
          {plan.permissions.length > 0 && <div><p className="font-medium text-ink">{t("package.permissions")}</p>
            <p>{permissions(plan.permissions)}</p></div>}
          {optional && ready && <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-hairline bg-menu p-3">
            <input type="checkbox" className="mt-1 shrink-0" checked={approveAdded} onChange={event => setApproveAdded(event.target.checked)} />
            <span><span className="block font-medium text-ink">{t("package.newPermissions")}</span>
              {permissions(plan.addedPermissions)}</span>
          </label>}
          {enterprise && <p>{t("package.separateCli")}</p>}
          <p>{t("package.notice")}</p>
        </>}
        </>}
      </div>
      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-hairline px-5 py-3">
        <button ref={cancelButton} type="button" className="ui-button ui-button-secondary" onClick={cancel}>{t("common.cancel")}</button>
        {(ready || step === "error") && <button type="button" className="ui-button ui-button-primary" onClick={() => { confirm(optional && approveAdded); setApproveAdded(false); }}>
          <Download size={14} aria-hidden="true" />{t(ready ? summary ? "connectionDetail.installConnect" : "package.confirm" : "connectors.action.retry")}
        </button>}
      </footer>
    </div>
  </div>, document.body);
}

interface InstallRequest {
  controller: AbortController;
  resume?: Continuation;
  summary?: ReactNode;
  existing: boolean;
  legacy: boolean;
  plan?: ConnectorPlan;
  error?: LocaleKey;
  step: Step;
}

function refreshResult(status: ConnectorPackageStatus, legacy: boolean) {
  const { installed, available } = status;
  if (!available) return t("package.noVersion");
  if (installed?.version === available.version) return t("package.latest");
  if (installed && !installed.enabled) return t("package.enableFirst");
  return t(installed || legacy ? "package.available" : "package.readyToInstall", { version: available.version });
}

export function ConnectorPackage({ id, name, enabled: supported, enterpriseEnabled, inlineStatus, onChange, children }: {
  id: string; name: string; enabled?: boolean; enterpriseEnabled?: boolean; inlineStatus?: boolean; children: ReactNode | ((gate: PackageGate) => ReactNode);
  onChange?(id: string, status: ConnectorPackageStatus): void;
}) {
  const enterprise = isEnterpriseConnectorId(id);
  const checking = enterprise && supported === undefined && enterpriseEnabled === undefined;
  const enabled = enterprise ? enterpriseEnabled === true : isPublicConnectorId(id) && supported;
  const path = "/api/connector-packages/" + id;
  const [status, setStatus] = useState<ConnectorPackageStatus>();
  const [step, setStep] = useState<Step>();
  const [progress, setProgress] = useState<ConnectorPackageStatus["progress"]>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState<"checking" | "done">();
  const [checkError, setCheckError] = useState<LocaleKey>();
  const active = useRef<InstallRequest | undefined>(undefined);
  const management = useRef<AbortController | undefined>(undefined);
  const initial = useRef<Promise<ConnectorPackageStatus> | undefined>(undefined);
  const discovery = useRef<AbortController | undefined>(undefined);
  const installed = status?.installed;
  const usable = !!installed?.enabled && !installed.revoked;
  const legacy = useContext(LegacyConnectionsContext).has(id) && !!status?.configured && !installed && !status.removed;

  function cancelRequest() {
    const request = active.current;
    if (!request) return;
    active.current = undefined;
    request.controller.abort();
    if (request.plan) void api(path, { method: "POST", body: JSON.stringify({ action: "cancel", token: request.plan.token }) }).catch(() => {});
  }
  useEffect(() => () => { cancelRequest(); management.current?.abort(); }, [path]);
  useEffect(() => {
    if (!enabled || active.current) return;
    const controller = new AbortController();
    discovery.current = controller;
    const { signal } = controller;
    initial.current = api<ConnectorPackageStatus>(path + "/local", { signal, timeoutMs: 15000 });
    initial.current.then(async local => {
      if (signal.aborted) return;
      setStatus(local);
      if (!local.configured) return;
      const remote = await api<ConnectorPackageStatus>(path, { signal, background: true, timeoutMs: 45000 });
      if (!signal.aborted) setStatus(remote);
    }).catch(error => {
      if (signal.aborted) return;
      initial.current = undefined;
      setCheckError(problemMessage(error instanceof ApiError ? error.body?.problem : undefined, "package.checkFailed"));
    });
    return () => { controller.abort(); initial.current = undefined; };
  }, [path, enabled]);

  useEffect(() => {
    if (step !== "downloading") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const result = await api<ConnectorPackageStatus>(path + "/local", { signal: controller.signal, timeoutMs: 5000 }).catch(() => null);
      if (controller.signal.aborted) return;
      if (result?.progress) setProgress(result.progress);
      timer = setTimeout(poll, 450);
    }
    timer = setTimeout(poll, 350);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, step]);

  function cancel() {
    cancelRequest();
    setStep(undefined);
    setProgress(undefined);
  }

  useEffect(() => {
    if (active.current?.legacy && !legacy) cancel();
  }, [legacy]);

  function showFailure(request: InstallRequest, error: unknown) {
    if (request.controller.signal.aborted) return;
    request.step = "error";
    request.error = problemMessage(error instanceof ApiError ? error.body?.problem : undefined, "package.failed");
    setStep("error");
  }

  async function prepare(resume?: Continuation, existing = false, summary?: ReactNode, updateVersion?: string) {
    if (active.current || management.current) return;
    const request: InstallRequest = { controller: new AbortController(), resume, summary, existing, legacy: !resume && legacy, step: "checking" };
    active.current = request;
    setStep("checking");
    setCheckError(undefined);
    setRefresh(undefined);
    const signal = request.controller.signal;
    try {
      const state = status ?? await (initial.current ?? api<ConnectorPackageStatus>(path + "/local", { signal, timeoutMs: 15000 }));
      if (signal.aborted) return;
      if (typeof state?.configured !== "boolean") throw new Error("Unknown connector source");
      if (!status) setStatus(state);
      if (resume && (!state.configured || !state.removed && !state.installed && existing
        || state.installed?.enabled && !state.installed.revoked && !state.missingDependency)) {
        cancel();
        resume();
        return;
      }
      if (resume && state.installed && !state.installed.enabled && !state.installed.revoked) {
        cancel();
        setCheckError("package.enableFirst");
        return;
      }
      const plan = await api<ConnectorPlan>(path, { method: "POST",
        body: JSON.stringify({ action: "prepare", ...(request.legacy ? { expectedVersion: null } : updateVersion && { expectedVersion: state.installed?.version }) }), signal, timeoutMs: 45000 });
      if (signal.aborted) return;
      if (state.offline) setStatus({ ...state, offline: false, problem: undefined });
      request.plan = plan;
      request.step = "confirm";
      if (updateVersion && state.installed?.enabled && !state.installed.revoked && plan.version === updateVersion &&
          !plan.addedPermissions.length && plan.dependencies.every(dep => dep.reused)) {
        await confirm(false);
      } else setStep("confirm");
    } catch (error) { showFailure(request, error); }
  }

  async function confirm(approveAdded: boolean) {
    const request = active.current;
    if (!request) return;
    if (request.step === "error") {
      cancel();
      void prepare(request.resume, request.existing, request.summary);
      return;
    }
    if (!request.plan || request.step !== "confirm") return;
    discovery.current?.abort();
    request.step = "downloading";
    setStep("downloading");
    const signal = request.controller.signal;
    try {
      const next = await api<ConnectorPackageStatus>(path, { method: "POST",
        body: JSON.stringify({ action: "install", token: request.plan.token, ...(approveAdded && { approveAdded: true }) }), signal });
      if (signal.aborted) return;
      setStatus(next);
      onChange?.(id, next);
      active.current = undefined;
      setStep(undefined);
      setProgress(undefined);
      if (next.installed?.enabled && !next.installed.revoked && !next.missingDependency) {
        if (request.summary) request.resume?.(true);
        else request.resume?.();
      }
    } catch (error) { showFailure(request, error); }
  }

  async function manage(action: "refresh" | "enable" | "disable" | "uninstall") {
    if (active.current || management.current) return;
    const controller = new AbortController();
    discovery.current?.abort();
    management.current = controller;
    setBusy(true);
    setCheckError(undefined);
    setRefresh(action === "refresh" ? "checking" : undefined);
    try {
      const next = await api<ConnectorPackageStatus>(path, { method: "POST", body: JSON.stringify({ action }), signal: controller.signal, timeoutMs: 45000 });
      if (controller.signal.aborted) return;
      setStatus(next);
      onChange?.(id, next);
      setRemove(false);
      if (action === "refresh") setRefresh("done");
    } catch (error) {
      if (controller.signal.aborted) return;
      setCheckError(problemMessage(error instanceof ApiError ? error.body?.problem : undefined, "package.checkFailed"));
      setRefresh(undefined);
      setRemove(false);
    }
    finally { management.current = undefined; if (!controller.signal.aborted) setBusy(false); }
  }

  const visible = (checking || enabled || enabled === undefined && isPublicConnectorId(id)) && status?.configured !== false;
  const version = availableUpdate(status, legacy);
  const offlineMessage = status?.offline && problemMessage(status.problem, "package.offline");
  const notice = refresh === "checking" ? t("common.checking") : offlineMessage ? t(offlineMessage)
    + (status?.cachedVersion ? " " + t("package.cachedVersion", { version: status.cachedVersion }) : "")
    : refresh === "done" && status ? refreshResult(status, legacy) : undefined;
  const label = !status ? checkError ?? "common.checking"
    : installed?.revoked ? "package.revoked" : installed && !installed.enabled ? "package.disabled"
    : status.removed ? "package.removed" : installed ? "package.installed" : legacy ? "package.legacy" : "package.notInstalled";
  const note = !visible ? undefined : (installed?.enabled && !installed.revoked
    ? t("package.versionNote", { version: installed.version })
    : t("package.stateNote", { state: t(installed?.revoked ? "package.revokedShort" : installed && !installed.enabled ? "package.disabled"
      : legacy ? "package.legacy" : "package.notInstalled") })) + (version ? ` → v${version}` : "");
  const gate: PackageGate = {
    refresh: enabled ? () => void manage("refresh") : undefined,
    busy: busy || !!step,
    version,
    status,
    installed: usable,
    checking,
    stateNote: note,
    updateUnavailable: visible && !checkError && refresh !== "checking" && offlineMessage === "package.offline" && !status?.cachedVersion,
    connect: (action, existing, summary) => {
      if (checking || management.current || active.current) return;
      if (enabled === false || status?.configured === false || usable && !status?.missingDependency
        || existing && status && !installed && !status.removed) action();
      else void prepare(action, existing, summary);
    },
    row: visible && (!inlineStatus || checkError || notice) && <div data-package={id} className="px-3 py-2 text-[13px] leading-5 sm:px-4">
      {!inlineStatus && <div className="flex min-h-[37px] flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-3">
        <Package size={16} className="shrink-0 text-ink-secondary" aria-hidden="true" />
        <span className="font-medium text-ink">{t("package.connector")}{enterprise && <> · {t("package.enterprise")}</>}</span>
        {installed && <span className="break-all text-ink-secondary tabular-nums" dir="ltr">v{installed.version}{version && <> → v{version}</>}</span>}
        <span role="status" className="ms-auto rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[12px] text-ink-secondary">
          {t(label)}{legacy && version && <span dir="ltr"> → v{version}</span>}
        </span>
      </div>}
      {(status || inlineStatus) && checkError && <p role="alert" className="text-danger">{t(checkError)}</p>}
      {notice && !checkError && <p role="status" className="text-ink-secondary">{notice}</p>}
    </div>,
    update: visible && version && <button type="button" data-package-update="" className="inline-flex min-h-9 items-center gap-1 rounded-full bg-accent/10 px-3 text-[13px] font-medium text-accent-text hover:bg-accent/15"
      aria-label={legacy ? t("package.upgradeMenu") : t("package.update", { version })} title={t("package.update", { version })} disabled={busy || !!step} onClick={() => void prepare(undefined, false, undefined, typeof children === "function" ? version : undefined)}>
      <ArrowUpCircle size={15} aria-hidden="true" />{t(legacy ? "package.upgrade" : "package.updateShort")}
    </button>,
    menu: visible && <SidebarPopoverMenu ariaLabel={t("package.manage")} align="end" triggerClassName="shrink-0"
      renderTrigger={() => <span className="inline-flex size-8 items-center justify-center rounded-full text-ink-secondary hover:bg-control"><MoreHorizontal size={18} aria-hidden="true" /></span>}
      items={[
        ...legacy && version ? [
          { key: "upgrade", label: t("package.upgradeMenu"), icon: <ArrowUpCircle size={15} />, disabled: busy, onSelect: () => void prepare() },
        ] : [],
        { key: "refresh", label: t("package.refresh"), icon: <RefreshCw size={15} />, disabled: busy || !enabled, onSelect: () => void manage("refresh") },
        ...installed ? [
          { key: "enabled", label: t(installed.enabled ? "package.disable" : "package.enable"), disabled: busy || installed.revoked, onSelect: () => void manage(installed.enabled ? "disable" : "enable") },
        ] : [],
        ...installed || status?.removed ? [
          { key: "reinstall", label: t("package.reinstall"), disabled: busy, onSelect: () => void prepare() },
        ] : [],
        ...installed ? [
          { key: "remove", label: t("package.uninstall"), disabled: busy, separatorBefore: true, attention: true, attentionTone: "danger" as const, onSelect: () => setRemove(true) },
        ] : [],
      ]} />,
  };
  return <ConnectorContext.Provider value={gate}>
    {typeof children === "function" ? children(gate) : children}
    {step && <InstallDialog name={name} summary={active.current?.summary} enterprise={enterprise} current={installed?.version} legacy={legacy} step={step} error={active.current?.error} plan={active.current?.plan} progress={progress} cancel={cancel} confirm={value => void confirm(value)} />}
    {remove && <ConfirmDialog open layer="z-[70]" title={t("package.removeTitle", { name })} body={<>
      {status?.affected && <span className="mb-2 block">{t("package.affected", status.affected)}</span>}{t("package.removeBody")}
    </>} confirmLabel={t("package.uninstall")} pending={busy} onCancel={() => { if (!busy) setRemove(false); }} onConfirm={() => void manage("uninstall")} />}
  </ConnectorContext.Provider>;
}
