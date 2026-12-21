import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, MoreHorizontal, Package, RefreshCw, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { LocaleKey } from "@/locales";
import { isPublicConnectorId, type ConnectorPackageStatus, type ConnectorPlan } from "../../shared/connector-packages";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";
import { ConfirmDialog } from "./ConfirmDialog";

type Continuation = () => void;
interface Gate {
  connect(action: Continuation, existing?: boolean): void;
  installed: boolean;
}
const ConnectorContext = createContext<Gate>({ connect: action => action(), installed: false });
export const useConnectorPackage = () => useContext(ConnectorContext);

const permissionNames = new Map<string, LocaleKey>([
  ["get_me", "package.identity"], ["search_repositories", "package.search"],
  ["read", "package.read"], ["write", "package.write"], ["receive", "package.receive"],
  ["reply", "package.reply"], ["schedule", "package.schedule"], ["send", "package.send"],
  ["table", "package.table"], ["group", "package.group"], ["session", "package.sessions"],
  ["checkin", "package.checkin"], ["discover", "package.discover"],
]);

function permissions(names: string[]) {
  return names.map(name => {
    const key = permissionNames.get(name);
    return key ? t(key) : name;
  }).join(" · ");
}

function size(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  const [scale, unit] = bytes < 1048576 ? [1024, "KB"] as const : [1048576, "MB"] as const;
  return Math.ceil(bytes / scale * 10) / 10 + " " + unit;
}

type Step = "checking" | "confirm" | "downloading" | "error";

function InstallDialog({ name, step, plan, current, progress, cancel, confirm }: {
  name: string; step: Step; plan?: ConnectorPlan; current?: string; progress?: ConnectorPackageStatus["progress"];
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
      className="ui-modal flex max-h-[90dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl border border-hairline bg-panel text-ink shadow-2xl">
      <header className="flex shrink-0 items-center gap-2 px-5 pt-4">
        <Package size={18} className="shrink-0 text-ink-secondary" aria-hidden="true" />
        <h3 className="min-w-0 flex-1 break-words text-[16px] font-semibold" id="connector-download-title">
          {t(updating ? "package.updateTitle" : "package.installTitle", { name })}
        </h3>
        <button type="button" aria-label={t("common.close")} className="rounded-full p-1.5 text-ink-secondary hover:bg-control" onClick={cancel}><X size={16} /></button>
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-4 text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">
        {step === "checking" && <p role="status">{t("common.checking")}</p>}
        {step === "error" && <p role="alert" className="text-danger">{t("package.failed")}</p>}
        {plan && <><div className="divide-y divide-hairline rounded-xl border border-hairline bg-menu px-3">
          <div className="flex gap-2 py-2.5">
            <div className="min-w-0 flex-1"><p className="font-medium text-ink">{t("package.connector")} · {updating && <>v{current} → </>}v{plan.version}</p>
              <p className="text-[12px]">{plan.source}</p>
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
          <p>{t("package.notice")}</p>
        </>}
        </>}
      </div>
      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-hairline px-5 py-3">
        <button ref={cancelButton} type="button" className="ui-button ui-button-secondary" onClick={cancel}>{t("common.cancel")}</button>
        {(ready || step === "error") && <button type="button" className="ui-button ui-button-primary" onClick={() => { confirm(optional && approveAdded); setApproveAdded(false); }}>
          <Download size={14} aria-hidden="true" />{t(ready ? "package.confirm" : "connectors.action.retry")}
        </button>}
      </footer>
    </div>
  </div>, document.body);
}

interface InstallRequest {
  controller: AbortController;
  resume?: Continuation;
  existing: boolean;
  plan?: ConnectorPlan;
  step: Step;
}

