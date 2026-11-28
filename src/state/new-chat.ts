import type { Dispatch } from "react";
import type { Action, AppState, Bot } from "./store";

/** Legacy in-memory draft shape, read only to discard drafts from an older renderer. */
export type NewChat = { session: number; botId: string; projectId?: string; held: Extract<Action, { type: "setModel" } | { type: "updateTask" }>[] };
export type MakeNewChatAction = { type: "makeNewChat"; botId: string; threadId: string; onMade: (threadId: string) => void; onError?: () => void };
export const newChatThreadId = (botId: string) => `new-chat-${botId}`;
export const isNewChatThread = (threadId: unknown): threadId is string => typeof threadId === "string" && threadId.startsWith("new-chat-");

export function reduceNewChat(state: AppState, action: Action): [state: AppState, done: boolean] {
  const settled = state.newChat ? { ...state, newChat: null } : state;
  return [settled, "threadId" in action && isNewChatThread(action.threadId)];
}

export function newChatBot(bot: Bot, _open: NewChat | null | undefined): Bot { return bot; }

type Effects = {
  state: () => AppState;
  rawDispatch: Dispatch<Action>;
  dispatch: Dispatch<Action>;
  create: (botId: string, projectId: string | undefined) => Promise<{ bot: Bot }>;
  navigated: (botId: string) => void;
  showError: (error: unknown) => void;
  settled: (botId: string, threadId: string) => Promise<unknown>;
};

/** Older shortcuts open the existing continuous chat; they never create a blank conversation. */
export function createNewChat(effects: Effects) {
  return (action: Action): boolean => {
    if (action.type === "newTask" && action.cwd === undefined) {
      effects.navigated(action.botId);
      effects.dispatch({ type: "select", id: action.botId });
      action.onCreated?.();
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('main[data-look="chat"] textarea')?.focus());
      return true;
    }
    if (action.type === "makeNewChat") {
      const bot = effects.state().bots.find((entry) => entry.id === action.botId);
      if (bot) action.onMade(bot.mainThreadId ?? bot.threadId);
      else action.onError?.();
      return true;
    }
    return false;
  };
}
