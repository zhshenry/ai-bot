import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CodeAIStatus } from "../../shared/codeai";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { AppCatalogRow } from "./AppCatalogRow";
import { AppDetailSection } from "./AppDetailSection";
import { AppBotAccess } from "./AppBotAccess";
import type { McpServerListing } from "./mcp-draft";

export function CodeAICard({ icon, onOpen, onConnection, refreshKey = 0 }: { icon: ReactNode; onOpen?(): void; onConnection?(connected: boolean): void; refreshKey?: number }) {
  useActiveLocale();
  const [status, setStatus] = useState<CodeAIStatus | null>(null), [servers, setServers] = useState<McpServerListing[]>([]);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const active = useRef<AbortController | null>(null), pending = useRef(false), version = useRef(0);
  const report = useRef(onConnection); report.current = onConnection;
  const detail = !onOpen;
  useEffect(() => {
    const controller = new AbortController(); active.current = controller; pending.current = false; version.current++; setBusy(false); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const generation = version.current;
      try {
        if (!pending.current) {
          const [next, listed] = await Promise.all([
            api<CodeAIStatus>("/api/codeai", { signal: controller.signal, background: true, timeoutMs: 20_000 }),
            detail ? api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal, background: true }) : Promise.resolve(null),
          ]);
          if (!controller.signal.aborted && generation === version.current) { setStatus(next); if (listed) setServers(listed.servers); setFailed(false); report.current?.(next.connected); }
        }
      } catch { if (!controller.signal.aborted && generation === version.current) { setFailed(true); report.current?.(false); } }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 30_000); }
    };
    void poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, [detail, refreshKey]);
  async function change(disconnect: boolean) {
    const controller = active.current; if (!controller || pending.current) return;
    pending.current = true; version.current++; setBusy(true); setFailed(false);
    try {
      const next = await api<CodeAIStatus>("/api/codeai", { method: disconnect ? "DELETE" : "POST", signal: controller.signal, timeoutMs: 20_000 });
      if (!controller.signal.aborted) { setStatus(next); report.current?.(next.connected); const listed = await api<{ servers: McpServerListing[] }>("/api/mcp/servers", { signal: controller.signal }); if (!controller.signal.aborted) setServers(listed.servers); }
    } catch (error) {
      if (!controller.signal.aborted) {
        const problem = (error as { body?: { problem?: unknown } })?.body?.problem;
        if (typeof problem === "string" && ["offline", "auth", "changed", "protocol", "conflict"].includes(problem)) {
          setStatus(previous => ({ supported: previous?.supported ?? true, configured: previous?.configured ?? false, connected: false, problem: problem as CodeAIStatus["problem"] })); report.current?.(false);
        } else setFailed(true);
      }
    }
    finally { if (active.current === controller) { pending.current = false; if (!controller.signal.aborted) setBusy(false); } }
  }
  if (onOpen) return <AppCatalogRow id="codeai-desktop" name="CodeAI" icon={icon} connected={status?.connected === true} actionLabel={t("connectors.action.connect")} onOpen={onOpen} />;
  const server = servers.find(server => server.name === "codeai");
  return <div data-app-tile="codeai-desktop" className="flex min-w-0 flex-col gap-5">
    <div className="flex items-center gap-4">{icon}<h3 className="min-w-0 flex-1 break-words text-[20px] font-semibold leading-7 text-ink">CodeAI</h3>
      <button type="button" data-app-action className="ui-button ui-button-sm shrink-0 rounded-full" disabled={busy || !status?.supported} onClick={() => void change(status?.connected === true)}>{t(status?.connected ? "connectors.disconnect" : "connectors.action.connect")}</button>
    </div>
    <AppDetailSection kind="capabilities"><p>{t("codeai.description")}</p></AppDetailSection>
    <AppDetailSection kind="status">
    <div role={failed || status?.problem ? "alert" : "status"} aria-live="polite" className="text-[13px] leading-5 text-ink-secondary">
      {failed ? t("codeai.error") : !status ? t("desktopApps.checking") : !status.supported ? t("nativeOffice.windowsOnly") : status.problem ? t(`codeai.problem.${status.problem}`) : t(status.connected ? "codeai.connected" : "codeai.openApp")}
    </div>
    {status?.configured && !status.connected && <button type="button" className="ui-button ui-button-sm self-start rounded-full" disabled={busy} onClick={() => void change(true)}>{t("connectors.disconnect")}</button>}
    </AppDetailSection>
    <AppDetailSection kind="tips"><ul className="list-disc space-y-2 ps-4">
      <li>{t("codeai.usage")}</li><li>{t("codeai.limit")}</li><li data-codeai-creation>{t("codeai.creation")}</li>
    </ul></AppDetailSection>
    {server && <AppBotAccess app="CodeAI" access={{ kind: "mcp", server, servers }} disabled={busy || !status?.connected} />}
  </div>;
}
