import { expect, it, vi } from "vitest";
import type { Api, Model } from "@earendil-works/pi-ai";
import { parsePiToolReview, reviewPiTool, toolReviewIdentity } from "./pi-tool-review.ts";
import { remoteToolDefinition } from "./remote-tool-review.ts";
import "../server-line-packs.ts";

it("requires a complete matching remote definition, without using the wrapper or a model on lookup failure", async () => {
  const target = { name: "search_repositories", description: "Search repositories", inputSchema: { type: "object" } };
  const signal = new AbortController().signal;
  for (const data of [{ ...target, name: "call_tool" }, { ...target, compacted: "Missing fields" },
    { ...target, inputSchema: [] }, { ...target, description: "" }, "Not a tool"]) {
    const call = vi.fn().mockResolvedValue({ content: [{ type: "text", text: JSON.stringify(data) }] });
    expect(await remoteToolDefinition({ call }, target.name, signal)).toBeUndefined();
    expect(call).toHaveBeenCalledExactlyOnceWith("tools/call", { name: "describe_tool", arguments: { name: target.name } }, signal, 5_000, "review");
  }
  const streamFn = vi.fn();
  const definition = await remoteToolDefinition({ call: vi.fn().mockRejectedValue(new Error("offline")) }, target.name, signal);
  const review = await reviewPiTool({ model: {} as Model<Api>, streamFn, key: "fixture", request: "查询仓库", language: "zh", definition,
    tool: target.name, input: {}, signal, onUsage: vi.fn() });
  expect(review).toMatchObject({ decision: "ask", reason: expect.stringContaining("未能获取完整的工具说明和参数") });
  expect(streamFn).not.toHaveBeenCalled();
});

it("accepts only an explicit structured reviewer result", () => {
  expect(parsePiToolReview('{"decision":"allow","reason":"Authorized bounded operation"}')).toEqual({ decision: "allow", reason: "Authorized bounded operation" });
  for (const invalid of ["yes", "", '{"decision":"allow"}', '{"decision":"ALLOW","reason":"ok"}', '{"decision":"allow","reason":""}', '{"decision":"allow","reason":"ok","execute":"bad"}', '```json\n{"decision":"allow","reason":"ok"}\n```']) {
    expect(parsePiToolReview(invalid).decision).toBe("ask");
  }
});

it("binds a retained review to the exact tool and arguments", () => {
  expect(toolReviewIdentity("tool", { path: "a" })).toBe(toolReviewIdentity("tool", { path: "a" }));
  expect(toolReviewIdentity("tool", { path: "a" })).not.toBe(toolReviewIdentity("tool", { path: "b" }));
  expect(toolReviewIdentity("tool", { path: "a" })).not.toBe(toolReviewIdentity("other", { path: "a" }));
});

it("asks the person instead of truncating oversized authorization history", async () => {
  const streamFn = vi.fn();
  const review = await reviewPiTool({ model: {} as Model<Api>, streamFn, key: "fixture", request: "Continue.", tool: "paint_board", input: { color: "blue" },
    authorization: [{ source: "user-instruction", messageId: "long-restriction", text: "Do not touch production. ".repeat(2_000) }],
    signal: new AbortController().signal, onUsage: vi.fn() });
  expect(review).toMatchObject({ decision: "ask", reason: expect.stringContaining("too large") });
  expect(streamFn).not.toHaveBeenCalled();
});

it("does not let background context authorize an unverified task", async () => {
  const streamFn = vi.fn();
  const review = await reviewPiTool({ model: {} as Model<Api>, streamFn, key: "fixture", request: "Open this page.", tool: "agent_browser_open", input: {},
    authorization: [], signal: new AbortController().signal, onUsage: vi.fn() });
  expect(review).toMatchObject({ decision: "ask", reason: expect.stringContaining("No verified") });
  expect(streamFn).not.toHaveBeenCalled();
});

it("does not classify an unresolved target using the wrapper's definition", async () => {
  const streamFn = vi.fn();
  const review = await reviewPiTool({ model: {} as Model<Api>, streamFn, key: "fixture", request: "Continue.", tool: "mcp__remote__hidden_action", input: {},
    signal: new AbortController().signal, onUsage: vi.fn() });
  expect(review).toMatchObject({ decision: "ask", reason: expect.stringContaining("definition is unavailable") });
  expect(streamFn).not.toHaveBeenCalled();
});
