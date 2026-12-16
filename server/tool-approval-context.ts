import type { WireMessage } from "../shared/wire.ts";
import type { ApprovalInstruction } from "./contracts.ts";
import type { Routine, RoutineRun } from "./routines.ts";
import { workOrigin } from "./peer-provenance.ts";

export function routineApproval(run: RoutineRun, routine: Routine | undefined, owner: {
  botId: string; threadId: string; runId?: string; trigger?: string; verified: boolean;
}): ApprovalInstruction[] {
  if (!owner.verified || !routine || run.id !== owner.runId || run.threadId !== owner.threadId
    || run.triggerSource !== owner.trigger || (owner.trigger !== "schedule" && owner.trigger !== "manual")
    || run.eventSource || run.target !== "bot" || run.botId !== owner.botId || run.routineId !== routine.id
    || routine.botId !== owner.botId || routine.target !== "bot" || !run.prompt || run.prompt !== routine.prompt
    || (!routine.enabled && !run.manual && routine.schedule.type !== "once")) return [];
  return [{ source: "owner-routine", messageId: run.id, text: routine.prompt }];
}

export function toolApprovalContext(messages: readonly WireMessage[]): ApprovalInstruction[] {
  return messages.filter(message => !message.automated && !message.from && !message.runRecovery && !message.roomRequest
    && workOrigin(message).kind === "user").map(message => ({ source: "user-instruction", messageId: message.id, text: message.text! }));
}
