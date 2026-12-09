/** Only this reviewed application action may run without a model. Its identity is captured by the host before confirmation. */
export interface RoutineAppAction {
  kind: "app-checkin";
  connectionId: "workbuddy-desktop";
  accountRef: string;
  accountName: string;
  connectionRevision: string;
  hostRef: string;
  authorization?: string;
}

/** Business evidence is independent from the scheduler and from any model-written report. */
export interface RoutineActionResult {
  actionId: string;
  connectionId: "workbuddy-desktop";
  status: "succeeded" | "already-completed" | "not-executed" | "blocked" | "unknown" | "failed";
  period?: string;
  reward?: number | null;
  claimedThisRun: boolean;
  reason?: string;
  modelTokens: 0;
}
