import type { RoutineSchedule } from "./routines.ts";

/** Review of a previously granted task. The opaque review value is only valid for this task and current connection. */
export interface CheckinReview {
  id: string;
  name: string;
  bot: string;
  schedule: RoutineSchedule;
  account: string;
  currentAccount?: string;
  reason: "reconnect" | "restricted" | "busy" | "review" | "account";
  review?: string;
}

/** The host captures the connected account before confirmation. The action kind distinguishes a fixed worker from a Bot turn. */
export interface RoutineAppAction {
  kind: "app-checkin" | "bot-checkin";
  connectionId: "workbuddy-desktop" | "qoder-cn-desktop" | "trae-cn-desktop";
  accountRef: string;
  accountName: string;
  connectionRevision: string;
  hostRef: string;
  authorization?: string;
}

/** Business evidence is independent from the scheduler and from any model-written report. */
export interface RoutineActionResult {
  actionId: string;
  connectionId: RoutineAppAction["connectionId"];
  status: "succeeded" | "already-completed" | "not-executed" | "blocked" | "unknown" | "failed";
  period?: string;
  reward?: number | null;
  claimedThisRun: boolean;
  reason?: string;
  modelTokens?: 0;
  /** Compatibility-only receipt metadata; it does not schedule file writes. */
  csv?: "pending" | "written";
}
