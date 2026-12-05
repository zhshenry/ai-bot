import { api, ApiError } from "./api";
import { t } from "@/lib/i18n";
import type { Action, Bot } from "./store";

export const SWITCH_MESSAGE_COUNT = 80;

export interface BotChatSwitch {
  bot?: Bot;
  returnedToMain?: true;
}

export async function switchBotChat(
  botId: string,
  threadId: string,
  { whole = false, isCurrent = () => true, onRedirect }: { whole?: boolean; isCurrent?: () => boolean; onRedirect?: (threadId: string) => void } = {},
): Promise<BotChatSwitch> {
  const open = (id: string) => api<BotChatSwitch>(`/api/bots/${botId}/tasks/${id}${whole ? "" : `?messages=${SWITCH_MESSAGE_COUNT}`}`, { method: "POST", body: "{}" });
  try {
    return await open(threadId);
  } catch (error) {
    const main = error instanceof ApiError && error.status === 409 ? error.body?.threadId : undefined;
    if (typeof main !== "string" || !/^[\w-]+$/.test(main) || main === threadId) throw error;
    if (!isCurrent()) return {};
    onRedirect?.(main);
    const result = await open(main);
    return { ...result, returnedToMain: true };
  }
}

export function returnedToMainNotice(bot: Pick<Bot, "name">): Action {
  return { type: "notice", notice: { kind: "note", botName: null, text: t("chat.returnedToContinuous", { name: bot.name }) } };
}