export function ConnectorPackage({ id, name, enabled: supported, children }: {
  id: string; name: string; enabled?: boolean; children: ReactNode;
}) {
  const enabled = isPublicConnectorId(id) && supported;
  const path = "/api/connector-packages/" + id;
  const [status, setStatus] = useState<ConnectorPackageStatus>();
  const [step, setStep] = useState<Step>();
  const [progress, setProgress] = useState<ConnectorPackageStatus["progress"]>();
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef<InstallRequest | undefined>(undefined);
  const management = useRef<AbortController | undefined>(undefined);
  const initial = useRef<Promise<ConnectorPackageStatus> | undefined>(undefined);
  const installed = status?.installed;
  const usable = !!installed?.enabled && !installed.revoked;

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
    initial.current = api<ConnectorPackageStatus>(path, { signal: controller.signal, timeoutMs: 15000 });
    initial.current.then(result => { if (!controller.signal.aborted && !management.current) setStatus(result); })
      .catch(() => { if (!controller.signal.aborted) { initial.current = undefined; setFailed(true); } });
    return () => { controller.abort(); initial.current = undefined; };
  }, [path, enabled]);

  useEffect(() => {
    if (step !== "downloading") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const result = await api<ConnectorPackageStatus>(path, { signal: controller.signal, timeoutMs: 5000 }).catch(() => null);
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

  async function prepare(resume?: Continuation, existing = false) {
    if (active.current || management.current) return;
    const request: InstallRequest = { controller: new AbortController(), resume, existing, step: "checking" };
    active.current = request;
    setStep("checking");
    setFailed(false);
    const signal = request.controller.signal;
    try {
      const state = status ?? await (initial.current ?? api<ConnectorPackageStatus>(path, { signal, timeoutMs: 15000 }));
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
        setFailed(true);
        return;
      }
      const plan = await api<ConnectorPlan>(path, { method: "POST", body: JSON.stringify({ action: "prepare" }), signal, timeoutMs: 45000 });
      if (signal.aborted) return;
      request.plan = plan;
      request.step = "confirm";
      setStep("confirm");
    } catch {
      if (!signal.aborted) { request.step = "error"; setStep("error"); }
    }
  }

  async function confirm(approveAdded: boolean) {
    const request = active.current;
    if (!request) return;
    if (request.step === "error") {
      cancel();
      void prepare(request.resume, request.existing);
      return;
    }
    if (!request.plan || request.step !== "confirm") return;
    request.step = "downloading";
    setStep("downloading");
    const signal = request.controller.signal;
    try {
      const next = await api<ConnectorPackageStatus>(path, { method: "POST",
        body: JSON.stringify({ action: "install", token: request.plan.token, ...(approveAdded && { approveAdded: true }) }), signal });
      if (signal.aborted) return;
      setStatus(next);
      active.current = undefined;
      setStep(undefined);
      setProgress(undefined);
      if (next.installed?.enabled && !next.installed.revoked && !next.missingDependency) request.resume?.();
    } catch {
      if (!signal.aborted) { request.step = "error"; setStep("error"); }
    }
  }

  async function manage(action: "refresh" | "enable" | "disable" | "uninstall") {
    if (active.current || management.current) return;
    const controller = new AbortController();
    management.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const next = await api<ConnectorPackageStatus>(path, { method: "POST", body: JSON.stringify({ action }), signal: controller.signal, timeoutMs: 45000 });
      if (!controller.signal.aborted) { setStatus(next); setRemove(false); }
    } catch { if (!controller.signal.aborted) { setFailed(true); setRemove(false); } }
    finally { management.current = undefined; if (!controller.signal.aborted) setBusy(false); }
  }

  const update = !!status?.available && status.available.version !== installed?.version;
  const gate: Gate = {
    installed: usable,
    connect: (action, existing) => {
      if (enabled === false || status?.configured === false || usable && !status?.missingDependency
        || existing && status && !installed && !status.removed) action();
      else void prepare(action, existing);
    },
  };
  return <ConnectorContext.Provider value={gate}>
    {children}
    {enabled !== false && (status?.configured || failed) && <div className="mt-5 space-y-2 border-t border-hairline pt-4 text-[13px]" data-package={id}>
      <div className="flex flex-wrap items-center gap-2">
        <Package className="shrink-0 text-ink-secondary" size={16} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">{t("package.connector")} {installed && <>v{installed.version}</>}</p>
          <p className="text-[12px] text-ink-secondary">{t(installed?.revoked ? "package.revoked" : installed && !installed.enabled ? "package.disabled"
            : status?.removed ? "package.removed" : installed ? "package.installed" : "package.onDemand")}</p>
        </div>
        {(update || installed?.revoked || status?.removed || status?.missingDependency) && <button type="button" className="ui-button ui-button-sm rounded-full" disabled={busy} onClick={() => void prepare()}>
          {installed && update ? t("package.update", { version: status!.available!.version }) : t("package.install")}</button>}
        <button type="button" className="rounded-full p-1.5 text-ink-secondary hover:bg-control" disabled={busy}
          aria-label={t("package.refresh")} title={t("package.refresh")} onClick={() => void manage("refresh")}><RefreshCw size={15} className={busy ? "animate-spin" : ""} /></button>
        {installed && <SidebarPopoverMenu ariaLabel={t("package.manage")} align="end" triggerClassName="shrink-0"
          renderTrigger={() => <span className="inline-flex size-7 items-center justify-center rounded-full text-ink-secondary hover:bg-control"><MoreHorizontal size={16} /></span>}
          items={[
            { key: "enabled", label: t(installed.enabled ? "package.disable" : "package.enable"), disabled: busy || installed.revoked, onSelect: () => void manage(installed.enabled ? "disable" : "enable") },
            { key: "reinstall", label: t("package.reinstall"), disabled: busy, onSelect: () => void prepare() },
            { key: "remove", label: t("package.uninstall"), disabled: busy, separatorBefore: true, attention: true, attentionTone: "danger", onSelect: () => setRemove(true) },
          ]} />}
      </div>
      {failed && <p role="alert" className="text-danger">{t(installed && !installed.enabled ? "package.enableFirst" : "package.checkFailed")}</p>}
      {status?.offline && <p role="status" className="text-ink-secondary">{t("package.offline")}</p>}
    </div>}
    {step && <InstallDialog name={name} current={installed?.version} step={step} plan={active.current?.plan} progress={progress} cancel={cancel} confirm={value => void confirm(value)} />}
    {remove && <ConfirmDialog open layer="z-[70]" title={t("package.removeTitle", { name })} body={<>
      {status?.affected && <span className="mb-2 block">{t("package.affected", status.affected)}</span>}{t("package.removeBody")}
    </>} confirmLabel={t("package.uninstall")} pending={busy} onCancel={() => { if (!busy) setRemove(false); }} onConfirm={() => void manage("uninstall")} />}
  </ConnectorContext.Provider>;
}
