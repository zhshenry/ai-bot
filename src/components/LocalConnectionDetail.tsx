import { createContext, useState, type ReactNode } from "react";
import { CalendarCheck, MessagesSquare, SquareTerminal } from "lucide-react";
import { t } from "@/lib/i18n";
import { AppConnectionDetail, ConnectionCapability, SettingRow, type ConnectionWay } from "./AppConnectionDetail";
import { useConnectorPackage } from "./ConnectorPackage";
import { LocalSessionDialog } from "./LocalSessionDialog";

type View = {
  id: string; name: string; other?: ConnectionWay; summary?: ReactNode;
  select(id: string): void; refresh(): void; onContinue?(id: string): void;
};

export const LocalLayout = createContext<View | undefined>(undefined);

type Access = { connected: boolean; attention?: boolean; label?: string };

export function LocalConnectionDetail({ view, icon, cli, instance, sessions, tasks, checkin, pending, actionLabel, actionDisabled,
  runAction, tips, models, children, refresh, connected, attention, partial }: Access & {
  partial?: boolean;
  view: View; icon: ReactNode; cli?: boolean; instance?: string; sessions: Access;
  tasks: Access & { description: string }; checkin?: Access;
  pending: boolean; actionLabel: string; actionDisabled: boolean; runAction(): void;
  refresh?(): void; tips: ReactNode; models?: ReactNode; children: ReactNode;
}) {
  const gate = useConnectorPackage();
  const [show, setShow] = useState(false);
  const paused = !!gate.status?.installed && !gate.installed;
  const current: ConnectionWay = { id: view.id, kind: cli ? "cli" : "desktop", gate, connected: connected && !paused,
    attention: !!attention || paused, unavailable: actionDisabled, actionLabel, partial, capabilities: [] };
  const methods = view.other ? cli ? [view.other, current] : [current, view.other] : [current];
  const state = (access: Access) => access.attention || paused ? "attention" : access.connected ? "ready" : "off";
  const application = instance ?? view.id;
  const canOpen = view.onContinue && sessions.connected && !paused;
  const [daily, ...actions] = t("desktopPeer.checkin").split(" · ");
  return <div data-app-tile={view.id}>
    <AppConnectionDetail name={view.name} icon={icon} methods={methods} selected={current} pending={pending}
      select={id => { if (id !== current.id) view.select(id); }}
      change={way => { if (way === current) runAction(); }} refresh={refresh ?? view.refresh}
      capabilities={<>
        <ConnectionCapability icon={SquareTerminal} name={t("connectionDetail.desktopTask")} description={tasks.description}
          state={state(tasks)} label={!paused ? tasks.label ?? (tasks.connected && !tasks.attention ? t("apps.connected") : undefined) : undefined} />
        <ConnectionCapability icon={MessagesSquare} name={t("connectionDetail.manageSessions")}
          description={t(cli ? "connectionDetail.historyCli" : "connectionDetail.historyReadOnly")}
          state={canOpen ? "neutral" : state(sessions)} label={canOpen ? t("connectionDetail.viewSessions") : undefined}
          onOpenDialog={canOpen ? () => setShow(true) : undefined} />
        {checkin && <ConnectionCapability icon={CalendarCheck} name={daily} description={actions.join(" · ")}
          state={state(checkin)} />}
      </>}>
      {models}
      {application === view.id && view.summary}
      <section data-app-detail-section="status">
        <h4 className="mb-2 font-semibold">{t("connectionDetail.settings")}</h4>
        <div data-connection-card="">
          {children}
          {gate.menu && <div className="mx-4"><SettingRow label={t("package.connector")}
            value={gate.installed && gate.status?.installed ? "v" + gate.status.installed.version : gate.stateNote ?? t("connectionDetail.unknown")} action={gate.menu} /></div>}
        </div>
      </section>
      {tips}
    </AppConnectionDetail>
    {show && canOpen && <LocalSessionDialog key={application} application={application} appName={view.name}
      onClose={() => setShow(false)} onContinue={view.onContinue!} />}
  </div>;
}
