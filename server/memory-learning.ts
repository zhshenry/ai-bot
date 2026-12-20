import type { WireTask } from "../shared/wire.ts";
import type { Message } from "./store.ts";
import { extractTurnImages } from "./turn-images.ts";
import { redactSecretsInText } from "./redact.ts";
import type { CaptureTurn } from "./memory-capture.ts";
import { isFreshStart } from "./fresh-start.ts";

export function memoryLearningAllowed(task: Pick<WireTask, "openedBy" | "routineRunId" | "outside" | "botApi" | "imChannel" | "private" | "shared" | "archivedAt"> | undefined): boolean {
  return Boolean(task && !task.openedBy && !task.routineRunId && !task.outside && !task.botApi && !task.imChannel && !task.private && !task.shared && task.archivedAt === undefined);
}

const lasting = /以后|今后|从现在起|每次|一直都|我(?:的偏好是|习惯|更喜欢)|记住|长期|默认都|\b(?:from now on|always|every time|I prefer|remember that|by default)\b/iu;
export const temporaryPreference = /这次|这一次|本次|这轮|临时|仅限|仅今天|忘掉|忘记|别记|不要记|\b(?:this time|just this once|temporarily|today only|forget|do not remember)\b/iu;

export function lastingStatement(text: string) {
  return lasting.test(text) && !temporaryPreference.test(text) && !/[?？]/u.test(text);
}

export function directCapture(path: readonly Message[], turnId: string, sourceId?: string): CaptureTurn | null {
  const replyAt = turnId ? path.findLastIndex(m => m.role === "bot" && m.kind === "text" && m.turnId === turnId) : path.length;
  const reply = path[replyAt];
  if (turnId && (!reply || reply.turnSucceeded === false || reply.automation || reply.webhookPost || reply.from)) return null;
  if (reply?.requestMessageId && sourceId && sourceId !== reply.requestMessageId) return null;
  const id = sourceId ?? reply?.requestMessageId;
  if (!turnId && !id) return null;
  const index = path.findLastIndex((m, i) => i < replyAt && m.role === "user" && m.kind === "text" && (!id || m.id === id));
  const asked = path[index];
  if (!asked || index <= path.findLastIndex(isFreshStart) || asked.requestCancelled || asked.peerAsk || asked.aside
    || asked.fromApp || asked.roomRequest || asked.sender || asked.automation || asked.automated || asked.relayed || asked.via === "api" || asked.webhookPost) return null;
  const person = redactSecretsInText(extractTurnImages(asked.text ?? "").text);
  if (!turnId && (!lastingStatement(person) || /授权|批准|免审|权限|\b(?:approve|authorize|permission)\b/iu.test(person))) return null;
  return { sourceId: asked.id, person, bot: redactSecretsInText(reply?.text ?? ""), owner: true, ...(turnId ? { turnId } : {}) };
}
