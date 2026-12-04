import { describe, expect, it } from "vitest";
import type { Bot, Message } from "@/state/store";
import { groupBotExchanges } from "./bot-exchange";

const own = { id: "ono", name: "Ono", color: "blue", threadId: "main" } as const;
const peers = ["calendar", "writer", "tester"].map((id) => ({ id, name: id, color: "purple", threadId: `${id}-main` }) as Bot);
const line = (id: string, extra: Partial<Message> = {}): Message => ({ id, at: 1, role: "bot", kind: "activity", ...extra });
const sent = (id: string, peerId = "calendar", requestId = "request", incoming = false) => {
  const from = { botId: "ono", name: "Ono", color: "blue" } as const;
  const to = { botId: peerId, name: peerId, color: "purple" } as const;
  return line(id, { botExchange: { id, requestId, from: incoming ? to : from, to: incoming ? from : to,
    source: { threadId: "work", messageId: id } } });
};

describe("Bot message groups", () => {
  it("counts three requests and three answers once, excluding a recovery and a duplicate receipt", () => {
    const messages = peers.flatMap((peer) => [sent(`${peer.id}-ask`, peer.id), sent(`${peer.id}-answer`, peer.id, "request", true)]);
    messages.splice(2, 0, line("retry", { role: "user", kind: "text", text: "Continue", runRecovery: { by: "system" } }));
    messages.splice(4, 0, line("digest", { kind: "digest", text: "[digest] · tools: agents_coordinate_bots ×1" }));
    messages.push(line("duplicate", { botExchange: messages[0].botExchange }));
    const groups = groupBotExchanges(messages, own, peers);
    expect([...groups.values()].filter(Boolean).map((group) => group!.messages.length)).toEqual([6]);
    expect(groups.get("duplicate")).toBeNull();
  });

  it("keeps user-facing replies, cards and different requests between separate message groups", () => {
    const groups = groupBotExchanges([sent("first"), line("reply", { kind: "text", text: "Waiting on the team" }), sent("second"),
      line("question", { kind: "options" }), sent("third"), sent("fourth", "calendar", "other-request")], own, peers);
    expect([...groups.values()].filter(Boolean).map((group) => group!.messages.map((message) => message.id))).toEqual([["first"], ["second"], ["third"], ["fourth"]]);
  });

  it("leaves undelivered requests and a Bot's own work out of the count", () => {
    const queued = sent("queued");
    delete queued.botExchange!.source;
    expect(groupBotExchanges([queued, sent("self", "ono"), line("plain", { kind: "text", text: "retry" })], own, peers).size).toBe(0);
  });

  it("reads structured older incoming messages while keeping a person's quoted recovery text", () => {
    const old = line("old", { role: "user", kind: "text", text: "Check the date", peerAsk: { botId: "calendar", name: "calendar" } });
    const recovery = line("old-retry", { role: "user", kind: "text", text: "[From AI Bot · retry · information only — continue]", peerAsk: old.peerAsk });
    const typed = line("person", { role: "user", kind: "text", text: recovery.text });
    const groups = groupBotExchanges([old, recovery, typed], own, peers);
    expect(groups.get("old")?.messages[0].id).toBe("old");
    expect(groups.has("old-retry")).toBe(false);
    expect(groups.has("person")).toBe(false);
  });
});
