import { expect, it } from "vitest";
import { callTool, type ToolCallContext } from "./agents-call.ts";
import { isReadOnlyAgentTool } from "../agent-tool-policy.ts";

function fixture() {
  const paths: string[] = [];
  const context: ToolCallContext = { botId: "memory-owner", threadId: "memory-thread", externalRuntime: false, sharedComputers: false,
    client: { api: async path => { paths.push(path); return { file: "memory/codex连接器.md", text: "Own note", next_offset: null }; },
      apiResponse: async () => ({ ok: true, status: 200, body: {} }) } };
  return { paths, context };
}

it("uses the agents API and caller identity for exact internal reads", async () => {
  const f = fixture();
  const result = await callTool("session_search", { scope: "memory", memory_file: "memory/codex连接器.md", memory_offset: 0, memory_view: "context", query: null, bot_id: null, limit: null }, f.context);
  expect(result.isError, result.text).toBeFalsy();
  const url = new URL(f.paths[0], "http://fixture");
  expect(url.pathname).toBe("/api/internal/session-search");
  expect(Object.fromEntries(url.searchParams)).toEqual({ fromBotId: "memory-owner", fromThreadId: "memory-thread", scope: "memory", memoryFile: "memory/codex连接器.md", memoryOffset: "0", memoryView: "context" });
  expect(result.text).toContain("Own note");
  expect(isReadOnlyAgentTool("session_search")).toBe(true);
});

it.each([{ query: "topic" }, { scope: "account" }, { bot_id: "peer" }, { thread_id: "peer", message_id: "message" }])("rejects mixed search and memory modes %j", async (extra) => {
  const f = fixture();
  const result = await callTool("session_search", { scope: "memory", memory_file: "MEMORY.md", ...extra }, f.context);
  expect(result.isError).toBe(true);
  expect(f.paths).toEqual([]);
});

it("keeps searches with unused null memory fields on the existing search branch", async () => {
  const f = fixture();
  const result = await callTool("session_search", { query: "launch post", memory_file: null, memory_offset: null, memory_revision: null, memory_view: null }, f.context);
  expect(result.isError, result.text).toBeFalsy();
  expect(f.paths[0]).toContain("q=launch+post");
  expect(f.paths[0]).not.toContain("memoryFile");
});
