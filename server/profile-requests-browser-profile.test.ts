import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { botFolder } from "./bot-folder.ts";
import { appliesNow, type DirectApplyCheck } from "./direct-apply.ts";
import { ProfileRequestService, type OptionCardLike, type ProfileRequestStore } from "./profile-requests.ts";
import type { BotRecord } from "./store.ts";

class MemoryStore implements ProfileRequestStore {
  readonly bots = new Map<string, BotRecord>();
  readonly threads = new Map<string, Array<{ id: string; card?: OptionCardLike }>>();
  private sequence = 0;

  bot(id: string): BotRecord | undefined {
    return this.bots.get(id);
  }

  messagesFor(threadId: string) {
    return this.threads.get(threadId) ?? [];
  }

  appendMessage(threadId: string, message: { card: OptionCardLike }) {
    const stored = { id: `message-${++this.sequence}`, card: message.card };
    this.threads.set(threadId, [...this.messagesFor(threadId), stored]);
    return stored;
  }

  patchMessage(threadId: string, messageId: string, patch: { card: OptionCardLike }) {
    const message = this.messagesFor(threadId).find((candidate) => candidate.id === messageId);
    if (!message) return null;
    message.card = patch.card;
    return message;
  }

  patchBotProfile(id: string, patch: Parameters<ProfileRequestStore["patchBotProfile"]>[1]): BotRecord | null {
    const bot = this.bots.get(id);
    if (!bot) return null;
    Object.assign(bot, patch);
    return bot;
  }
}

const PROFILES = [{ id: "work", name: "Work" }, { id: "shop", name: "Shopping" }];
const fullAccess: DirectApplyCheck = () => appliesNow({ fullAccess: true, ownerMustConfirm: false });

function harness(options: { autoApply?: DirectApplyCheck; chiefs?: string[] } = {}) {
  const store = new MemoryStore();
  const held = new Set<string>();
  const running = new Set<string>();
  const closeForBot = vi.fn<(botId: string) => void>();
  const forgetTemporaryBrowser = vi.fn(async (_botId: string) => {});
  const addBot = (name: string, fields: Partial<BotRecord> = {}): BotRecord => {
    const record = {
      id: randomUUID(), threadId: randomUUID(), name, title: "", description: "", soul: "", notifications: true,
      color: "blue", unread: false, modelSelection: "default", resumeCursors: {}, ...fields,
    } as unknown as BotRecord;
    store.bots.set(record.id, record);
    mkdirSync(botFolder(record.id), { recursive: true, mode: 0o700 });
    return record;
  };
  const chief = addBot("Chief", { busy: true });
  const chiefs = new Set([chief.id]);
  const service = new ProfileRequestService({
    store,
    autoApply: options.autoApply,
    validateTarget: (proposer) => (chiefs.has(proposer) ? null : "Only a Chief of Staff can change another bot's profile."),
    browserProfile: {
      guards: { profiles: () => PROFILES, heldBy: (session) => held.has(session), currentBrowserSession: (botId, profile) => `${botId}:${profile ?? "own"}`, turnRunning: (botId) => running.has(botId) },
      cleanup: { closeForBot, forgetTemporaryBrowser },
    },
  });
  return { store, service, chief, addBot, held, running, closeForBot, forgetTemporaryBrowser };
}

describe("propose_profile browserProfile", () => {
  it.each(["idle", "busy", "room", "routine", "assignment", "held", "missing-profile"])("refuses another bot's browser change while %s without side effects", state => {
    const { service, chief, addBot, held, running, closeForBot, forgetTemporaryBrowser } = harness({ autoApply: fullAccess });
    const peer = addBot("Peer", { browserProfile: "shop", busy: state === "busy" });
    if (["room", "routine", "assignment"].includes(state)) running.add(peer.id);
    if (state === "held") held.add(peer.id + ":shop");
    for (const method of ["propose", "submit"] as const) {
      expect(() => service[method]({ botId: chief.id, threadId: chief.threadId, targetBotId: peer.id,
        changes: { browserProfile: state === "missing-profile" ? "missing" : "work" }, reason: "asked" }))
        .toThrow("Another bot may change only this bot's name and standing instructions");
    }
    expect(peer.browserProfile).toBe("shop");
    expect(closeForBot).not.toHaveBeenCalled();
    expect(forgetTemporaryBrowser).not.toHaveBeenCalled();
  });

  it("refuses a non-Chief changing another bot's browser too", () => {
    const { service, addBot } = harness({ autoApply: fullAccess });
    const member = addBot("Member"), peer = addBot("Peer");
    expect(() => service.submit({ botId: member.id, threadId: member.threadId, targetBotId: peer.id,
      changes: { browserProfile: "work" }, reason: "asked" })).toThrow("Another bot may change only this bot's name and standing instructions");
    expect(peer.browserProfile).toBeUndefined();
  });

  it("refuses a bot's own switch mid-turn, naming its current profile and the person's editor", () => {
    const { service, chief, store } = harness({ autoApply: fullAccess });
    store.patchBotProfile(chief.id, { browserProfile: "shop" });
    expect(() => service.submit({ botId: chief.id, threadId: chief.threadId,
      changes: { browserProfile: "work" }, reason: "asked" })).toThrow(/can't switch its own browser profile.*uses "Shopping" now.*Browser tab/);
    expect(chief.browserProfile).toBe("shop");
  });

  it("still refuses another bot's change when no browser driver is installed", () => {
    const store = new MemoryStore();
    const bot = { id: "a", threadId: "t", name: "A", title: "", description: "", soul: "" } as unknown as BotRecord;
    const peer = { ...bot, id: "b", threadId: "u", name: "B" };
    store.bots.set(bot.id, bot).set(peer.id, peer);
    const service = new ProfileRequestService({ store });
    expect(() => service.propose({ botId: bot.id, threadId: bot.threadId, targetBotId: peer.id,
      changes: { browserProfile: "work" }, reason: "asked" })).toThrow("Another bot may change only this bot's name and standing instructions");
    expect(peer.browserProfile).toBeUndefined();
  });
});
