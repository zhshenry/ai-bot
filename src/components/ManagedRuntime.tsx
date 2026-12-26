import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { ConnectionValue, ROW_BUTTON, ROW_BUTTON_PRIMARY } from "./DesktopConnections";

type Runtime = { supported:boolean; external:boolean; busy:boolean; version?:string; auto:boolean };
type Preview = { version:string; token:string; host:string; bytes?:number };
type Action = "prepare" | "install" | "automatic" | "remove" | "status";
const endpoint = "/api/local-ai/runtime";

export function ManagedRuntime({ application, refresh, explicit }: {
  application: string;
  refresh(): Promise<unknown>;
  explicit?: boolean;
}) {
  const [runtime, setRuntime] = useState<Runtime>();
  const [plan, setPlan] = useState<Preview>();
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState<Action>();
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null);
  const cancel = () => {
    active.current?.abort();
    active.current = null;
    setPlan(undefined);
    setRemoving(false);
    setBusy(undefined);
    setFailed(false);
  };
  async function request(action:Action) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const {signal} = controller;
    setBusy(action);
    setFailed(false);
    try {
      if (action === "prepare") {
        const data = await api<Preview>(endpoint, { method:"POST", body:JSON.stringify({application,action}), signal, timeoutMs:35_000 });
        if (!signal.aborted) setPlan(data);
        return;
      }
      const change = action === "install" ? {token:plan?.token} : {version:runtime?.version,enabled:action === "automatic" ? !runtime?.auto : undefined};
      const data = action === "status" ? await api<Runtime>(endpoint + "?application=" + encodeURIComponent(application), {signal})
        : await api<Runtime>(endpoint, {
          method:"POST", body:JSON.stringify({application,action,confirmed:true,...change}), signal, timeoutMs:21 * 60_000,
        });
      if (signal.aborted) return;
      setRuntime(data);
      setPlan(undefined);
      setRemoving(false);
      if (action === "install" || action === "remove") await refresh();
    } catch {
      if (!signal.aborted && action !== "status") {
        setFailed(true);
        setPlan(undefined);
        setRemoving(false);
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(undefined);
      }
    }
  }
  useEffect(() => {
    void request("status");
    return () => { active.current?.abort(); active.current = null; };
  }, [application]);
  if (!runtime?.supported) return null;
  const local = explicit || runtime.external;
  if (local && !runtime.version && application !== "codex") return null;
  const waiting = busy || runtime.busy;
  const cancellable = busy === "prepare" || busy === "install";
  const current = !!plan && plan.version === runtime.version;
  const message = cancellable ? t(busy === "install" ? "nativeCli.runtime.downloading" : "nativeCli.runtime.loading")
    : removing ? t("nativeCli.runtime.removeHint")
    : plan ? [plan.host, "v" + plan.version, plan.bytes && Math.ceil(plan.bytes / 1024 / 1024) + " MB", current && t("nativeCli.runtime.current")].filter(Boolean).join(" · ")
    : local ? t(explicit ? "nativeCli.runtime.path" : "nativeCli.runtime.local")
    : runtime.version ? t("nativeCli.runtime.installed") : t("nativeCli.runtime.ready");
  return <>
    <ConnectionValue label={t("nativeCli.runtime.title")} data={{"data-managed-runtime":application}}
      sub={runtime.version && !removing && !plan ? "v" + runtime.version : undefined}
      actions={<>
        {plan && !current && !waiting && <button type="button" className={ROW_BUTTON_PRIMARY} data-runtime-action="install" onClick={() => void request("install")}>{t("nativeCli.runtime.install")}</button>}
        {removing && <button type="button" className={ROW_BUTTON_PRIMARY} data-runtime-action="confirm-remove" disabled={!!waiting} onClick={() => void request("remove")}>{t("nativeCli.runtime.confirmRemove")}</button>}
        {cancellable || removing || plan
          ? <button type="button" className={ROW_BUTTON} data-runtime-action="cancel" disabled={!!waiting && !cancellable} onClick={cancel}>{t("common.cancel")}</button>
          : <>
            {!local && <button type="button" className={ROW_BUTTON} data-runtime-action="prepare" disabled={!!waiting} onClick={() => void request("prepare")}>
              {t(failed ? "connectors.action.retry" : runtime.version ? "nativeCli.runtime.update" : "nativeCli.runtime.review")}
            </button>}
            {runtime.version && <button type="button" className={ROW_BUTTON} data-runtime-action="remove" disabled={!!waiting} onClick={() => setRemoving(true)}>{t("nativeCli.runtime.uninstall")}</button>}
          </>}
      </>}>
      {message}
    </ConnectionValue>
    {failed && <p role="alert" className="connection-value-body text-danger">{t("nativeCli.runtime.error")}</p>}
    {application === "codex" && local && <p className="connection-value-body">{t("nativeCli.runtime.externalCodex")}</p>}
    {application === "codex" && runtime.version && !plan && !removing && <label className="connection-value-body flex items-center gap-2">
      <input type="checkbox" checked={runtime.auto} disabled={!!waiting || (local && !runtime.auto)} onChange={() => void request("automatic")} />
      {t("nativeCli.runtime.automatic")}
    </label>}
  </>;
}
