import type { Message } from "@/state/store";
import { automaticReview } from "./approval-reviews";
import { browserIssue, isStatusActivity, isToolStep } from "@/lib/activity-runs";
import { toolSurfaceKind } from "../../shared/tool-surface";
import { failedTurnCause } from "../../shared/failed-turn";
import { isCommunicationActivity } from "./communication-card-data";

export function roomBrowserWarning(message: Message) {
  if (!isToolStep(message) || toolSurfaceKind(message.tool.name) !== "browser") return;
  const issue = browserIssue(message);
  if (issue === "unknown" || issue === "blocked") return issue;
}

export function roomActivityVisible(message: Message, showToolCalls: boolean): boolean {
  const tool = message.tool;
  if (message.kind !== "activity" || !tool) return false;
  if (!showToolCalls && automaticReview(message)) return false;
  if (message.comm || message.threadRef || message.relay || message.dataResult || isStatusActivity(message) || isCommunicationActivity(message)) return true;
  return failedTurnCause(tool.name) !== null || showToolCalls || !!roomBrowserWarning(message);
}
