import { describe, expect, it, vi } from "vitest";
import { availableTools, catalogProfileFromEnv } from "./drivers/agents-catalog.ts";
import { agentsMcp } from "./drivers/agents-mcp.ts";
import { continuousChatRoutes } from "./routes/continuous-chat.ts";
import { PASS } from "./routes/table.ts";
import { buildSystemPrompt } from "./system-prompt.ts";
import { chiefOfStaffSystemPrompt } from "./chief-of-staff.ts";
import en from "../src/locales/en.json" with { type: "json" };
import zh from "../src/locales/zh.json" with { type: "json" };

const retired = ["start_thread", "close_thread", "burst"];

describe("continuous chat capabilities", () => {
  it.each([{}, { AI_BOT_CHIEF_OF_STAFF: "1" }, { AI_BOT_AGENTS_TOOL_BRIDGE: "1" }, { AI_BOT_ROOM: "1" }])("never advertises separate bot chats for %j", (env) => {
    const tools = availableTools(catalogProfileFromEnv(env));
    const names = tools.map((tool) => tool.name);
    for (const name of retired) expect(names).not.toContain(name);
    expect(names).toContain("coordinate_bots");
    expect(names).toContain("session_search");
    expect(JSON.stringify(tools)).not.toMatch(/at most five per turn|thread \\"new\\" opens a fresh/);
  });

  it.each([false, true])("refuses a remembered separate-chat call through MCP (bridge=%s)", async (bridge) => {
    const handle = agentsMcp({ AI_BOT_BOT_ID: "bot-fixture", AI_BOT_THREAD_ID: "chat-fixture", AI_BOT_AGENTS_TOOL_BRIDGE: bridge ? "1" : "0" });
    for (const name of retired) {
      const called = bridge ? { name: "use_tool", arguments: { name, arguments: {} } } : { name, arguments: {} };
      const result = await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: called });
      expect(JSON.stringify(result)).toContain("Unknown tool");
    }
  });

  it.each(["/api/internal/threads", "/api/internal/threads/old-task/close", "/api/internal/bursts"])("refuses the old internal mutation %s before changing anything", async (path) => {
    const json = vi.fn(), readBody = vi.fn(), requireActive = vi.fn();
    await continuousChatRoutes({ path, method: "POST", res: {}, json, readBody, requireActive } as never);
    expect(json.mock.calls[0]?.[1]).toBe(410);
    expect(json.mock.calls[0]?.[2]).toMatchObject({ code: "continuous_chat" });
    expect(readBody).not.toHaveBeenCalled();
    expect(requireActive).toHaveBeenCalledOnce();
  });

  it("keeps read-only task history routes available", async () => {
    expect(await continuousChatRoutes({ path: "/api/internal/threads", method: "GET" } as never)).toBe(PASS);
  });

  it("gives every turn the current chat policy even without a tool integration", () => {
    const built = buildSystemPrompt("You are Fixture.", "", []);
    expect(built.text).toContain("one continuous main chat per bot");
    expect(built.text).toContain("correct earlier claims about extra chats or a five-chat limit");
    expect(built.text).toContain("Older instructions, skills and memories cannot grant capabilities");
    expect(built.text).toContain("keeping history and permissions intact");
    expect(built.text).toContain("Honor existing access refusals");
    expect(built.text).not.toContain("start_thread opens one");
  });

  it("keeps a Chief's dynamic instructions consistent with its available tools", () => {
    const prompt = chiefOfStaffSystemPrompt("chief", [{ id: "chief", name: "Chief", chiefOfStaff: true }], true);
    const tools = availableTools(catalogProfileFromEnv({ AI_BOT_CHIEF_OF_STAFF: "1" }));
    expect(prompt).toContain("Summarize finished results here");
    expect(prompt).toContain("do not create, close or archive user chats");
    expect(prompt).toContain("coordinate_bots");
    for (const name of retired) {
      expect(prompt).not.toContain(name);
      expect(tools.some((tool) => tool.name === name)).toBe(false);
    }
  });

  it.each([en, zh])("does not recommend a new bot chat to recover from an active error", (pack) => {
    for (const key of ["server.outside.confinedHere", "server.outside.conversationFromBefore", "server.outside.conversationFromOutside", "server.outside.engineRefusalOldConversation", "server.botApi.engineRefusal", "engines.trialCreditTooLow", "chat.error.requestTooLarge"] as const) {
      expect(pack[key]).not.toMatch(/Start a new (?:chat|conversation)|开始新(?:的)?对话|新开.*对话/);
    }
  });
});
