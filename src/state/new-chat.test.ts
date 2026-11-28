import { describe, expect, it, vi } from "vitest";
import { createNewChat, newChatBot, newChatThreadId, reduceNewChat } from "./new-chat";
import type { AppState, Bot } from "./store";

const bot = { id: "fixture-bot", threadId: "main-chat", mainThreadId: "main-chat", messages: [{ id: "saved-message", text: "Saved history" }] } as Bot;
const state = { bots: [bot], newChat: null } as unknown as AppState;
function fixture() {
  const effects = { state: () => state, rawDispatch: vi.fn(), dispatch: vi.fn(), create: vi.fn(), navigated: vi.fn(), showError: vi.fn(), settled: vi.fn() };
  return { effects, run: createNewChat(effects) };
}

describe("continuous chat compatibility", () => {
  it("opens the same bot for repeated legacy new-chat actions without making a chat or hiding its messages", () => {
    const { effects, run } = fixture();
    for (let n = 0; n < 3; n++) expect(run({ type: "newTask", botId: bot.id })).toBe(true);
    expect(effects.create).not.toHaveBeenCalled();expect(effects.rawDispatch).not.toHaveBeenCalled();
    expect(effects.dispatch.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ type: "select", id: bot.id }]));
    expect(newChatBot(bot, { session: 1, botId: bot.id, held: [] })).toBe(bot);
    expect(bot.messages[0].text).toBe("Saved history");
  });
  it("discards a leftover blank draft and never dispatches a synthetic thread mutation", () => {
    const old = { ...state, newChat: { session: 1, botId: bot.id, held: [] } };
    const [next, done] = reduceNewChat(old, { type: "setModel", botId: bot.id, threadId: newChatThreadId(bot.id), selection: { instanceId: "pi-agent", model: "fixture" } });
    expect(next.newChat).toBeNull();expect(done).toBe(true);
    expect(newChatBot(bot, old.newChat)).toBe(bot);
  });
  it("maps a legacy live-call draft request to the existing main chat", () => {
    const { effects, run } = fixture(), onMade = vi.fn();
    run({ type: "makeNewChat", botId: bot.id, threadId: newChatThreadId(bot.id), onMade });
    expect(onMade).toHaveBeenCalledWith("main-chat");expect(effects.create).not.toHaveBeenCalled();
  });
  it("leaves normal sends alone and reports a missing bot without creating it", () => {
    const { effects, run } = fixture(), onError = vi.fn();
    expect(run({ type: "send", botId: bot.id, threadId: bot.threadId, text: "Continue" })).toBe(false);
    run({ type: "makeNewChat", botId: "missing", threadId: "new-chat-missing", onMade: vi.fn(), onError });
    expect(onError).toHaveBeenCalledOnce();expect(effects.create).not.toHaveBeenCalled();
  });
});
