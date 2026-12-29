import { createContext, useRef, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { AppConnectionDetail, ConnectionCapability, SettingRow, connectionTemplates, type ConnectionWay } from "./AppConnectionDetail";
import { useConnectorPackage } from "./ConnectorPackage";

export const ServiceSettings = createContext(false);

export function ServiceConnectionDetail({ id, kind, name, icon, action, connected, attention, pending, partial,
  capability, description, label, children, tips, refresh }: {
  id: string; kind: ConnectionWay["kind"]; name: string; icon: ReactNode; action?: ReactNode;
  connected: boolean; attention?: boolean; pending?: boolean; partial?: boolean;
  capability: string; description: string; label?: string; children: ReactNode; tips: ReactNode; refresh?(): void;
}) {
  const gate = useConnectorPackage();
  const settings = useRef<HTMLElement>(null);
  const paused = !!gate.status?.installed && !gate.installed;
  const way: ConnectionWay = { id, kind, gate, connected: connected && !paused, attention: !!attention || paused, partial,
    actionLabel: t("connectionDetail.settings"), capabilities: [] };
  const showSettings = () => {
    settings.current?.focus({ preventScroll: true });
    settings.current?.scrollIntoView?.({ block: "start" });
  };
  return <AppConnectionDetail name={name} icon={icon} selected={way} methods={[way]} select={() => {}} change={showSettings}
    refresh={refresh} pending={!!pending} capabilities={
      <ConnectionCapability icon={connectionTemplates[kind].icon} name={capability} description={description}
        state={way.attention ? "attention" : way.connected ? "ready" : "off"}
        label={paused ? gate.stateNote : label ?? (way.connected && !way.attention ? t("apps.connected") : undefined)} />
    }>
    <section data-app-detail-section="status" ref={settings} tabIndex={-1} className="min-w-0 space-y-2 outline-none">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{t("connectionDetail.settings")}</h4>{action}
      </header>
      <div className="min-w-0 space-y-2 text-[13px] leading-5 text-ink-secondary">
        <ServiceSettings.Provider value>{children}</ServiceSettings.Provider>
        {gate.menu && <div className="cd-card"><SettingRow label={t("package.connector")}
          value={gate.installed && gate.status?.installed ? "v" + gate.status.installed.version : gate.stateNote ?? t("connectionDetail.unknown")} action={gate.menu} /></div>}
      </div>
    </section>
    {tips}
  </AppConnectionDetail>;
}
