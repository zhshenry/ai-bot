import { describe, expect, it } from "vitest";
import { agentsToolBridgeEnv, engineBridgeRefusal } from "./agents-bridge-switch.ts";
import { PI_AGENT_DRIVER } from "../shared/pi-agent.ts";
import { peerRosterPrompt } from "./peer-roster.ts";
import { buildSystemPrompt, computerPrompt, SIGN_IN_PROMPT, WIDGET_PROMPT } from "./system-prompt.ts";
import { CHROME_BROWSER_SYSTEM_PROMPT } from "./browser/prompt.ts";

describe("context budget behavior", () => {
  it("defers Pi tools by default and honors an explicit opt out", () => {
    const engine = { driverKind: PI_AGENT_DRIVER };
    expect(engineBridgeRefusal({}, engine, {})).toBeNull();
    expect(agentsToolBridgeEnv({}, {}, engine, {})).toEqual({ AI_BOT_AGENTS_TOOL_BRIDGE: "1" });
    expect(agentsToolBridgeEnv({ features: { agentsToolBridge: false } }, {}, engine, {})).toEqual({ AI_BOT_AGENTS_TOOL_BRIDGE: "0" });
    expect(agentsToolBridgeEnv({}, {}, engine, { AI_BOT_AGENTS_TOOL_BRIDGE: "0" })).toEqual({ AI_BOT_AGENTS_TOOL_BRIDGE: "0" });
    expect(agentsToolBridgeEnv({}, { toolScope: { mode: "allow", tools: [] } }, engine, {})).toEqual({ AI_BOT_AGENTS_TOOL_BRIDGE: "0" });
  });

  it("does not tell ordinary bots to delegate an authorized creation to a chief", () => {
    const { rules } = peerRosterPrompt([{ id: "peer", name: "Peer" }]);
    expect(rules).not.toContain("create bots unless you are a Chief");
    expect(rules).not.toContain("For requested bot creation or team configuration, send");
  });

  it("uses the same choice layout as the card tool", () => {
    expect(WIDGET_PROMPT).toContain("RadioGroup");
    expect(WIDGET_PROMPT).not.toContain("a Row of Buttons");
  });

  it("includes shared sign-in rules once when computer and browser are mounted", () => {
    const prompt = buildSystemPrompt("You are Kiwi.", "", [
      { id: "computer", label: "Computer", text: computerPrompt("local") },
      { id: "browser", label: "Browser", text: CHROME_BROWSER_SYSTEM_PROMPT },
    ]);
    expect(prompt.text.split(SIGN_IN_PROMPT)).toHaveLength(2);
  });
});
