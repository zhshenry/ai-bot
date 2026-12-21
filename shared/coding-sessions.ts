export type CodingSessionAction = "track" | "untrack" | "stop" | "steer" | "queue";

/** An observation is valid only for the selected Bot, message and original execution. */
export interface CodingSessionView {
  state: "running" | "waiting" | "unknown" | "idle" | "completed" | "failed" | "stopped";
  tracking: boolean;
  observedAt: number;
  project?: string;
  turnId?: string;
  actions: CodingSessionAction[];
  token?: string;
  outcome?: "accepted" | "queued" | "stopped" | "unverified";
}
