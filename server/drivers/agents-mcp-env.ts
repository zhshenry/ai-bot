import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import { TOOL_LIMIT_ENV } from "../tool-count-limit.ts";
import { DEFER_TOOLS_ENV } from "./agents-claude-defer.ts";

/** The settings the harness gives the agents MCP server, and the only ones a request may carry over HTTP. */
export const AGENTS_MCP_ENV = ["AI_BOT_BOT_ID", "AI_BOT_THREAD_ID", "AI_BOT_EXTERNAL_RUNTIME", "AI_BOT_CHIEF_OF_STAFF",
  "AI_BOT_SKILL_AUTHORING_ENABLED", "AI_BOT_SKILL_BURGER", "AI_BOT_MEMORY_ENABLED", "AI_BOT_ROUTINE_STATE", "AI_BOT_MANAGED_APPS", "AI_BOT_SHARED_COMPUTERS_ENABLED", "AI_BOT_CLOUD_HOME", "AI_BOT_VOICE_NOTES",
  "AI_BOT_X_RESEARCH", "AI_BOT_RESEARCH", "AI_BOT_TEAM_PEOPLE", "AI_BOT_MAUSBOT", "AI_BOT_COMPUTER_SELECTION", "AI_BOT_ROOM", "AI_BOT_IMAGE_GENERATION", "AI_BOT_MEETINGS", "AI_BOT_APP_HOSTING", "AI_BOT_TOOLS_OFF", "AI_BOT_LOCAL_VM", TOOL_BRIDGE_ENV, TOOL_LIMIT_ENV,
  "AI_BOT_AGENTS_INTELLIGENT_UI",
  // Claude's deferred catalog: the URL form carries it as the stdio proxy's environment does.
  DEFER_TOOLS_ENV] as const;
