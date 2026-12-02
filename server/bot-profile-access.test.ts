import { describe, expect, it } from "vitest";
import { agentBotProfile, canReadBotProfile, crossBotProfileRefusal, existingBotGroups } from "./bot-profile-access.ts";
import type { BotRecord } from "./store.ts";

const bot = (id: string, extra: Partial<BotRecord> = {}) => ({ id, name: id, section: "Work", modelSelection: { instanceId: "pi-agent", model: "fixture" }, color: "blue", ...extra }) as BotRecord;

describe("account profile access", () => {
  it("shares roles across groups, while account ownership, audience and archive boundaries still apply", () => {
    const from = bot("from", { reportsTo: "ada@example.com" });
    expect(canReadBotProfile(from, bot("peer", { section: "Design", reportsTo: "ADA@example.com" }))).toBe(true);
    for (const peer of [bot("other", { reportsTo: "bea@example.com" }), bot("archived", { reportsTo: "ada@example.com", hidden: true }),
      bot("restricted", { reportsTo: "ada@example.com", visibility: { people: ["other@example.com"] } })]) {
      expect(canReadBotProfile(from, peer)).toBe(false);
    }
    expect(existingBotGroups(bot("local"), [], ["Work", "Design"])).toEqual(["", "Work", "Design"]);
  });

  it("lists a SOUL summary independently of the display description and exposes own settings only on the self read", () => {
    const peer = bot("peer", { soul: "Role\n" + "x".repeat(200), description: "PUBLIC ONLY", voice: "private voice", sidebarHidden: true });
    const summary = agentBotProfile(peer);
    expect("personaSummary" in summary && summary.personaSummary).toHaveLength(120);
    expect("personaSummary" in summary && summary.personaSummary).toMatch(/^Role x/);
    expect(JSON.stringify(summary)).not.toContain("PUBLIC ONLY");
    expect(agentBotProfile(peer, true)).toMatchObject({ soul: peer.soul, avatar: { color: "blue", mascotBody: "cursor" } });
    expect(agentBotProfile(peer, true)).not.toHaveProperty("voice");
    expect(agentBotProfile(peer, true, true)).toMatchObject({ displayDescription: "PUBLIC ONLY", voice: "private voice" });
    expect(agentBotProfile(peer, true, true)).not.toHaveProperty("sidebarHidden");
  });

  it("has the same peer field whitelist for ordinary and Chief callers", () => {
    expect(crossBotProfileRefusal(["name", "soul"])).toBeNull();
    for (const field of ["title", "description", "notifications", "voice", "avatarUrl", "browserProfile", "cwd", "memory"]) {
      expect(crossBotProfileRefusal(["name", field])).toBeTruthy();
    }
  });
});
