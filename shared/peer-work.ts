import type { TaskOpenedBy } from "./task-provenance.ts";
import type { WireMessage } from "./wire.ts";

export function peerWork(botId: string, task: { openedBy?: TaskOpenedBy; routineRunId?: unknown }): boolean {
  const by = task.openedBy;
  return !!by && by.botId !== botId && !by.burstId && !by.roomLane && !task.routineRunId;
}

/** Display-only references and settled changes from work performed for another bot. */
export type PeerWorkRow = Pick<WireMessage, "id" | "at" | "botExchange" | "card"> & { workThreadId: string };
