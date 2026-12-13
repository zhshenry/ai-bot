import { cloneAttachments } from "./routine-attachments.ts";
import type { Routine, RoutineManagerOptions, RoutineRun } from "./routines.ts";

export type ResultsThreadAllocation = { botId: string; threadId: string };

export function routineBotInstructions(run: Pick<RoutineRun, "appAction">, prompt: string): string {
  if (run.appAction?.kind !== "bot-checkin") return prompt;
  return `${prompt}\n\nFor this WorkBuddy routine, query APP_CHECKIN_STATUS first. If it returns ready, call APP_CHECKIN_CLAIM with that period and report the verified result. The app records connector results in checkin-log-main.csv, so leave that file to the app. If the result is pending, check status without submitting again.`;
}

export function resolveRoutineResultsThread(
  routine: Routine,
  resolve: RoutineManagerOptions["resolveResultsThread"],
  allocations: ResultsThreadAllocation[],
  now: number,
  sourceThreadId = routine.sourceThreadId,
): string | undefined {
  if (routine.target !== "bot" || !resolve) return routine.resultsThreadId;
  const destination = resolve({ ...routine, sourceThreadId }, false);
  const own = destination?.main ? undefined : destination?.threadId;
  if (own !== routine.resultsThreadId) {
    if (own) allocations.push({ botId: routine.botId, threadId: own });
    if (own) routine.resultsThreadId = own;
    else delete routine.resultsThreadId;
    routine.updatedAt = Math.max(now, routine.updatedAt + 1);
  }
  return destination?.threadId;
}

export function routineRunDefinition(routine: Routine): Pick<RoutineRun,
  "routineName" | "prompt" | "durationMinutes" | "timeoutMinutes" | "attachments" | "target" | "groupId" | "botId" | "runOn" | "access" | "deliver" | "sameConversation" | "resultMode" | "appAction"> {
  return {
    routineName: routine.name,
    ...(routine.appAction ? { appAction: { ...routine.appAction } } : {}),
    ...(routine.resultMode ? { resultMode: routine.resultMode } : {}),
    prompt: routine.prompt,
    durationMinutes: routine.durationMinutes,
    ...(routine.timeoutMinutes === undefined ? {} : { timeoutMinutes: routine.timeoutMinutes }),
    attachments: cloneAttachments(routine.attachments),
    target: routine.target,
    groupId: routine.groupId,
    botId: routine.botId,
    runOn: routine.runOn ?? "maus",
    access: routine.access,
    deliver: routine.deliver,
    sameConversation: routine.sameConversation ? true : undefined,
  };
}
