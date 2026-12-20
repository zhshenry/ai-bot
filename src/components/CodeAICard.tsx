import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CodeAIStatus } from "../../shared/codeai";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";

const linked = (status: CodeAIStatus | null) => status?.connected === true || status?.standby === true && status.configured;

export function CodeAICard({ icon, onOpen, onConnection, refreshKey = 0 }: { icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<CodeAIStatus | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const desktop = window.ogb?.platform === "win32" && !window.ogb.remoteClient?.active;
  const detailOpen = !onOpen;
  const active = useRef<AbortController | null>(null), pending = useRef(false), version = useRef(0);
  const report = useRef(onConnection); report.current = onConnection;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; pending.current = false; version.current++; setBusy(false); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const generation = version.current;
      let interval = 30_000;
      try {
        if (!pending.current) {
          const next = await api<CodeAIStatus>("/api/codeai", { signal: controller.signal, background: true, timeoutMs: 20_000 });
          if (detailOpen && next.standby) interval = 5000;
          if (!controller.signal.aborted && generation === version.current) { setStatus(next); setFailed(false); report.current?.(linked(next)); }
        }
      } catch { if (!controller.signal.aborted && generation === version.current) { setFailed(true); report.current?.(false); } }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, interval); }
    };
    void poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, [refreshKey, detailOpen]);
  const disconnect = linked(status) && !failed;
  async function change() {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; version.current++; setBusy(true);
    try {
      const launch = desktop && !disconnect;
      const next = await api<CodeAIStatus>(launch ? "/api/codeai/connect" : "/api/codeai", { method: disconnect ? "DELETE" : "POST", signal: controller.signal, timeoutMs: launch ? 52_000 : 20_000 });
      if (!controller.signal.aborted) { setStatus(next); setFailed(false); report.current?.(linked(next)); }
    } catch (error) {
      if (!controller.signal.aborted) {
        const problem = (error as { body?: { problem?: unknown } })?.body?.problem;
        if (typeof problem === "string" && ["offline", "auth", "changed", "protocol", "conflict"].includes(problem)) {
          setFailed(false);
          setStatus(previous => ({ supported: previous?.supported ?? true, configured: previous?.configured ?? false, connected: false, problem: problem as CodeAIStatus["problem"] })); report.current?.(false);
        } else setFailed(true);
      }
    }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  if (onOpen) return <AppCatalogRow id="codeai-desktop" name="CodeAI" icon={icon} connected={linked(status)} actionLabel={t("connectors.action.connect")} onOpen={onOpen} />;
  const capabilities = status?.windowCapabilities;
  const label = busy ? (disconnect ? "codeai.disconnecting" : "codeai.connecting")
    : disconnect ? "connectors.disconnect" : failed || status?.configured || status?.problem ? "connectors.action.reconnect" : "connectors.action.connect";
  const detail = busy ? label : failed ? "codeai.error" : !status ? "desktopApps.checking"
    : !status.supported ? "nativeOffice.windowsOnly" : status.standby ? desktop ? "codeai.standby" : "codeai.standbyRemote"
    : status.problem ? `codeai.problem.${status.problem}` as const
    : status.connected ? "codeai.connected" : desktop ? "codeai.autoConnect" : "codeai.openApp";
  return <div data-app-tile="codeai-desktop" className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="min-w-0 flex-1 break-words text-[20px] font-semibold leading-7 text-ink">CodeAI</h3>
      <button type="button" data-app-action className="ui-button ui-button-sm shrink-0 rounded-full" disabled={busy || (status ? !status.supported : !failed)} onClick={() => void change()}>{t(label)}</button>
    </div>
    <AppDetailSection kind="capabilities"><p>{t("codeai.description")}</p></AppDetailSection>
    <AppDetailSection kind="status">
      <div role={!busy && (failed || status?.problem && !status.standby) ? "alert" : "status"} aria-live="polite" className="text-[13px] leading-5 text-ink-secondary">
        {t(detail)}
      </div>
      {desktop && !busy && !failed && status?.connected && <p data-codeai-window className="mt-2 text-[13px] leading-5 text-ink-secondary">
        {!status.windowLinked ? t("codeai.serviceOnly") : !capabilities ? t("codeai.windowChecking") : capabilities.open
          ? t(capabilities.sync ? "codeai.windowLinked" : "codeai.windowOpenOnly")
          : t(capabilities.sync ? "codeai.windowSyncOnly" : "codeai.windowUnsupported")}
      </p>}
    </AppDetailSection>
    <AppDetailSection kind="tips"><ul className="list-disc space-y-2 ps-4">
      <li>{t("codeai.usage")}</li><li>{t("codeai.offlineHistory")}</li><li>{t("codeai.limit")}</li><li data-codeai-creation>{t("codeai.creation")}</li>
    </ul></AppDetailSection>
  </div>;
}
