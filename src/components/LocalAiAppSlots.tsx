import type {
  LocalAiAppSummary,
  LocalAiAuthorizedBot,
  LocalAiNativeSession,
  LocalAiSessionCapabilities,
  LocalAiSessionDeskActions,
} from "../../shared/local-ai-apps";
import { AppDetailSection } from "./AppDetailSection";
import { LocalAiSessionsDesk } from "./LocalAiSessionsDesk";
import { LocalAiSummaryBlock } from "./LocalAiSummaryBlock";

export function LocalAiAppSlots({
  appName,
  summary,
  summaryLoading,
  onRefreshSummary,
  sessions,
  sessionCapabilities,
  bots = [],
  sessionsLoading,
  sessionActions,
}: {
  appName: string;
  summary?: LocalAiAppSummary | null;
  summaryLoading?: boolean;
  onRefreshSummary?(): Promise<void> | void;
  sessions?: readonly LocalAiNativeSession[] | null;
  sessionCapabilities?: LocalAiSessionCapabilities | null;
  bots?: readonly LocalAiAuthorizedBot[];
  sessionsLoading?: boolean;
  sessionActions?: LocalAiSessionDeskActions;
}) {
  if (!summary && !sessionCapabilities) return null;
  return (
    <>
      {summary && (
        <AppDetailSection kind="quota">
          <LocalAiSummaryBlock summary={summary} loading={summaryLoading} onRefresh={onRefreshSummary} />
        </AppDetailSection>
      )}
      {sessionCapabilities && (
        <AppDetailSection kind="sessions">
          <LocalAiSessionsDesk
            appName={appName}
            sessions={sessions ?? []}
            capabilities={sessionCapabilities}
            bots={bots}
            loading={sessionsLoading}
            actions={sessionActions}
          />
        </AppDetailSection>
      )}
    </>
  );
}
