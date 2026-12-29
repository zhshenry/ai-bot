import { useCallback, type ReactNode } from "react";
import type { TranscriptItem } from "@/lib/activity-runs";
import { t } from "@/lib/i18n";
import type { EffectivePlace } from "@/lib/place";
import type { Message } from "@/state/store";
import { ActivityRun } from "./ActivityRun";
import { BrowserActivityCard } from "./BrowserActivityCard";
import { ActivityChip, useChatRows } from "./ChatRows";
import { TurnNarrationRun } from "./TurnNarrationRun";

export function TranscriptActivityGroup({ item, place, date, divider, focusedId, canPreviewBrowser }: {
  item: Exclude<TranscriptItem, { kind: "message" }>;
  place: EffectivePlace;
  date: ReactNode;
  divider: ReactNode;
  focusedId: string | null;
  canPreviewBrowser?: boolean;
}) {
  const { botId, botName, threadId, showToolCalls } = useChatRows();
  const stepChip = useCallback((step: Message) => (
    <div key={step.id} className="contents" data-mid={step.id}>
      <ActivityChip message={step} place={place} />
    </div>
  ), [place]);
  if (item.kind !== "browser" && !showToolCalls) {
    return divider ? <div className="contents">{divider}</div> : null;
  }
  const forceOpen = item.messages.some(step => step.id === focusedId);
  return (
    <div className="contents">
      {date}
      {divider}
      {item.kind === "browser" ? (
        <BrowserActivityCard key={`${botId}:${threadId}:${showToolCalls}`} showTools={showToolCalls} botId={botId} threadId={threadId} botName={botName}
          steps={item.messages} focusedId={focusedId} canPreview={canPreviewBrowser} />
      ) : item.kind === "turn" ? (
        <TurnNarrationRun label={item.label} title={t("chat.run.showSteps")} forceOpen={forceOpen} steps={item.messages} step={stepChip} />
      ) : (
        <ActivityRun messages={item.messages} forceOpen={forceOpen}>{item.messages.map(stepChip)}</ActivityRun>
      )}
    </div>
  );
}
