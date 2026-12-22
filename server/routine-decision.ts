import type { RoutineRequestOptionCard } from "./routine-requests.ts";

export async function routineDecision(read: () => RoutineRequestOptionCard | undefined, active: () => boolean) {
  while (active()) {
    const card = read();
    if (card?.expired && card.heldCode === "automations.change.checkinNotSaved" && card.routineRequest) {
      return { state: "reviewed", outcomes: [{ action: card.routineRequest.operation.action, state: "failed", resultId: undefined,
        summary: card.title, error: "Check-in authorization could not be saved. No change was applied. Do not resubmit." }] };
    }
    if (!card || card.expired || card.stopped || !card.routineRequest) break;
    if (card.answered === "deny") return { state: "denied" };
    if (card.answered === "allow") {
      const { batch, resultId } = card.routineRequest;
      if (batch) return {
        state: "reviewed",
        outcomes: batch.map(({ request, summary, error }) => ({
          summary, action: request.operation.action, resultId: request.resultId, error,
          state: request.resultId ? "saved" : error ? "failed" : "unknown",
        })),
      };
      if (resultId) return { state: "confirmed", resultId };
      break;
    }
    if (card.dismissed) break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  return { state: "unknown", error: "Review ended without a verified outcome. Check the saved schedules; do not resubmit." };
}

