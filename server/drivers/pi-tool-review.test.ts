import { expect, it, vi } from "vitest";
import type { Api, Model } from "@earendil-works/pi-ai";
import { parsePiToolReview, reviewPiTool, toolReviewIdentity } from "./pi-tool-review.ts";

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
