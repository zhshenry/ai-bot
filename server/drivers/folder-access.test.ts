import { expect, it, vi } from "vitest";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { callTool, type ToolCallContext } from "./agents-call.ts";
import { CORE_TOOLS } from "./agents-tool-groups.ts";
import { BRIDGE_HOT_TOOL_NAMES } from "./agents-bridge.ts";

it("offers the folder request in the normal bot catalog and dispatches it without any grant operation", async () => {
  const tool = availableTools(catalogProfileFromEnv({ AI_BOT_BOT_ID: "alice" })).find(tool => tool.name === "request_folder_access");
  expect(tool).toBeDefined(); expect(CORE_TOOLS.has(tool!.name)).toBe(true); expect(BRIDGE_HOT_TOOL_NAMES.has(tool!.name)).toBe(true);
  const apiResponse = vi.fn(async (_path: string, _init?: unknown) => ({ ok: true, status: 201, body: { text: "A folder card is waiting for the person." } }));
  const context: ToolCallContext = { botId: "alice", threadId: "thread", externalRuntime: false, sharedComputers: false, client: { api: async () => ({}), apiResponse } };
  expect(await callTool("request_folder_access", { path: "D:\\Reports", reason: "Read the report" }, context)).toMatchObject({ text: "A folder card is waiting for the person." });
  expect(apiResponse).toHaveBeenCalledOnce();
  expect(apiResponse.mock.calls[0]?.[0]).toBe("/api/internal/request-folder-access");
});
