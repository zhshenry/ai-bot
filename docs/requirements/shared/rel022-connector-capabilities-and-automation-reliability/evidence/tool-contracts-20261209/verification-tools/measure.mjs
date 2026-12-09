import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { agentsToolList } from "../../../server/drivers/agents-mcp.ts";
import { claudeUpFrontBytes, DEFER_TOOLS_ENV } from "../../../server/drivers/agents-claude-defer.ts";

const base = { AI_BOT_BOT_ID: "bot-defer", AI_BOT_CHIEF_OF_STAFF: "1", AI_BOT_COMPUTER_SELECTION: "1", AI_BOT_SKILL_AUTHORING_ENABLED: "0", AI_BOT_SHARED_COMPUTERS_ENABLED: "0", AI_BOT_VOICE_NOTES: "0" };
const profiles = { default: base, specialist: { ...base, AI_BOT_CHIEF_OF_STAFF: "0" }, fullest: { ...base,
  AI_BOT_SKILL_AUTHORING_ENABLED: "1", AI_BOT_SHARED_COMPUTERS_ENABLED: "1", AI_BOT_VOICE_NOTES: "1", AI_BOT_X_RESEARCH: "1", AI_BOT_RESEARCH: "1",
  AI_BOT_TEAM_PEOPLE: "1", AI_BOT_IMAGE_GENERATION: "1", AI_BOT_APP_HOSTING: "1" } };
const measured = Object.fromEntries(Object.entries(profiles).map(([name, env]) => [name, claudeUpFrontBytes(agentsToolList({ ...env, [DEFER_TOOLS_ENV]: "1" }).listed)]));
writeFileSync(resolve(".aibot-scratch/verify-evidence/tool-contracts-20261209/claude-measured.json"), JSON.stringify(measured, null, 2));
console.log(JSON.stringify(measured));
